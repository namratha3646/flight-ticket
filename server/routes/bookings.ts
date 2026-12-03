import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { runInTransaction } from '../db/database.ts';
import { generateBookingRef } from '../utils/crypto.ts';
import { OPTIONAL_SERVICES, validateTravelers } from '../utils/validation.ts';
import { logOperationalEvent, recordAuditEvent } from '../utils/audit.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';

interface FareRow {
  id: number;
  schedule_id: number;
  cabin_class: string;
  base_fare_cents: number;
  taxes_cents: number;
  fees_cents: number;
  total_seats: number;
  available_seats: number;
  baggage_allowance: string;
  fare_rules: string;
  is_refundable: number;
  change_fee_cents: number;
  fare_version: number;
}

interface ScheduleJoinRow {
  id: number;
  status: string;
  travel_date: string;
  departure_time: string;
  arrival_time: string;
  flight_number: string;
  airline_name: string;
  flight_active: number;
  route_active: number;
  origin_code: string;
  destination_code: string;
}

class BookingConflictError extends Error {
  code: string;
  details: Record<string, unknown>;
  constructor(code: string, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

function loadScheduleAndFare(db: DatabaseSync, scheduleId: number, cabinClass: string) {
  const schedule = db
    .prepare(
      `SELECT fs.id, fs.status, fs.travel_date, fs.departure_time, fs.arrival_time,
              fl.flight_number, fl.airline_name, fl.is_active as flight_active,
              r.is_active as route_active, r.origin_code, r.destination_code
       FROM flight_schedules fs
       JOIN flights fl ON fl.id = fs.flight_id
       JOIN routes r ON r.id = fl.route_id
       WHERE fs.id = ?`,
    )
    .get(scheduleId) as ScheduleJoinRow | undefined;

  if (!schedule || schedule.flight_active !== 1 || schedule.route_active !== 1 || schedule.status === 'cancelled') {
    throw new BookingConflictError(
      'FLIGHT_UNAVAILABLE',
      'One of the selected flights is no longer available or has been cancelled.',
      { scheduleId },
    );
  }

  const fare = db
    .prepare('SELECT * FROM fares WHERE schedule_id = ? AND cabin_class = ?')
    .get(scheduleId, cabinClass) as FareRow | undefined;

  if (!fare) {
    throw new BookingConflictError('FARE_UNAVAILABLE', 'Selected cabin fare is no longer available.', { scheduleId });
  }

  return { schedule, fare };
}

function computeBookingPricing(
  db: DatabaseSync,
  params: {
    tripType: 'one_way' | 'round_trip';
    outboundScheduleId: number;
    returnScheduleId?: number | null;
    cabinClass: string;
    passengerCount: number;
    optionalServices: string[];
    outboundSeatIds: Array<number | null>;
    returnSeatIds: Array<number | null>;
  },
) {
  const outbound = loadScheduleAndFare(db, params.outboundScheduleId, params.cabinClass);
  if (outbound.fare.available_seats < params.passengerCount) {
    throw new BookingConflictError(
      'INSUFFICIENT_SEATS',
      `Only ${outbound.fare.available_seats} seat(s) remain on outbound flight ${outbound.schedule.flight_number}.`,
      { scheduleId: params.outboundScheduleId, availableSeats: outbound.fare.available_seats },
    );
  }

  let inbound: ReturnType<typeof loadScheduleAndFare> | null = null;
  if (params.tripType === 'round_trip') {
    if (!params.returnScheduleId) {
      throw new BookingConflictError('RETURN_REQUIRED', 'Return flight schedule is required for round-trip.');
    }
    inbound = loadScheduleAndFare(db, params.returnScheduleId, params.cabinClass);
    if (inbound.fare.available_seats < params.passengerCount) {
      throw new BookingConflictError(
        'INSUFFICIENT_SEATS',
        `Only ${inbound.fare.available_seats} seat(s) remain on return flight ${inbound.schedule.flight_number}.`,
        { scheduleId: params.returnScheduleId, availableSeats: inbound.fare.available_seats },
      );
    }
  }

  let seatFeesCents = 0;
  const checkSeatList = (scheduleId: number, seatIds: Array<number | null>) => {
    const seen = new Set<number>();
    for (const seatId of seatIds) {
      if (seatId == null) continue;
      if (seen.has(seatId)) {
        throw new BookingConflictError('DUPLICATE_SEAT', 'Cannot assign the same seat to multiple travelers.');
      }
      seen.add(seatId);
      const seat = db
        .prepare('SELECT id, seat_number, cabin_class, extra_fee_cents, status FROM seat_inventory WHERE id = ? AND schedule_id = ?')
        .get(seatId, scheduleId) as
        | { id: number; seat_number: string; cabin_class: string; extra_fee_cents: number; status: string }
        | undefined;
      if (!seat || seat.cabin_class !== params.cabinClass) {
        throw new BookingConflictError('SEAT_INVALID', 'Selected seat does not match this flight cabin.', { seatId });
      }
      if (seat.status !== 'available') {
        throw new BookingConflictError(
          'SEAT_UNAVAILABLE',
          `Seat ${seat.seat_number} was reserved by another traveler. Please select another seat.`,
          { scheduleId, seatId, seatNumber: seat.seat_number },
        );
      }
      seatFeesCents += seat.extra_fee_cents;
    }
  };

  checkSeatList(params.outboundScheduleId, params.outboundSeatIds);
  if (inbound && params.returnScheduleId) {
    checkSeatList(params.returnScheduleId, params.returnSeatIds);
  }

  let servicesPerPax = 0;
  const validServices: string[] = [];
  for (const code of params.optionalServices) {
    if (OPTIONAL_SERVICES[code]) {
      servicesPerPax += OPTIONAL_SERVICES[code].priceCents;
      validServices.push(code);
    }
  }

  const outboundBase = outbound.fare.base_fare_cents * params.passengerCount;
  const outboundTaxFees = (outbound.fare.taxes_cents + outbound.fare.fees_cents) * params.passengerCount;
  const inboundBase = inbound ? inbound.fare.base_fare_cents * params.passengerCount : 0;
  const inboundTaxFees = inbound ? (inbound.fare.taxes_cents + inbound.fare.fees_cents) * params.passengerCount : 0;

  const subtotalCents = outboundBase + inboundBase;
  const taxesFeesCents = outboundTaxFees + inboundTaxFees;
  const optionalServicesCents = servicesPerPax * params.passengerCount + seatFeesCents;
  const totalCents = subtotalCents + taxesFeesCents + optionalServicesCents;

  return {
    outbound,
    inbound,
    validServices,
    subtotalCents,
    taxesFeesCents,
    optionalServicesCents,
    totalCents,
    fareVersions: {
      outbound: outbound.fare.fare_version,
      inbound: inbound ? inbound.fare.fare_version : null,
    },
  };
}

function hydrateBooking(db: DatabaseSync, bookingId: number): Record<string, any> | null {
  const booking = db
    .prepare(
      `SELECT b.*,
              os.travel_date as out_date, os.departure_time as out_dep, os.arrival_time as out_arr, os.status as out_status,
              ofl.flight_number as out_flight_number, ofl.airline_name as out_airline, ofl.aircraft_type as out_aircraft,
              oroute.origin_code as out_origin, oroute.destination_code as out_destination,
              oao.city as out_origin_city, oad.city as out_destination_city,
              rs.travel_date as ret_date, rs.departure_time as ret_dep, rs.arrival_time as ret_arr, rs.status as ret_status,
              rfl.flight_number as ret_flight_number, rfl.airline_name as ret_airline, rfl.aircraft_type as ret_aircraft,
              rroute.origin_code as ret_origin, rroute.destination_code as ret_destination,
              rao.city as ret_origin_city, rad.city as ret_destination_city
       FROM bookings b
       JOIN flight_schedules os ON os.id = b.outbound_schedule_id
       JOIN flights ofl ON ofl.id = os.flight_id
       JOIN routes oroute ON oroute.id = ofl.route_id
       JOIN airports oao ON oao.code = oroute.origin_code
       JOIN airports oad ON oad.code = oroute.destination_code
       LEFT JOIN flight_schedules rs ON rs.id = b.return_schedule_id
       LEFT JOIN flights rfl ON rfl.id = rs.flight_id
       LEFT JOIN routes rroute ON rroute.id = rfl.route_id
       LEFT JOIN airports rao ON rao.code = rroute.origin_code
       LEFT JOIN airports rad ON rad.code = rroute.destination_code
       WHERE b.id = ?`,
    )
    .get(bookingId) as Record<string, unknown> | undefined;

  if (!booking) return null;

  const travelers = db
    .prepare(
      `SELECT p.*,
              oseat.seat_number as outbound_seat_number,
              rseat.seat_number as return_seat_number
       FROM passengers p
       LEFT JOIN seat_inventory oseat ON oseat.id = p.outbound_seat_id
       LEFT JOIN seat_inventory rseat ON rseat.id = p.return_seat_id
       WHERE p.booking_id = ?
       ORDER BY p.id ASC`,
    )
    .all(bookingId);

  const payments = db
    .prepare('SELECT id, provider, provider_ref, card_brand, card_last4, amount_cents, currency, status, failure_reason, created_at FROM payments WHERE booking_id = ? ORDER BY id DESC')
    .all(bookingId);

  const requests = db
    .prepare('SELECT * FROM booking_requests WHERE booking_id = ? ORDER BY id DESC')
    .all(bookingId);

  return {
    ...booking,
    optional_services: JSON.parse(String(booking.optional_services_json || '[]')),
    fare_snapshot: JSON.parse(String(booking.fare_snapshot_json || '{}')),
    travelers,
    payments,
    requests,
  };
}

export function createBookingsRouter(
  db: DatabaseSync,
  requireAuth: (req: AuthenticatedRequest, res: any, next: any) => void,
) {
  const router = Router();

  // FR-12: Recheck fare & seat availability prior to payment
  router.post('/recheck', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const tripType = req.body?.tripType === 'round_trip' ? 'round_trip' : 'one_way';
      const outboundScheduleId = Number(req.body?.outboundScheduleId);
      const returnScheduleId = req.body?.returnScheduleId ? Number(req.body.returnScheduleId) : null;
      const cabinClass = String(req.body?.cabinClass || 'economy');
      const passengerCount = Number(req.body?.passengerCount || 1);
      const expectedTotalCents = typeof req.body?.expectedTotalCents === 'number' ? req.body.expectedTotalCents : null;
      const expectedOutboundFareVersion = typeof req.body?.expectedOutboundFareVersion === 'number' ? req.body.expectedOutboundFareVersion : null;
      const expectedReturnFareVersion = typeof req.body?.expectedReturnFareVersion === 'number' ? req.body.expectedReturnFareVersion : null;
      const optionalServices = Array.isArray(req.body?.optionalServices) ? req.body.optionalServices.map(String) : [];
      const outboundSeatIds = Array.isArray(req.body?.outboundSeatIds) ? req.body.outboundSeatIds : [];
      const returnSeatIds = Array.isArray(req.body?.returnSeatIds) ? req.body.returnSeatIds : [];

      const pricing = computeBookingPricing(db, {
        tripType,
        outboundScheduleId,
        returnScheduleId,
        cabinClass,
        passengerCount,
        optionalServices,
        outboundSeatIds,
        returnSeatIds,
      });

      const priceChanged =
        (expectedTotalCents !== null && expectedTotalCents !== pricing.totalCents) ||
        (expectedOutboundFareVersion !== null && expectedOutboundFareVersion !== pricing.fareVersions.outbound) ||
        (expectedReturnFareVersion !== null && expectedReturnFareVersion !== pricing.fareVersions.inbound);

      if (priceChanged) {
        res.status(409).json({
          code: 'FARE_CHANGED',
          error: 'Fare or taxes changed since you selected this flight. Please review the updated total before paying.',
          updatedPricing: {
            subtotalCents: pricing.subtotalCents,
            taxesFeesCents: pricing.taxesFeesCents,
            optionalServicesCents: pricing.optionalServicesCents,
            totalCents: pricing.totalCents,
            fareVersions: pricing.fareVersions,
          },
        });
        return;
      }

      res.json({
        ok: true,
        pricing: {
          subtotalCents: pricing.subtotalCents,
          taxesFeesCents: pricing.taxesFeesCents,
          optionalServicesCents: pricing.optionalServicesCents,
          totalCents: pricing.totalCents,
          fareVersions: pricing.fareVersions,
        },
      });
    } catch (err) {
      if (err instanceof BookingConflictError) {
        res.status(409).json({ code: err.code, error: err.message, details: err.details });
        return;
      }
      logOperationalEvent('ERROR', 'RECHECK_FAILED', { message: err instanceof Error ? err.message : 'unknown' });
      res.status(500).json({ error: 'Unable to recheck flight availability at this moment.' });
    }
  });

