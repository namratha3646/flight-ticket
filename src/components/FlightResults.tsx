import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Plane, AlertCircle, Check } from 'lucide-react';
import type { FlightOption, FlightSearchCriteria } from '../types';
import { formatCabin, formatDateShort, formatDuration, formatMoney, formatTime } from '../lib/format';

interface FlightResultsProps {
  criteria: FlightSearchCriteria;
  outbound: FlightOption[];
  returnFlights: FlightOption[];
  loading: boolean;
  error: string | null;
  selectedOutbound: FlightOption | null;
  selectedReturn: FlightOption | null;
  onSelectOutbound: (flight: FlightOption) => void;
  onSelectReturn: (flight: FlightOption) => void;
  onProceedToBooking: () => void;
  onResetFilters?: () => void;
}

type SortKey = 'price_asc' | 'price_desc' | 'dep_asc' | 'dur_asc';

export function FlightResults({
  criteria,
  outbound,
  returnFlights,
  loading,
  error,
  selectedOutbound,
  selectedReturn,
  onSelectOutbound,
  onSelectReturn,
  onProceedToBooking,
}: FlightResultsProps) {
  const [sortBy, setSortBy] = useState<SortKey>('price_asc');
  const [stopsFilter, setStopsFilter] = useState<'all' | '0' | '1'>('all');
  const [airlineFilter, setAirlineFilter] = useState<string>('all');
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const allAirlines = useMemo(() => {
    const names = new Set<string>();
    outbound.forEach((f) => names.add(f.airlineName));
    return Array.from(names);
  }, [outbound]);

  const filterAndSort = (list: FlightOption[]) => {
    return list
      .filter((f) => {
        if (stopsFilter === '0' && f.stops !== 0) return false;
        if (stopsFilter === '1' && f.stops > 1) return false;
        if (airlineFilter !== 'all' && f.airlineName !== airlineFilter) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'price_asc') return a.totalPerPassengerCents - b.totalPerPassengerCents;
        if (sortBy === 'price_desc') return b.totalPerPassengerCents - a.totalPerPassengerCents;
        if (sortBy === 'dep_asc') return a.departureTime.localeCompare(b.departureTime);
        return a.durationMinutes - b.durationMinutes;
      });
  };

  const filteredOutbound = useMemo(() => filterAndSort(outbound), [outbound, stopsFilter, airlineFilter, sortBy]);
  const filteredReturn = useMemo(() => filterAndSort(returnFlights), [returnFlights, stopsFilter, airlineFilter, sortBy]);

  if (loading) {
    return (
      <section className="max-w-7xl mx-auto px-4 sm:px-6 pb-16" aria-busy="true" aria-label="Loading flight results">
        <div className="space-y-4">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-32 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section className="max-w-7xl mx-auto px-4 sm:px-6 pb-16">
        <div role="alert" className="p-6 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3 text-red-900">
          <AlertCircle className="w-5 h-5 mt-0.5 shrink-0" />
          <div>
            <h2 className="font-semibold text-base">Unable to load flight results</h2>
            <p className="text-sm mt-1">{error}</p>
          </div>
        </div>
      </section>
    );
  }

  const readyToContinue =
    criteria.tripType === 'one_way' ? Boolean(selectedOutbound) : Boolean(selectedOutbound && selectedReturn);

  const renderLegList = (
    title: string,
    flights: FlightOption[],
    selected: FlightOption | null,
    onSelect: (f: FlightOption) => void,
  ) => (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between">
        <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
        <span className="text-xs text-slate-500 tabular-nums">{flights.length} option(s) matching filters</span>
      </div>

      {flights.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
          <Plane className="w-7 h-7 text-slate-400 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-slate-900">No matching flights found</h3>
          <p className="text-sm text-slate-600 mt-1 max-w-md mx-auto">
            Try adjusting your stopover or airline filters, or search another date within the next 30 days for routes like
            SFO → JFK, SFO → HND, JFK → LHR, or LHR → ZRH.
          </p>
          {(stopsFilter !== 'all' || airlineFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setStopsFilter('all');
                setAirlineFilter('all');
              }}
              className="mt-4 px-4 py-2 text-sm font-medium text-blue-700 border border-blue-200 rounded-lg hover:bg-blue-50"
            >
              Reset Filters
            </button>
          )}
        </div>
      ) : (
        flights.map((f) => {
          const isSelected = selected?.scheduleId === f.scheduleId;
          const isExpanded = expandedId === f.scheduleId;
          const totalForGroup = f.totalPerPassengerCents * criteria.passengers;

          return (
            <article
              key={f.scheduleId}
              className={`bg-white rounded-xl border transition-colors ${
                isSelected ? 'border-blue-700 ring-1 ring-blue-700' : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                <div className="space-y-2 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                    <span className="font-semibold text-slate-900">{f.airlineName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{f.flightNumber}</span>
                    <span aria-hidden="true">·</span>
                    <span>{f.aircraftType}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatCabin(f.cabinClass)}</span>
                  </div>

                  <div className="flex items-center gap-6 pt-1">
                    <div>
                      <div className="text-xl font-semibold font-mono tabular-nums text-slate-900">
                        {formatTime(f.departureTime)}
                      </div>
                      <div className="text-xs font-mono text-slate-600">{f.originCode}</div>
                    </div>

                    <div className="flex-1 max-w-[200px] text-center">
                      <div className="text-xs text-slate-500 tabular-nums">{formatDuration(f.durationMinutes)}</div>
                      <div className="h-px bg-slate-300 my-1.5" />
                      <div className="text-xs text-slate-600">
                        {f.stops === 0 ? 'Nonstop' : `${f.stops} stop (${f.stopoverAirport})`}
                      </div>
                    </div>

                    <div>
                      <div className="text-xl font-semibold font-mono tabular-nums text-slate-900">
                        {formatTime(f.arrivalTime)}
                      </div>
                      <div className="text-xs font-mono text-slate-600">{f.destinationCode}</div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 pt-1">
                    <span>{f.availableSeats} seats left in {formatCabin(f.cabinClass)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{f.isRefundable ? 'Refundable' : 'Non-refundable'}</span>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : f.scheduleId)}
                      className="inline-flex items-center gap-1 text-blue-700 hover:underline font-medium"
                    >
                      <span>{isExpanded ? 'Hide fare & baggage details' : 'Fare & baggage details'}</span>
                      {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                <div className="flex lg:flex-col items-center lg:items-end justify-between gap-3 pt-4 lg:pt-0 border-t lg:border-t-0 border-slate-100 shrink-0">
                  <div className="lg:text-right">
                    <div className="text-xl font-semibold font-mono tabular-nums text-slate-900">
                      {formatMoney(f.totalPerPassengerCents)}
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      per traveler · {formatMoney(totalForGroup)} total ({criteria.passengers})
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelect(f)}
                    className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                      isSelected
                        ? 'bg-slate-900 text-white'
                        : 'bg-blue-700 text-white hover:bg-blue-800'
                    }`}
                  >
                    {isSelected && <Check className="w-4 h-4" />}
                    <span>{isSelected ? 'Selected' : 'Select Flight'}</span>
                  </button>
                </div>
              </div>

              {isExpanded && (
                <div className="px-5 py-4 bg-slate-50 border-t border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-700">
                  <div>
                    <p className="font-semibold text-slate-900 mb-1">Price Breakdown (Per Traveler)</p>
                    <div className="space-y-1 tabular-nums">
                      <div className="flex justify-between">
                        <span>Base Fare</span>
                        <span className="font-mono">{formatMoney(f.baseFareCents)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Government Taxes</span>
                        <span className="font-mono">{formatMoney(f.taxesCents)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Airport &amp; Carrier Fees</span>
                        <span className="font-mono">{formatMoney(f.feesCents)}</span>
                      </div>
                    </div>
                  </div>
                  <div>
                    <p className="font-semibold text-slate-900 mb-1">Baggage Allowance</p>
                    <p>{f.baggageAllowance}</p>
                  </div>
                  <div>
                    <p className="font-semibold text-slate-900 mb-1">Fare Restrictions &amp; Changes</p>
                    <p>{f.fareRules}</p>
                  </div>
                </div>
              )}
            </article>
          );
        })
      )}
    </div>
  );

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 pb-16 space-y-6" aria-label="Search results">
      {/* Sticky selection summary bar when a leg is selected */}
      {(selectedOutbound || selectedReturn) && (
        <div className="bg-slate-900 text-white rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 text-sm">
            <div className="font-semibold">
              Selected Itinerary · {criteria.passengers} {criteria.passengers === 1 ? 'Traveler' : 'Travelers'} ·{' '}
              {formatCabin(criteria.cabinClass)}
            </div>
            <div className="text-xs text-slate-300 flex flex-wrap gap-3">
              {selectedOutbound && (
                <span>
                  Outbound: {selectedOutbound.flightNumber} ({selectedOutbound.originCode} →{' '}
                  {selectedOutbound.destinationCode}) · {formatMoney(selectedOutbound.totalPerPassengerCents * criteria.passengers)}
                </span>
              )}
              {criteria.tripType === 'round_trip' && (
                <span>
                  {selectedReturn
                    ? `Return: ${selectedReturn.flightNumber} (${selectedReturn.originCode} → ${selectedReturn.destinationCode}) · ${formatMoney(selectedReturn.totalPerPassengerCents * criteria.passengers)}`
                    : 'Select a return flight below to continue'}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={!readyToContinue}
            onClick={onProceedToBooking}
            className="px-5 py-2.5 text-sm font-medium bg-blue-600 hover:bg-blue-500 disabled:bg-slate-700 disabled:text-slate-400 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {readyToContinue ? 'Continue to Traveler Details' : 'Select Return Flight'}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Filter & Sort Rail */}
        <aside className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div>
            <label htmlFor="sort-flights" className="block text-xs font-semibold text-slate-900 mb-2">
              Sort Results
            </label>
            <select
              id="sort-flights"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="price_asc">Lowest Price</option>
              <option value="price_desc">Highest Price</option>
              <option value="dep_asc">Earliest Departure</option>
              <option value="dur_asc">Shortest Duration</option>
            </select>
          </div>

          <div className="pt-4 border-t border-slate-100">
            <p className="text-xs font-semibold text-slate-900 mb-2">Stops</p>
            <div className="space-y-1.5 text-sm">
              {[
                { val: 'all', label: 'Any stops' },
                { val: '0', label: 'Nonstop only' },
                { val: '1', label: 'Up to 1 stop' },
              ].map((opt) => (
                <label key={opt.val} className="flex items-center gap-2 cursor-pointer text-slate-700">
                  <input
                    type="radio"
                    name="stops-filter"
                    checked={stopsFilter === opt.val}
                    onChange={() => setStopsFilter(opt.val as 'all' | '0' | '1')}
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100">
            <label htmlFor="airline-filter" className="block text-xs font-semibold text-slate-900 mb-2">
              Airline
            </label>
            <select
              id="airline-filter"
              value={airlineFilter}
              onChange={(e) => setAirlineFilter(e.target.value)}
              className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">All Airlines</option>
              {allAirlines.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        </aside>

        {/* Results Lists */}
        <div className="lg:col-span-9 space-y-8">
          {renderLegList(
            `Outbound · ${criteria.origin} to ${criteria.destination} · ${formatDateShort(criteria.departureDate)}`,
            filteredOutbound,
            selectedOutbound,
            onSelectOutbound,
          )}

          {criteria.tripType === 'round_trip' &&
            renderLegList(
              `Return · ${criteria.destination} to ${criteria.origin} · ${formatDateShort(criteria.returnDate)}`,
              filteredReturn,
              selectedReturn,
              onSelectReturn,
            )}
        </div>
      </div>
    </section>
  );
}
