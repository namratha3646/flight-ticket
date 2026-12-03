import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { runInTransaction } from '../db/database.ts';
import { recordAuditEvent } from '../utils/audit.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { hydrateBooking, releaseBookingInventory } from './bookings.ts';

export function createSupportRouter(
  db: DatabaseSync,
  requireAuth: (req: AuthenticatedRequest, res: any, next: any) => void,
  requireRole: (...roles: Array<'passenger' | 'support' | 'admin'>) => (req: AuthenticatedRequest, res: any, next: any) => void,
) {
  const router = Router();
  router.use(requireAuth, requireRole('support', 'admin'));

  router.get('/bookings', (req, res) => {
    const q = String(req.query.q || '').trim();
    const status = String(req.query.status || '').trim();

    let sql = `
      SELECT DISTINCT b.id
      FROM bookings b
      JOIN users u ON u.id = b.user_id
      JOIN flight_schedules fs ON fs.id = b.outbound_schedule_id
      JOIN flights fl ON fl.id = fs.flight_id
      LEFT JOIN passengers p ON p.booking_id = b.id
      WHERE 1=1
    `;
    const params: Array<string> = [];

    if (q) {
      const like = `%${q}%`;
      sql += ` AND (b.booking_ref LIKE ? OR u.email LIKE ? OR u.full_name LIKE ? OR fl.flight_number LIKE ? OR p.last_name LIKE ? OR p.first_name LIKE ?)`;
      params.push(like, like, like, like, like, like);
    }
    if (status && status !== 'all') {
      sql += ` AND b.status = ?`;
      params.push(status);
    }

    sql += ` ORDER BY b.created_at DESC LIMIT 50`;

    const rows = db.prepare(sql).all(...params) as Array<{ id: number }>;
    const bookings = rows.map((r) => hydrateBooking(db, r.id)).filter(Boolean);
    res.json({ bookings });
  });

  router.get('/requests', (req, res) => {
    const status = String(req.query.status || '').trim();
    let sql = `
      SELECT br.*, b.booking_ref, b.status as booking_status, b.total_cents, b.cabin_class,
             u.full_name as passenger_name, u.email as passenger_email,
             fl.flight_number, r.origin_code, r.destination_code, fs.travel_date
      FROM booking_requests br
      JOIN bookings b ON b.id = br.booking_id
      JOIN users u ON u.id = br.user_id
      JOIN flight_schedules fs ON fs.id = b.outbound_schedule_id
      JOIN flights fl ON fl.id = fs.flight_id
      JOIN routes r ON r.id = fl.route_id
    `;
    const params: string[] = [];
    if (status && status !== 'all') {
      sql += ' WHERE br.status = ?';
      params.push(status);
    }
    sql += ' ORDER BY br.created_at DESC LIMIT 100';

    const requests = db.prepare(sql).all(...params);
    res.json({ requests });
  });

  router.post('/requests/:requestId/resolve', (req: AuthenticatedRequest, res) => {
    const staff = req.user!;
    const requestId = Number(req.params.requestId);
    const decision = req.body?.decision === 'approve' ? 'approve' : req.body?.decision === 'reject' ? 'reject' : '';
    const staffNotes = String(req.body?.staffNotes || '').trim();

    if (!Number.isInteger(requestId) || !decision) {
      res.status(400).json({ error: 'Valid requestId and decision ("approve" or "reject") are required.' });
      return;
    }

    try {
      const outcome = runInTransaction(db, () => {
        const reqRow = db
          .prepare('SELECT * FROM booking_requests WHERE id = ?')
          .get(requestId) as Record<string, any> | undefined;
        if (!reqRow) {
          return { status: 404, error: 'Booking request not found.' };
        }
        if (reqRow.status !== 'pending') {
          return { status: 409, error: `Request is already "${reqRow.status}".` };
        }

        const booking = db
          .prepare('SELECT * FROM bookings WHERE id = ?')
          .get(reqRow.booking_id) as Record<string, any>;
        const now = new Date().toISOString();

        if (decision === 'reject') {
          db.prepare(
            `UPDATE booking_requests SET status = 'rejected', refund_status = 'denied', reviewed_by = ?, staff_notes = ?, updated_at = ? WHERE id = ?`,
          ).run(staff.id, staffNotes || 'Request declined under fare rules.', now, requestId);

          db.prepare(`UPDATE bookings SET status = 'confirmed', updated_at = ? WHERE id = ?`).run(now, booking.id);
          db.prepare(
            `INSERT INTO notifications (booking_id, user_id, channel, subject, message, status, created_at)
             VALUES (?, ?, 'email_simulated', ?, ?, 'simulated_sent', ?)`,
          ).run(
            booking.id,
            booking.user_id,
            `Request Update: ${booking.booking_ref}`,
            `Simulated Email: Your ${reqRow.request_type} request for booking ${booking.booking_ref} was declined. Notes: ${staffNotes || 'Does not meet fare conditions.'}`,
            now,
          );

          recordAuditEvent(db, { id: staff.id, email: staff.email, role: staff.role }, 'SUPPORT_REQUEST_REJECTED', 'booking_request', requestId, {
            bookingRef: booking.booking_ref,
            staffNotes,
          });
          return { status: 200, bookingId: booking.id };
        }

        // Approved
        if (reqRow.request_type === 'cancellation') {
          const refundCents = Number(reqRow.refund_amount_cents || 0);
          const refundStatus = refundCents > 0 ? 'simulated_refunded' : 'not_applicable';
          const newBookingStatus = refundCents > 0 ? 'refunded' : 'cancelled';

          releaseBookingInventory(db, booking.id);
          db.prepare(
            `UPDATE booking_requests SET status = 'completed', refund_status = ?, reviewed_by = ?, staff_notes = ?, updated_at = ? WHERE id = ?`,
          ).run(refundStatus, staff.id, staffNotes || 'Cancellation approved and simulated refund issued.', now, requestId);

          db.prepare(`UPDATE bookings SET status = ?, updated_at = ? WHERE id = ?`).run(newBookingStatus, now, booking.id);
          if (refundCents > 0) {
            db.prepare(`UPDATE payments SET status = 'refunded', updated_at = ? WHERE booking_id = ? AND status = 'succeeded'`).run(now, booking.id);
          }

          db.prepare(
            `INSERT INTO notifications (booking_id, user_id, channel, subject, message, status, created_at)
             VALUES (?, ?, 'email_simulated', ?, ?, 'simulated_sent', ?)`,
          ).run(
            booking.id,
            booking.user_id,
            `Cancellation Approved: ${booking.booking_ref}`,
            `Simulated Email: Your booking ${booking.booking_ref} is ${newBookingStatus}. Simulated refund amount: $${(refundCents / 100).toFixed(2)} USD (Test Mode).`,
            now,
          );

          recordAuditEvent(db, { id: staff.id, email: staff.email, role: staff.role }, 'SUPPORT_CANCELLATION_APPROVED', 'booking_request', requestId, {
            bookingRef: booking.booking_ref,
            refundCents,
            refundStatus,
          });
        } else {
          // Change request approved
          db.prepare(
            `UPDATE booking_requests SET status = 'approved', reviewed_by = ?, staff_notes = ?, updated_at = ? WHERE id = ?`,
          ).run(staff.id, staffNotes || 'Itinerary change approved by Support Desk.', now, requestId);
          db.prepare(`UPDATE bookings SET status = 'confirmed', updated_at = ? WHERE id = ?`).run(now, booking.id);
          db.prepare(
            `INSERT INTO notifications (booking_id, user_id, channel, subject, message, status, created_at)
             VALUES (?, ?, 'email_simulated', ?, ?, 'simulated_sent', ?)`,
          ).run(
            booking.id,
            booking.user_id,
            `Itinerary Change Approved: ${booking.booking_ref}`,
            `Simulated Email: Your change request for booking ${booking.booking_ref} was approved. Notes: ${staffNotes || 'Updated schedule confirmed.'}`,
            now,
          );
          recordAuditEvent(db, { id: staff.id, email: staff.email, role: staff.role }, 'SUPPORT_CHANGE_APPROVED', 'booking_request', requestId, {
            bookingRef: booking.booking_ref,
            staffNotes,
          });
        }

        return { status: 200, bookingId: booking.id };
      });

      if (outcome.status !== 200) {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }

      res.json({ booking: hydrateBooking(db, outcome.bookingId!) });
    } catch (err) {
      res.status(500).json({ error: 'Failed to resolve support request.' });
    }
  });

  router.post('/bookings/:id/resend-confirmation', (req: AuthenticatedRequest, res) => {
    const staff = req.user!;
    const bookingId = Number(req.params.id);
    const booking = hydrateBooking(db, bookingId) as Record<string, any> | null;
    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO notifications (booking_id, user_id, channel, subject, message, status, created_at)
       VALUES (?, ?, 'email_simulated', ?, ?, 'simulated_sent', ?)`,
    ).run(
      bookingId,
      booking.user_id,
      `Itinerary Copy: ${booking.booking_ref}`,
      `Simulated Email (Resent by Support): Confirmation for ${booking.booking_ref} (${booking.out_origin} to ${booking.out_destination}, status: ${booking.status}).`,
      now,
    );

    recordAuditEvent(db, { id: staff.id, email: staff.email, role: staff.role }, 'SUPPORT_CONFIRMATION_RESENT', 'booking', booking.booking_ref, {});
    res.json({ message: 'Simulated confirmation email queued in passenger notification center.' });
  });

  return router;
}
