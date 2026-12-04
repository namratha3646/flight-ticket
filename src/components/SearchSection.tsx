import React, { useState } from 'react';
import { ArrowLeftRight, AlertCircle, Calendar, Users, Search } from 'lucide-react';
import type { Airport, CabinClass, FlightSearchCriteria, TripType } from '../types';
import { addDaysFromToday } from '../lib/format';

interface SearchSectionProps {
  airports: Airport[];
  initialCriteria: FlightSearchCriteria;
  loading: boolean;
  serverFieldErrors?: Record<string, string>;
  serverError?: string | null;
  onSearch: (criteria: FlightSearchCriteria) => void;
  showShowcase: boolean;
}

const FEATURED_DESTINATIONS = [
  {
    origin: 'SFO',
    destination: 'HND',
    title: 'Tokyo Haneda',
    subtitle: 'Nonstop Boeing 787-9 · 10h 45m',
    fareFrom: 'From $740',
    image: '/src/assets/images/dest_tokyo_haneda_1796059162075.jpg',
    alt: 'Tokyo skyline with Mount Fuji at golden hour',
  },
  {
    origin: 'JFK',
    destination: 'LHR',
    title: 'London Heathrow',
    subtitle: 'Nonstop Airbus A350-1000 · 7h 00m',
    fareFrom: 'From $510',
    image: '/src/assets/images/dest_london_heathrow_1796059162116.jpg',
    alt: 'River Thames and London skyline at morning light',
  },
  {
    origin: 'LHR',
    destination: 'ZRH',
    title: 'Zurich & the Alps',
    subtitle: 'Nonstop Airbus A220-300 · 1h 45m',
    fareFrom: 'From $145',
    image: '/src/assets/images/dest_zurich_alps_1796059162630.jpg',
    alt: 'Zurich waterfront and snow-capped Swiss Alps',
  },
];

