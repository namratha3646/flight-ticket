import { useEffect, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ApiError, apiRequest } from './lib/api';
import { addDaysFromToday } from './lib/format';
import { Navbar } from './components/Navbar';
import { AuthModal } from './components/AuthModal';
import { SearchSection } from './components/SearchSection';
import { FlightResults } from './components/FlightResults';
import { BookingFlow } from './components/BookingFlow';
import { MyBookingsView } from './components/MyBookingsView';
import { SupportDeskView } from './components/SupportDeskView';
import { AdminConsoleView } from './components/AdminConsoleView';
import { ArchitectureDocsView } from './components/ArchitectureDocsView';
import type { Airport, AppView, BookingRecord, FlightOption, FlightSearchCriteria } from './types';

const FALLBACK_AIRPORTS: Airport[] = [
  { code: 'SFO', name: 'San Francisco International Airport', city: 'San Francisco', country: 'United States', timezone: 'America/Los_Angeles' },
  { code: 'JFK', name: 'John F. Kennedy International Airport', city: 'New York', country: 'United States', timezone: 'America/New_York' },
  { code: 'LHR', name: 'London Heathrow Airport', city: 'London', country: 'United Kingdom', timezone: 'Europe/London' },
  { code: 'HND', name: 'Tokyo Haneda Airport', city: 'Tokyo', country: 'Japan', timezone: 'Asia/Tokyo' },
  { code: 'ZRH', name: 'Zurich Airport', city: 'Zurich', country: 'Switzerland', timezone: 'Europe/Zurich' },
  { code: 'SIN', name: 'Singapore Changi Airport', city: 'Singapore', country: 'Singapore', timezone: 'Asia/Singapore' },
  { code: 'CDG', name: 'Paris Charles de Gaulle Airport', city: 'Paris', country: 'France', timezone: 'Europe/Paris' },
  { code: 'DXB', name: 'Dubai International Airport', city: 'Dubai', country: 'United Arab Emirates', timezone: 'Asia/Dubai' },
  { code: 'DEL', name: 'Indira Gandhi International Airport', city: 'Delhi', country: 'India', timezone: 'Asia/Kolkata' },
];

