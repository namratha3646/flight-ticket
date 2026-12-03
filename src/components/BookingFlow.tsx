import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiRequest } from '../lib/api';
import { formatCabin, formatDateShort, formatMoney, formatTime } from '../lib/format';
import type {
  BookingRecord,
  FlightOption,
  FlightSearchCriteria,
  SeatSlot,
  TravelerDraft,
} from '../types';

interface BookingFlowProps {
  criteria: FlightSearchCriteria;
  outbound: FlightOption;
  returnFlight: FlightOption | null;
  onCancelFlow: () => void;
  onOpenAuth: () => void;
  onBookingCompleted: (booking: BookingRecord) => void;
}

const OPTIONAL_SERVICE_LIST = [
  { code: 'extra_bag', label: 'Extra Checked Bag (23 kg)', priceCents: 4500, detail: 'Per traveler' },
  { code: 'priority_boarding', label: 'Priority Boarding & Fast Track', priceCents: 2500, detail: 'Per traveler' },
  { code: 'lounge_access', label: 'Meridian Lounge Pass', priceCents: 6000, detail: 'Per traveler' },
];

type FlowStep = 'extras' | 'travelers' | 'seats' | 'review' | 'payment' | 'confirmation';
const STEP_ORDER: Array<{ key: FlowStep; label: string }> = [
  { key: 'extras', label: '1. Options' },
  { key: 'travelers', label: '2. Travelers' },
  { key: 'seats', label: '3. Seats' },
  { key: 'review', label: '4. Review & Recheck' },
  { key: 'payment', label: '5. Payment' },
  { key: 'confirmation', label: '6. Confirmed' },
];