  // FR-11..FR-17: Idempotent, transactional checkout
  router.post('/checkout', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const idempotencyKey = String(req.body?.idempotencyKey || '').trim();
    if (!idempotencyKey || idempotencyKey.length < 8) {
      res.status(400).json({ error: 'A valid idempotencyKey is required for checkout.' });
      return;
    }

    // 1. Check idempotency key BEFORE modifying anything
    const existingBooking = db
      .prepare('SELECT id FROM bookings WHERE idempotency_key = ? AND user_id = ?')
      .get(idempotencyKey, user.id) as { id: number } | undefined;

    if (existingBooking) {
      const hydrated = hydrateBooking(db, existingBooking.id);
      const latestPayment = (hydrated?.payments as Array<{ status: string; failure_reason?: string }>)?.[0];
      if (hydrated && hydrated.status === 'confirmed') {
        res.json({ idempotentReplay: true, booking: hydrated });
        return;
      }
      res.status(402).json({
        idempotentReplay: true,
        error: latestPayment?.failure_reason || 'Previous payment attempt did not succeed.',
        paymentStatus: latestPayment?.status || 'declined',
        booking: hydrated,
      });
      return;
    }

    const tripType = req.body?.tripType === 'round_trip' ? 'round_trip' : 'one_way';
    const outboundScheduleId = Number(req.body?.outboundScheduleId);
    const returnScheduleId = req.body?.returnScheduleId ? Number(req.body.returnScheduleId) : null;
    const cabinClass = String(req.body?.cabinClass || 'economy');
    const passengerCount = Number(req.body?.passengerCount || 1);
    const optionalServices = Array.isArray(req.body?.optionalServices) ? req.body.optionalServices.map(String) : [];
    const expectedTotalCents = typeof req.body?.expectedTotalCents === 'number' ? req.body.expectedTotalCents : null;
    const simulatedOutcome = String(req.body?.simulatedOutcome || 'approve');
    const cardBrand = String(req.body?.paymentToken?.cardBrand || 'Visa').slice(0, 24);
    const cardLast4 = String(req.body?.paymentToken?.cardLast4 || '4242').replace(/\D/g, '').slice(-4) || '4242';

    const travelerCheck = validateTravelers(req.body?.travelers, passengerCount);
    if (!travelerCheck.valid) {
      res.status(400).json({ error: 'Please complete all required traveler details.', fieldErrors: travelerCheck.errors });
      return;
    }

    try {
      const outcome = runInTransaction(db, () => {
        // Re-check idempotency inside write lock
        const dupInside = db
          .prepare('SELECT id FROM bookings WHERE idempotency_key = ?')
          .get(idempotencyKey) as { id: number } | undefined;
        if (dupInside) {
          throw new BookingConflictError('DUPLICATE_IDEMPOTENCY', 'Duplicate submission detected.');
        }

        const pricing = computeBookingPricing(db, {
          tripType,
          outboundScheduleId,
          returnScheduleId,
          cabinClass,
          passengerCount,
          optionalServices,
          outboundSeatIds: travelerCheck.sanitized.map((t) => t.outboundSeatId ?? null),
          returnSeatIds: travelerCheck.sanitized.map((t) => t.returnSeatId ?? null),
        });

        if (expectedTotalCents !== null && expectedTotalCents !== pricing.totalCents) {
          throw new BookingConflictError(
            'FARE_CHANGED',
            'The fare changed before payment was finalized. Review the updated price and retry.',
            {
              updatedPricing: {
                subtotalCents: pricing.subtotalCents,
                taxesFeesCents: pricing.taxesFeesCents,
                optionalServicesCents: pricing.optionalServicesCents,
                totalCents: pricing.totalCents,
                fareVersions: pricing.fareVersions,
              },
            },
          );
        }

        if (simulatedOutcome === 'db_error') {
          throw new Error('SIMULATED_DATABASE_FAILURE');
        }

        const now = new Date().toISOString();
        let bookingRef = generateBookingRef();
        while (db.prepare('SELECT id FROM bookings WHERE booking_ref = ?').get(bookingRef)) {
          bookingRef = generateBookingRef();
        }

        const fareSnapshot = {
          cabinClass,
          outboundFlight: pricing.outbound.schedule.flight_number,
          outboundRefundable: pricing.outbound.fare.is_refundable === 1,
          outboundChangeFeeCents: pricing.outbound.fare.change_fee_cents,
          outboundFareRules: pricing.outbound.fare.fare_rules,
          outboundBaggage: pricing.outbound.fare.baggage_allowance,
          ...(pricing.inbound
            ? {
                returnFlight: pricing.inbound.schedule.flight_number,
                returnRefundable: pricing.inbound.fare.is_refundable === 1,
                returnChangeFeeCents: pricing.inbound.fare.change_fee_cents,
              }
            : {}),
        };

        const bookingResult = db
          .prepare(
            `INSERT INTO bookings (booking_ref, user_id, trip_type, outbound_schedule_id, return_schedule_id, cabin_class, passenger_count, subtotal_cents, taxes_fees_cents, optional_services_cents, total_cents, currency, status, optional_services_json, fare_snapshot_json, idempotency_key, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'USD', 'pending_payment', ?, ?, ?, ?, ?)`,
          )
          .run(
            bookingRef,
            user.id,
            tripType,
            outboundScheduleId,
            returnScheduleId,
            cabinClass,
            passengerCount,
            pricing.subtotalCents,
            pricing.taxesFeesCents,
            pricing.optionalServicesCents,
            pricing.totalCents,
            JSON.stringify(pricing.validServices),
            JSON.stringify(fareSnapshot),
            idempotencyKey,
            now,
            now,
          );

        const bookingId = Number(bookingResult.lastInsertRowid);

        const insertPax = db.prepare(
          `INSERT INTO passengers (booking_id, first_name, last_name, date_of_birth, document_type, document_number, email, phone, outbound_seat_id, return_seat_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        );
        for (const t of travelerCheck.sanitized) {
          insertPax.run(
            bookingId,
            t.firstName,
            t.lastName,
            t.dateOfBirth,
            t.documentType,
            t.documentNumber,
            t.email,
            t.phone,
            t.outboundSeatId ?? null,
            t.returnSeatId ?? null,
          );
        }

        // Process payment outcome (Simulated Test-Mode Provider)
        const provider = process.env.PAYMENT_MODE === 'stripe_test' && process.env.STRIPE_SECRET_KEY ? 'stripe_test' : 'simulator';
        const providerRef = `${provider === 'stripe_test' ? 'pi_test_' : 'sim_pay_'}${bookingRef}_${Date.now()}`;

        let paymentStatus: 'succeeded' | 'declined' | 'cancelled' | 'timed_out' = 'succeeded';
        let failureReason: string | null = null;

        if (simulatedOutcome === 'decline') {
          paymentStatus = 'declined';
          failureReason = 'Card declined by test-mode issuer simulator (insufficient funds).';
        } else if (simulatedOutcome === 'cancel') {
          paymentStatus = 'cancelled';
          failureReason = 'Payment authorization was cancelled by the user.';
        } else if (simulatedOutcome === 'timeout') {
          paymentStatus = 'timed_out';
          failureReason = 'Payment gateway timed out before confirmation. No charge was completed.';
        }

        db.prepare(
          `INSERT INTO payments (booking_id, idempotency_key, provider, provider_ref, card_brand, card_last4, amount_cents, currency, status, failure_reason, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'USD', ?, ?, ?, ?)`,
        ).run(
          bookingId,
          idempotencyKey,
          provider,
          providerRef,
          cardBrand,
          cardLast4,
          pricing.totalCents,
          paymentStatus,
          failureReason,
          now,
          now,
        );

        if (paymentStatus !== 'succeeded') {
          db.prepare(`UPDATE bookings SET status = 'payment_failed', updated_at = ? WHERE id = ?`).run(now, bookingId);
          recordAuditEvent(
            db,
            { id: user.id, email: user.email, role: user.role },
            `PAYMENT_${paymentStatus.toUpperCase()}`,
            'booking',
            bookingRef,
            { bookingId, amountCents: pricing.totalCents, reason: failureReason },
          );
          return { succeeded: false, bookingId, paymentStatus, failureReason };
        }

        // Payment succeeded -> atomically decrement inventory & reserve seats
        const decOut = db
          .prepare('UPDATE fares SET available_seats = available_seats - ? WHERE id = ? AND available_seats >= ?')
          .run(passengerCount, pricing.outbound.fare.id, passengerCount);
        if (decOut.changes !== 1) {
          throw new BookingConflictError('INSUFFICIENT_SEATS', 'Outbound seats sold out during checkout.');
        }

        if (pricing.inbound) {
          const decIn = db
            .prepare('UPDATE fares SET available_seats = available_seats - ? WHERE id = ? AND available_seats >= ?')
            .run(passengerCount, pricing.inbound.fare.id, passengerCount);
          if (decIn.changes !== 1) {
            throw new BookingConflictError('INSUFFICIENT_SEATS', 'Return seats sold out during checkout.');
          }
        }

        const reserveSeatStmt = db.prepare(
          `UPDATE seat_inventory SET status = 'reserved', booking_id = ? WHERE id = ? AND status = 'available'`,
        );
        for (const t of travelerCheck.sanitized) {
          if (t.outboundSeatId) {
            const resSeat = reserveSeatStmt.run(bookingId, t.outboundSeatId);
            if (resSeat.changes !== 1) {
              throw new BookingConflictError('SEAT_UNAVAILABLE', 'Selected outbound seat was taken by another booking.');
            }
          }
          if (t.returnSeatId) {
            const resRet = reserveSeatStmt.run(bookingId, t.returnSeatId);
            if (resRet.changes !== 1) {
              throw new BookingConflictError('SEAT_UNAVAILABLE', 'Selected return seat was taken by another booking.');
            }
          }
        }

        db.prepare(`UPDATE bookings SET status = 'confirmed', updated_at = ? WHERE id = ?`).run(now, bookingId);

        db.prepare(
          `INSERT INTO notifications (booking_id, user_id, channel, subject, message, status, created_at)
           VALUES (?, ?, 'email_simulated', ?, ?, 'simulated_sent', ?)`,
        ).run(
          bookingId,
          user.id,
          `Booking Confirmed: ${bookingRef} (${pricing.outbound.schedule.origin_code} to ${pricing.outbound.schedule.destination_code})`,
          `Simulated Email Confirmation: Flight ${pricing.outbound.schedule.flight_number} confirmed for ${passengerCount} traveler(s). Total paid: $${(pricing.totalCents / 100).toFixed(2)} USD (Test Mode).`,
          now,
        );

        recordAuditEvent(
          db,
          { id: user.id, email: user.email, role: user.role },
          'BOOKING_CONFIRMED',
          'booking',
          bookingRef,
          { bookingId, totalCents: pricing.totalCents, passengerCount, provider },
        );

        return { succeeded: true, bookingId, paymentStatus: 'succeeded' as const, failureReason: null };
      });

      const booking = hydrateBooking(db, outcome.bookingId);
      if (!outcome.succeeded) {
        const statusCode = outcome.paymentStatus === 'timed_out' ? 504 : 402;
        res.status(statusCode).json({
          error: outcome.failureReason,
          paymentStatus: outcome.paymentStatus,
          booking,
        });
        return;
      }

      res.status(201).json({ booking });
    } catch (err) {
      if (err instanceof BookingConflictError) {
        res.status(409).json({ code: err.code, error: err.message, details: err.details });
        return;
      }
      logOperationalEvent('ERROR', 'CHECKOUT_ERROR', { message: err instanceof Error ? err.message : 'unknown' });
      res.status(500).json({
        error: 'A system error prevented completing your booking. No seats were reserved and no charge was confirmed. Please try again.',
        code: 'CHECKOUT_ERROR',
      });
    }
  });

  // FR-14 / FR-16: Retry payment on an existing payment_failed booking
  router.post('/:id/retry-payment', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const bookingId = Number(req.params.id);
    const retryKey = String(req.body?.idempotencyKey || '').trim();
    const simulatedOutcome = String(req.body?.simulatedOutcome || 'approve');

    if (!Number.isInteger(bookingId) || !retryKey) {
      res.status(400).json({ error: 'Valid booking ID and idempotencyKey are required.' });
      return;
    }

    try {
      const result = runInTransaction(db, () => {
        const existing = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId) as Record<string, any> | undefined;
        if (!existing) {
          throw new BookingConflictError('NOT_FOUND', 'Booking not found.');
        }
        if (existing.user_id !== user.id) {
          throw new BookingConflictError('FORBIDDEN', 'You cannot retry payment for another passenger booking.');
        }
        if (existing.status === 'confirmed') {
          return { alreadyConfirmed: true, paymentStatus: 'succeeded', failureReason: null };
        }
        if (existing.status !== 'payment_failed') {
          throw new BookingConflictError('INVALID_STATE', `Booking in status "${existing.status}" cannot retry payment.`);
        }

        const dupPay = db.prepare('SELECT id FROM payments WHERE idempotency_key = ?').get(retryKey);
        if (dupPay) {
          throw new BookingConflictError('DUPLICATE_IDEMPOTENCY', 'Retry request already processed.');
        }

        const paxRows = db.prepare('SELECT * FROM passengers WHERE booking_id = ?').all(bookingId) as Array<Record<string, any>>;
        const pricing = computeBookingPricing(db, {
          tripType: existing.trip_type,
          outboundScheduleId: existing.outbound_schedule_id,
          returnScheduleId: existing.return_schedule_id,
          cabinClass: existing.cabin_class,
          passengerCount: existing.passenger_count,
          optionalServices: JSON.parse(String(existing.optional_services_json || '[]')),
          outboundSeatIds: paxRows.map((p) => p.outbound_seat_id ?? null),
          returnSeatIds: paxRows.map((p) => p.return_seat_id ?? null),
        });

        const now = new Date().toISOString();
        let paymentStatus: 'succeeded' | 'declined' | 'cancelled' | 'timed_out' = 'succeeded';
        let failureReason: string | null = null;
        if (simulatedOutcome === 'decline') {
          paymentStatus = 'declined';
          failureReason = 'Card declined on retry (insufficient funds).';
        } else if (simulatedOutcome === 'cancel') {
          paymentStatus = 'cancelled';
          failureReason = 'Payment cancelled during retry.';
        } else if (simulatedOutcome === 'timeout') {
          paymentStatus = 'timed_out';
          failureReason = 'Payment timed out during retry.';
        }

        db.prepare(
          `INSERT INTO payments (booking_id, idempotency_key, provider, provider_ref, card_brand, card_last4, amount_cents, currency, status, failure_reason, created_at, updated_at)
           VALUES (?, ?, 'simulator', ?, 'Visa', '4242', ?, 'USD', ?, ?, ?, ?)`,
        ).run(bookingId, retryKey, `sim_retry_${existing.booking_ref}_${Date.now()}`, pricing.totalCents, paymentStatus, failureReason, now, now);

        if (paymentStatus !== 'succeeded') {
          return { alreadyConfirmed: false, paymentStatus, failureReason };
        }

        const decOut = db
          .prepare('UPDATE fares SET available_seats = available_seats - ? WHERE id = ? AND available_seats >= ?')
          .run(existing.passenger_count, pricing.outbound.fare.id, existing.passenger_count);
        if (decOut.changes !== 1) throw new BookingConflictError('INSUFFICIENT_SEATS', 'Seats sold out before retry completed.');

        if (pricing.inbound) {
          const decIn = db
            .prepare('UPDATE fares SET available_seats = available_seats - ? WHERE id = ? AND available_seats >= ?')
            .run(existing.passenger_count, pricing.inbound.fare.id, existing.passenger_count);
          if (decIn.changes !== 1) throw new BookingConflictError('INSUFFICIENT_SEATS', 'Return seats sold out before retry completed.');
        }

        const reserveSeat = db.prepare(`UPDATE seat_inventory SET status = 'reserved', booking_id = ? WHERE id = ? AND status = 'available'`);
        for (const p of paxRows) {
          if (p.outbound_seat_id && reserveSeat.run(bookingId, p.outbound_seat_id).changes !== 1) {
            throw new BookingConflictError('SEAT_UNAVAILABLE', 'Selected outbound seat was claimed before retry.');
          }
          if (p.return_seat_id && reserveSeat.run(bookingId, p.return_seat_id).changes !== 1) {
            throw new BookingConflictError('SEAT_UNAVAILABLE', 'Selected return seat was claimed before retry.');
          }
        }

        db.prepare(`UPDATE bookings SET status = 'confirmed', total_cents = ?, updated_at = ? WHERE id = ?`).run(
          pricing.totalCents,
          now,
          bookingId,
        );
        recordAuditEvent(db, { id: user.id, email: user.email, role: user.role }, 'BOOKING_RETRY_CONFIRMED', 'booking', existing.booking_ref, { bookingId });
        return { alreadyConfirmed: false, paymentStatus: 'succeeded', failureReason: null };
      });

      const booking = hydrateBooking(db, bookingId);
      if (result.paymentStatus !== 'succeeded') {
        res.status(result.paymentStatus === 'timed_out' ? 504 : 402).json({
          error: result.failureReason,
          paymentStatus: result.paymentStatus,
          booking,
        });
        return;
      }
      res.json({ booking });
    } catch (err) {
      if (err instanceof BookingConflictError) {
        const status = err.code === 'FORBIDDEN' ? 403 : err.code === 'NOT_FOUND' ? 404 : 409;
        res.status(status).json({ code: err.code, error: err.message, details: err.details });
        return;
      }
      res.status(500).json({ error: 'Unable to retry payment.' });
    }
  });

  // FR-18: List authenticated user's bookings
  router.get('/', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const rows = db
      .prepare('SELECT id FROM bookings WHERE user_id = ? ORDER BY created_at DESC')
      .all(user.id) as Array<{ id: number }>;

    const bookings = rows.map((r) => hydrateBooking(db, r.id)).filter(Boolean);
    res.json({ bookings });
  });

  // FR-21: View single booking with strict ownership check
  router.get('/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const bookingId = Number(req.params.id);
    if (!Number.isInteger(bookingId)) {
      res.status(400).json({ error: 'Invalid booking ID.' });
      return;
    }

    const hydrated = hydrateBooking(db, bookingId);
    if (!hydrated) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    if (hydrated.user_id !== user.id && user.role !== 'support' && user.role !== 'admin') {
      res.status(403).json({ error: 'You are not authorized to view another passenger’s booking.' });
      return;
    }

    res.json({ booking: hydrated });
  });

  // FR-19 & FR-20: Submit cancellation or change request with policy enforcement
  router.post('/:id/requests', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const bookingId = Number(req.params.id);
    const requestType = req.body?.requestType === 'change' ? 'change' : req.body?.requestType === 'cancellation' ? 'cancellation' : '';
    const reason = String(req.body?.reason || '').trim();
    const preferredDate = String(req.body?.preferredDate || '').trim();

    if (!Number.isInteger(bookingId) || !requestType || reason.length < 5) {
      res.status(400).json({ error: 'Request type and a reason of at least 5 characters are required.' });
      return;
    }

    try {
      const result = runInTransaction(db, () => {
        const booking = hydrateBooking(db, bookingId) as Record<string, any> | null;
        if (!booking) throw new BookingConflictError('NOT_FOUND', 'Booking not found.');
        if (booking.user_id !== user.id) {
          throw new BookingConflictError('FORBIDDEN', 'You cannot modify another passenger’s booking.');
        }

        if (['cancelled', 'refunded', 'payment_failed'].includes(booking.status)) {
          throw new BookingConflictError(
            'INELIGIBLE_BOOKING',
            `Bookings in status "${booking.status}" are not eligible for change or cancellation requests.`,
          );
        }

        // Check departure cutoff (within 2 hours of departure -> ineligible)
        const depTimeMs = new Date(String(booking.out_dep)).getTime();
        if (depTimeMs - Date.now() < 2 * 60 * 60_000) {
          throw new BookingConflictError(
            'PAST_CUTOFF',
            'Requests cannot be submitted within 2 hours of scheduled departure or after flight departure.',
          );
        }

        const fareSnap = booking.fare_snapshot || {};
        const isRefundable = Boolean(fareSnap.outboundRefundable);
        const changeFeeCents = Number(fareSnap.outboundChangeFeeCents || 0) * Number(booking.passenger_count || 1);
        const now = new Date().toISOString();

        if (requestType === 'cancellation') {
          if (!isRefundable && booking.cabin_class === 'economy') {
            // Non-refundable economy: ineligible for cash refund; allow cancellation without refund or mark ineligible per policy
            const reqId = Number(
              db
                .prepare(
                  `INSERT INTO booking_requests (booking_id, user_id, request_type, reason, requested_details_json, fee_cents, refund_amount_cents, status, refund_status, created_at, updated_at)
                   VALUES (?, ?, 'cancellation', ?, '{}', ?, 0, 'completed', 'not_applicable', ?, ?)`,
                )
                .run(bookingId, user.id, reason, booking.total_cents, now, now).lastInsertRowid,
            );

            // Release seats & increment fare inventory
            releaseBookingInventory(db, bookingId);
            db.prepare(`UPDATE bookings SET status = 'cancelled', updated_at = ? WHERE id = ?`).run(now, bookingId);
            db.prepare(
              `INSERT INTO notifications (booking_id, user_id, channel, subject, message, status, created_at)
               VALUES (?, ?, 'email_simulated', ?, ?, 'simulated_sent', ?)`,
            ).run(
              bookingId,
              user.id,
              `Booking Cancelled: ${booking.booking_ref}`,
              `Simulated Email: Booking ${booking.booking_ref} has been cancelled under Non-Refundable Economy fare rules ($0.00 refund).`,
              now,
            );
            recordAuditEvent(db, { id: user.id, email: user.email, role: user.role }, 'BOOKING_CANCELLED_NONREFUNDABLE', 'booking', booking.booking_ref, { reqId });
            return { reqId, status: 'completed', bookingStatus: 'cancelled', refundStatus: 'not_applicable', refundAmountCents: 0 };
          }

          // Refundable fare -> queue or simulated refund
          const cancelFee = booking.cabin_class === 'premium_economy' ? 6000 * Number(booking.passenger_count || 1) : 0;
          const refundAmount = Math.max(0, Number(booking.total_cents) - cancelFee);
          const reqId = Number(
            db
              .prepare(
                `INSERT INTO booking_requests (booking_id, user_id, request_type, reason, requested_details_json, fee_cents, refund_amount_cents, status, refund_status, created_at, updated_at)
                 VALUES (?, ?, 'cancellation', ?, '{}', ?, ?, 'pending', 'pending', ?, ?)`,
              )
              .run(bookingId, user.id, reason, cancelFee, refundAmount, now, now).lastInsertRowid,
          );
          db.prepare(`UPDATE bookings SET status = 'cancellation_requested', updated_at = ? WHERE id = ?`).run(now, bookingId);
          recordAuditEvent(db, { id: user.id, email: user.email, role: user.role }, 'CANCELLATION_REQUESTED', 'booking', booking.booking_ref, { reqId, refundAmount });
          return { reqId, status: 'pending', bookingStatus: 'cancellation_requested', refundStatus: 'pending', refundAmountCents: refundAmount };
        } else {
          // Change request -> goes to Support Staff queue
          const reqId = Number(
            db
              .prepare(
                `INSERT INTO booking_requests (booking_id, user_id, request_type, reason, requested_details_json, fee_cents, refund_amount_cents, status, refund_status, created_at, updated_at)
                 VALUES (?, ?, 'change', ?, ?, ?, 0, 'pending', 'not_applicable', ?, ?)`,
              )
              .run(bookingId, user.id, reason, JSON.stringify({ preferredDate }), changeFeeCents, now, now).lastInsertRowid,
          );
          db.prepare(`UPDATE bookings SET status = 'change_requested', updated_at = ? WHERE id = ?`).run(now, bookingId);
          recordAuditEvent(db, { id: user.id, email: user.email, role: user.role }, 'CHANGE_REQUESTED', 'booking', booking.booking_ref, { reqId, changeFeeCents, preferredDate });
          return { reqId, status: 'pending', bookingStatus: 'change_requested', refundStatus: 'not_applicable', refundAmountCents: 0 };
        }
      });

      const updatedBooking = hydrateBooking(db, bookingId);
      res.status(201).json({ result, booking: updatedBooking });
    } catch (err) {
      if (err instanceof BookingConflictError) {
        const status = err.code === 'FORBIDDEN' ? 403 : err.code === 'NOT_FOUND' ? 404 : 400;
        res.status(status).json({ code: err.code, error: err.message });
        return;
      }
      res.status(500).json({ error: 'Unable to submit booking request.' });
    }
  });

  return router;
}

export function releaseBookingInventory(db: DatabaseSync, bookingId: number): void {
  const booking = db.prepare('SELECT outbound_schedule_id, return_schedule_id, cabin_class, passenger_count FROM bookings WHERE id = ?').get(bookingId) as
    | { outbound_schedule_id: number; return_schedule_id: number | null; cabin_class: string; passenger_count: number }
    | undefined;
  if (!booking) return;

  db.prepare(`UPDATE seat_inventory SET status = 'available', booking_id = NULL WHERE booking_id = ?`).run(bookingId);
  db.prepare(
    `UPDATE fares SET available_seats = MIN(total_seats, available_seats + ?) WHERE schedule_id = ? AND cabin_class = ?`,
  ).run(booking.passenger_count, booking.outbound_schedule_id, booking.cabin_class);

  if (booking.return_schedule_id) {
    db.prepare(
      `UPDATE fares SET available_seats = MIN(total_seats, available_seats + ?) WHERE schedule_id = ? AND cabin_class = ?`,
    ).run(booking.passenger_count, booking.return_schedule_id, booking.cabin_class);
  }
}

export { hydrateBooking };
