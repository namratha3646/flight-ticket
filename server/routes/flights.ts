import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { validateFlightSearchQuery } from '../utils/validation.ts';

interface FlightSearchRow {
  scheduleId: number;
  flightId: number;
  flightNumber: string;
  airlineName: string;
  airlineCode: string;
  aircraftType: string;
  stops: number;
  stopoverAirport: string | null;
  originCode: string;
  originCity: string;
  originName: string;
  destinationCode: string;
  destinationCity: string;
  destinationName: string;
  distanceKm: number;
  durationMinutes: number;
  travelDate: string;
  departureTime: string;
  arrivalTime: string;
  scheduleStatus: string;
  fareId: number;
  cabinClass: string;
  baseFareCents: number;
  taxesCents: number;
  feesCents: number;
  totalPerPassengerCents: number;
  totalSeats: number;
  availableSeats: number;
  baggageAllowance: string;
  fareRules: string;
  isRefundable: number;
  changeFeeCents: number;
  fareVersion: number;
}

function queryLegs(
  db: DatabaseSync,
  origin: string,
  destination: string,
  travelDate: string,
  cabinClass: string,
  passengers: number,
): FlightSearchRow[] {
  const rows = db
    .prepare(
      `SELECT
         fs.id as scheduleId,
         fl.id as flightId,
         fl.flight_number as flightNumber,
         fl.airline_name as airlineName,
         fl.airline_code as airlineCode,
         fl.aircraft_type as aircraftType,
         fl.stops as stops,
         fl.stopover_airport as stopoverAirport,
         r.origin_code as originCode,
         ao.city as originCity,
         ao.name as originName,
         r.destination_code as destinationCode,
         ad.city as destinationCity,
         ad.name as destinationName,
         r.distance_km as distanceKm,
         r.base_duration_min as durationMinutes,
         fs.travel_date as travelDate,
         fs.departure_time as departureTime,
         fs.arrival_time as arrivalTime,
         fs.status as scheduleStatus,
         fa.id as fareId,
         fa.cabin_class as cabinClass,
         fa.base_fare_cents as baseFareCents,
         fa.taxes_cents as taxesCents,
         fa.fees_cents as feesCents,
         (fa.base_fare_cents + fa.taxes_cents + fa.fees_cents) as totalPerPassengerCents,
         fa.total_seats as totalSeats,
         fa.available_seats as availableSeats,
         fa.baggage_allowance as baggageAllowance,
         fa.fare_rules as fareRules,
         fa.is_refundable as isRefundable,
         fa.change_fee_cents as changeFeeCents,
         fa.fare_version as fareVersion
       FROM flight_schedules fs
       JOIN flights fl ON fl.id = fs.flight_id
       JOIN routes r ON r.id = fl.route_id
       JOIN airports ao ON ao.code = r.origin_code
       JOIN airports ad ON ad.code = r.destination_code
       JOIN fares fa ON fa.schedule_id = fs.id
       WHERE r.origin_code = ?
         AND r.destination_code = ?
         AND fs.travel_date = ?
         AND fa.cabin_class = ?
         AND fa.available_seats >= ?
         AND fs.status != 'cancelled'
         AND fl.is_active = 1
         AND r.is_active = 1
         AND ao.is_active = 1
         AND ad.is_active = 1
       ORDER BY totalPerPassengerCents ASC, fs.departure_time ASC`,
    )
    .all(origin, destination, travelDate, cabinClass, passengers) as unknown as FlightSearchRow[];

  return rows.map((row) => ({
    ...row,
    durationMinutes: Math.max(
      1,
      Math.round((new Date(row.arrivalTime).getTime() - new Date(row.departureTime).getTime()) / 60_000),
    ),
  }));
}

