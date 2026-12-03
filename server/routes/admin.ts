import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { runInTransaction } from '../db/database.ts';
import { recordAuditEvent } from '../utils/audit.ts';
import { isValidIata, isValidIsoDate } from '../utils/validation.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';

export function createAdminRouter(
  db: DatabaseSync,
  requireAuth: (req: AuthenticatedRequest, res: any, next: any) => void,
  requireRole: (...roles: Array<'passenger' | 'support' | 'admin'>) => (req: AuthenticatedRequest, res: any, next: any) => void,
) {
  const router = Router();
  router.use(requireAuth, requireRole('admin'));

  router.get('/overview', (_req, res) => {
    const stats = {
      airports: (db.prepare('SELECT COUNT(*) as c FROM airports WHERE is_active = 1').get() as { c: number }).c,
      flights: (db.prepare('SELECT COUNT(*) as c FROM flights WHERE is_active = 1').get() as { c: number }).c,
      schedules: (db.prepare("SELECT COUNT(*) as c FROM flight_schedules WHERE status != 'cancelled'").get() as { c: number }).c,
      confirmedBookings: (db.prepare("SELECT COUNT(*) as c FROM bookings WHERE status = 'confirmed'").get() as { c: number }).c,
      pendingRequests: (db.prepare("SELECT COUNT(*) as c FROM booking_requests WHERE status = 'pending'").get() as { c: number }).c,
      revenueCents:
        (db.prepare("SELECT COALESCE(SUM(amount_cents), 0) as s FROM payments WHERE status = 'succeeded'").get() as { s: number }).s,
    };
    res.json({ stats });
  });

  // Airports
  router.get('/airports', (_req, res) => {
    res.json({ airports: db.prepare('SELECT * FROM airports ORDER BY code ASC').all() });
  });

  router.post('/airports', (req: AuthenticatedRequest, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase();
    const name = String(req.body?.name || '').trim();
    const city = String(req.body?.city || '').trim();
    const country = String(req.body?.country || '').trim();
    const timezone = String(req.body?.timezone || 'UTC').trim();

    if (!isValidIata(code) || name.length < 3 || city.length < 2 || country.length < 2) {
      res.status(400).json({ error: 'Provide a valid 3-letter IATA code, airport name, city, and country.' });
      return;
    }

    const exists = db.prepare('SELECT code FROM airports WHERE code = ?').get(code);
    if (exists) {
      res.status(409).json({ error: `Airport ${code} already exists.` });
      return;
    }

    db.prepare('INSERT INTO airports (code, name, city, country, timezone, is_active) VALUES (?, ?, ?, ?, ?, 1)').run(
      code,
      name,
      city,
      country,
      timezone,
    );
    recordAuditEvent(db, { id: req.user!.id, email: req.user!.email, role: req.user!.role }, 'ADMIN_AIRPORT_CREATED', 'airport', code, { name, city });
    res.status(201).json({ airport: db.prepare('SELECT * FROM airports WHERE code = ?').get(code) });
  });

  router.patch('/airports/:code', (req: AuthenticatedRequest, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    const existing = db.prepare('SELECT * FROM airports WHERE code = ?').get(code) as Record<string, any> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Airport not found.' });
      return;
    }
    const name = req.body?.name !== undefined ? String(req.body.name).trim() : existing.name;
    const city = req.body?.city !== undefined ? String(req.body.city).trim() : existing.city;
    const isActive = req.body?.isActive !== undefined ? (req.body.isActive ? 1 : 0) : existing.is_active;

    db.prepare('UPDATE airports SET name = ?, city = ?, is_active = ? WHERE code = ?').run(name, city, isActive, code);
    recordAuditEvent(db, { id: req.user!.id, email: req.user!.email, role: req.user!.role }, 'ADMIN_AIRPORT_UPDATED', 'airport', code, { isActive });
    res.json({ airport: db.prepare('SELECT * FROM airports WHERE code = ?').get(code) });
  });

  // Routes
  router.get('/routes', (_req, res) => {
    const routes = db
      .prepare(
        `SELECT r.*, ao.city as origin_city, ad.city as destination_city
         FROM routes r
         JOIN airports ao ON ao.code = r.origin_code
         JOIN airports ad ON ad.code = r.destination_code
         ORDER BY r.origin_code, r.destination_code`,
      )
      .all();
    res.json({ routes });
  });

  router.post('/routes', (req: AuthenticatedRequest, res) => {
    const originCode = String(req.body?.originCode || '').trim().toUpperCase();
    const destinationCode = String(req.body?.destinationCode || '').trim().toUpperCase();
    const distanceKm = Number(req.body?.distanceKm);
    const baseDurationMin = Number(req.body?.baseDurationMin);

    if (!isValidIata(originCode) || !isValidIata(destinationCode) || originCode === destinationCode) {
      res.status(400).json({ error: 'Origin and destination must be distinct 3-letter IATA codes.' });
      return;
    }
    if (!Number.isInteger(distanceKm) || distanceKm <= 0 || !Number.isInteger(baseDurationMin) || baseDurationMin <= 0) {
      res.status(400).json({ error: 'Distance and base duration must be positive integers.' });
      return;
    }

    const originExists = db.prepare('SELECT code FROM airports WHERE code = ? AND is_active = 1').get(originCode);
    const destExists = db.prepare('SELECT code FROM airports WHERE code = ? AND is_active = 1').get(destinationCode);
    if (!originExists || !destExists) {
      res.status(400).json({ error: 'Both origin and destination must be active airports.' });
      return;
    }

    try {
      const result = db
        .prepare('INSERT INTO routes (origin_code, destination_code, distance_km, base_duration_min, is_active) VALUES (?, ?, ?, ?, 1)')
        .run(originCode, destinationCode, distanceKm, baseDurationMin);
      const id = Number(result.lastInsertRowid);
      recordAuditEvent(db, { id: req.user!.id, email: req.user!.email, role: req.user!.role }, 'ADMIN_ROUTE_CREATED', 'route', id, {
        originCode,
        destinationCode,
      });
      res.status(201).json({ route: db.prepare('SELECT * FROM routes WHERE id = ?').get(id) });
    } catch {
      res.status(409).json({ error: `Route ${originCode} -> ${destinationCode} already exists.` });
    }
  });

  router.patch('/routes/:id', (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM routes WHERE id = ?').get(id) as Record<string, any> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Route not found.' });
      return;
    }
    const isActive = req.body?.isActive !== undefined ? (req.body.isActive ? 1 : 0) : existing.is_active;
    db.prepare('UPDATE routes SET is_active = ? WHERE id = ?').run(isActive, id);
    recordAuditEvent(db, { id: req.user!.id, email: req.user!.email, role: req.user!.role }, 'ADMIN_ROUTE_UPDATED', 'route', id, { isActive });
    res.json({ route: db.prepare('SELECT * FROM routes WHERE id = ?').get(id) });
  });

  // Flights
  router.get('/flights', (_req, res) => {
    const flights = db
      .prepare(
        `SELECT fl.*, r.origin_code, r.destination_code
         FROM flights fl
         JOIN routes r ON r.id = fl.route_id
         ORDER BY fl.flight_number ASC`,
      )
      .all();
    res.json({ flights });
  });

  router.post('/flights', (req: AuthenticatedRequest, res) => {
    const flightNumber = String(req.body?.flightNumber || '').trim().toUpperCase();
    const airlineName = String(req.body?.airlineName || 'Meridian Air').trim();
    const airlineCode = String(req.body?.airlineCode || 'MR').trim().toUpperCase();
    const routeId = Number(req.body?.routeId);
    const aircraftType = String(req.body?.aircraftType || 'Boeing 787-9').trim();
    const stops = Number(req.body?.stops ?? 0);
    const stopoverAirport = req.body?.stopoverAirport ? String(req.body.stopoverAirport).trim().toUpperCase() : null;

    if (!/^[A-Z0-9-]{3,10}$/.test(flightNumber)) {
      res.status(400).json({ error: 'Flight number must be 3–10 alphanumeric characters (e.g. MR-701).' });
      return;
    }
    const route = db.prepare('SELECT id FROM routes WHERE id = ? AND is_active = 1').get(routeId);
    if (!route) {
      res.status(400).json({ error: 'Select an active route.' });
      return;
    }
    if (!Number.isInteger(stops) || stops < 0 || stops > 2) {
      res.status(400).json({ error: 'Stops must be between 0 and 2.' });
      return;
    }

    try {
      const result = db
        .prepare(
          `INSERT INTO flights (flight_number, airline_name, airline_code, route_id, aircraft_type, stops, stopover_airport, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
        )
        .run(flightNumber, airlineName, airlineCode, routeId, aircraftType, stops, stopoverAirport);
      const id = Number(result.lastInsertRowid);
      recordAuditEvent(db, { id: req.user!.id, email: req.user!.email, role: req.user!.role }, 'ADMIN_FLIGHT_CREATED', 'flight', flightNumber, { id });
      res.status(201).json({ flight: db.prepare('SELECT * FROM flights WHERE id = ?').get(id) });
    } catch {
      res.status(409).json({ error: `Flight number ${flightNumber} already exists.` });
    }
  });

  router.patch('/flights/:id', (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM flights WHERE id = ?').get(id) as Record<string, any> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Flight not found.' });
      return;
    }
    const isActive = req.body?.isActive !== undefined ? (req.body.isActive ? 1 : 0) : existing.is_active;

    if (isActive === 0 && !req.body?.confirmDeactivate) {
      const activeBookings = (
        db
          .prepare(
            `SELECT COUNT(*) as c FROM bookings b
             JOIN flight_schedules fs ON fs.id = b.outbound_schedule_id OR fs.id = b.return_schedule_id
             WHERE fs.flight_id = ? AND b.status IN ('confirmed', 'change_requested', 'cancellation_requested')`,
          )
          .get(id) as { c: number }
      ).c;
      if (activeBookings > 0) {
        res.status(409).json({
          code: 'CONFIRMATION_REQUIRED',
          error: `Flight ${existing.flight_number} has ${activeBookings} active booking(s). Confirm deactivation to proceed.`,
          activeBookings,
        });
        return;
      }
    }

    db.prepare('UPDATE flights SET is_active = ? WHERE id = ?').run(isActive, id);
    recordAuditEvent(db, { id: req.user!.id, email: req.user!.email, role: req.user!.role }, 'ADMIN_FLIGHT_UPDATED', 'flight', existing.flight_number, { isActive });
    res.json({ flight: db.prepare('SELECT * FROM flights WHERE id = ?').get(id) });
  });

  // Schedules & Fares
  router.get('/schedules', (req, res) => {
    const dateFilter = req.query.travelDate ? String(req.query.travelDate) : '';
    let sql = `
      SELECT fs.*, fl.flight_number, fl.airline_name, r.origin_code, r.destination_code,
             (SELECT COUNT(*) FROM bookings b WHERE (b.outbound_schedule_id = fs.id OR b.return_schedule_id = fs.id) AND b.status IN ('confirmed', 'change_requested', 'cancellation_requested')) as active_bookings
      FROM flight_schedules fs
      JOIN flights fl ON fl.id = fs.flight_id
      JOIN routes r ON r.id = fl.route_id
    `;
    const params: string[] = [];
    if (dateFilter) {
      sql += ' WHERE fs.travel_date = ?';
      params.push(dateFilter);
    }
    sql += ' ORDER BY fs.travel_date ASC, fs.departure_time ASC LIMIT 120';

    const schedules = db.prepare(sql).all(...params) as Array<Record<string, any>>;
    const fareStmt = db.prepare('SELECT * FROM fares WHERE schedule_id = ? ORDER BY id ASC');
    const enriched = schedules.map((s) => ({
      ...s,
      fares: fareStmt.all(s.id),
    }));
    res.json({ schedules: enriched });
  });

  router.post('/schedules', (req: AuthenticatedRequest, res) => {
    const flightId = Number(req.body?.flightId);
    const travelDate = String(req.body?.travelDate || '').trim();
    const departureTime = String(req.body?.departureTime || '').trim();
    const arrivalTime = String(req.body?.arrivalTime || '').trim();
    const economyFareCents = Number(req.body?.economyFareCents ?? 32000);
    const economySeats = Number(req.body?.economySeats ?? 36);

    if (!Number.isInteger(flightId) || !isValidIsoDate(travelDate)) {
      res.status(400).json({ error: 'Valid flightId and travelDate (YYYY-MM-DD) are required.' });
      return;
    }

    const depMs = new Date(departureTime).getTime();
    const arrMs = new Date(arrivalTime).getTime();
    if (Number.isNaN(depMs) || Number.isNaN(arrMs) || arrMs <= depMs) {
      res.status(400).json({ error: 'Arrival time must be strictly after departure time.' });
      return;
    }
    if (!Number.isInteger(economyFareCents) || economyFareCents < 0 || !Number.isInteger(economySeats) || economySeats < 1) {
      res.status(400).json({ error: 'Fares must be non-negative and seat inventory must be at least 1.' });
      return;
    }

    const flight = db.prepare('SELECT id, flight_number FROM flights WHERE id = ? AND is_active = 1').get(flightId) as
      | { id: number; flight_number: string }
      | undefined;
    if (!flight) {
      res.status(400).json({ error: 'Flight must exist and be active.' });
      return;
    }

    const scheduleId = runInTransaction(db, () => {
      const schedRes = db
        .prepare(`INSERT INTO flight_schedules (flight_id, travel_date, departure_time, arrival_time, status, version) VALUES (?, ?, ?, ?, 'scheduled', 1)`)
        .run(flightId, travelDate, new Date(depMs).toISOString(), new Date(arrMs).toISOString());
      const sId = Number(schedRes.lastInsertRowid);

      const insertFare = db.prepare(
        `INSERT INTO fares (schedule_id, cabin_class, base_fare_cents, taxes_cents, fees_cents, total_seats, available_seats, baggage_allowance, fare_rules, is_refundable, change_fee_cents, fare_version)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      );
      insertFare.run(
        sId,
        'economy',
        economyFareCents,
        Math.round(economyFareCents * 0.12),
        2800,
        economySeats,
        economySeats,
        '1 carry-on (7 kg), checked bag optional',
        'Non-refundable. Changes permitted up to 4 hours before departure for $75 fee.',
        0,
        7500,
      );
      const bizBase = Math.round(economyFareCents * 2.8);
      insertFare.run(
        sId,
        'business',
        bizBase,
        Math.round(bizBase * 0.14),
        4500,
        12,
        12,
        '2 carry-ons + 2 checked bags + Lounge',
        'Fully refundable anytime before departure.',
        1,
        0,
      );

      // Generate economy & business seats
      const insertSeat = db.prepare(
        `INSERT INTO seat_inventory (schedule_id, cabin_class, seat_number, seat_type, extra_fee_cents, status, booking_id)
         VALUES (?, ?, ?, ?, ?, 'available', NULL)`,
      );
      for (let r = 1; r <= 3; r++) {
        ['A', 'D', 'G', 'K'].forEach((l, idx) => {
          insertSeat.run(sId, 'business', `${r}${l}`, idx === 0 || idx === 3 ? 'window' : 'aisle', r === 1 ? 4500 : 0);
        });
      }
      const rowsNeeded = Math.ceil(economySeats / 6);
      let created = 0;
      for (let r = 15; r < 15 + rowsNeeded && created < economySeats; r++) {
        ['A', 'B', 'C', 'D', 'E', 'F'].forEach((l, idx) => {
          if (created < economySeats) {
            const type = idx === 0 || idx === 5 ? 'window' : idx === 1 || idx === 4 ? 'middle' : 'aisle';
            insertSeat.run(sId, 'economy', `${r}${l}`, type, r === 15 ? 2500 : 0);
            created++;
          }
        });
      }

      recordAuditEvent(db, { id: req.user!.id, email: req.user!.email, role: req.user!.role }, 'ADMIN_SCHEDULE_CREATED', 'flight_schedule', sId, {
        flightNumber: flight.flight_number,
        travelDate,
      });

      return sId;
    });

    res.status(201).json({ schedule: db.prepare('SELECT * FROM flight_schedules WHERE id = ?').get(scheduleId) });
  });

  router.patch('/schedules/:id', (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM flight_schedules WHERE id = ?').get(id) as Record<string, any> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Schedule not found.' });
      return;
    }

    const departureTime = req.body?.departureTime ? String(req.body.departureTime) : existing.departure_time;
    const arrivalTime = req.body?.arrivalTime ? String(req.body.arrivalTime) : existing.arrival_time;
    const status = req.body?.status ? String(req.body.status) : existing.status;

    if (!['scheduled', 'delayed', 'cancelled'].includes(status)) {
      res.status(400).json({ error: 'Status must be scheduled, delayed, or cancelled.' });
      return;
    }
    if (new Date(arrivalTime).getTime() <= new Date(departureTime).getTime()) {
      res.status(400).json({ error: 'Arrival time must be after departure time.' });
      return;
    }

    if (status === 'cancelled' && existing.status !== 'cancelled' && !req.body?.confirmDeactivate) {
      const activeBookings = (
        db
          .prepare(
            `SELECT COUNT(*) as c FROM bookings
             WHERE (outbound_schedule_id = ? OR return_schedule_id = ?)
               AND status IN ('confirmed', 'change_requested', 'cancellation_requested')`,
          )
          .get(id, id) as { c: number }
      ).c;

      if (activeBookings > 0) {
        res.status(409).json({
          code: 'CONFIRMATION_REQUIRED',
          error: `This schedule has ${activeBookings} active booking(s). Please confirm cancellation before proceeding.`,
          activeBookings,
        });
        return;
      }
    }

    db.prepare('UPDATE flight_schedules SET departure_time = ?, arrival_time = ?, status = ?, version = version + 1 WHERE id = ?').run(
      new Date(departureTime).toISOString(),
      new Date(arrivalTime).toISOString(),
      status,
      id,
    );
    recordAuditEvent(db, { id: req.user!.id, email: req.user!.email, role: req.user!.role }, 'ADMIN_SCHEDULE_UPDATED', 'flight_schedule', id, {
      status,
      departureTime,
      arrivalTime,
    });
    res.json({ schedule: db.prepare('SELECT * FROM flight_schedules WHERE id = ?').get(id) });
  });

  // Fares & Inventory (FR-23 enforcement)
  router.patch('/fares/:fareId', (req: AuthenticatedRequest, res) => {
    const fareId = Number(req.params.fareId);
    const fare = db.prepare('SELECT * FROM fares WHERE id = ?').get(fareId) as Record<string, any> | undefined;
    if (!fare) {
      res.status(404).json({ error: 'Fare record not found.' });
      return;
    }

    const baseFareCents = req.body?.baseFareCents !== undefined ? Number(req.body.baseFareCents) : fare.base_fare_cents;
    const taxesCents = req.body?.taxesCents !== undefined ? Number(req.body.taxesCents) : fare.taxes_cents;
    const feesCents = req.body?.feesCents !== undefined ? Number(req.body.feesCents) : fare.fees_cents;
    const totalSeats = req.body?.totalSeats !== undefined ? Number(req.body.totalSeats) : fare.total_seats;

    if (
      !Number.isInteger(baseFareCents) ||
      baseFareCents < 0 ||
      !Number.isInteger(taxesCents) ||
      taxesCents < 0 ||
      !Number.isInteger(feesCents) ||
      feesCents < 0
    ) {
      res.status(400).json({ error: 'Fares, taxes, and fees cannot be negative.' });
      return;
    }

    const deltaSeats = fare.total_seats - fare.available_seats;
    const bookedPax = (
      db
        .prepare(
          `SELECT COALESCE(SUM(passenger_count), 0) as pax
           FROM bookings
           WHERE (outbound_schedule_id = ? OR return_schedule_id = ?)
             AND cabin_class = ?
             AND status IN ('confirmed', 'change_requested', 'cancellation_requested')`,
        )
        .get(fare.schedule_id, fare.schedule_id, fare.cabin_class) as { pax: number }
    ).pax;
    const confirmedSeats = Math.max(deltaSeats, bookedPax);

    if (!Number.isInteger(totalSeats) || totalSeats < confirmedSeats) {
      res.status(400).json({
        error: `Total seat inventory (${totalSeats}) cannot be reduced below already confirmed seats (${confirmedSeats}).`,
      });
      return;
    }

    const newAvailableSeats = totalSeats - confirmedSeats;
    db.prepare(
      `UPDATE fares
       SET base_fare_cents = ?, taxes_cents = ?, fees_cents = ?, total_seats = ?, available_seats = ?, fare_version = fare_version + 1
       WHERE id = ?`,
    ).run(baseFareCents, taxesCents, feesCents, totalSeats, newAvailableSeats, fareId);

    recordAuditEvent(db, { id: req.user!.id, email: req.user!.email, role: req.user!.role }, 'ADMIN_FARE_UPDATED', 'fare', fareId, {
      baseFareCents,
      totalSeats,
      newAvailableSeats,
    });

    res.json({ fare: db.prepare('SELECT * FROM fares WHERE id = ?').get(fareId) });
  });

  // Users & Roles (FR-25)
  router.get('/users', (_req, res) => {
    const users = db
      .prepare('SELECT id, email, full_name as fullName, phone, role, is_active as isActive, created_at as createdAt FROM users ORDER BY id ASC')
      .all();
    res.json({ users });
  });

  router.patch('/users/:id', (req: AuthenticatedRequest, res) => {
    const targetId = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as Record<string, any> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const role = req.body?.role !== undefined ? String(req.body.role) : existing.role;
    const isActive = req.body?.isActive !== undefined ? (req.body.isActive ? 1 : 0) : existing.is_active;

    if (!['passenger', 'support', 'admin'].includes(role)) {
      res.status(400).json({ error: 'Role must be passenger, support, or admin.' });
      return;
    }

    if (targetId === req.user!.id && (role !== 'admin' || isActive === 0)) {
      res.status(400).json({ error: 'Administrators cannot demote or deactivate their own active session account.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare('UPDATE users SET role = ?, is_active = ?, updated_at = ? WHERE id = ?').run(role, isActive, now, targetId);

    recordAuditEvent(db, { id: req.user!.id, email: req.user!.email, role: req.user!.role }, 'ADMIN_USER_ROLE_UPDATED', 'user', targetId, {
      targetEmail: existing.email,
      role,
      isActive,
    });

    res.json({
      user: db
        .prepare('SELECT id, email, full_name as fullName, phone, role, is_active as isActive, created_at as createdAt FROM users WHERE id = ?')
        .get(targetId),
    });
  });

  // Audit Trail (FR-26)
  router.get('/audit-events', (req, res) => {
    const action = req.query.action ? String(req.query.action) : '';
    let sql = 'SELECT * FROM audit_events';
    const params: string[] = [];
    if (action) {
      sql += ' WHERE action LIKE ?';
      params.push(`%${action}%`);
    }
    sql += ' ORDER BY id DESC LIMIT 150';
    res.json({ events: db.prepare(sql).all(...params) });
  });

  return router;
}
