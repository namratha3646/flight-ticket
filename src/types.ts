export type UserRole = 'passenger' | 'support' | 'admin';

export interface User {
  id: number;
  email: string;
  fullName: string;
  phone: string;
  role: UserRole;
}

export interface Airport {
  code: string;
  name: string;
  city: string;
  country: string;
  timezone: string;
  is_active?: number;
}

export type CabinClass = 'economy' | 'premium_economy' | 'business' | 'first';
export type TripType = 'one_way' | 'round_trip';

export interface FlightSearchCriteria {
  tripType: TripType;
  origin: string;
  destination: string;
  departureDate: string;
  returnDate: string;
  passengers: number;
  cabinClass: CabinClass;
}

export interface FlightOption {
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
  cabinClass: CabinClass;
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

export interface SeatSlot {
  id: number;
  cabinClass: CabinClass;
  seatNumber: string;
  seatType: 'window' | 'middle' | 'aisle';
  extraFeeCents: number;
  status: 'available' | 'reserved' | 'blocked';
}

export interface TravelerDraft {
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  documentType: 'passport' | 'national_id';
  documentNumber: string;
  email: string;
  phone: string;
  outboundSeatId: number | null;
  outboundSeatNumber?: string | null;
  outboundSeatFeeCents?: number;
  returnSeatId: number | null;
  returnSeatNumber?: string | null;
  returnSeatFeeCents?: number;
}

export interface BookingRecord {
  id: number;
  booking_ref: string;
  user_id: number;
  trip_type: TripType;
  outbound_schedule_id: number;
  return_schedule_id: number | null;
  cabin_class: CabinClass;
  passenger_count: number;
  subtotal_cents: number;
  taxes_fees_cents: number;
  optional_services_cents: number;
  total_cents: number;
  currency: string;
  status:
    | 'pending_payment'
    | 'payment_failed'
    | 'confirmed'
    | 'change_requested'
    | 'cancellation_requested'
    | 'cancelled'
    | 'refunded';
  optional_services: string[];
  fare_snapshot: Record<string, any>;
  created_at: string;
  updated_at: string;
  out_date: string;
  out_dep: string;
  out_arr: string;
  out_status: string;
  out_flight_number: string;
  out_airline: string;
  out_aircraft: string;
  out_origin: string;
  out_destination: string;
  out_origin_city: string;
  out_destination_city: string;
  ret_date?: string | null;
  ret_dep?: string | null;
  ret_arr?: string | null;
  ret_status?: string | null;
  ret_flight_number?: string | null;
  ret_airline?: string | null;
  ret_aircraft?: string | null;
  ret_origin?: string | null;
  ret_destination?: string | null;
  ret_origin_city?: string | null;
  ret_destination_city?: string | null;
  travelers: Array<{
    id: number;
    first_name: string;
    last_name: string;
    date_of_birth: string;
    document_type: string;
    document_number: string;
    email: string;
    phone: string;
    outbound_seat_number: string | null;
    return_seat_number: string | null;
  }>;
  payments: Array<{
    id: number;
    provider: string;
    provider_ref: string;
    card_brand: string;
    card_last4: string;
    amount_cents: number;
    currency: string;
    status: string;
    failure_reason: string | null;
    created_at: string;
  }>;
  requests: Array<{
    id: number;
    request_type: 'change' | 'cancellation';
    reason: string;
    fee_cents: number;
    refund_amount_cents: number;
    status: string;
    refund_status: string;
    staff_notes: string | null;
    created_at: string;
  }>;
}

export interface NotificationItem {
  id: number;
  booking_id: number | null;
  channel: string;
  subject: string;
  message: string;
  status: string;
  created_at: string;
}

export type AppView = 'search' | 'bookings' | 'support' | 'admin' | 'docs';