export function createFlightsRouter(db: DatabaseSync) {
  const router = Router();

  router.get('/airports', (_req, res) => {
    const airports = db
      .prepare('SELECT code, name, city, country, timezone FROM airports WHERE is_active = 1 ORDER BY code ASC')
      .all();
    res.json({ airports });
  });

  router.get('/flights/search', (req, res) => {
    const query = {
      tripType: String(req.query.tripType || 'one_way'),
      origin: String(req.query.origin || '').trim().toUpperCase(),
      destination: String(req.query.destination || '').trim().toUpperCase(),
      departureDate: String(req.query.departureDate || '').trim(),
      returnDate: String(req.query.returnDate || '').trim(),
      passengers: Number(req.query.passengers || 1),
      cabinClass: String(req.query.cabinClass || 'economy').trim(),
    };

    const validation = validateFlightSearchQuery(query);
    if (!validation.valid) {
      res.status(400).json({
        error: 'Invalid flight search parameters.',
        fieldErrors: validation.errors,
      });
      return;
    }

    const outbound = queryLegs(
      db,
      query.origin,
      query.destination,
      query.departureDate,
      query.cabinClass,
      query.passengers,
    );

    const inbound =
      query.tripType === 'round_trip'
        ? queryLegs(
            db,
            query.destination,
            query.origin,
            query.returnDate,
            query.cabinClass,
            query.passengers,
          )
        : [];

    res.json({
      criteria: query,
      outbound,
      returnFlights: inbound,
      inventoryMode: 'simulated_demonstration',
    });
  });

  router.get('/flights/:scheduleId/details', (req, res) => {
    const scheduleId = Number(req.params.scheduleId);
    const cabinClass = req.query.cabinClass ? String(req.query.cabinClass) : null;

    if (!Number.isInteger(scheduleId) || scheduleId <= 0) {
      res.status(400).json({ error: 'Invalid schedule ID.' });
      return;
    }

    const schedule = db
      .prepare(
        `SELECT
           fs.id as scheduleId,
           fs.travel_date as travelDate,
           fs.departure_time as departureTime,
           fs.arrival_time as arrivalTime,
           fs.status as scheduleStatus,
           fs.version as scheduleVersion,
           fl.flight_number as flightNumber,
           fl.airline_name as airlineName,
           fl.airline_code as airlineCode,
           fl.aircraft_type as aircraftType,
           fl.stops as stops,
           fl.stopover_airport as stopoverAirport,
           fl.is_active as flightActive,
           r.origin_code as originCode,
           ao.city as originCity,
           ao.name as originName,
           r.destination_code as destinationCode,
           ad.city as destinationCity,
           ad.name as destinationName
         FROM flight_schedules fs
         JOIN flights fl ON fl.id = fs.flight_id
         JOIN routes r ON r.id = fl.route_id
         JOIN airports ao ON ao.code = r.origin_code
         JOIN airports ad ON ad.code = r.destination_code
         WHERE fs.id = ?`,
      )
      .get(scheduleId) as Record<string, unknown> | undefined;

    if (!schedule) {
      res.status(404).json({ error: 'Flight schedule not found.' });
      return;
    }

    const fares = db
      .prepare(
        `SELECT id as fareId, cabin_class as cabinClass, base_fare_cents as baseFareCents,
                taxes_cents as taxesCents, fees_cents as feesCents, total_seats as totalSeats,
                available_seats as availableSeats, baggage_allowance as baggageAllowance,
                fare_rules as fareRules, is_refundable as isRefundable,
                change_fee_cents as changeFeeCents, fare_version as fareVersion
         FROM fares WHERE schedule_id = ?`,
      )
      .all(scheduleId);

    const seats = cabinClass
      ? db
          .prepare(
            `SELECT id, cabin_class as cabinClass, seat_number as seatNumber, seat_type as seatType,
                    extra_fee_cents as extraFeeCents, status
             FROM seat_inventory WHERE schedule_id = ? AND cabin_class = ? ORDER BY id ASC`,
          )
          .all(scheduleId, cabinClass)
      : db
          .prepare(
            `SELECT id, cabin_class as cabinClass, seat_number as seatNumber, seat_type as seatType,
                    extra_fee_cents as extraFeeCents, status
             FROM seat_inventory WHERE schedule_id = ? ORDER BY id ASC`,
          )
          .all(scheduleId);

    res.json({ schedule, fares, seats });
  });

  return router;
}
