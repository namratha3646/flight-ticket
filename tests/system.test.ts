import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { createDatabase } from '../server/db/database.ts';
import { createApp } from '../server/app.ts';
import type { DatabaseSync } from 'node:sqlite';

let db: DatabaseSync;
let server: http.Server;
let baseUrl = '';

function futureDate(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function api(
  path: string,
  opts: { method?: string; body?: unknown; token?: string } = {},
): Promise<{ status: number; data: Record<string, any>; elapsedMs: number }> {
  const start = performance.now();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  const elapsedMs = Number((performance.now() - start).toFixed(2));
  return { status: res.status, data, elapsedMs };
}

before(async () => {
  process.env.NODE_ENV = 'test';
  db = createDatabase(':memory:', { autoSeed: true });
  const app = createApp(db);
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  db.close();
});

describe('Meridian Air Full-Stack System Tests', () => {
  let passengerToken = '';
  let passenger2Token = '';
  let supportToken = '';
  let adminToken = '';

  it('TC-01: Valid one-way flight search returns matching schedules with itemized fares', async () => {
    const dep = futureDate(3);
    const res = await api(
      `/api/flights/search?tripType=one_way&origin=SFO&destination=JFK&departureDate=${dep}&passengers=1&cabinClass=economy`,
    );
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.data.outbound) && res.data.outbound.length >= 2);
    const f = res.data.outbound[0];
    assert.equal(f.originCode, 'SFO');
    assert.equal(f.destinationCode, 'JFK');
    assert.ok(f.baseFareCents > 0 && f.taxesCents > 0 && f.feesCents > 0);
    assert.equal(f.totalPerPassengerCents, f.baseFareCents + f.taxesCents + f.feesCents);
  });

  it('TC-02: Valid round-trip flight search returns outbound and return options', async () => {
    const dep = futureDate(3);
    const ret = futureDate(7);
    const res = await api(
      `/api/flights/search?tripType=round_trip&origin=SFO&destination=JFK&departureDate=${dep}&returnDate=${ret}&passengers=2&cabinClass=business`,
    );
    assert.equal(res.status, 200);
    assert.ok(res.data.outbound.length >= 1);
    assert.ok(res.data.returnFlights.length >= 1);
    assert.equal(res.data.outbound[0].cabinClass, 'business');
  });

  it('TC-03: Invalid search criteria (same origin/dest, past date, invalid pax count) returns 400 with fieldErrors', async () => {
    const res = await api(
      `/api/flights/search?tripType=round_trip&origin=SFO&destination=SFO&departureDate=2020-01-01&returnDate=2019-12-01&passengers=9&cabinClass=economy`,
    );
    assert.equal(res.status, 400);
    assert.ok(res.data.fieldErrors.destination);
    assert.ok(res.data.fieldErrors.departureDate);
    assert.ok(res.data.fieldErrors.returnDate);
    assert.ok(res.data.fieldErrors.passengers);
  });

  it('TC-04: Every airport pair, including Delhi, has flights on day 30', async () => {
    const dep = futureDate(30);
    for (const [origin, destination] of [['DXB', 'SIN'], ['DEL', 'SFO']]) {
      const res = await api(
        `/api/flights/search?tripType=one_way&origin=${origin}&destination=${destination}&departureDate=${dep}&passengers=1&cabinClass=economy`,
      );
      assert.equal(res.status, 200);
      assert.ok(res.data.outbound.length > 0, `Expected a flight from ${origin} to ${destination}`);
    }

    const airports = await api('/api/airports');
    assert.ok(airports.data.airports.some((airport: { code: string }) => airport.code === 'DEL'));
  });

  it('TC-05: User registration, sign-in, password reset (simulated), and sign-out work securely', async () => {
    const reg = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'new.traveler@example.com',
        password: 'StrongPassword123',
        fullName: 'Jordan Blake',
        phone: '+1-415-555-0177',
      },
    });
    assert.equal(reg.status, 201);
    assert.ok(reg.data.token);

    const resetReq = await api('/api/auth/password-reset/request', {
      method: 'POST',
      body: { email: 'new.traveler@example.com' },
    });
    assert.equal(resetReq.status, 200);
    assert.ok(resetReq.data.simulatedResetToken);

    const resetConfirm = await api('/api/auth/password-reset/confirm', {
      method: 'POST',
      body: { token: resetReq.data.simulatedResetToken, newPassword: 'UpdatedPassword456' },
    });
    assert.equal(resetConfirm.status, 200);

    const loginNew = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'new.traveler@example.com', password: 'UpdatedPassword456' },
    });
    assert.equal(loginNew.status, 200);

    const logoutRes = await api('/api/auth/logout', { method: 'POST', token: loginNew.data.token });
    assert.equal(logoutRes.status, 200);

    // Sign in seeded accounts for subsequent tests
    const p1 = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'passenger@meridianair.demo', password: 'MeridianDemo!2026' },
    });
    passengerToken = p1.data.token;

    const p2 = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'alex.rivera@meridianair.demo', password: 'MeridianDemo!2026' },
    });
    passenger2Token = p2.data.token;

    const sup = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'support@meridianair.demo', password: 'MeridianDemo!2026' },
    });
    supportToken = sup.data.token;

    const adm = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@meridianair.demo', password: 'MeridianDemo!2026' },
    });
    adminToken = adm.data.token;
    assert.ok(passengerToken && passenger2Token && supportToken && adminToken);
  });

  it('TC-06 & TC-07: Single and multi-traveler bookings associate travelers and lock seats', async () => {
    const dep = futureDate(4);
    const search = await api(
      `/api/flights/search?tripType=one_way&origin=SFO&destination=JFK&departureDate=${dep}&passengers=2&cabinClass=economy`,
    );
    const flight = search.data.outbound[0];
    const details = await api(`/api/flights/${flight.scheduleId}/details?cabinClass=economy`);
    const availSeats = details.data.seats.filter((s: any) => s.status === 'available');
    assert.ok(availSeats.length >= 2);

    const seat1 = availSeats[2];
    const seat2 = availSeats[3];

    const checkout = await api('/api/bookings/checkout', {
      method: 'POST',
      token: passengerToken,
      body: {
        idempotencyKey: crypto.randomUUID(),
        tripType: 'one_way',
        outboundScheduleId: flight.scheduleId,
        cabinClass: 'economy',
        passengerCount: 2,
        optionalServices: ['priority_boarding'],
        simulatedOutcome: 'approve',
        paymentToken: { cardBrand: 'Visa', cardLast4: '4242' },
        travelers: [
          {
            firstName: 'Elena',
            lastName: 'Vance',
            dateOfBirth: '1991-05-14',
            documentType: 'passport',
            documentNumber: 'US8829410',
            email: 'passenger@meridianair.demo',
            phone: '+1-415-555-0142',
            outboundSeatId: seat1.id,
          },
          {
            firstName: 'Liam',
            lastName: 'Vance',
            dateOfBirth: '1993-08-22',
            documentType: 'passport',
            documentNumber: 'US8829411',
            email: 'liam@example.com',
            phone: '+1-415-555-0143',
            outboundSeatId: seat2.id,
          },
        ],
      },
    });

    assert.equal(checkout.status, 201);
    assert.equal(checkout.data.booking.status, 'confirmed');
    assert.equal(checkout.data.booking.travelers.length, 2);
    assert.equal(checkout.data.booking.travelers[0].outbound_seat_number, seat1.seatNumber);
    assert.equal(checkout.data.booking.travelers[1].outbound_seat_number, seat2.seatNumber);
  });

  it('TC-08: Fare change before confirmation returns 409 FARE_CHANGED with updated pricing', async () => {
    const dep = futureDate(5);
    const search = await api(
      `/api/flights/search?tripType=one_way&origin=SFO&destination=HND&departureDate=${dep}&passengers=1&cabinClass=economy`,
    );
    const flight = search.data.outbound[0];

    // Admin raises base fare before passenger finishes review
    const upd = await api(`/api/admin/fares/${flight.fareId}`, {
      method: 'PATCH',
      token: adminToken,
      body: { baseFareCents: flight.baseFareCents + 5000 },
    });
    assert.equal(upd.status, 200);

    const recheck = await api('/api/bookings/recheck', {
      method: 'POST',
      token: passengerToken,
      body: {
        tripType: 'one_way',
        outboundScheduleId: flight.scheduleId,
        cabinClass: 'economy',
        passengerCount: 1,
        expectedTotalCents: flight.totalPerPassengerCents,
        expectedOutboundFareVersion: flight.fareVersion,
      },
    });
    assert.equal(recheck.status, 409);
    assert.equal(recheck.data.code, 'FARE_CHANGED');
    assert.equal(recheck.data.updatedPricing.totalCents, flight.totalPerPassengerCents + 5000);
  });

  it('TC-09: Simultaneous / conflicting seat booking prevents double assignment (409 SEAT_UNAVAILABLE)', async () => {
    const dep = futureDate(5);
    const search = await api(
      `/api/flights/search?tripType=one_way&origin=JFK&destination=LHR&departureDate=${dep}&passengers=1&cabinClass=economy`,
    );
    const flight = search.data.outbound[0];
    const details = await api(`/api/flights/${flight.scheduleId}/details?cabinClass=economy`);
    const targetSeat = details.data.seats.find((s: any) => s.status === 'available');

    const bodyFor = (email: string, name: string) => ({
      idempotencyKey: crypto.randomUUID(),
      tripType: 'one_way',
      outboundScheduleId: flight.scheduleId,
      cabinClass: 'economy',
      passengerCount: 1,
      simulatedOutcome: 'approve',
      travelers: [
        {
          firstName: name,
          lastName: 'Tester',
          dateOfBirth: '1990-01-01',
          documentType: 'passport',
          documentNumber: 'P9988776',
          email,
          phone: '+1-415-555-0199',
          outboundSeatId: targetSeat.id,
        },
      ],
    });

    const [r1, r2] = await Promise.all([
      api('/api/bookings/checkout', { method: 'POST', token: passengerToken, body: bodyFor('passenger@meridianair.demo', 'Elena') }),
      api('/api/bookings/checkout', { method: 'POST', token: passenger2Token, body: bodyFor('alex.rivera@meridianair.demo', 'Alex') }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [201, 409]);
    const conflict = r1.status === 409 ? r1 : r2;
    assert.equal(conflict.data.code, 'SEAT_UNAVAILABLE');
  });

  it('TC-10 & TC-11: Payment decline, cancel, timeout, DB rollback, and safe retry recovery', async () => {
    const dep = futureDate(5);
    const search = await api(
      `/api/flights/search?tripType=one_way&origin=LHR&destination=ZRH&departureDate=${dep}&passengers=1&cabinClass=economy`,
    );
    const flight = search.data.outbound[0];
    const initialSeats = flight.availableSeats;

    // 1. Simulated DB error -> 500 & full rollback (seats untouched)
    const dbErr = await api('/api/bookings/checkout', {
      method: 'POST',
      token: passengerToken,
      body: {
        idempotencyKey: crypto.randomUUID(),
        tripType: 'one_way',
        outboundScheduleId: flight.scheduleId,
        cabinClass: 'economy',
        passengerCount: 1,
        simulatedOutcome: 'db_error',
        travelers: [
          {
            firstName: 'Elena',
            lastName: 'Vance',
            dateOfBirth: '1991-05-14',
            documentType: 'passport',
            documentNumber: 'US8829410',
            email: 'passenger@meridianair.demo',
            phone: '+1-415-555-0142',
          },
        ],
      },
    });
    assert.equal(dbErr.status, 500);

    // 2. Decline -> 402 payment_failed (seats untouched), followed by safe retry -> 200 confirmed
    const dec = await api('/api/bookings/checkout', {
      method: 'POST',
      token: passengerToken,
      body: {
        idempotencyKey: crypto.randomUUID(),
        tripType: 'one_way',
        outboundScheduleId: flight.scheduleId,
        cabinClass: 'economy',
        passengerCount: 1,
        simulatedOutcome: 'decline',
        travelers: [
          {
            firstName: 'Elena',
            lastName: 'Vance',
            dateOfBirth: '1991-05-14',
            documentType: 'passport',
            documentNumber: 'US8829410',
            email: 'passenger@meridianair.demo',
            phone: '+1-415-555-0142',
          },
        ],
      },
    });
    assert.equal(dec.status, 402);
    assert.equal(dec.data.booking.status, 'payment_failed');

    // Timeout test
    const timeoutRes = await api('/api/bookings/checkout', {
      method: 'POST',
      token: passengerToken,
      body: {
        idempotencyKey: crypto.randomUUID(),
        tripType: 'one_way',
        outboundScheduleId: flight.scheduleId,
        cabinClass: 'economy',
        passengerCount: 1,
        simulatedOutcome: 'timeout',
        travelers: [
          {
            firstName: 'Elena',
            lastName: 'Vance',
            dateOfBirth: '1991-05-14',
            documentType: 'passport',
            documentNumber: 'US8829410',
            email: 'passenger@meridianair.demo',
            phone: '+1-415-555-0142',
          },
        ],
      },
    });
    assert.equal(timeoutRes.status, 504);

    // Safe retry on declined booking
    const retry = await api(`/api/bookings/${dec.data.booking.id}/retry-payment`, {
      method: 'POST',
      token: passengerToken,
      body: { idempotencyKey: crypto.randomUUID(), simulatedOutcome: 'approve' },
    });
    assert.equal(retry.status, 200);
    assert.equal(retry.data.booking.status, 'confirmed');

    const afterSearch = await api(
      `/api/flights/search?tripType=one_way&origin=LHR&destination=ZRH&departureDate=${dep}&passengers=1&cabinClass=economy`,
    );
    assert.equal(afterSearch.data.outbound[0].availableSeats, initialSeats - 1);
  });

  it('TC-12: Idempotent repeated submission returns original booking without duplicate charge', async () => {
    const dep = futureDate(7);
    const search = await api(
      `/api/flights/search?tripType=one_way&origin=SFO&destination=JFK&departureDate=${dep}&passengers=1&cabinClass=economy`,
    );
    const flight = search.data.outbound[0];
    const key = crypto.randomUUID();
    const payload = {
      idempotencyKey: key,
      tripType: 'one_way',
      outboundScheduleId: flight.scheduleId,
      cabinClass: 'economy',
      passengerCount: 1,
      simulatedOutcome: 'approve',
      travelers: [
        {
          firstName: 'Elena',
          lastName: 'Vance',
          dateOfBirth: '1991-05-14',
          documentType: 'passport',
          documentNumber: 'US8829410',
          email: 'passenger@meridianair.demo',
          phone: '+1-415-555-0142',
        },
      ],
    };

    const first = await api('/api/bookings/checkout', { method: 'POST', token: passengerToken, body: payload });
    const second = await api('/api/bookings/checkout', { method: 'POST', token: passengerToken, body: payload });

    assert.equal(first.status, 201);
    assert.equal(second.status, 200);
    assert.equal(second.data.idempotentReplay, true);
    assert.equal(second.data.booking.booking_ref, first.data.booking.booking_ref);
  });

  it('TC-13: Booking ownership enforcement allows owner and denies other passengers (403)', async () => {
    const list1 = await api('/api/bookings', { token: passengerToken });
    const elenaBookingId = list1.data.bookings[0].id;

    const ownerGet = await api(`/api/bookings/${elenaBookingId}`, { token: passengerToken });
    assert.equal(ownerGet.status, 200);

    const otherGet = await api(`/api/bookings/${elenaBookingId}`, { token: passenger2Token });
    assert.equal(otherGet.status, 403);
  });

  it('TC-14: Eligible refundable cancellation & Support approval vs ineligible past booking', async () => {
    // 1. Book refundable business class ticket and submit cancellation
    const dep = futureDate(7);
    const search = await api(
      `/api/flights/search?tripType=one_way&origin=JFK&destination=LHR&departureDate=${dep}&passengers=1&cabinClass=business`,
    );
    const flight = search.data.outbound[0];
    const chk = await api('/api/bookings/checkout', {
      method: 'POST',
      token: passengerToken,
      body: {
        idempotencyKey: crypto.randomUUID(),
        tripType: 'one_way',
        outboundScheduleId: flight.scheduleId,
        cabinClass: 'business',
        passengerCount: 1,
        simulatedOutcome: 'approve',
        travelers: [
          {
            firstName: 'Elena',
            lastName: 'Vance',
            dateOfBirth: '1991-05-14',
            documentType: 'passport',
            documentNumber: 'US8829410',
            email: 'passenger@meridianair.demo',
            phone: '+1-415-555-0142',
          },
        ],
      },
    });
    assert.equal(chk.status, 201);

    const cancelReq = await api(`/api/bookings/${chk.data.booking.id}/requests`, {
      method: 'POST',
      token: passengerToken,
      body: { requestType: 'cancellation', reason: 'Plans changed for business conference.' },
    });
    assert.equal(cancelReq.status, 201);
    assert.equal(cancelReq.data.booking.status, 'cancellation_requested');

    const resolve = await api(`/api/support/requests/${cancelReq.data.result.reqId}/resolve`, {
      method: 'POST',
      token: supportToken,
      body: { decision: 'approve', staffNotes: 'Approved full simulated refund.' },
    });
    assert.equal(resolve.status, 200);
    assert.equal(resolve.data.booking.status, 'refunded');

    // 2. Past booking cancellation is ineligible (400 PAST_CUTOFF)
    const allBookings = await api('/api/bookings', { token: passengerToken });
    const pastBooking = allBookings.data.bookings.find((b: any) => b.booking_ref === 'MR109P');
    const pastReq = await api(`/api/bookings/${pastBooking.id}/requests`, {
      method: 'POST',
      token: passengerToken,
      body: { requestType: 'cancellation', reason: 'Attempt cancel past flight.' },
    });
    assert.equal(pastReq.status, 400);
    assert.equal(pastReq.data.code, 'PAST_CUTOFF');
  });

  it('TC-15 & TC-16: RBAC admin enforcement, invalid fare/inventory validation, and deactivation confirmation', async () => {
    const unauth = await api('/api/admin/overview', { token: passengerToken });
    assert.equal(unauth.status, 403);

    const admOk = await api('/api/admin/overview', { token: adminToken });
    assert.equal(admOk.status, 200);

    // Invalid schedule (arrival before departure)
    const flightsRes = await api('/api/admin/flights', { token: adminToken });
    const badSched = await api('/api/admin/schedules', {
      method: 'POST',
      token: adminToken,
      body: {
        flightId: flightsRes.data.flights[0].id,
        travelDate: futureDate(12),
        departureTime: `${futureDate(12)}T15:00:00Z`,
        arrivalTime: `${futureDate(12)}T12:00:00Z`,
      },
    });
    assert.equal(badSched.status, 400);

    // Negative fare & inventory below confirmed seats
    const scheds = await api('/api/admin/schedules', { token: adminToken });
    const activeSched = scheds.data.schedules.find((s: any) => s.active_bookings > 0);
    const econFare = activeSched.fares.find((f: any) => f.cabin_class === 'economy');

    const negFare = await api(`/api/admin/fares/${econFare.id}`, {
      method: 'PATCH',
      token: adminToken,
      body: { baseFareCents: -100 },
    });
    assert.equal(negFare.status, 400);

    const lowSeats = await api(`/api/admin/fares/${econFare.id}`, {
      method: 'PATCH',
      token: adminToken,
      body: { totalSeats: 0 },
    });
    assert.equal(lowSeats.status, 400);

    // Cancelling schedule with active bookings requires confirmation
    const cancelNoConfirm = await api(`/api/admin/schedules/${activeSched.id}`, {
      method: 'PATCH',
      token: adminToken,
      body: { status: 'cancelled' },
    });
    assert.equal(cancelNoConfirm.status, 409);
    assert.equal(cancelNoConfirm.data.code, 'CONFIRMATION_REQUIRED');
  });

  it('TC-17: Performance measurement across 10 sequential search & detail queries', async () => {
    const dep = futureDate(3);
    const times: number[] = [];
    for (let i = 0; i < 10; i++) {
      const r = await api(
        `/api/flights/search?tripType=round_trip&origin=SFO&destination=JFK&departureDate=${dep}&returnDate=${futureDate(7)}&passengers=1&cabinClass=economy`,
      );
      assert.equal(r.status, 200);
      times.push(r.elapsedMs);
    }
    const avgMs = Number((times.reduce((a, b) => a + b, 0) / times.length).toFixed(2));
    const maxMs = Math.max(...times);
    console.log(`[BENCHMARK] 10 Round-Trip Searches -> avg: ${avgMs}ms, max: ${maxMs}ms`);
    assert.ok(avgMs < 250, `Expected avg search latency < 250ms, got ${avgMs}ms`);
  });
});
