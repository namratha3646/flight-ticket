import type { DatabaseSync } from 'node:sqlite';
import { hashPassword } from '../utils/crypto.ts';

function addDaysIso(baseDateStr: string, days: number): string {
  const d = new Date(`${baseDateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function generateSeatsForSchedule(
  db: DatabaseSync,
  scheduleId: number,
  cabinConfigs: Array<{ cabin: string; rows: number[]; letters: string[]; extraFee: number }>,
  occupiedByCabin: Record<string, string[]> = {},
): void {
  const insertSeat = db.prepare(
    `INSERT INTO seat_inventory (schedule_id, cabin_class, seat_number, seat_type, extra_fee_cents, status, booking_id)
     VALUES (?, ?, ?, ?, ?, ?, NULL)`,
  );

  for (const cfg of cabinConfigs) {
    const occupiedSet = new Set(occupiedByCabin[cfg.cabin] || []);
    for (const row of cfg.rows) {
      for (let idx = 0; idx < cfg.letters.length; idx++) {
        const letter = cfg.letters[idx];
        const seatNumber = `${row}${letter}`;
        let seatType: 'window' | 'middle' | 'aisle' = 'aisle';
        if (idx === 0 || idx === cfg.letters.length - 1) {
          seatType = 'window';
        } else if (cfg.letters.length >= 6 && (idx === 1 || idx === cfg.letters.length - 2)) {
          seatType = 'middle';
        }
        const extraFee = row === cfg.rows[0] ? cfg.extraFee : 0;
        const status = occupiedSet.has(seatNumber) ? 'blocked' : 'available';
        insertSeat.run(scheduleId, cfg.cabin, seatNumber, seatType, extraFee, status);
      }
    }
  }
}

export function seedDatabase(db: DatabaseSync): void {
  const existingUser = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
  if (existingUser.count > 0) {
    ensureDemoRouteCoverage(db);
    return;
  }

  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const demoPassHash = hashPassword(process.env.DEMO_DEFAULT_PASSWORD || 'MeridianDemo!2026');

  // 1. Users (Passenger, Secondary Passenger, Support Staff, Administrator)
  const insertUser = db.prepare(
    `INSERT INTO users (email, password_hash, full_name, phone, role, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
  );
  const passengerId = Number(
    insertUser.run('passenger@meridianair.demo', demoPassHash, 'Elena Vance', '+1-415-555-0142', 'passenger', now, now).lastInsertRowid,
  );
  const passenger2Id = Number(
    insertUser.run('alex.rivera@meridianair.demo', demoPassHash, 'Alex Rivera', '+1-212-555-0198', 'passenger', now, now).lastInsertRowid,
  );
  const supportId = Number(
    insertUser.run('support@meridianair.demo', demoPassHash, 'Marcus Chen', '+1-415-555-0180', 'support', now, now).lastInsertRowid,
  );
  const adminId = Number(
    insertUser.run('admin@meridianair.demo', demoPassHash, 'Clara Lindqvist', '+1-415-555-0101', 'admin', now, now).lastInsertRowid,
  );

  // 2. Airports
  const airports = [
    ['SFO', 'San Francisco International Airport', 'San Francisco', 'United States', 'America/Los_Angeles'],
    ['JFK', 'John F. Kennedy International Airport', 'New York', 'United States', 'America/New_York'],
    ['LHR', 'London Heathrow Airport', 'London', 'United Kingdom', 'Europe/London'],
    ['HND', 'Tokyo Haneda Airport', 'Tokyo', 'Japan', 'Asia/Tokyo'],
    ['ZRH', 'Zurich Airport', 'Zurich', 'Switzerland', 'Europe/Zurich'],
    ['SIN', 'Singapore Changi Airport', 'Singapore', 'Singapore', 'Asia/Singapore'],
    ['CDG', 'Paris Charles de Gaulle Airport', 'Paris', 'France', 'Europe/Paris'],
    ['DXB', 'Dubai International Airport', 'Dubai', 'United Arab Emirates', 'Asia/Dubai'],
  ];
  const insertAirport = db.prepare(
    `INSERT INTO airports (code, name, city, country, timezone, is_active) VALUES (?, ?, ?, ?, ?, 1)`,
  );
  for (const a of airports) {
    insertAirport.run(a[0], a[1], a[2], a[3], a[4]);
  }

  // 3. Routes
  const routeDefs: Array<[string, string, number, number]> = [
    ['SFO', 'JFK', 4150, 325],
    ['JFK', 'SFO', 4150, 365],
    ['SFO', 'HND', 8280, 645],
    ['HND', 'SFO', 8280, 575],
    ['JFK', 'LHR', 5540, 420],
    ['LHR', 'JFK', 5540, 470],
    ['LHR', 'ZRH', 790, 105],
    ['ZRH', 'LHR', 790, 110],
    ['SFO', 'LHR', 8620, 620],
    ['LHR', 'SFO', 8620, 665],
    ['JFK', 'CDG', 5835, 445],
    ['SIN', 'HND', 5310, 410],
  ];
  const routeIds: Record<string, number> = {};
  const insertRoute = db.prepare(
    `INSERT INTO routes (origin_code, destination_code, distance_km, base_duration_min, is_active) VALUES (?, ?, ?, ?, 1)`,
  );
  for (const r of routeDefs) {
    const id = Number(insertRoute.run(r[0], r[1], r[2], r[3]).lastInsertRowid);
    routeIds[`${r[0]}-${r[1]}`] = id;
  }

  // 4. Flights
  const flightDefs: Array<{
    number: string;
    airline: string;
    code: string;
    routeKey: string;
    aircraft: string;
    stops: number;
    stopover: string | null;
    depHour: string;
    durMin: number;
    baseEconCents: number;
  }> = [
    { number: 'MR-101', airline: 'Meridian Air', code: 'MR', routeKey: 'SFO-JFK', aircraft: 'Airbus A321neo', stops: 0, stopover: null, depHour: '07:30', durMin: 325, baseEconCents: 28900 },
    { number: 'MR-105', airline: 'Meridian Air', code: 'MR', routeKey: 'SFO-JFK', aircraft: 'Boeing 787-9', stops: 0, stopover: null, depHour: '13:15', durMin: 320, baseEconCents: 33900 },
    { number: 'SB-412', airline: 'SkyBridge Partner', code: 'SB', routeKey: 'SFO-JFK', aircraft: 'Boeing 737 MAX 9', stops: 1, stopover: 'DEN', depHour: '10:05', durMin: 410, baseEconCents: 22900 },
    { number: 'MR-102', airline: 'Meridian Air', code: 'MR', routeKey: 'JFK-SFO', aircraft: 'Airbus A321neo', stops: 0, stopover: null, depHour: '08:45', durMin: 365, baseEconCents: 29500 },
    { number: 'MR-106', airline: 'Meridian Air', code: 'MR', routeKey: 'JFK-SFO', aircraft: 'Boeing 787-9', stops: 0, stopover: null, depHour: '17:20', durMin: 360, baseEconCents: 34500 },
    { number: 'MR-204', airline: 'Meridian Air', code: 'MR', routeKey: 'SFO-HND', aircraft: 'Boeing 787-9', stops: 0, stopover: null, depHour: '11:10', durMin: 645, baseEconCents: 74000 },
    { number: 'PA-880', airline: 'Pacific Alliance', code: 'PA', routeKey: 'SFO-HND', aircraft: 'Airbus A350-900', stops: 1, stopover: 'YVR', depHour: '15:40', durMin: 760, baseEconCents: 63500 },
    { number: 'MR-205', airline: 'Meridian Air', code: 'MR', routeKey: 'HND-SFO', aircraft: 'Boeing 787-9', stops: 0, stopover: null, depHour: '16:25', durMin: 575, baseEconCents: 73000 },
    { number: 'MR-301', airline: 'Meridian Air', code: 'MR', routeKey: 'JFK-LHR', aircraft: 'Airbus A350-1000', stops: 0, stopover: null, depHour: '19:30', durMin: 420, baseEconCents: 51000 },
    { number: 'NW-510', airline: 'Nordic Wings', code: 'NW', routeKey: 'JFK-LHR', aircraft: 'Airbus A330-900', stops: 1, stopover: 'KEF', depHour: '21:15', durMin: 530, baseEconCents: 42000 },
    { number: 'MR-302', airline: 'Meridian Air', code: 'MR', routeKey: 'LHR-JFK', aircraft: 'Airbus A350-1000', stops: 0, stopover: null, depHour: '10:50', durMin: 470, baseEconCents: 52500 },
    { number: 'MR-408', airline: 'Meridian Air', code: 'MR', routeKey: 'LHR-ZRH', aircraft: 'Airbus A220-300', stops: 0, stopover: null, depHour: '09:15', durMin: 105, baseEconCents: 14500 },
    { number: 'MR-409', airline: 'Meridian Air', code: 'MR', routeKey: 'ZRH-LHR', aircraft: 'Airbus A220-300', stops: 0, stopover: null, depHour: '14:40', durMin: 110, baseEconCents: 14900 },
    { number: 'MR-502', airline: 'Meridian Air', code: 'MR', routeKey: 'SFO-LHR', aircraft: 'Boeing 787-9', stops: 0, stopover: null, depHour: '16:10', durMin: 620, baseEconCents: 68000 },
    { number: 'MR-503', airline: 'Meridian Air', code: 'MR', routeKey: 'LHR-SFO', aircraft: 'Boeing 787-9', stops: 0, stopover: null, depHour: '11:35', durMin: 665, baseEconCents: 69000 },
    { number: 'MR-610', airline: 'Meridian Air', code: 'MR', routeKey: 'JFK-CDG', aircraft: 'Airbus A350-900', stops: 0, stopover: null, depHour: '18:05', durMin: 445, baseEconCents: 54000 },
  ];

  const insertFlight = db.prepare(
    `INSERT INTO flights (flight_number, airline_name, airline_code, route_id, aircraft_type, stops, stopover_airport, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
  );
  const insertSchedule = db.prepare(
    `INSERT INTO flight_schedules (flight_id, travel_date, departure_time, arrival_time, status, version)
     VALUES (?, ?, ?, ?, 'scheduled', 1)`,
  );
  const insertFare = db.prepare(
    `INSERT INTO fares (schedule_id, cabin_class, base_fare_cents, taxes_cents, fees_cents, total_seats, available_seats, baggage_allowance, fare_rules, is_refundable, change_fee_cents, fare_version)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
  );

  const cabinConfigs = [
    { cabin: 'first', rows: [1], letters: ['A', 'D', 'F', 'K'], extraFee: 0 },
    { cabin: 'business', rows: [2, 3, 4], letters: ['A', 'D', 'G', 'K'], extraFee: 4500 },
    { cabin: 'premium_economy', rows: [8, 9, 10], letters: ['A', 'C', 'D', 'F', 'G', 'K'], extraFee: 3000 },
    { cabin: 'economy', rows: [15, 16, 17, 18, 19, 20], letters: ['A', 'B', 'C', 'D', 'E', 'F'], extraFee: 2500 },
  ];

  const upcomingOffsets = Array.from({ length: 31 }, (_, offset) => offset);
  const scheduleLookup: Record<string, number> = {};

  for (const f of flightDefs) {
    const flightId = Number(
      insertFlight.run(f.number, f.airline, f.code, routeIds[f.routeKey], f.aircraft, f.stops, f.stopover).lastInsertRowid,
    );

    // Seed upcoming schedules + 1 past schedule (-45 days) for MR-101
    const offsets = f.number === 'MR-101' ? [-45, ...upcomingOffsets] : upcomingOffsets;
    for (const offset of offsets) {
      const dateStr = addDaysIso(today, offset);
      const depDateTime = new Date(`${dateStr}T${f.depHour}:00Z`);
      const arrDateTime = new Date(depDateTime.getTime() + f.durMin * 60_000);
      const scheduleId = Number(
        insertSchedule.run(flightId, dateStr, depDateTime.toISOString(), arrDateTime.toISOString()).lastInsertRowid,
      );

      if (offset === 3 && (f.number === 'MR-101' || f.number === 'MR-102' || f.number === 'MR-204' || f.number === 'MR-301')) {
        scheduleLookup[`${f.number}_d3`] = scheduleId;
      }
      if (offset === -45 && f.number === 'MR-101') {
        scheduleLookup['MR-101_past'] = scheduleId;
      }

      // Fares per cabin
      const econTaxes = Math.round(f.baseEconCents * 0.12);
      const econFees = 2800;
      insertFare.run(
        scheduleId,
        'economy',
        f.baseEconCents,
        econTaxes,
        econFees,
        36,
        (offset === 3 || offset === -45) && f.number === 'MR-101' ? 35 : 36,
        '1 carry-on (7 kg), checked bag optional',
        'Non-refundable. Changes permitted up to 4 hours before departure for a $75 fee plus fare difference.',
        0,
        7500,
      );

      const premBase = Math.round(f.baseEconCents * 1.65);
      insertFare.run(
        scheduleId,
        'premium_economy',
        premBase,
        Math.round(premBase * 0.12),
        3200,
        18,
        18,
        '1 carry-on + 1 checked bag (23 kg)',
        'Refundable up to 24 hours before departure ($60 cancellation fee). Changes allowed for $35 fee.',
        1,
        3500,
      );

      const bizBase = Math.round(f.baseEconCents * 3.1);
      insertFare.run(
        scheduleId,
        'business',
        bizBase,
        Math.round(bizBase * 0.14),
        4500,
        12,
        offset === 3 && f.number === 'MR-301' ? 11 : 12,
        '2 carry-ons + 2 checked bags (32 kg each) + Lounge',
        'Fully refundable anytime before departure. Unlimited complimentary date changes.',
        1,
        0,
      );

      const firstBase = Math.round(f.baseEconCents * 5.2);
      insertFare.run(
        scheduleId,
        'first',
        firstBase,
        Math.round(firstBase * 0.15),
        5500,
        4,
        4,
        '2 carry-ons + 3 checked bags (32 kg each) + Private Suite Lounge',
        'Fully refundable with zero cancellation or change fees.',
        1,
        0,
      );

      generateSeatsForSchedule(db, scheduleId, cabinConfigs, {
        economy: ['16B', '18E'],
        business: ['3D'],
      });
    }
  }

  // 5. Pre-seeded Demo Bookings (1 upcoming, 1 past for Elena; 1 upcoming for Alex)
  const insertBooking = db.prepare(
    `INSERT INTO bookings (booking_ref, user_id, trip_type, outbound_schedule_id, return_schedule_id, cabin_class, passenger_count, subtotal_cents, taxes_fees_cents, optional_services_cents, total_cents, currency, status, optional_services_json, fare_snapshot_json, idempotency_key, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'USD', ?, ?, ?, ?, ?, ?)`,
  );
  const insertPassenger = db.prepare(
    `INSERT INTO passengers (booking_id, first_name, last_name, date_of_birth, document_type, document_number, email, phone, outbound_seat_id, return_seat_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertPayment = db.prepare(
    `INSERT INTO payments (booking_id, idempotency_key, provider, provider_ref, card_brand, card_last4, amount_cents, currency, status, failure_reason, created_at, updated_at)
     VALUES (?, ?, 'simulator', ?, 'Visa', '4242', ?, 'USD', 'succeeded', NULL, ?, ?)`,
  );
  const insertNotif = db.prepare(
    `INSERT INTO notifications (booking_id, user_id, channel, subject, message, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );

  // Upcoming confirmed booking for Elena (MR842K)
  const upcomingSched = scheduleLookup['MR-101_d3'];
  if (upcomingSched) {
    const seatRow = db.prepare(
      `SELECT id FROM seat_inventory WHERE schedule_id = ? AND seat_number = '15A'`,
    ).get(upcomingSched) as { id: number };
    const b1Id = Number(
      insertBooking.run(
        'MR842K',
        passengerId,
        'one_way',
        upcomingSched,
        null,
        'economy',
        1,
        28900,
        6268,
        2500,
        37668,
        'confirmed',
        JSON.stringify(['extra_legroom_15A']),
        JSON.stringify({ cabin: 'economy', refundable: false, changeFeeCents: 7500 }),
        'seed-idem-mr842k',
        now,
        now,
      ).lastInsertRowid,
    );
    db.prepare(`UPDATE seat_inventory SET status = 'reserved', booking_id = ? WHERE id = ?`).run(b1Id, seatRow.id);
    insertPassenger.run(b1Id, 'Elena', 'Vance', '1991-05-14', 'passport', 'US8829410', 'passenger@meridianair.demo', '+1-415-555-0142', seatRow.id, null);
    insertPayment.run(b1Id, 'seed-pay-mr842k', 'sim_ch_842k', 37668, now, now);
    insertNotif.run(
      b1Id,
      passengerId,
      'email_simulated',
      'Booking Confirmed: MR842K (SFO to JFK)',
      'Simulated Email: Your Meridian Air flight MR-101 is confirmed. Booking reference: MR842K.',
      'simulated_sent',
      now,
    );
  }

  // Past completed booking for Elena (MR109P)
  const pastSched = scheduleLookup['MR-101_past'];
  if (pastSched) {
    const pastDate = addDaysIso(today, -45);
    const seatPast = db.prepare(
      `SELECT id FROM seat_inventory WHERE schedule_id = ? AND seat_number = '17C'`,
    ).get(pastSched) as { id: number };
    const b2Id = Number(
      insertBooking.run(
        'MR109P',
        passengerId,
        'one_way',
        pastSched,
        null,
        'economy',
        1,
        28900,
        6268,
        0,
        35168,
        'confirmed',
        '[]',
        JSON.stringify({ cabin: 'economy', refundable: false, changeFeeCents: 7500 }),
        'seed-idem-mr109p',
        `${pastDate}T10:00:00.000Z`,
        `${pastDate}T10:00:00.000Z`,
      ).lastInsertRowid,
    );
    db.prepare(`UPDATE seat_inventory SET status = 'reserved', booking_id = ? WHERE id = ?`).run(b2Id, seatPast.id);
    insertPassenger.run(b2Id, 'Elena', 'Vance', '1991-05-14', 'passport', 'US8829410', 'passenger@meridianair.demo', '+1-415-555-0142', seatPast.id, null);
    insertPayment.run(b2Id, 'seed-pay-mr109p', 'sim_ch_109p', 35168, `${pastDate}T10:00:00.000Z`, `${pastDate}T10:00:00.000Z`);
  }

  // Upcoming booking for Alex Rivera (MR551X) - refundable Business class with pending request for Support Staff demo
  const bizSched = scheduleLookup['MR-301_d3'];
  if (bizSched) {
    const bizSeat = db.prepare(
      `SELECT id FROM seat_inventory WHERE schedule_id = ? AND seat_number = '2A'`,
    ).get(bizSched) as { id: number };
    const b3Id = Number(
      insertBooking.run(
        'MR551X',
        passenger2Id,
        'one_way',
        bizSched,
        null,
        'business',
        1,
        158100,
        26634,
        0,
        184734,
        'change_requested',
        '[]',
        JSON.stringify({ cabin: 'business', refundable: true, changeFeeCents: 0 }),
        'seed-idem-mr551x',
        now,
        now,
      ).lastInsertRowid,
    );
    db.prepare(`UPDATE seat_inventory SET status = 'reserved', booking_id = ? WHERE id = ?`).run(b3Id, bizSeat.id);
    insertPassenger.run(b3Id, 'Alex', 'Rivera', '1988-11-02', 'passport', 'US4401928', 'alex.rivera@meridianair.demo', '+1-212-555-0198', bizSeat.id, null);
    insertPayment.run(b3Id, 'seed-pay-mr551x', 'sim_ch_551x', 184734, now, now);
    db.prepare(
      `INSERT INTO booking_requests (booking_id, user_id, request_type, reason, requested_details_json, fee_cents, refund_amount_cents, status, refund_status, created_at, updated_at)
       VALUES (?, ?, 'change', 'Requesting departure shift to next day morning flight due to meeting adjustment.', ?, 0, 0, 'pending', 'not_applicable', ?, ?)`,
    ).run(b3Id, passenger2Id, JSON.stringify({ preferredDate: addDaysIso(today, 4) }), now, now);
  }

  // Seed Audit Events
  const insertAudit = db.prepare(
    `INSERT INTO audit_events (actor_id, actor_email, actor_role, action, entity_type, entity_id, details_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  insertAudit.run(adminId, 'admin@meridianair.demo', 'admin', 'SYSTEM_SEED_INITIALIZED', 'database', 'meridian.db', JSON.stringify({ airports: airports.length, flights: flightDefs.length, mode: 'demonstration' }), now);
  insertAudit.run(supportId, 'support@meridianair.demo', 'support', 'SUPPORT_QUEUE_OPENED', 'booking_request', '1', JSON.stringify({ bookingRef: 'MR551X' }), now);
  ensureDemoRouteCoverage(db);
}

function ensureDemoRouteCoverage(db: DatabaseSync): void {
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const coordinates: Record<string, [number, number]> = {
    CDG: [49.0097, 2.5479],
    DEL: [28.5562, 77.1],
    DXB: [25.2532, 55.3657],
    HND: [35.5494, 139.7798],
    JFK: [40.6413, -73.7781],
    LHR: [51.47, -0.4543],
    SFO: [37.6213, -122.379],
    SIN: [1.3644, 103.9915],
    ZRH: [47.4581, 8.5555],
  };
  db.prepare(
    `INSERT OR IGNORE INTO airports (code, name, city, country, timezone, is_active)
     VALUES ('DEL', 'Indira Gandhi International Airport', 'Delhi', 'India', 'Asia/Kolkata', 1)`,
  ).run();

  const airports = db.prepare('SELECT code FROM airports WHERE is_active = 1 ORDER BY code').all() as Array<{ code: string }>;
  const routeIds = new Map<string, { id: number; distanceKm: number; durationMinutes: number }>();
  const existingRoutes = db
    .prepare('SELECT id, origin_code, destination_code, distance_km, base_duration_min FROM routes')
    .all() as Array<{ id: number; origin_code: string; destination_code: string; distance_km: number; base_duration_min: number }>;
  for (const route of existingRoutes) {
    routeIds.set(`${route.origin_code}-${route.destination_code}`, {
      id: route.id,
      distanceKm: route.distance_km,
      durationMinutes: route.base_duration_min,
    });
  }

  const insertRoute = db.prepare(
    `INSERT INTO routes (origin_code, destination_code, distance_km, base_duration_min, is_active)
     VALUES (?, ?, ?, ?, 1)`,
  );
  for (const origin of airports) {
    for (const destination of airports) {
      if (origin.code === destination.code) continue;
      const key = `${origin.code}-${destination.code}`;
      if (routeIds.has(key)) continue;

      const [lat1, lon1] = coordinates[origin.code];
      const [lat2, lon2] = coordinates[destination.code];
      const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
      const latDelta = toRadians(lat2 - lat1);
      const lonDelta = toRadians(lon2 - lon1);
      const haversine =
        Math.sin(latDelta / 2) ** 2 +
        Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(lonDelta / 2) ** 2;
      const distanceKm = Math.round(6371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine)));
      const durationMinutes = Math.round((distanceKm / 800) * 60 + 45);
      const routeId = Number(insertRoute.run(origin.code, destination.code, distanceKm, durationMinutes).lastInsertRowid);
      routeIds.set(key, { id: routeId, distanceKm, durationMinutes });
    }
  }

  const insertFlight = db.prepare(
    `INSERT INTO flights (flight_number, airline_name, airline_code, route_id, aircraft_type, stops, stopover_airport, is_active)
     VALUES (?, 'Meridian Air', 'MR', ?, ?, 0, NULL, 1)`,
  );
  const flightNumberExists = db.prepare('SELECT 1 FROM flights WHERE flight_number = ?');
  let nextFlightNumber = 701;
  for (const [routeKey, route] of routeIds) {
    const activeFlight = db.prepare('SELECT id FROM flights WHERE route_id = ? AND is_active = 1 LIMIT 1').get(route.id);
    if (activeFlight) continue;

    let flightNumber = `MR-${nextFlightNumber++}`;
    while (flightNumberExists.get(flightNumber)) {
      flightNumber = `MR-${nextFlightNumber++}`;
    }
    const aircraft = route.distanceKm > 5000 ? 'Boeing 787-9' : 'Airbus A321neo';
    insertFlight.run(flightNumber, route.id, aircraft);
  }

  const flights = db
    .prepare(
      `SELECT fl.id, fl.flight_number, fl.aircraft_type, r.origin_code, r.destination_code,
              r.distance_km, r.base_duration_min
       FROM flights fl
       JOIN routes r ON r.id = fl.route_id
       WHERE fl.is_active = 1 AND r.is_active = 1`,
    )
    .all() as Array<{
    id: number;
    flight_number: string;
    aircraft_type: string;
    origin_code: string;
    destination_code: string;
    distance_km: number;
    base_duration_min: number;
  }>;
  const insertSchedule = db.prepare(
    `INSERT INTO flight_schedules (flight_id, travel_date, departure_time, arrival_time, status, version)
     VALUES (?, ?, ?, ?, 'scheduled', 1)`,
  );
  const findFare = db.prepare(
    `SELECT fa.base_fare_cents
     FROM fares fa
     JOIN flight_schedules fs ON fs.id = fa.schedule_id
     WHERE fs.flight_id = ? AND fa.cabin_class = 'economy'
     ORDER BY fs.travel_date ASC LIMIT 1`,
  );
  const insertFare = db.prepare(
    `INSERT INTO fares (schedule_id, cabin_class, base_fare_cents, taxes_cents, fees_cents, total_seats, available_seats, baggage_allowance, fare_rules, is_refundable, change_fee_cents, fare_version)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
  );
  const insertSeat = db.prepare(
    `INSERT INTO seat_inventory (schedule_id, cabin_class, seat_number, seat_type, extra_fee_cents, status, booking_id)
     VALUES (?, ?, ?, ?, ?, 'available', NULL)`,
  );
  const cabinConfigs = [
    { cabin: 'first', rows: [1], letters: ['A', 'D', 'F', 'K'], extraFee: 0 },
    { cabin: 'business', rows: [2, 3, 4], letters: ['A', 'D', 'G', 'K'], extraFee: 4500 },
    { cabin: 'premium_economy', rows: [8, 9, 10], letters: ['A', 'C', 'D', 'F', 'G', 'K'], extraFee: 3000 },
    { cabin: 'economy', rows: [15, 16, 17, 18, 19, 20], letters: ['A', 'B', 'C', 'D', 'E', 'F'], extraFee: 2500 },
  ];

  for (const flight of flights) {
    const existingDates = new Set(
      (
        db.prepare('SELECT travel_date FROM flight_schedules WHERE flight_id = ?').all(flight.id) as Array<{
          travel_date: string;
        }>
      ).map((schedule) => schedule.travel_date),
    );
    const matchingRouteKey = `${flight.origin_code}-${flight.destination_code}`;
    const routeIndex = Array.from(routeIds.keys()).indexOf(matchingRouteKey);
    const departureHour = 6 + (Math.max(routeIndex, 0) % 16);
    const departureMinute = routeIndex % 2 === 0 ? '15' : '45';
    const baseFareRow = findFare.get(flight.id) as { base_fare_cents: number } | undefined;
    const economyBase = baseFareRow?.base_fare_cents ?? Math.round(9000 + flight.distance_km * 5.2);

    for (let offset = 0; offset <= 30; offset++) {
      const travelDate = addDaysIso(today, offset);
      if (existingDates.has(travelDate)) continue;

      const departure = new Date(`${travelDate}T${String(departureHour).padStart(2, '0')}:${departureMinute}:00.000Z`);
      const arrival = new Date(departure.getTime() + flight.base_duration_min * 60_000);
      const scheduleId = Number(
        insertSchedule.run(flight.id, travelDate, departure.toISOString(), arrival.toISOString()).lastInsertRowid,
      );

      const premiumBase = Math.round(economyBase * 1.65);
      const businessBase = Math.round(economyBase * 3.1);
      const firstBase = Math.round(economyBase * 5.2);
      insertFare.run(scheduleId, 'economy', economyBase, Math.round(economyBase * 0.12), 2800, 36, 36,
        '1 carry-on (7 kg), checked bag optional',
        'Non-refundable. Changes permitted up to 4 hours before departure for a $75 fee plus fare difference.',
        0, 7500);
      insertFare.run(scheduleId, 'premium_economy', premiumBase, Math.round(premiumBase * 0.12), 3200, 18, 18,
        '1 carry-on + 1 checked bag (23 kg)',
        'Refundable up to 24 hours before departure ($60 cancellation fee). Changes allowed for $35 fee.',
        1, 3500);
      insertFare.run(scheduleId, 'business', businessBase, Math.round(businessBase * 0.14), 4500, 12, 12,
        '2 carry-ons + 2 checked bags (32 kg each) + Lounge',
        'Fully refundable anytime before departure. Unlimited complimentary date changes.',
        1, 0);
      insertFare.run(scheduleId, 'first', firstBase, Math.round(firstBase * 0.15), 5500, 4, 4,
        '2 carry-ons + 3 checked bags (32 kg each) + Private Suite Lounge',
        'Fully refundable with zero cancellation or change fees.',
        1, 0);

      for (const config of cabinConfigs) {
        for (const row of config.rows) {
          for (let index = 0; index < config.letters.length; index++) {
            const letter = config.letters[index];
            const seatType = index === 0 || index === config.letters.length - 1
              ? 'window'
              : config.letters.length >= 6 && (index === 1 || index === config.letters.length - 2)
                ? 'middle'
                : 'aisle';
            insertSeat.run(
              scheduleId,
              config.cabin,
              `${row}${letter}`,
              seatType,
              row === config.rows[0] ? config.extraFee : 0,
            );
          }
        }
      }
    }
  }
}
