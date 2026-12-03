export interface FieldErrors {
  [field: string]: string;
}

export const CABIN_CLASSES = ['economy', 'premium_economy', 'business', 'first'] as const;
export type CabinClass = (typeof CABIN_CLASSES)[number];

export const OPTIONAL_SERVICES: Record<string, { label: string; priceCents: number; description: string }> = {
  extra_bag: {
    label: 'Extra Checked Bag (23 kg)',
    priceCents: 4500,
    description: 'Add one additional 23 kg checked bag per traveler.',
  },
  priority_boarding: {
    label: 'Priority Boarding & Fast Track',
    priceCents: 2500,
    description: 'Group 1 boarding and expedited security lane access.',
  },
  lounge_access: {
    label: 'Meridian Lounge Pass',
    priceCents: 6000,
    description: 'Single-entry departure lounge access with dining and Wi-Fi.',
  },
};

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function isValidIata(code: string): boolean {
  return /^[A-Z]{3}$/.test(code.trim().toUpperCase());
}

export function isValidIsoDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const parsed = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.toISOString().startsWith(dateStr);
}

export function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getScheduleWindowEndIsoDate(): string {
  const today = new Date(`${getTodayIsoDate()}T00:00:00Z`);
  today.setUTCDate(today.getUTCDate() + 30);
  return today.toISOString().slice(0, 10);
}

export function validateFlightSearchQuery(query: {
  tripType?: string;
  origin?: string;
  destination?: string;
  departureDate?: string;
  returnDate?: string;
  passengers?: string | number;
  cabinClass?: string;
}): { valid: boolean; errors: FieldErrors } {
  const errors: FieldErrors = {};
  const tripType = query.tripType === 'round_trip' ? 'round_trip' : query.tripType === 'one_way' ? 'one_way' : '';
  if (!tripType) {
    errors.tripType = 'Trip type must be one_way or round_trip.';
  }

  const origin = (query.origin || '').trim().toUpperCase();
  const destination = (query.destination || '').trim().toUpperCase();

  if (!origin || !isValidIata(origin)) {
    errors.origin = 'Select a valid 3-letter origin airport code.';
  }
  if (!destination || !isValidIata(destination)) {
    errors.destination = 'Select a valid 3-letter destination airport code.';
  }
  if (origin && destination && origin === destination) {
    errors.destination = 'Destination airport must differ from origin airport.';
  }

  const depDate = (query.departureDate || '').trim();
  if (!depDate || !isValidIsoDate(depDate)) {
    errors.departureDate = 'Provide a valid departure date (YYYY-MM-DD).';
  } else if (depDate < getTodayIsoDate()) {
    errors.departureDate = 'Departure date cannot be in the past.';
  } else if (depDate > getScheduleWindowEndIsoDate()) {
    errors.departureDate = 'Departure date must be within the next 30 days.';
  }

  if (tripType === 'round_trip') {
    const retDate = (query.returnDate || '').trim();
    if (!retDate || !isValidIsoDate(retDate)) {
      errors.returnDate = 'Provide a valid return date for a round-trip search.';
    } else if (depDate && isValidIsoDate(depDate) && retDate < depDate) {
      errors.returnDate = 'Return date must be on or after the departure date.';
    } else if (retDate > getScheduleWindowEndIsoDate()) {
      errors.returnDate = 'Return date must be within the next 30 days.';
    }
  }

  const pax = Number(query.passengers);
  if (!Number.isInteger(pax) || pax < 1 || pax > 6) {
    errors.passengers = 'Passenger count must be a whole number between 1 and 6.';
  }

  const cabin = (query.cabinClass || '').trim();
  if (!CABIN_CLASSES.includes(cabin as CabinClass)) {
    errors.cabinClass = 'Select a valid cabin class.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export interface TravelerInput {
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  documentType: 'passport' | 'national_id';
  documentNumber: string;
  email: string;
  phone: string;
  outboundSeatId?: number | null;
  returnSeatId?: number | null;
}

export function validateTravelers(
  travelers: unknown,
  expectedCount: number,
): { valid: boolean; errors: FieldErrors; sanitized: TravelerInput[] } {
  const errors: FieldErrors = {};
  const sanitized: TravelerInput[] = [];

  if (!Array.isArray(travelers) || travelers.length !== expectedCount) {
    errors.travelers = `Exactly ${expectedCount} traveler record(s) are required.`;
    return { valid: false, errors, sanitized };
  }

  travelers.forEach((raw, idx) => {
    const item = (raw || {}) as Record<string, unknown>;
    const prefix = `travelers.${idx}`;
    const firstName = String(item.firstName || '').trim();
    const lastName = String(item.lastName || '').trim();
    const dob = String(item.dateOfBirth || '').trim();
    const docType = item.documentType === 'national_id' ? 'national_id' : item.documentType === 'passport' ? 'passport' : '';
    const docNum = String(item.documentNumber || '').trim().toUpperCase();
    const email = String(item.email || '').trim().toLowerCase();
    const phone = String(item.phone || '').trim();

    if (firstName.length < 2 || firstName.length > 60) {
      errors[`${prefix}.firstName`] = 'First name must be 2–60 characters.';
    }
    if (lastName.length < 2 || lastName.length > 60) {
      errors[`${prefix}.lastName`] = 'Last name must be 2–60 characters.';
    }
    if (!isValidIsoDate(dob) || dob >= getTodayIsoDate()) {
      errors[`${prefix}.dateOfBirth`] = 'Enter a valid past date of birth.';
    }
    if (!docType) {
      errors[`${prefix}.documentType`] = 'Document type must be passport or national_id.';
    }
    if (!/^[A-Z0-9-]{5,20}$/.test(docNum)) {
      errors[`${prefix}.documentNumber`] = 'Document number must be 5–20 alphanumeric characters.';
    }
    if (!isValidEmail(email)) {
      errors[`${prefix}.email`] = 'Enter a valid traveler email address.';
    }
    if (phone.length < 7 || phone.length > 24) {
      errors[`${prefix}.phone`] = 'Enter a valid contact phone number.';
    }

    sanitized.push({
      firstName,
      lastName,
      dateOfBirth: dob,
      documentType: (docType || 'passport') as 'passport' | 'national_id',
      documentNumber: docNum,
      email,
      phone,
      outboundSeatId: typeof item.outboundSeatId === 'number' ? item.outboundSeatId : null,
      returnSeatId: typeof item.returnSeatId === 'number' ? item.returnSeatId : null,
    });
  });

  return { valid: Object.keys(errors).length === 0, errors, sanitized };
}