export function SearchSection({
  airports,
  initialCriteria,
  loading,
  serverFieldErrors = {},
  serverError,
  onSearch,
  showShowcase,
}: SearchSectionProps) {
  const [tripType, setTripType] = useState<TripType>(initialCriteria.tripType);
  const [origin, setOrigin] = useState(initialCriteria.origin);
  const [destination, setDestination] = useState(initialCriteria.destination);
  const [departureDate, setDepartureDate] = useState(initialCriteria.departureDate);
  const [returnDate, setReturnDate] = useState(initialCriteria.returnDate);
  const [passengers, setPassengers] = useState(initialCriteria.passengers);
  const [cabinClass, setCabinClass] = useState<CabinClass>(initialCriteria.cabinClass);
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});

  const errors = { ...localErrors, ...serverFieldErrors };
  const today = addDaysFromToday(0);
  const latestDate = addDaysFromToday(30);

  const validateAndSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!origin) nextErrors.origin = 'Select an origin airport.';
    if (!destination) nextErrors.destination = 'Select a destination airport.';
    if (origin && destination && origin === destination) {
      nextErrors.destination = 'Destination must differ from origin.';
    }
    if (!departureDate) {
      nextErrors.departureDate = 'Select a departure date.';
    } else if (departureDate < today) {
      nextErrors.departureDate = 'Departure date cannot be in the past.';
    } else if (departureDate > latestDate) {
      nextErrors.departureDate = 'Departure date must be within the next 30 days.';
    }
    if (tripType === 'round_trip') {
      if (!returnDate) {
        nextErrors.returnDate = 'Select a return date.';
      } else if (returnDate < departureDate) {
        nextErrors.returnDate = 'Return date must be on or after departure.';
      } else if (returnDate > latestDate) {
        nextErrors.returnDate = 'Return date must be within the next 30 days.';
      }
    }
    if (passengers < 1 || passengers > 6) {
      nextErrors.passengers = 'Choose 1 to 6 passengers.';
    }

    setLocalErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    onSearch({
      tripType,
      origin,
      destination,
      departureDate,
      returnDate: tripType === 'round_trip' ? returnDate : '',
      passengers,
      cabinClass,
    });
  };

  const swapAirports = () => {
    setOrigin(destination);
    setDestination(origin);
    setLocalErrors((prev) => ({ ...prev, destination: '' }));
  };

  const handleQuickRoute = (orig: string, dest: string) => {
    const dep = addDaysFromToday(3);
    const ret = addDaysFromToday(7);
    setOrigin(orig);
    setDestination(dest);
    setDepartureDate(dep);
    setReturnDate(ret);
    setLocalErrors({});
    onSearch({
      tripType,
      origin: orig,
      destination: dest,
      departureDate: dep,
      returnDate: tripType === 'round_trip' ? ret : '',
      passengers,
      cabinClass,
    });
  };

  return (
    <div className="space-y-12">
      {/* Hero Banner + Flight Search Card */}
      <section className="relative bg-slate-900 text-white overflow-hidden">
        <div className="absolute inset-0">
          <img
            src="/src/assets/images/hero_meridian_aviation_1796059161143.jpg"
            alt="Meridian Air widebody aircraft parked at glass international terminal at twilight"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover opacity-55"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/55 to-slate-950/45" />
        </div>

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 pt-10 pb-12 sm:pt-14 sm:pb-16">
          <div className="max-w-2xl mb-8">
            <p className="text-xs font-medium tracking-wide text-slate-300 mb-2">
              Simulated Demonstration Schedule · Transparent Pricing &amp; Seat Control
            </p>
            <h1
              className="font-bold tracking-tight text-white"
              style={{ fontSize: 'clamp(2rem, 3.8vw, 3.25rem)', lineHeight: 1.12 }}
            >
              Clear routes, itemized fares, and verified seat reservations.
            </h1>
          </div>

          {/* Search Form Surface */}
          <form
            onSubmit={validateAndSubmit}
            noValidate
            aria-label="Flight search"
            className="bg-white text-slate-900 rounded-xl border border-slate-200 shadow-lg p-5 sm:p-6"
          >
            {/* Top trip-type segmented control */}
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 mb-5 border-b border-slate-200">
              <div className="inline-flex p-1 bg-slate-100 rounded-lg" role="radiogroup" aria-label="Trip type">
                <button
                  type="button"
                  role="radio"
                  aria-checked={tripType === 'round_trip'}
                  onClick={() => setTripType('round_trip')}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    tripType === 'round_trip' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Round Trip
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={tripType === 'one_way'}
                  onClick={() => setTripType('one_way')}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    tripType === 'one_way' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  One Way
                </button>
              </div>

              <span className="text-xs text-slate-500">
                All routes active today through +30 days (e.g. SFO ↔ JFK, SFO ↔ HND, JFK ↔ LHR, LHR ↔ ZRH)
              </span>
            </div>

            {serverError && (
              <div role="alert" className="mb-4 flex items-center gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{serverError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
              {/* Origin */}
              <div className="md:col-span-3">
                <label htmlFor="search-origin" className="block text-xs font-medium text-slate-700 mb-1.5">
                  From
                </label>
                <select
                  id="search-origin"
                  value={origin}
                  onChange={(e) => {
                    setOrigin(e.target.value);
                    setLocalErrors((p) => ({ ...p, origin: '' }));
                  }}
                  aria-invalid={Boolean(errors.origin)}
                  className="w-full h-11 px-3 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg"
                >
                  {airports.map((a) => (
                    <option key={a.code} value={a.code}>
                      {a.code} — {a.city}
                    </option>
                  ))}
                </select>
                {errors.origin && <p className="mt-1 text-xs text-red-700">{errors.origin}</p>}
              </div>

              {/* Swap Button */}
              <div className="md:col-span-1 flex md:justify-center md:pt-7">
                <button
                  type="button"
                  onClick={swapAirports}
                  aria-label="Swap origin and destination"
                  className="h-10 w-10 inline-flex items-center justify-center border border-slate-300 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors"
                >
                  <ArrowLeftRight className="w-4 h-4" />
                </button>
              </div>

              {/* Destination */}
              <div className="md:col-span-3">
                <label htmlFor="search-destination" className="block text-xs font-medium text-slate-700 mb-1.5">
                  To
                </label>
                <select
                  id="search-destination"
                  value={destination}
                  onChange={(e) => {
                    setDestination(e.target.value);
                    setLocalErrors((p) => ({ ...p, destination: '' }));
                  }}
                  aria-invalid={Boolean(errors.destination)}
                  className="w-full h-11 px-3 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg"
                >
                  {airports.map((a) => (
                    <option key={a.code} value={a.code}>
                      {a.code} — {a.city}
                    </option>
                  ))}
                </select>
                {errors.destination && <p className="mt-1 text-xs text-red-700">{errors.destination}</p>}
              </div>

              {/* Departure Date */}
              <div className={tripType === 'round_trip' ? 'md:col-span-2' : 'md:col-span-3'}>
                <label htmlFor="search-departure" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Departure
                </label>
                <div className="relative">
                  <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-3.5 pointer-events-none" />
                  <input
                    id="search-departure"
                    type="date"
                    min={today}
                    max={latestDate}
                    value={departureDate}
                    onChange={(e) => {
                      setDepartureDate(e.target.value);
                      setLocalErrors((p) => ({ ...p, departureDate: '' }));
                    }}
                    aria-invalid={Boolean(errors.departureDate)}
                    className="w-full h-11 pl-9 pr-3 text-sm tabular-nums border border-slate-300 rounded-lg"
                  />
                </div>
                {errors.departureDate && <p className="mt-1 text-xs text-red-700">{errors.departureDate}</p>}
              </div>

              {/* Return Date */}
              {tripType === 'round_trip' && (
                <div className="md:col-span-3">
                  <label htmlFor="search-return" className="block text-xs font-medium text-slate-700 mb-1.5">
                    Return
                  </label>
                  <div className="relative">
                    <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-3.5 pointer-events-none" />
                    <input
                      id="search-return"
                      type="date"
                      min={departureDate || today}
                      max={latestDate}
                      value={returnDate}
                      onChange={(e) => {
                        setReturnDate(e.target.value);
                        setLocalErrors((p) => ({ ...p, returnDate: '' }));
                      }}
                      aria-invalid={Boolean(errors.returnDate)}
                      className="w-full h-11 pl-9 pr-3 text-sm tabular-nums border border-slate-300 rounded-lg"
                    />
                  </div>
                  {errors.returnDate && <p className="mt-1 text-xs text-red-700">{errors.returnDate}</p>}
                </div>
              )}
            </div>

            <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
              <div className="sm:col-span-3">
                <label htmlFor="search-passengers" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Travelers
                </label>
                <div className="relative">
                  <Users className="w-4 h-4 text-slate-400 absolute left-3 top-3.5 pointer-events-none" />
                  <select
                    id="search-passengers"
                    value={passengers}
                    onChange={(e) => setPassengers(Number(e.target.value))}
                    className="w-full h-11 pl-9 pr-3 text-sm text-slate-900 border border-slate-300 rounded-lg bg-white"
                  >
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <option key={n} value={n}>
                        {n} {n === 1 ? 'Passenger' : 'Passengers'}
                      </option>
                    ))}
                  </select>
                </div>
                {errors.passengers && <p className="mt-1 text-xs text-red-700">{errors.passengers}</p>}
              </div>

              <div className="sm:col-span-4">
                <label htmlFor="search-cabin" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Cabin Class
                </label>
                <select
                  id="search-cabin"
                  value={cabinClass}
                  onChange={(e) => setCabinClass(e.target.value as CabinClass)}
                  className="w-full h-11 px-3 text-sm text-slate-900 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="economy">Economy</option>
                  <option value="premium_economy">Premium Economy</option>
                  <option value="business">Business Class</option>
                  <option value="first">First Class</option>
                </select>
              </div>

              <div className="sm:col-span-5 flex justify-end">
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full sm:w-auto h-11 px-6 inline-flex items-center justify-center gap-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Search className="w-4 h-4" />
                  <span>{loading ? 'Searching Flights...' : 'Search Flights'}</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      </section>

      {/* Curated Routes + Cabin Showcase (shown on initial landing before results) */}
      {showShowcase && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-14 pb-12">
          <section aria-labelledby="featured-routes-heading">
            <div className="flex flex-wrap items-baseline justify-between gap-4 mb-6">
              <div>
                <h2 id="featured-routes-heading" className="text-2xl font-semibold text-slate-900">
                  Direct Demonstration Routes
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  Select any route below to load live schedules, cabin fares, and interactive seat maps.
                </p>
              </div>
              <span className="text-xs text-slate-500">All fares displayed in USD inclusive of taxes</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {FEATURED_DESTINATIONS.map((dest) => (
                <button
                  key={dest.destination}
                  type="button"
                  onClick={() => handleQuickRoute(dest.origin, dest.destination)}
                  className="group text-left bg-white border border-slate-200 rounded-xl overflow-hidden hover:border-slate-300 transition-all hover:-translate-y-0.5"
                >
                  <div className="aspect-[4/3] bg-slate-200 overflow-hidden">
                    <img
                      src={dest.image}
                      alt={dest.alt}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                    />
                  </div>
                  <div className="p-5">
                    <p className="text-xs font-mono text-slate-500">
                      {dest.origin} → {dest.destination} · {dest.fareFrom}
                    </p>
                    <h3 className="text-lg font-semibold text-slate-900 mt-1">{dest.title}</h3>
                    <p className="text-sm text-slate-600 mt-1">{dest.subtitle}</p>
                  </div>
                </button>
              ))}
            </div>
          </section>

          <section
            aria-labelledby="cabin-showcase-heading"
            className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch bg-white border border-slate-200 rounded-xl overflow-hidden"
          >
            <div className="lg:col-span-6 aspect-[4/3] lg:aspect-auto bg-slate-200">
              <img
                src="/src/assets/images/cabin_business_suite_1796059163149.jpg"
                alt="Meridian Air Business Suite interior"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="lg:col-span-6 p-8 flex flex-col justify-center space-y-4">
              <p className="text-xs font-medium text-blue-700">Cabin Standards &amp; Fare Rules</p>
              <h2 id="cabin-showcase-heading" className="text-2xl font-semibold text-slate-900">
                Full price transparency before you enter traveler details.
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Every itinerary displays base fare, government taxes, airport fees, baggage allowances, and exact
                cancellation or change eligibility upfront. Seats are verified atomically during checkout so confirmed
                reservations are never double-assigned.
              </p>
              <div className="pt-2 flex flex-wrap gap-6 text-sm text-slate-700 border-t border-slate-100">
                <div>
                  <span className="block font-semibold text-slate-900">Atomic Seat Lock</span>
                  <span className="text-xs text-slate-500">Transactional SQLite verification</span>
                </div>
                <div>
                  <span className="block font-semibold text-slate-900">Live Fare Recheck</span>
                  <span className="text-xs text-slate-500">Detects changes prior to payment</span>
                </div>
                <div>
                  <span className="block font-semibold text-slate-900">Safe Test Payment</span>
                  <span className="text-xs text-slate-500">Zero raw card storage</span>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
