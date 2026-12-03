import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Bell, CheckCircle2, Clock, Plane, User as UserIcon, XCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiRequest } from '../lib/api';
import { formatBookingStatus, formatCabin, formatDateShort, formatMoney, formatTime } from '../lib/format';
import type { BookingRecord, NotificationItem } from '../types';

interface MyBookingsViewProps {
  onOpenAuth: () => void;
  highlightedBookingRef?: string | null;
}

export function MyBookingsView({ onOpenAuth, highlightedBookingRef }: MyBookingsViewProps) {
  const { user, token, updateProfile } = useAuth();
  const [tab, setTab] = useState<'upcoming' | 'past' | 'notifications' | 'profile'>('upcoming');
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Change / Cancel Request Modal state
  const [requestTarget, setRequestTarget] = useState<{ booking: BookingRecord; type: 'change' | 'cancellation' } | null>(null);
  const [requestReason, setRequestReason] = useState('');
  const [preferredDate, setPreferredDate] = useState('');
  const [submittingReq, setSubmittingReq] = useState(false);
  const [reqFeedback, setReqFeedback] = useState<string | null>(null);
  const [reqError, setReqError] = useState<string | null>(null);

  // Profile state
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [profileMsg, setProfileMsg] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setFullName(user.fullName);
      setPhone(user.phone);
    }
  }, [user]);

  const loadData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const [bRes, nRes] = await Promise.all([
        apiRequest<{ bookings: BookingRecord[] }>('/api/bookings', { token }),
        apiRequest<{ notifications: NotificationItem[] }>('/api/notifications', { token }),
      ]);
      setBookings(bRes.bookings);
      setNotifications(nRes.notifications);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load bookings.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  if (!user || !token) {
    return (
      <section className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center">
        <div className="bg-white border border-slate-200 rounded-xl p-10 space-y-4">
          <UserIcon className="w-8 h-8 text-slate-400 mx-auto" />
          <h1 className="text-2xl font-semibold text-slate-900">Sign in to view your bookings</h1>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Access upcoming and past trips, seat assignments, simulated email notifications, and change or cancellation
            requests.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="px-5 py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
          >
            Sign In
          </button>
        </div>
      </section>
    );
  }

  const nowIso = new Date().toISOString();
  const upcomingBookings = bookings.filter((b) => b.out_dep >= nowIso);
  const pastBookings = bookings.filter((b) => b.out_dep < nowIso);

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requestTarget) return;
    setSubmittingReq(true);
    setReqError(null);
    try {
      await apiRequest(`/api/bookings/${requestTarget.booking.id}/requests`, {
        method: 'POST',
        token,
        body: {
          requestType: requestTarget.type,
          reason: requestReason,
          preferredDate: preferredDate || undefined,
        },
      });
      setReqFeedback(
        `${requestTarget.type === 'cancellation' ? 'Cancellation' : 'Change'} request recorded for ${requestTarget.booking.booking_ref}.`,
      );
      setRequestTarget(null);
      setRequestReason('');
      setPreferredDate('');
      await loadData();
    } catch (err) {
      setReqError(err instanceof ApiError ? err.message : 'Failed to submit request.');
    } finally {
      setSubmittingReq(false);
    }
  };

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);
    try {
      await updateProfile({ fullName, phone });
      setProfileMsg('Profile saved.');
    } catch (err) {
      setProfileMsg(err instanceof Error ? err.message : 'Unable to save profile.');
    }
  };

  const renderBookingList = (list: BookingRecord[], emptyLabel: string) => {
    if (loading) return <div className="h-40 bg-white border border-slate-200 rounded-xl animate-pulse" />;
    if (list.length === 0) {
      return (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-600">
          {emptyLabel}
        </div>
      );
    }

    return (
      <div className="space-y-4">
        {list.map((b) => {
          const st = formatBookingStatus(b.status);
          const isHighlighted = highlightedBookingRef === b.booking_ref;
          const refundable = Boolean(b.fare_snapshot?.outboundRefundable);
          const eligibleForAction = !['cancelled', 'refunded', 'payment_failed'].includes(b.status) && b.out_dep >= nowIso;

          return (
            <article
              key={b.id}
              className={`bg-white rounded-xl border p-6 space-y-4 ${
                isHighlighted ? 'border-blue-700 ring-1 ring-blue-700' : 'border-slate-200'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
                <div>
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono text-base font-bold text-slate-900">{b.booking_ref}</span>
                    <span className="text-slate-300">·</span>
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-medium ${
                        st.tone === 'green'
                          ? 'text-emerald-700'
                          : st.tone === 'amber'
                            ? 'text-amber-700'
                            : st.tone === 'red'
                              ? 'text-red-700'
                              : 'text-slate-600'
                      }`}
                    >
                      {st.tone === 'green' && <CheckCircle2 className="w-3.5 h-3.5" />}
                      {st.tone === 'amber' && <Clock className="w-3.5 h-3.5" />}
                      {st.tone === 'red' && <XCircle className="w-3.5 h-3.5" />}
                      <span>{st.label}</span>
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {formatCabin(b.cabin_class)} · {b.passenger_count} traveler(s) · Booked {formatDateShort(b.created_at)}
                  </p>
                </div>

                <div className="text-right">
                  <div className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                    {formatMoney(b.total_cents)}
                  </div>
                  <div className="text-xs text-slate-500">
                    Payment: {b.payments[0]?.status || 'pending'} ({b.payments[0]?.card_brand || 'Test'} ••••{' '}
                    {b.payments[0]?.card_last4 || '4242'})
                  </div>
                </div>
              </div>

              {/* Itinerary Legs */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                <div className="p-3.5 bg-slate-50 rounded-lg border border-slate-100">
                  <div className="text-xs text-slate-500 mb-1">
                    Outbound · {b.out_airline} {b.out_flight_number} · {formatDateShort(b.out_date)}
                  </div>
                  <div className="font-semibold font-mono text-slate-900">
                    {b.out_origin} {formatTime(b.out_dep)} → {b.out_destination} {formatTime(b.out_arr)}
                  </div>
                </div>

                {b.ret_flight_number && (
                  <div className="p-3.5 bg-slate-50 rounded-lg border border-slate-100">
                    <div className="text-xs text-slate-500 mb-1">
                      Return · {b.ret_airline} {b.ret_flight_number} · {formatDateShort(b.ret_date || '')}
                    </div>
                    <div className="font-semibold font-mono text-slate-900">
                      {b.ret_origin} {formatTime(b.ret_dep || '')} → {b.ret_destination} {formatTime(b.ret_arr || '')}
                    </div>
                  </div>
                )}
              </div>

              {/* Travelers */}
              <div className="text-xs text-slate-700 space-y-1">
                <span className="font-semibold text-slate-900">Travelers: </span>
                {b.travelers.map((t, i) => (
                  <span key={t.id}>
                    {i > 0 ? ', ' : ''}
                    {t.first_name} {t.last_name} (Seat {t.outbound_seat_number || 'Auto'}
                    {t.return_seat_number ? ` / ${t.return_seat_number}` : ''})
                  </span>
                ))}
              </div>

              {/* Recorded Requests & Refunds */}
              {b.requests.length > 0 && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-1">
                  {b.requests.map((r) => (
                    <div key={r.id} className="flex flex-wrap justify-between gap-2 text-slate-700">
                      <span>
                        <strong className="capitalize">{r.request_type}</strong> request ({r.status}): {r.reason}
                      </span>
                      <span className="font-mono">
                        Refund: {r.refund_status} ({formatMoney(r.refund_amount_cents)})
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* Policy + Actions */}
              {eligibleForAction && (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                  <span className="text-xs text-slate-500">
                    {refundable
                      ? 'Refundable fare · Eligible for simulated refund upon cancellation.'
                      : 'Non-refundable Economy · Cancellation forfeits fare; changes incur $75/pax fee.'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setReqError(null);
                        setRequestTarget({ booking: b, type: 'change' });
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg"
                    >
                      Request Change
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setReqError(null);
                        setRequestTarget({ booking: b, type: 'cancellation' });
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-lg"
                    >
                      Request Cancellation
                    </button>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
    );
  };

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Passenger Portal</h1>
          <p className="text-sm text-slate-600">Manage trips, simulated notifications, and traveler profile.</p>
        </div>

        <div className="inline-flex p-1 bg-slate-200/70 rounded-lg text-xs font-medium">
          <button
            type="button"
            onClick={() => setTab('upcoming')}
            className={`px-3.5 py-1.5 rounded-md ${tab === 'upcoming' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
          >
            Upcoming ({upcomingBookings.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('past')}
            className={`px-3.5 py-1.5 rounded-md ${tab === 'past' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
          >
            Past ({pastBookings.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('notifications')}
            className={`px-3.5 py-1.5 rounded-md ${tab === 'notifications' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
          >
            Notifications ({notifications.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('profile')}
            className={`px-3.5 py-1.5 rounded-md ${tab === 'profile' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
          >
            Profile
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {reqFeedback && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{reqFeedback}</span>
        </div>
      )}

      {tab === 'upcoming' && renderBookingList(upcomingBookings, 'No upcoming trips found. Search for flights to book a new trip.')}
      {tab === 'past' && renderBookingList(pastBookings, 'No past trips recorded.')}

      {tab === 'notifications' && (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
          {notifications.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-600">No notifications yet.</div>
          ) : (
            notifications.map((n) => (
              <div key={n.id} className="p-5 flex items-start gap-3">
                <Bell className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" />
                <div className="space-y-1 flex-1">
                  <div className="flex flex-wrap justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">{n.subject}</h3>
                    <span className="text-xs text-slate-500 font-mono">{formatDateShort(n.created_at)}</span>
                  </div>
                  <p className="text-sm text-slate-700">{n.message}</p>
                  <p className="text-xs text-slate-500">
                    Channel: {n.channel} · Status: {n.status}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'profile' && (
        <form onSubmit={handleProfileSave} className="max-w-lg bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-lg font-semibold text-slate-900">Account Profile</h2>
          <div>
            <label htmlFor="prof-email" className="block text-xs font-medium text-slate-700 mb-1">
              Email (Read-Only)
            </label>
            <input
              id="prof-email"
              type="email"
              disabled
              value={user.email}
              className="w-full h-10 px-3 text-sm bg-slate-100 border border-slate-200 rounded-lg text-slate-600"
            />
          </div>
          <div>
            <label htmlFor="prof-name" className="block text-xs font-medium text-slate-700 mb-1">
              Full Name
            </label>
            <input
              id="prof-name"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label htmlFor="prof-phone" className="block text-xs font-medium text-slate-700 mb-1">
              Phone
            </label>
            <input
              id="prof-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          {profileMsg && <p className="text-xs text-emerald-700">{profileMsg}</p>}
          <button
            type="submit"
            className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
          >
            Save Profile
          </button>
        </form>
      )}

      {/* Confirmation Modal for Change / Cancellation */}
      {requestTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="req-modal-title"
        >
          <form onSubmit={handleRequestSubmit} className="w-full max-w-md bg-white rounded-xl border border-slate-200 p-6 space-y-4">
            <h2 id="req-modal-title" className="text-lg font-semibold text-slate-900">
              Confirm {requestTarget.type === 'cancellation' ? 'Cancellation' : 'Change'} Request
            </h2>
            <p className="text-xs text-slate-600">
              Booking <span className="font-mono font-semibold">{requestTarget.booking.booking_ref}</span> ·{' '}
              {requestTarget.type === 'cancellation'
                ? requestTarget.booking.fare_snapshot?.outboundRefundable
                  ? 'Eligible for simulated refund review by Support Staff.'
                  : 'Non-refundable fare: cancelling releases your seat with $0.00 refund.'
                : 'Change requests are reviewed by Support Staff; applicable fare change fees apply.'}
            </p>

            {reqError && (
              <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                {reqError}
              </div>
            )}

            {requestTarget.type === 'change' && (
              <div>
                <label htmlFor="req-pref-date" className="block text-xs font-medium text-slate-700 mb-1">
                  Preferred New Departure Date (Optional)
                </label>
                <input
                  id="req-pref-date"
                  type="date"
                  value={preferredDate}
                  onChange={(e) => setPreferredDate(e.target.value)}
                  className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            )}

            <div>
              <label htmlFor="req-reason" className="block text-xs font-medium text-slate-700 mb-1">
                Reason for Request
              </label>
              <textarea
                id="req-reason"
                required
                minLength={5}
                rows={3}
                value={requestReason}
                onChange={(e) => setRequestReason(e.target.value)}
                placeholder="Explain your schedule adjustment or cancellation reason..."
                className="w-full p-3 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRequestTarget(null)}
                className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Keep Booking
              </button>
              <button
                type="submit"
                disabled={submittingReq}
                className="px-4 py-2 text-sm font-medium text-white bg-red-700 hover:bg-red-800 rounded-lg"
              >
                {submittingReq ? 'Submitting...' : 'Confirm Request'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