export function BookingFlow({
  criteria,
  outbound,
  returnFlight,
  onCancelFlow,
  onOpenAuth,
  onBookingCompleted,
}: BookingFlowProps) {
  const { user, token } = useAuth();
  const [step, setStep] = useState<FlowStep>('extras');
  const [selectedServices, setSelectedServices] = useState<string[]>([]);

  const [travelers, setTravelers] = useState<TravelerDraft[]>(() =>
    Array.from({ length: criteria.passengers }, (_, i) => ({
      firstName: i === 0 && user ? user.fullName.split(' ')[0] || '' : '',
      lastName: i === 0 && user ? user.fullName.split(' ').slice(1).join(' ') || '' : '',
      dateOfBirth: '1992-04-12',
      documentType: 'passport',
      documentNumber: '',
      email: i === 0 && user ? user.email : '',
      phone: i === 0 && user ? user.phone || '+1-415-555-0100' : '',
      outboundSeatId: null,
      outboundSeatNumber: null,
      outboundSeatFeeCents: 0,
      returnSeatId: null,
      returnSeatNumber: null,
      returnSeatFeeCents: 0,
    })),
  );
  const [travelerErrors, setTravelerErrors] = useState<Record<string, string>>({});

  // Seat maps
  const [outboundSeats, setOutboundSeats] = useState<SeatSlot[]>([]);
  const [returnSeats, setReturnSeats] = useState<SeatSlot[]>([]);
  const [seatsLoading, setSeatsLoading] = useState(false);
  const [activeTravelerIdx, setActiveTravelerIdx] = useState(0);
  const [activeSeatLeg, setActiveSeatLeg] = useState<'outbound' | 'return'>('outbound');

  // Recheck & Fare tracking (FR-12)
  const [outboundFareVersion, setOutboundFareVersion] = useState(outbound.fareVersion);
  const [returnFareVersion, setReturnFareVersion] = useState<number | null>(returnFlight ? returnFlight.fareVersion : null);
  const [recheckPricing, setRecheckPricing] = useState<{
    subtotalCents: number;
    taxesFeesCents: number;
    optionalServicesCents: number;
    totalCents: number;
  } | null>(null);
  const [recheckWarning, setRecheckWarning] = useState<string | null>(null);
  const [rechecking, setRechecking] = useState(false);

  // Payment & Idempotency
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [cardBrand, setCardBrand] = useState('Visa');
  const [cardLast4, setCardLast4] = useState('4242');
  const [simulatedOutcome, setSimulatedOutcome] = useState<'approve' | 'decline' | 'cancel' | 'timeout' | 'db_error'>('approve');
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [failedBooking, setFailedBooking] = useState<BookingRecord | null>(null);
  const [confirmedBooking, setConfirmedBooking] = useState<BookingRecord | null>(null);

  // Prefill traveler 0 if user signs in mid-flow
  useEffect(() => {
    if (user) {
      setTravelers((prev) =>
        prev.map((t, idx) =>
          idx === 0 && !t.email
            ? {
                ...t,
                firstName: t.firstName || user.fullName.split(' ')[0] || '',
                lastName: t.lastName || user.fullName.split(' ').slice(1).join(' ') || '',
                email: user.email,
                phone: t.phone || user.phone || '+1-415-555-0100',
              }
            : t,
        ),
      );
    }
  }, [user]);

  // Load seats when entering seat step
  useEffect(() => {
    if (step !== 'seats') return;
    let active = true;
    setSeatsLoading(true);
    Promise.all([
      apiRequest<{ seats: SeatSlot[] }>(`/api/flights/${outbound.scheduleId}/details?cabinClass=${criteria.cabinClass}`),
      returnFlight
        ? apiRequest<{ seats: SeatSlot[] }>(`/api/flights/${returnFlight.scheduleId}/details?cabinClass=${criteria.cabinClass}`)
        : Promise.resolve({ seats: [] }),
    ])
      .then(([outRes, retRes]) => {
        if (!active) return;
        setOutboundSeats(outRes.seats);
        setReturnSeats(retRes.seats);
      })
      .finally(() => {
        if (active) setSeatsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [step, outbound.scheduleId, returnFlight, criteria.cabinClass]);

  const computedSummary = useMemo(() => {
    const pax = criteria.passengers;
    const outBase = outbound.baseFareCents * pax;
    const retBase = returnFlight ? returnFlight.baseFareCents * pax : 0;
    const outTax = (outbound.taxesCents + outbound.feesCents) * pax;
    const retTax = returnFlight ? (returnFlight.taxesCents + returnFlight.feesCents) * pax : 0;

    const servicesTotal = selectedServices.reduce((acc, code) => {
      const item = OPTIONAL_SERVICE_LIST.find((s) => s.code === code);
      return acc + (item ? item.priceCents * pax : 0);
    }, 0);

    const seatFees = travelers.reduce(
      (acc, t) => acc + (t.outboundSeatFeeCents || 0) + (t.returnSeatFeeCents || 0),
      0,
    );

    const subtotalCents = outBase + retBase;
    const taxesFeesCents = outTax + retTax;
    const optionalServicesCents = servicesTotal + seatFees;
    const totalCents = subtotalCents + taxesFeesCents + optionalServicesCents;

    return recheckPricing || { subtotalCents, taxesFeesCents, optionalServicesCents, totalCents };
  }, [criteria.passengers, outbound, returnFlight, selectedServices, travelers, recheckPricing]);

  const toggleService = (code: string) => {
    setRecheckPricing(null);
    setSelectedServices((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));
  };

  const validateTravelerStep = (): boolean => {
    const errs: Record<string, string> = {};
    travelers.forEach((t, idx) => {
      if (t.firstName.trim().length < 2) errs[`${idx}.firstName`] = 'Required (2+ chars).';
      if (t.lastName.trim().length < 2) errs[`${idx}.lastName`] = 'Required (2+ chars).';
      if (!t.dateOfBirth) errs[`${idx}.dateOfBirth`] = 'Date of birth required.';
      if (!/^[A-Za-z0-9-]{5,20}$/.test(t.documentNumber.trim())) {
        errs[`${idx}.documentNumber`] = 'Enter 5–20 alphanumeric characters.';
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t.email.trim())) {
        errs[`${idx}.email`] = 'Valid email required.';
      }
      if (t.phone.trim().length < 7) errs[`${idx}.phone`] = 'Valid phone required.';
    });
    setTravelerErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const assignSeat = (seat: SeatSlot) => {
    if (seat.status !== 'available') return;
    setRecheckPricing(null);
    setTravelers((prev) =>
      prev.map((t, idx) => {
        if (idx === activeTravelerIdx) {
          if (activeSeatLeg === 'outbound') {
            return { ...t, outboundSeatId: seat.id, outboundSeatNumber: seat.seatNumber, outboundSeatFeeCents: seat.extraFeeCents };
          }
          return { ...t, returnSeatId: seat.id, returnSeatNumber: seat.seatNumber, returnSeatFeeCents: seat.extraFeeCents };
        }
        // Clear seat if previously held by another traveler in this booking
        if (activeSeatLeg === 'outbound' && t.outboundSeatId === seat.id) {
          return { ...t, outboundSeatId: null, outboundSeatNumber: null, outboundSeatFeeCents: 0 };
        }
        if (activeSeatLeg === 'return' && t.returnSeatId === seat.id) {
          return { ...t, returnSeatId: null, returnSeatNumber: null, returnSeatFeeCents: 0 };
        }
        return t;
      }),
    );
  };

  const runLiveRecheck = async (): Promise<boolean> => {
    if (!token) {
      onOpenAuth();
      return false;
    }
    setRechecking(true);
    setRecheckWarning(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        pricing: {
          subtotalCents: number;
          taxesFeesCents: number;
          optionalServicesCents: number;
          totalCents: number;
          fareVersions: { outbound: number; inbound: number | null };
        };
      }>('/api/bookings/recheck', {
        method: 'POST',
        token,
        body: {
          tripType: criteria.tripType,
          outboundScheduleId: outbound.scheduleId,
          returnScheduleId: returnFlight?.scheduleId || null,
          cabinClass: criteria.cabinClass,
          passengerCount: criteria.passengers,
          optionalServices: selectedServices,
          outboundSeatIds: travelers.map((t) => t.outboundSeatId),
          returnSeatIds: travelers.map((t) => t.returnSeatId),
          expectedTotalCents: computedSummary.totalCents,
          expectedOutboundFareVersion: outboundFareVersion,
          expectedReturnFareVersion: returnFareVersion,
        },
      });

      setRecheckPricing(res.pricing);
      setOutboundFareVersion(res.pricing.fareVersions.outbound);
      setReturnFareVersion(res.pricing.fareVersions.inbound);
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        if (err.code === 'FARE_CHANGED' && err.data?.updatedPricing) {
          const upd = err.data.updatedPricing;
          setRecheckPricing(upd);
          setOutboundFareVersion(upd.fareVersions.outbound);
          setReturnFareVersion(upd.fareVersions.inbound);
          setRecheckWarning(
            `${err.message} Updated total is ${formatMoney(upd.totalCents)}. Please review before proceeding to payment.`,
          );
          return false;
        }
        setRecheckWarning(err.message);
        return false;
      }
      setRecheckWarning(err instanceof Error ? err.message : 'Unable to verify flight availability.');
      return false;
    } finally {
      setRechecking(false);
    }
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      onOpenAuth();
      return;
    }
    setSubmittingPayment(true);
    setPaymentError(null);

    try {
      let bookingResult: { booking: BookingRecord };
      if (failedBooking) {
        // Retry existing payment_failed booking with a fresh retry idempotency key
        bookingResult = await apiRequest<{ booking: BookingRecord }>(
          `/api/bookings/${failedBooking.id}/retry-payment`,
          {
            method: 'POST',
            token,
            body: {
              idempotencyKey,
              simulatedOutcome,
            },
          },
        );
      } else {
        bookingResult = await apiRequest<{ booking: BookingRecord }>('/api/bookings/checkout', {
          method: 'POST',
          token,
          body: {
            idempotencyKey,
            tripType: criteria.tripType,
            outboundScheduleId: outbound.scheduleId,
            returnScheduleId: returnFlight?.scheduleId || null,
            cabinClass: criteria.cabinClass,
            passengerCount: criteria.passengers,
            optionalServices: selectedServices,
            expectedTotalCents: computedSummary.totalCents,
            simulatedOutcome,
            paymentToken: { cardBrand, cardLast4 },
            travelers: travelers.map((t) => ({
              firstName: t.firstName.trim(),
              lastName: t.lastName.trim(),
              dateOfBirth: t.dateOfBirth,
              documentType: t.documentType,
              documentNumber: t.documentNumber.trim(),
              email: t.email.trim(),
              phone: t.phone.trim(),
              outboundSeatId: t.outboundSeatId,
              returnSeatId: t.returnSeatId,
            })),
          },
        });
      }

      setConfirmedBooking(bookingResult.booking);
      setFailedBooking(null);
      setStep('confirmation');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.data?.booking) {
          setFailedBooking(err.data.booking as BookingRecord);
        }
        if (err.code === 'FARE_CHANGED' && err.data?.updatedPricing) {
          setRecheckPricing(err.data.updatedPricing);
          setRecheckWarning(err.message);
          setStep('review');
        }
        setPaymentError(err.message);
      } else {
        setPaymentError('Network or server error occurred. Please safely retry.');
      }
    } finally {
      setSubmittingPayment(false);
    }
  };

  const activeSeatsList = activeSeatLeg === 'outbound' ? outboundSeats : returnSeats;

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6" aria-label="Booking checkout">
      {/* Step Header & Progress */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <button
            type="button"
            onClick={onCancelFlow}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Search Results</span>
          </button>
          <span className="text-xs text-slate-500 font-mono">
            {outbound.originCode} → {outbound.destinationCode}
            {returnFlight ? ` → ${returnFlight.destinationCode}` : ''} · {criteria.passengers} Traveler(s)
          </span>
        </div>

        <nav aria-label="Checkout progress" className="grid grid-cols-2 sm:grid-cols-6 gap-2 pt-4">
          {STEP_ORDER.map((s) => {
            const currentIdx = STEP_ORDER.findIndex((x) => x.key === step);
            const itemIdx = STEP_ORDER.findIndex((x) => x.key === s.key);
            const active = s.key === step;
            const done = itemIdx < currentIdx;
            return (
              <div
                key={s.key}
                className={`px-3 py-2 rounded-lg text-xs font-medium border ${
                  active
                    ? 'bg-blue-700 text-white border-blue-700'
                    : done
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-500 border-slate-200'
                }`}
              >
                {s.label}
              </div>
            );
          })}
        </nav>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main Step Area */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          {/* STEP 1: Optional Services */}
          {step === 'extras' && (
            <div className="space-y-5">
              <div>
                <h2 className="text-xl font-semibold text-slate-900">Itinerary &amp; Optional Services</h2>
                <p className="text-sm text-slate-600 mt-1">
                  Review your selected flight(s) and add optional travel services before entering passenger details.
                </p>
              </div>

              <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl">
                {OPTIONAL_SERVICE_LIST.map((svc) => {
                  const checked = selectedServices.includes(svc.code);
                  return (
                    <label
                      key={svc.code}
                      className="flex items-center justify-between gap-4 p-4 cursor-pointer hover:bg-slate-50"
                    >
                      <div className="flex items-start gap-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleService(svc.code)}
                          className="mt-1"
                        />
                        <div>
                          <div className="text-sm font-medium text-slate-900">{svc.label}</div>
                          <div className="text-xs text-slate-500">{svc.detail}</div>
                        </div>
                      </div>
                      <span className="text-sm font-mono tabular-nums text-slate-900">
                        +{formatMoney(svc.priceCents * criteria.passengers)}
                      </span>
                    </label>
                  );
                })}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setStep('travelers')}
                  className="px-5 py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
                >
                  Continue to Traveler Details
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: Travelers */}
          {step === 'travelers' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-semibold text-slate-900">
                  Traveler Details ({criteria.passengers} {criteria.passengers === 1 ? 'Passenger' : 'Passengers'})
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  Enter names matching government travel documents. Only fields required for boarding are collected.
                </p>
              </div>

              {travelers.map((t, idx) => (
                <fieldset key={idx} className="p-4 border border-slate-200 rounded-xl space-y-4">
                  <legend className="px-2 text-sm font-semibold text-slate-900">Traveler {idx + 1}</legend>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor={`t-${idx}-fn`} className="block text-xs font-medium text-slate-700 mb-1">
                        First Name
                      </label>
                      <input
                        id={`t-${idx}-fn`}
                        type="text"
                        value={t.firstName}
                        onChange={(e) =>
                          setTravelers((p) => p.map((x, i) => (i === idx ? { ...x, firstName: e.target.value } : x)))
                        }
                        className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
                      />
                      {travelerErrors[`${idx}.firstName`] && (
                        <p className="mt-1 text-xs text-red-700">{travelerErrors[`${idx}.firstName`]}</p>
                      )}
                    </div>
                    <div>
                      <label htmlFor={`t-${idx}-ln`} className="block text-xs font-medium text-slate-700 mb-1">
                        Last Name
                      </label>
                      <input
                        id={`t-${idx}-ln`}
                        type="text"
                        value={t.lastName}
                        onChange={(e) =>
                          setTravelers((p) => p.map((x, i) => (i === idx ? { ...x, lastName: e.target.value } : x)))
                        }
                        className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
                      />
                      {travelerErrors[`${idx}.lastName`] && (
                        <p className="mt-1 text-xs text-red-700">{travelerErrors[`${idx}.lastName`]}</p>
                      )}
                    </div>
                    <div>
                      <label htmlFor={`t-${idx}-dob`} className="block text-xs font-medium text-slate-700 mb-1">
                        Date of Birth
                      </label>
                      <input
                        id={`t-${idx}-dob`}
                        type="date"
                        value={t.dateOfBirth}
                        onChange={(e) =>
                          setTravelers((p) => p.map((x, i) => (i === idx ? { ...x, dateOfBirth: e.target.value } : x)))
                        }
                        className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg tabular-nums"
                      />
                      {travelerErrors[`${idx}.dateOfBirth`] && (
                        <p className="mt-1 text-xs text-red-700">{travelerErrors[`${idx}.dateOfBirth`]}</p>
                      )}
                    </div>
                    <div>
                      <label htmlFor={`t-${idx}-doctype`} className="block text-xs font-medium text-slate-700 mb-1">
                        Document Type
                      </label>
                      <select
                        id={`t-${idx}-doctype`}
                        value={t.documentType}
                        onChange={(e) =>
                          setTravelers((p) =>
                            p.map((x, i) =>
                              i === idx ? { ...x, documentType: e.target.value as 'passport' | 'national_id' } : x,
                            ),
                          )
                        }
                        className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="passport">Passport</option>
                        <option value="national_id">National ID</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor={`t-${idx}-docnum`} className="block text-xs font-medium text-slate-700 mb-1">
                        Document Number
                      </label>
                      <input
                        id={`t-${idx}-docnum`}
                        type="text"
                        placeholder="e.g. US8829410"
                        value={t.documentNumber}
                        onChange={(e) =>
                          setTravelers((p) =>
                            p.map((x, i) => (i === idx ? { ...x, documentNumber: e.target.value } : x)),
                          )
                        }
                        className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                      {travelerErrors[`${idx}.documentNumber`] && (
                        <p className="mt-1 text-xs text-red-700">{travelerErrors[`${idx}.documentNumber`]}</p>
                      )}
                    </div>
                    <div>
                      <label htmlFor={`t-${idx}-email`} className="block text-xs font-medium text-slate-700 mb-1">
                        Email
                      </label>
                      <input
                        id={`t-${idx}-email`}
                        type="email"
                        value={t.email}
                        onChange={(e) =>
                          setTravelers((p) => p.map((x, i) => (i === idx ? { ...x, email: e.target.value } : x)))
                        }
                        className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
                      />
                      {travelerErrors[`${idx}.email`] && (
                        <p className="mt-1 text-xs text-red-700">{travelerErrors[`${idx}.email`]}</p>
                      )}
                    </div>
                    <div>
                      <label htmlFor={`t-${idx}-phone`} className="block text-xs font-medium text-slate-700 mb-1">
                        Phone
                      </label>
                      <input
                        id={`t-${idx}-phone`}
                        type="tel"
                        value={t.phone}
                        onChange={(e) =>
                          setTravelers((p) => p.map((x, i) => (i === idx ? { ...x, phone: e.target.value } : x)))
                        }
                        className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
                      />
                      {travelerErrors[`${idx}.phone`] && (
                        <p className="mt-1 text-xs text-red-700">{travelerErrors[`${idx}.phone`]}</p>
                      )}
                    </div>
                  </div>
                </fieldset>
              ))}

              <div className="flex justify-between">
                <button
                  type="button"
                  onClick={() => setStep('extras')}
                  className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (validateTravelerStep()) setStep('seats');
                  }}
                  className="px-5 py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
                >
                  Continue to Seat Selection
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: Interactive Seat Selection */}
          {step === 'seats' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-semibold text-slate-900">Seat Selection</h2>
                  <p className="text-sm text-slate-600 mt-1">
                    Select seats for each traveler or continue without pre-selection.
                  </p>
                </div>

                {returnFlight && (
                  <div className="inline-flex p-1 bg-slate-100 rounded-lg text-xs font-medium">
                    <button
                      type="button"
                      onClick={() => setActiveSeatLeg('outbound')}
                      className={`px-3 py-1.5 rounded-md ${activeSeatLeg === 'outbound' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
                    >
                      Outbound ({outbound.flightNumber})
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveSeatLeg('return')}
                      className={`px-3 py-1.5 rounded-md ${activeSeatLeg === 'return' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
                    >
                      Return ({returnFlight.flightNumber})
                    </button>
                  </div>
                )}
              </div>

              {/* Traveler selector */}
              <div className="flex flex-wrap gap-2">
                {travelers.map((t, idx) => {
                  const seatLabel = activeSeatLeg === 'outbound' ? t.outboundSeatNumber : t.returnSeatNumber;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setActiveTravelerIdx(idx)}
                      className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                        activeTravelerIdx === idx
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {t.firstName || `Traveler ${idx + 1}`}: {seatLabel ? `Seat ${seatLabel}` : 'Unassigned'}
                    </button>
                  );
                })}
              </div>

              {/* Seat Legend */}
              <div className="flex flex-wrap items-center gap-5 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-4 h-4 rounded border border-slate-300 bg-white inline-block" /> Available
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-4 h-4 rounded bg-blue-700 inline-block" /> Your Selection
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-4 h-4 rounded bg-slate-200 inline-block" /> Occupied / Blocked
                </span>
              </div>

              {seatsLoading ? (
                <div className="h-48 bg-slate-100 rounded-xl animate-pulse" />
              ) : (
                <div className="grid grid-cols-4 sm:grid-cols-6 gap-2.5 p-4 bg-slate-50 border border-slate-200 rounded-xl">
                  {activeSeatsList.map((seat) => {
                    const selectedByIdx = travelers.findIndex((t) =>
                      activeSeatLeg === 'outbound' ? t.outboundSeatId === seat.id : t.returnSeatId === seat.id,
                    );
                    const isMine = selectedByIdx >= 0;
                    const unavailable = seat.status !== 'available';

                    return (
                      <button
                        key={seat.id}
                        type="button"
                        disabled={unavailable}
                        onClick={() => assignSeat(seat)}
                        className={`p-2.5 rounded-lg text-center border transition-colors ${
                          unavailable
                            ? 'bg-slate-200 border-slate-200 text-slate-400 cursor-not-allowed'
                            : isMine
                              ? 'bg-blue-700 border-blue-700 text-white'
                              : 'bg-white border-slate-300 text-slate-900 hover:border-blue-600'
                        }`}
                      >
                        <div className="text-xs font-mono font-semibold">{seat.seatNumber}</div>
                        <div className="text-[11px] opacity-80">
                          {seat.extraFeeCents > 0 ? `+${formatMoney(seat.extraFeeCents)}` : seat.seatType}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex justify-between">
                <button
                  type="button"
                  onClick={() => setStep('travelers')}
                  className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setStep('review');
                    if (token) {
                      await runLiveRecheck();
                    }
                  }}
                  className="px-5 py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
                >
                  Review &amp; Recheck Availability
                </button>
              </div>
            </div>
          )}

          {/* STEP 4: Review & Live Recheck */}
          {step === 'review' && (
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-xl font-semibold text-slate-900">Review Itinerary &amp; Fare Rules</h2>
                  <p className="text-sm text-slate-600 mt-1">
                    Confirm traveler details, seat assignments, fare rules, and live availability before payment.
                  </p>
                </div>
                {token && (
                  <button
                    type="button"
                    disabled={rechecking}
                    onClick={runLiveRecheck}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${rechecking ? 'animate-spin' : ''}`} />
                    <span>Recheck Price</span>
                  </button>
                )}
              </div>

              {!user && (
                <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between gap-4">
                  <div className="text-sm text-amber-900">
                    Sign in or create a passenger account to lock inventory and complete your reservation.
                  </div>
                  <button
                    type="button"
                    onClick={onOpenAuth}
                    className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap"
                  >
                    Sign In to Continue
                  </button>
                </div>
              )}

              {recheckWarning && (
                <div role="alert" className="p-4 bg-amber-50 border border-amber-300 rounded-xl flex items-start gap-3 text-sm text-amber-950">
                  <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-700" />
                  <div>
                    <p className="font-semibold">Availability or Fare Update Detected</p>
                    <p className="mt-1">{recheckWarning}</p>
                  </div>
                </div>
              )}

              <div className="border border-slate-200 rounded-xl divide-y divide-slate-200 text-sm">
                <div className="p-4">
                  <h3 className="font-semibold text-slate-900 mb-2">Travelers &amp; Assigned Seats</h3>
                  <ul className="space-y-1.5 text-slate-700">
                    {travelers.map((t, i) => (
                      <li key={i} className="flex flex-wrap justify-between gap-2">
                        <span>
                          {t.firstName} {t.lastName} ({t.documentType.toUpperCase()} {t.documentNumber})
                        </span>
                        <span className="font-mono text-xs text-slate-600">
                          Outbound: {t.outboundSeatNumber || 'Auto'}
                          {returnFlight ? ` · Return: ${t.returnSeatNumber || 'Auto'}` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="p-4">
                  <h3 className="font-semibold text-slate-900 mb-1">Fare Restrictions &amp; Baggage</h3>
                  <p className="text-xs text-slate-600">{outbound.baggageAllowance}</p>
                  <p className="text-xs text-slate-600 mt-1">{outbound.fareRules}</p>
                </div>
              </div>

              <div className="flex justify-between">
                <button
                  type="button"
                  onClick={() => setStep('seats')}
                  className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={rechecking}
                  onClick={async () => {
                    if (!token) {
                      onOpenAuth();
                      return;
                    }
                    const ok = await runLiveRecheck();
                    if (ok) {
                      setPaymentError(null);
                      setStep('payment');
                    }
                  }}
                  className="px-5 py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
                >
                  {rechecking ? 'Verifying Inventory...' : 'Proceed to Payment'}
                </button>
              </div>
            </div>
          )}

          {/* STEP 5: Payment (Test-Mode Simulator) */}
          {step === 'payment' && (
            <form onSubmit={handleCheckout} className="space-y-5">
              <div className="p-4 bg-slate-900 text-white rounded-xl flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 mt-0.5 text-blue-400 shrink-0" />
                <div className="text-xs space-y-1">
                  <p className="font-semibold text-sm">Test-Mode Payment Simulator (No Real Charges)</p>
                  <p className="text-slate-300">
                    No external Stripe API key is active. Card details are tokenized client-side into brand and last-4
                    digits only — raw card numbers and CVV codes are never transmitted or stored.
                  </p>
                </div>
              </div>

              {paymentError && (
                <div role="alert" className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3 text-sm text-red-900">
                  <XCircle className="w-5 h-5 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Payment Not Completed</p>
                    <p className="mt-1">{paymentError}</p>
                    {failedBooking && (
                      <p className="mt-1 text-xs text-red-800">
                        Draft reference <span className="font-mono">{failedBooking.booking_ref}</span> is preserved as{' '}
                        <strong>payment_failed</strong>. Select &ldquo;Approve Payment&rdquo; and retry safely without
                        creating a duplicate booking.
                      </p>
                    )}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="pay-brand" className="block text-xs font-medium text-slate-700 mb-1">
                    Simulated Card Brand
                  </label>
                  <select
                    id="pay-brand"
                    value={cardBrand}
                    onChange={(e) => setCardBrand(e.target.value)}
                    className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Visa">Visa (Test Token)</option>
                    <option value="Mastercard">Mastercard (Test Token)</option>
                    <option value="Amex">American Express (Test Token)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="pay-last4" className="block text-xs font-medium text-slate-700 mb-1">
                    Tokenized Last 4 Digits
                  </label>
                  <input
                    id="pay-last4"
                    type="text"
                    maxLength={4}
                    pattern="\d{4}"
                    value={cardLast4}
                    onChange={(e) => setCardLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="pay-outcome" className="block text-xs font-medium text-slate-700 mb-1">
                  Simulated Gateway Outcome (Evaluation Control)
                </label>
                <select
                  id="pay-outcome"
                  value={simulatedOutcome}
                  onChange={(e) => {
                    setSimulatedOutcome(e.target.value as any);
                    if (failedBooking) {
                      setIdempotencyKey(crypto.randomUUID());
                    }
                  }}
                  className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="approve">Approve Payment (Success)</option>
                  <option value="decline">Decline Payment (Insufficient Funds)</option>
                  <option value="cancel">Cancel Authorization</option>
                  <option value="timeout">Gateway Timeout (504)</option>
                  <option value="db_error">Simulated Transaction Error (Rollback)</option>
                </select>
              </div>

              <div className="text-xs text-slate-500 font-mono">
                Idempotency Key: {idempotencyKey}
              </div>

              <div className="flex justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep('review')}
                  className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={submittingPayment}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>
                    {submittingPayment
                      ? 'Processing...'
                      : failedBooking
                        ? `Retry Payment (${formatMoney(computedSummary.totalCents)})`
                        : `Pay ${formatMoney(computedSummary.totalCents)} (Test Mode)`}
                  </span>
                </button>
              </div>
            </form>
          )}

          {/* STEP 6: Confirmation */}
          {step === 'confirmation' && confirmedBooking && (
            <div className="space-y-6">
              <div className="p-5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-3">
                <CheckCircle2 className="w-6 h-6 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-xl font-semibold text-emerald-950">Booking Confirmed</h2>
                  <p className="text-sm text-emerald-900 mt-1">
                    Reference <span className="font-mono font-bold">{confirmedBooking.booking_ref}</span> is confirmed.
                    A simulated email confirmation has been logged in your Notification Center.
                  </p>
                </div>
              </div>

              <div className="border border-slate-200 rounded-xl p-5 space-y-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-600">Booking Reference</span>
                  <span className="font-mono font-semibold text-slate-900">{confirmedBooking.booking_ref}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Outbound Flight</span>
                  <span className="font-mono text-slate-900">
                    {confirmedBooking.out_flight_number} · {confirmedBooking.out_origin} → {confirmedBooking.out_destination}
                  </span>
                </div>
                {confirmedBooking.ret_flight_number && (
                  <div className="flex justify-between">
                    <span className="text-slate-600">Return Flight</span>
                    <span className="font-mono text-slate-900">
                      {confirmedBooking.ret_flight_number} · {confirmedBooking.ret_origin} → {confirmedBooking.ret_destination}
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-600">Total Paid (Test Mode)</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {formatMoney(confirmedBooking.total_cents)}
                  </span>
                </div>
              </div>

              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => onBookingCompleted(confirmedBooking)}
                  className="px-5 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                >
                  View in My Bookings
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right Sticky Fare Summary */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-4 lg:sticky lg:top-24">
          <h3 className="text-base font-semibold text-slate-900">Fare Summary</h3>
          <div className="space-y-2 text-xs text-slate-600 pb-3 border-b border-slate-200">
            <div>
              <div className="font-semibold text-slate-900">
                {outbound.originCode} → {outbound.destinationCode} ({outbound.flightNumber})
              </div>
              <div>
                {formatDateShort(outbound.travelDate)} · {formatTime(outbound.departureTime)} –{' '}
                {formatTime(outbound.arrivalTime)}
              </div>
            </div>
            {returnFlight && (
              <div className="pt-2">
                <div className="font-semibold text-slate-900">
                  {returnFlight.originCode} → {returnFlight.destinationCode} ({returnFlight.flightNumber})
                </div>
                <div>
                  {formatDateShort(returnFlight.travelDate)} · {formatTime(returnFlight.departureTime)} –{' '}
                  {formatTime(returnFlight.arrivalTime)}
                </div>
              </div>
            )}
          </div>

          <div className="space-y-2 text-sm tabular-nums">
            <div className="flex justify-between text-slate-700">
              <span>Base Fare ({criteria.passengers}× {formatCabin(criteria.cabinClass)})</span>
              <span className="font-mono">{formatMoney(computedSummary.subtotalCents)}</span>
            </div>
            <div className="flex justify-between text-slate-700">
              <span>Taxes &amp; Carrier Fees</span>
              <span className="font-mono">{formatMoney(computedSummary.taxesFeesCents)}</span>
            </div>
            <div className="flex justify-between text-slate-700">
              <span>Seats &amp; Optional Services</span>
              <span className="font-mono">{formatMoney(computedSummary.optionalServicesCents)}</span>
            </div>
            <div className="pt-3 border-t border-slate-200 flex justify-between font-semibold text-slate-900 text-base">
              <span>Total (USD)</span>
              <span className="font-mono">{formatMoney(computedSummary.totalCents)}</span>
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}