function MeridianAppShell() {
  const { sessionExpiredNotice, clearSessionExpiredNotice } = useAuth();
  const [activeView, setActiveView] = useState<AppView>('search');
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [airports, setAirports] = useState<Airport[]>(FALLBACK_AIRPORTS);
  const [criteria, setCriteria] = useState<FlightSearchCriteria>({
    tripType: 'round_trip',
    origin: 'SFO',
    destination: 'JFK',
    departureDate: addDaysFromToday(3),
    returnDate: addDaysFromToday(7),
    passengers: 1,
    cabinClass: 'economy',
  });

  const [hasSearched, setHasSearched] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchFieldErrors, setSearchFieldErrors] = useState<Record<string, string>>({});
  const [outboundResults, setOutboundResults] = useState<FlightOption[]>([]);
  const [returnResults, setReturnResults] = useState<FlightOption[]>([]);

  const [selectedOutbound, setSelectedOutbound] = useState<FlightOption | null>(null);
  const [selectedReturn, setSelectedReturn] = useState<FlightOption | null>(null);
  const [inCheckout, setInCheckout] = useState(false);
  const [highlightedPnr, setHighlightedPnr] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ airports: Airport[] }>('/api/airports')
      .then((res) => setAirports(res.airports))
      .catch(() => {
        // Fallback minimal airports list only if health check unreachable
      });
  }, []);

  const handleSearch = async (nextCriteria: FlightSearchCriteria) => {
    setCriteria(nextCriteria);
    setHasSearched(true);
    setInCheckout(false);
    setSearching(true);
    setSearchError(null);
    setSearchFieldErrors({});
    setSelectedOutbound(null);
    setSelectedReturn(null);

    try {
      const qs = new URLSearchParams({
        tripType: nextCriteria.tripType,
        origin: nextCriteria.origin,
        destination: nextCriteria.destination,
        departureDate: nextCriteria.departureDate,
        returnDate: nextCriteria.returnDate,
        passengers: String(nextCriteria.passengers),
        cabinClass: nextCriteria.cabinClass,
      });
      const res = await apiRequest<{ outbound: FlightOption[]; returnFlights: FlightOption[] }>(
        `/api/flights/search?${qs.toString()}`,
      );
      setOutboundResults(res.outbound);
      setReturnResults(res.returnFlights);
    } catch (err) {
      if (err instanceof ApiError) {
        setSearchError(err.message);
        if (err.fieldErrors) setSearchFieldErrors(err.fieldErrors);
      } else {
        setSearchError('Unable to reach flight search service.');
      }
      setOutboundResults([]);
      setReturnResults([]);
    } finally {
      setSearching(false);
    }
  };

  const handleNavigate = (view: AppView) => {
    setActiveView(view);
    if (view !== 'search') {
      setInCheckout(false);
    }
  };

  const handleBookingCompleted = (booking: BookingRecord) => {
    setHighlightedPnr(booking.booking_ref);
    setInCheckout(false);
    setActiveView('bookings');
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <Navbar
        activeView={activeView}
        onNavigate={handleNavigate}
        onOpenAuth={() => setAuthModalOpen(true)}
      />

      {sessionExpiredNotice && (
        <div role="alert" className="bg-amber-50 border-b border-amber-200 px-4 py-2.5">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-4 text-xs text-amber-950">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>Your session expired. Sign in again to access protected booking and account actions.</span>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  clearSessionExpiredNotice();
                  setAuthModalOpen(true);
                }}
                className="font-semibold text-blue-700 hover:underline"
              >
                Sign In
              </button>
              <button type="button" onClick={clearSessionExpiredNotice} className="text-slate-600 hover:text-slate-900">
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="flex-1">
        {activeView === 'search' && !inCheckout && (
          <div className="space-y-8">
            <SearchSection
              airports={airports}
              initialCriteria={criteria}
              loading={searching}
              serverFieldErrors={searchFieldErrors}
              serverError={searchError}
              onSearch={handleSearch}
              showShowcase={!hasSearched}
            />
            {hasSearched && (
              <FlightResults
                criteria={criteria}
                outbound={outboundResults}
                returnFlights={returnResults}
                loading={searching}
                error={searchError}
                selectedOutbound={selectedOutbound}
                selectedReturn={selectedReturn}
                onSelectOutbound={setSelectedOutbound}
                onSelectReturn={setSelectedReturn}
                onProceedToBooking={() => setInCheckout(true)}
              />
            )}
          </div>
        )}

        {activeView === 'search' && inCheckout && selectedOutbound && (
          <BookingFlow
            criteria={criteria}
            outbound={selectedOutbound}
            returnFlight={criteria.tripType === 'round_trip' ? selectedReturn : null}
            onCancelFlow={() => setInCheckout(false)}
            onOpenAuth={() => setAuthModalOpen(true)}
            onBookingCompleted={handleBookingCompleted}
          />
        )}

        {activeView === 'bookings' && (
          <MyBookingsView
            onOpenAuth={() => setAuthModalOpen(true)}
            highlightedBookingRef={highlightedPnr}
          />
        )}

        {activeView === 'support' && <SupportDeskView />}
        {activeView === 'admin' && <AdminConsoleView />}
        {activeView === 'docs' && <ArchitectureDocsView />}
      </main>

      <footer className="border-t border-slate-200 bg-white py-6 px-4 sm:px-6">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-slate-500">
          <div>
            <span className="font-semibold text-slate-800">Meridian Air</span> · Flight Reservation &amp; Booking
            Management System (Demonstration Mode: Simulated airline inventory, test-mode payments, and simulated email
            notifications).
          </div>
          <div className="flex items-center gap-4">
            <button type="button" onClick={() => handleNavigate('docs')} className="hover:text-slate-900">
              System Diagrams &amp; Documentation
            </button>
          </div>
        </div>
      </footer>

      <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <MeridianAppShell />
    </AuthProvider>
  );
}
