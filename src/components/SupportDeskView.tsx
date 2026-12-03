import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Mail, Search, XCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { formatBookingStatus, formatDateShort, formatMoney } from '../lib/format';
import type { BookingRecord } from '../types';

export function SupportDeskView() {
  const { user, token } = useAuth();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [requests, setRequests] = useState<Array<Record<string, any>>>([]);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [notesByReq, setNotesByReq] = useState<Record<number, string>>({});

  const loadSupportData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const [bRes, rRes] = await Promise.all([
        apiRequest<{ bookings: BookingRecord[] }>(
          `/api/support/bookings?q=${encodeURIComponent(query)}&status=${encodeURIComponent(statusFilter)}`,
          { token },
        ),
        apiRequest<{ requests: Array<Record<string, any>> }>('/api/support/requests', { token }),
      ]);
      setBookings(bRes.bookings);
      setRequests(rRes.requests);
    } finally {
      setLoading(false);
    }
  }, [token, query, statusFilter]);

  useEffect(() => {
    loadSupportData();
  }, [loadSupportData]);

  if (!user || (user.role !== 'support' && user.role !== 'admin')) {
    return (
      <section className="max-w-3xl mx-auto px-4 py-16 text-center">
        <div className="bg-white border border-slate-200 rounded-xl p-8">
          <h1 className="text-xl font-semibold text-slate-900">Support Staff Access Required</h1>
          <p className="text-sm text-slate-600 mt-2">Sign in with a Support Staff or Administrator account.</p>
        </div>
      </section>
    );
  }

  const handleResolve = async (requestId: number, decision: 'approve' | 'reject') => {
    setFeedback(null);
    await apiRequest(`/api/support/requests/${requestId}/resolve`, {
      method: 'POST',
      token,
      body: { decision, staffNotes: notesByReq[requestId] || '' },
    });
    setFeedback(`Request #${requestId} marked as ${decision === 'approve' ? 'approved' : 'rejected'}.`);
    await loadSupportData();
  };

  const handleResend = async (bookingId: number, bookingRef: string) => {
    await apiRequest(`/api/support/bookings/${bookingId}/resend-confirmation`, { method: 'POST', token });
    setFeedback(`Simulated confirmation email queued for ${bookingRef}.`);
  };

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Support Staff Desk</h1>
        <p className="text-sm text-slate-600">
          Search passenger bookings, review change/cancellation requests, and process simulated refunds.
        </p>
      </div>

      {feedback && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Pending Support Requests Queue */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h2 className="text-lg font-semibold text-slate-900">Change &amp; Cancellation Queue</h2>
        {requests.length === 0 ? (
          <p className="text-sm text-slate-500">No passenger requests recorded.</p>
        ) : (
          <div className="divide-y divide-slate-200">
            {requests.map((r) => (
              <div key={r.id} className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-slate-900">{r.booking_ref}</span>
                    <span className="text-slate-400">·</span>
                    <span className="capitalize font-medium text-slate-800">{r.request_type}</span>
                    <span className="text-slate-400">·</span>
                    <span className="text-xs text-slate-600">
                      {r.passenger_name} ({r.passenger_email})
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="text-xs font-mono text-slate-700">Status: {r.status}</span>
                  </div>
                  <p className="text-xs text-slate-600">{r.reason}</p>
                  <p className="text-xs font-mono text-slate-500">
                    {r.flight_number} ({r.origin_code} → {r.destination_code}) · Refund Eligible:{' '}
                    {formatMoney(r.refund_amount_cents || 0)} · Refund State: {r.refund_status}
                  </p>
                </div>

                {r.status === 'pending' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      placeholder="Staff resolution note..."
                      value={notesByReq[r.id] || ''}
                      onChange={(e) => setNotesByReq((p) => ({ ...p, [r.id]: e.target.value }))}
                      className="h-9 px-3 text-xs border border-slate-300 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => handleResolve(r.id, 'approve')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Approve</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleResolve(r.id, 'reject')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-lg"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Reject</span>
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Booking Search */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="text-lg font-semibold text-slate-900">Booking Lookup</h2>
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="PNR, email, name, or flight..."
                className="h-9 pl-9 pr-3 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 px-3 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">All Statuses</option>
              <option value="confirmed">Confirmed</option>
              <option value="change_requested">Change Requested</option>
              <option value="cancellation_requested">Cancellation Pending</option>
              <option value="cancelled">Cancelled</option>
              <option value="refunded">Refunded</option>
              <option value="payment_failed">Payment Failed</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2.5 pr-4 font-medium">PNR</th>
                <th className="py-2.5 pr-4 font-medium">Route &amp; Flight</th>
                <th className="py-2.5 pr-4 font-medium">Lead Traveler</th>
                <th className="py-2.5 pr-4 font-medium">Status</th>
                <th className="py-2.5 pr-4 font-medium text-right">Total</th>
                <th className="py-2.5 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-500">
                    Loading bookings...
                  </td>
                </tr>
              ) : (
                bookings.map((b) => {
                  const st = formatBookingStatus(b.status);
                  return (
                    <tr key={b.id} className="hover:bg-slate-50">
                      <td className="py-3 pr-4 font-mono font-semibold text-slate-900">{b.booking_ref}</td>
                      <td className="py-3 pr-4">
                        <span className="font-mono">
                          {b.out_flight_number} ({b.out_origin}→{b.out_destination})
                        </span>
                        <span className="block text-slate-500">{formatDateShort(b.out_date)}</span>
                      </td>
                      <td className="py-3 pr-4">
                        {b.travelers[0] ? `${b.travelers[0].first_name} ${b.travelers[0].last_name}` : '—'}
                      </td>
                      <td className="py-3 pr-4">{st.label}</td>
                      <td className="py-3 pr-4 text-right font-mono tabular-nums">{formatMoney(b.total_cents)}</td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleResend(b.id, b.booking_ref)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 rounded"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          <span>Resend Copy</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
