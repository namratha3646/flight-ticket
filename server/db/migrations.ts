import type { DatabaseSync } from 'node:sqlite';

interface Migration {
  id: string;
  sql: string;
}

const MIGRATIONS: Migration[] = [
  {
    id: '001_initial_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        full_name TEXT NOT NULL,
        phone TEXT DEFAULT '',
        role TEXT NOT NULL CHECK (role IN ('passenger', 'support', 'admin')) DEFAULT 'passenger',
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS password_reset_tokens (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        used_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS airports (
        code TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        city TEXT NOT NULL,
        country TEXT NOT NULL,
        timezone TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS routes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        origin_code TEXT NOT NULL REFERENCES airports(code),
        destination_code TEXT NOT NULL REFERENCES airports(code),
        distance_km INTEGER NOT NULL CHECK (distance_km > 0),
        base_duration_min INTEGER NOT NULL CHECK (base_duration_min > 0),
        is_active INTEGER NOT NULL DEFAULT 1,
        CHECK (origin_code != destination_code),
        UNIQUE(origin_code, destination_code)
      );

      CREATE TABLE IF NOT EXISTS flights (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        flight_number TEXT NOT NULL UNIQUE,
        airline_name TEXT NOT NULL,
        airline_code TEXT NOT NULL,
        route_id INTEGER NOT NULL REFERENCES routes(id),
        aircraft_type TEXT NOT NULL,
        stops INTEGER NOT NULL DEFAULT 0 CHECK (stops >= 0 AND stops <= 2),
        stopover_airport TEXT,
        is_active INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS flight_schedules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        flight_id INTEGER NOT NULL REFERENCES flights(id),
        travel_date TEXT NOT NULL,
        departure_time TEXT NOT NULL,
        arrival_time TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('scheduled', 'delayed', 'cancelled')) DEFAULT 'scheduled',
        version INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS fares (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        schedule_id INTEGER NOT NULL REFERENCES flight_schedules(id) ON DELETE CASCADE,
        cabin_class TEXT NOT NULL CHECK (cabin_class IN ('economy', 'premium_economy', 'business', 'first')),
        base_fare_cents INTEGER NOT NULL CHECK (base_fare_cents >= 0),
        taxes_cents INTEGER NOT NULL CHECK (taxes_cents >= 0),
        fees_cents INTEGER NOT NULL CHECK (fees_cents >= 0),
        total_seats INTEGER NOT NULL CHECK (total_seats >= 0),
        available_seats INTEGER NOT NULL CHECK (available_seats >= 0),
        baggage_allowance TEXT NOT NULL,
        fare_rules TEXT NOT NULL,
        is_refundable INTEGER NOT NULL DEFAULT 0,
        change_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (change_fee_cents >= 0),
        fare_version INTEGER NOT NULL DEFAULT 1,
        UNIQUE(schedule_id, cabin_class)
      );

      CREATE TABLE IF NOT EXISTS bookings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        booking_ref TEXT NOT NULL UNIQUE,
        user_id INTEGER NOT NULL REFERENCES users(id),
        trip_type TEXT NOT NULL CHECK (trip_type IN ('one_way', 'round_trip')),
        outbound_schedule_id INTEGER NOT NULL REFERENCES flight_schedules(id),
        return_schedule_id INTEGER REFERENCES flight_schedules(id),
        cabin_class TEXT NOT NULL CHECK (cabin_class IN ('economy', 'premium_economy', 'business', 'first')),
        passenger_count INTEGER NOT NULL CHECK (passenger_count >= 1 AND passenger_count <= 6),
        subtotal_cents INTEGER NOT NULL CHECK (subtotal_cents >= 0),
        taxes_fees_cents INTEGER NOT NULL CHECK (taxes_fees_cents >= 0),
        optional_services_cents INTEGER NOT NULL DEFAULT 0 CHECK (optional_services_cents >= 0),
        total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
        currency TEXT NOT NULL DEFAULT 'USD',
        status TEXT NOT NULL CHECK (status IN (
          'pending_payment',
          'payment_failed',
          'confirmed',
          'change_requested',
          'cancellation_requested',
          'cancelled',
          'refunded'
        )),
        optional_services_json TEXT NOT NULL DEFAULT '[]',
        fare_snapshot_json TEXT NOT NULL DEFAULT '{}',
        idempotency_key TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS seat_inventory (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        schedule_id INTEGER NOT NULL REFERENCES flight_schedules(id) ON DELETE CASCADE,
        cabin_class TEXT NOT NULL CHECK (cabin_class IN ('economy', 'premium_economy', 'business', 'first')),
        seat_number TEXT NOT NULL,
        seat_type TEXT NOT NULL CHECK (seat_type IN ('window', 'middle', 'aisle')),
        extra_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (extra_fee_cents >= 0),
        status TEXT NOT NULL CHECK (status IN ('available', 'reserved', 'blocked')) DEFAULT 'available',
        booking_id INTEGER REFERENCES bookings(id),
        UNIQUE(schedule_id, seat_number)
      );

      CREATE TABLE IF NOT EXISTS passengers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
        first_name TEXT NOT NULL,
        last_name TEXT NOT NULL,
        date_of_birth TEXT NOT NULL,
        document_type TEXT NOT NULL CHECK (document_type IN ('passport', 'national_id')),
        document_number TEXT NOT NULL,
        email TEXT NOT NULL,
        phone TEXT NOT NULL,
        outbound_seat_id INTEGER REFERENCES seat_inventory(id),
        return_seat_id INTEGER REFERENCES seat_inventory(id)
      );

      CREATE TABLE IF NOT EXISTS payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
        idempotency_key TEXT NOT NULL UNIQUE,
        provider TEXT NOT NULL CHECK (provider IN ('simulator', 'stripe_test')),
        provider_ref TEXT NOT NULL,
        card_brand TEXT NOT NULL DEFAULT 'Visa',
        card_last4 TEXT NOT NULL DEFAULT '4242',
        amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
        currency TEXT NOT NULL DEFAULT 'USD',
        status TEXT NOT NULL CHECK (status IN ('pending', 'succeeded', 'declined', 'cancelled', 'timed_out', 'refunded')),
        failure_reason TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS booking_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id),
        request_type TEXT NOT NULL CHECK (request_type IN ('change', 'cancellation')),
        reason TEXT NOT NULL,
        requested_details_json TEXT NOT NULL DEFAULT '{}',
        fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (fee_cents >= 0),
        refund_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (refund_amount_cents >= 0),
        status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'completed')) DEFAULT 'pending',
        refund_status TEXT NOT NULL CHECK (refund_status IN ('not_applicable', 'pending', 'simulated_refunded', 'denied')) DEFAULT 'not_applicable',
        reviewed_by INTEGER REFERENCES users(id),
        staff_notes TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        booking_id INTEGER REFERENCES bookings(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        channel TEXT NOT NULL CHECK (channel IN ('in_app', 'email_simulated')),
        subject TEXT NOT NULL,
        message TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('delivered_in_app', 'simulated_sent')),
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        actor_id INTEGER REFERENCES users(id),
        actor_email TEXT NOT NULL,
        actor_role TEXT NOT NULL,
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        details_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_schedules_date_status ON flight_schedules(travel_date, status);
      CREATE INDEX IF NOT EXISTS idx_fares_schedule ON fares(schedule_id, cabin_class);
      CREATE INDEX IF NOT EXISTS idx_seat_inventory_schedule ON seat_inventory(schedule_id, cabin_class, status);
      CREATE INDEX IF NOT EXISTS idx_bookings_user ON bookings(user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_bookings_ref ON bookings(booking_ref);
      CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_events(created_at DESC);
    `,
  },
];

export function runMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedStmt = db.prepare('SELECT id FROM schema_migrations WHERE id = ?');
  const insertStmt = db.prepare('INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)');

  for (const migration of MIGRATIONS) {
    const exists = appliedStmt.get(migration.id) as { id: string } | undefined;
    if (!exists) {
      db.exec('BEGIN IMMEDIATE');
      try {
        db.exec(migration.sql);
        insertStmt.run(migration.id, new Date().toISOString());
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }
  }
}
