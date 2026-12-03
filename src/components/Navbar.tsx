import { LogOut, User as UserIcon } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { AppView } from '../types';

interface NavbarProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  onOpenAuth: () => void;
}

export function Navbar({ activeView, onNavigate, onOpenAuth }: NavbarProps) {
  const { user, logout } = useAuth();

  const navLinkClass = (view: AppView) =>
    `text-sm font-medium transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 ${
      activeView === view
        ? 'text-slate-900 border-blue-700'
        : 'text-slate-600 border-transparent hover:text-slate-900 hover:border-slate-300'
    }`;

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single clean brand wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('search')}
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Meridian Air
        </button>

        {/* Zone 2: Concise single-line navigation links */}
        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-7 overflow-x-auto">
          <button type="button" onClick={() => onNavigate('search')} className={navLinkClass('search')}>
            Search Flights
          </button>
          <button type="button" onClick={() => onNavigate('bookings')} className={navLinkClass('bookings')}>
            My Bookings
          </button>
          {(user?.role === 'support' || user?.role === 'admin') && (
            <button type="button" onClick={() => onNavigate('support')} className={navLinkClass('support')}>
              Support Desk
            </button>
          )}
          {user?.role === 'admin' && (
            <button type="button" onClick={() => onNavigate('admin')} className={navLinkClass('admin')}>
              Admin Console
            </button>
          )}
          <button type="button" onClick={() => onNavigate('docs')} className={navLinkClass('docs')}>
            Diagrams &amp; Tests
          </button>
        </nav>

        {/* Zone 3: Single primary account action */}
        <div className="flex items-center gap-3 shrink-0">
          {user ? (
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('bookings')}
                className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <UserIcon className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
                <span className="max-w-[140px] truncate">{user.fullName}</span>
                <span className="text-slate-500">· {user.role}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  logout();
                  onNavigate('search');
                }}
                aria-label="Sign out"
                title="Sign out"
                className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Sign In
            </button>
          )}
        </div>
      </div>

      {/* Compact mobile navigation row */}
      <nav aria-label="Mobile navigation" className="md:hidden flex items-center gap-5 px-4 pb-2.5 overflow-x-auto border-t border-slate-100 pt-2">
        <button type="button" onClick={() => onNavigate('search')} className={navLinkClass('search')}>
          Search
        </button>
        <button type="button" onClick={() => onNavigate('bookings')} className={navLinkClass('bookings')}>
          Bookings
        </button>
        {(user?.role === 'support' || user?.role === 'admin') && (
          <button type="button" onClick={() => onNavigate('support')} className={navLinkClass('support')}>
            Support
          </button>
        )}
        {user?.role === 'admin' && (
          <button type="button" onClick={() => onNavigate('admin')} className={navLinkClass('admin')}>
            Admin
          </button>
        )}
        <button type="button" onClick={() => onNavigate('docs')} className={navLinkClass('docs')}>
          Docs
        </button>
      </nav>
    </header>
  );
}
