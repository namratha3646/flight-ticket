import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Plus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiRequest } from '../lib/api';
import { addDaysFromToday, formatDateShort, formatMoney } from '../lib/format';

type AdminTab = 'overview' | 'network' | 'schedules' | 'users' | 'audit';

export function AdminConsoleView() {
  const { user, token } = useAuth();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<Record<string, number>>({});
  const [airports, setAirports] = useState<Array<Record<string, any>>>([]);
  const [routes, setRoutes] = useState<Array<Record<string, any>>>([]);
  const [flights, setFlights] = useState<Array<Record<string, any>>>([]);
  const [schedules, setSchedules] = useState<Array<Record<string, any>>>([]);
  const [usersList, setUsersList] = useState<Array<Record<string, any>>>([]);
  const [auditEvents, setAuditEvents] = useState<Array<Record<string, any>>>([]);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Confirm consequential action modal (e.g. cancelling schedule with active bookings)
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    message: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  // New Airport form
  const [newAirport, setNewAirport] = useState({ code: '', name: '', city: '', country: '', timezone: 'UTC' });
  // New Schedule form
  const [newSched, setNewSched] = useState({
    flightId: '',
    travelDate: addDaysFromToday(5),
    depTime: '12:00',
    arrTime: '17:30',
    economyFareUsd: '310',
    economySeats: '36',
  });

  // Inline Fare Editor state
  const [editingFare, setEditingFare] = useState<{ fareId: number; baseUsd: string; totalSeats: string } | null>(null);

  const loadAll = useCallback(async () => {
    if (!token || user?.role !== 'admin') return;
    try {
      const [ov, ap, rt, fl, sc, us, au] = await Promise.all([
        apiRequest<{ stats: Record<string, number> }>('/api/admin/overview', { token }),
        apiRequest<{ airports: Array<Record<string, any>> }>('/api/admin/airports', { token }),
        apiRequest<{ routes: Array<Record<string, any>> }>('/api/admin/routes', { token }),
        apiRequest<{ flights: Array<Record<string, any>> }>('/api/admin/flights', { token }),
        apiRequest<{ schedules: Array<Record<string, any>> }>('/api/admin/schedules', { token }),
        apiRequest<{ users: Array<Record<string, any>> }>('/api/admin/users', { token }),
        apiRequest<{ events: Array<Record<string, any>> }>('/api/admin/audit-events', { token }),
      ]);
      setOverview(ov.stats);
      setAirports(ap.airports);
      setRoutes(rt.routes);
      setFlights(fl.flights);
      setSchedules(sc.schedules);
      setUsersList(us.users);
      setAuditEvents(au.events);
      if (!newSched.flightId && fl.flights[0]) {
        setNewSched((s) => ({ ...s, flightId: String(fl.flights[0].id) }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin data.');
    }
  }, [token, user?.role, newSched.flightId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  if (!user || user.role !== 'admin') {
    return (
      <section className="max-w-3xl mx-auto px-4 py-16 text-center">
        <div className="bg-white border border-slate-200 rounded-xl p-8">
          <h1 className="text-xl font-semibold text-slate-900">Administrator Authorization Required</h1>
          <p className="text-sm text-slate-600 mt-2">Sign in with an Administrator account to manage airline operations.</p>
        </div>
      </section>
    );
  }

  const handleCreateAirport = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      await apiRequest('/api/admin/airports', { method: 'POST', token, body: newAirport });
      setNewAirport({ code: '', name: '', city: '', country: '', timezone: 'UTC' });
      setFeedback('Airport created.');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create airport.');
    }
  };

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      await apiRequest('/api/admin/schedules', {
        method: 'POST',
        token,
        body: {
          flightId: Number(newSched.flightId),
          travelDate: newSched.travelDate,
          departureTime: `${newSched.travelDate}T${newSched.depTime}:00Z`,
          arrivalTime: `${newSched.travelDate}T${newSched.arrTime}:00Z`,
          economyFareCents: Math.round(Number(newSched.economyFareUsd) * 100),
          economySeats: Number(newSched.economySeats),
        },
      });
      setFeedback('Flight schedule and seat inventory created.');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create schedule.');
    }
  };

  const handleCancelSchedule = async (scheduleId: number, flightNum: string) => {
    setError(null);
    setFeedback(null);
    try {
      await apiRequest(`/api/admin/schedules/${scheduleId}`, {
        method: 'PATCH',
        token,
        body: { status: 'cancelled' },
      });
      setFeedback(`Schedule for ${flightNum} cancelled.`);
      await loadAll();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'CONFIRMATION_REQUIRED') {
        setConfirmAction({
          title: `Confirm Cancellation of ${flightNum}`,
          message: err.message,
          onConfirm: async () => {
            await apiRequest(`/api/admin/schedules/${scheduleId}`, {
              method: 'PATCH',
              token,
              body: { status: 'cancelled', confirmDeactivate: true },
            });
            setFeedback(`Schedule for ${flightNum} cancelled after confirmation.`);
            setConfirmAction(null);
            await loadAll();
          },
        });
      } else {
        setError(err instanceof Error ? err.message : 'Unable to cancel schedule.');
      }
    }
  };

  const handleSaveFare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFare) return;
    setError(null);
    setFeedback(null);
    try {
      await apiRequest(`/api/admin/fares/${editingFare.fareId}`, {
        method: 'PATCH',
        token,
        body: {
          baseFareCents: Math.round(Number(editingFare.baseUsd) * 100),
          totalSeats: Number(editingFare.totalSeats),
        },
      });
      setEditingFare(null);
      setFeedback('Fare and seat inventory updated (fare version incremented).');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update fare.');
    }
  };

  const handleRoleChange = async (targetId: number, role: string, isActive: boolean) => {
    setError(null);
    setFeedback(null);
    try {
      await apiRequest(`/api/admin/users/${targetId}`, {
        method: 'PATCH',
        token,
        body: { role, isActive },
      });
      setFeedback('User permissions updated.');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update user.');
    }
  };

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Administrator Operations Console</h1>
          <p className="text-sm text-slate-600">
            Manage airports, routes, schedules, fares, seat inventory, user roles, and audit events.
          </p>
        </div>

        <div className="inline-flex p-1 bg-slate-200/70 rounded-lg text-xs font-medium overflow-x-auto">
          {(
            [
              ['overview', 'Overview'],
              ['network', 'Airports & Routes'],
              ['schedules', 'Schedules & Fares'],
              ['users', 'Users & Roles'],
              ['audit', 'Audit Trail'],
            ] as Array<[AdminTab, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`px-3 py-1.5 rounded-md whitespace-nowrap ${
                tab === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div role="alert" className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-900 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {feedback && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Overview KPIs */}
      {tab === 'overview' && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          {[
            { label: 'Active Airports', value: overview.airports ?? 0 },
            { label: 'Active Flights', value: overview.flights ?? 0 },
            { label: 'Active Schedules', value: overview.schedules ?? 0 },
            { label: 'Confirmed Bookings', value: overview.confirmedBookings ?? 0 },
            { label: 'Pending Requests', value: overview.pendingRequests ?? 0 },
            { label: 'Test Revenue (USD)', value: formatMoney(overview.revenueCents ?? 0) },
          ].map((kpi) => (
            <div key={kpi.label} className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">{kpi.label}</div>
              <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">{kpi.value}</div>
            </div>
          ))}
        </div>
      )}

      {/* Airports & Routes */}
      {tab === 'network' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form onSubmit={handleCreateAirport} className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h2 className="text-base font-semibold text-slate-900">Add Airport</h2>
            <input
              type="text"
              maxLength={3}
              required
              placeholder="IATA Code (e.g. FRA)"
              value={newAirport.code}
              onChange={(e) => setNewAirport((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
              className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              required
              placeholder="Airport Name"
              value={newAirport.name}
              onChange={(e) => setNewAirport((p) => ({ ...p, name: e.target.value }))}
              className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              required
              placeholder="City"
              value={newAirport.city}
              onChange={(e) => setNewAirport((p) => ({ ...p, city: e.target.value }))}
              className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              required
              placeholder="Country"
              value={newAirport.country}
              onChange={(e) => setNewAirport((p) => ({ ...p, country: e.target.value }))}
              className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
            />
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
            >
              <Plus className="w-4 h-4" />
              <span>Create Airport</span>
            </button>
          </form>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            <h2 className="text-base font-semibold text-slate-900">Airports ({airports.length}) &amp; Routes ({routes.length})</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3">Code</th>
                    <th className="py-2 pr-3">Airport</th>
                    <th className="py-2 pr-3">City / Country</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {airports.map((a) => (
                    <tr key={a.code}>
                      <td className="py-2 pr-3 font-mono font-semibold">{a.code}</td>
                      <td className="py-2 pr-3">{a.name}</td>
                      <td className="py-2 pr-3">
                        {a.city}, {a.country}
                      </td>
                      <td className="py-2">{a.is_active ? 'Active' : 'Inactive'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Schedules & Fares */}
      {tab === 'schedules' && (
        <div className="space-y-6">
          <form onSubmit={handleCreateSchedule} className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-6 gap-3 items-end">
            <div>
              <label htmlFor="adm-flight" className="block text-xs font-medium text-slate-700 mb-1">
                Flight
              </label>
              <select
                id="adm-flight"
                value={newSched.flightId}
                onChange={(e) => setNewSched((s) => ({ ...s, flightId: e.target.value }))}
                className="w-full h-10 px-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {flights.map((fl) => (
                  <option key={fl.id} value={fl.id}>
                    {fl.flight_number} ({fl.origin_code}→{fl.destination_code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="adm-date" className="block text-xs font-medium text-slate-700 mb-1">
                Travel Date
              </label>
              <input
                id="adm-date"
                type="date"
                value={newSched.travelDate}
                onChange={(e) => setNewSched((s) => ({ ...s, travelDate: e.target.value }))}
                className="w-full h-10 px-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="adm-dep" className="block text-xs font-medium text-slate-700 mb-1">
                Dep (UTC)
              </label>
              <input
                id="adm-dep"
                type="time"
                value={newSched.depTime}
                onChange={(e) => setNewSched((s) => ({ ...s, depTime: e.target.value }))}
                className="w-full h-10 px-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="adm-arr" className="block text-xs font-medium text-slate-700 mb-1">
                Arr (UTC)
              </label>
              <input
                id="adm-arr"
                type="time"
                value={newSched.arrTime}
                onChange={(e) => setNewSched((s) => ({ ...s, arrTime: e.target.value }))}
                className="w-full h-10 px-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="adm-fare" className="block text-xs font-medium text-slate-700 mb-1">
                Economy ($)
              </label>
              <input
                id="adm-fare"
                type="number"
                value={newSched.economyFareUsd}
                onChange={(e) => setNewSched((s) => ({ ...s, economyFareUsd: e.target.value }))}
                className="w-full h-10 px-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              className="h-10 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
            >
              Add Schedule
            </button>
          </form>

          {editingFare && (
            <form onSubmit={handleSaveFare} className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-wrap items-end gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Base Fare (USD)</label>
                <input
                  type="number"
                  step="0.01"
                  value={editingFare.baseUsd}
                  onChange={(e) => setEditingFare((p) => (p ? { ...p, baseUsd: e.target.value } : null))}
                  className="h-9 px-3 text-sm font-mono border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Total Seats</label>
                <input
                  type="number"
                  value={editingFare.totalSeats}
                  onChange={(e) => setEditingFare((p) => (p ? { ...p, totalSeats: e.target.value } : null))}
                  className="h-9 px-3 text-sm font-mono border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <button type="submit" className="h-9 px-4 text-xs font-medium text-white bg-slate-900 rounded-lg">
                Save Fare &amp; Inventory
              </button>
              <button type="button" onClick={() => setEditingFare(null)} className="h-9 px-3 text-xs text-slate-700">
                Cancel
              </button>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-xl p-5 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3">Flight</th>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Bookings</th>
                  <th className="py-2 pr-3">Fares &amp; Seat Inventory</th>
                  <th className="py-2 text-right">Schedule Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {schedules.slice(0, 25).map((s) => (
                  <tr key={s.id}>
                    <td className="py-3 pr-3 font-mono font-semibold">
                      {s.flight_number} ({s.origin_code}→{s.destination_code})
                    </td>
                    <td className="py-3 pr-3 tabular-nums">{s.travel_date}</td>
                    <td className="py-3 pr-3 capitalize">{s.status}</td>
                    <td className="py-3 pr-3 font-mono tabular-nums">{s.active_bookings}</td>
                    <td className="py-3 pr-3 space-y-1">
                      {(s.fares || []).map((f: any) => (
                        <div key={f.id} className="flex items-center gap-2 font-mono">
                          <span className="w-28">{f.cabin_class}:</span>
                          <span>{formatMoney(f.base_fare_cents)}</span>
                          <span className="text-slate-500">
                            ({f.available_seats}/{f.total_seats} left)
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setEditingFare({
                                fareId: f.id,
                                baseUsd: (f.base_fare_cents / 100).toFixed(2),
                                totalSeats: String(f.total_seats),
                              })
                            }
                            className="text-blue-700 hover:underline font-sans"
                          >
                            Edit
                          </button>
                        </div>
                      ))}
                    </td>
                    <td className="py-3 text-right">
                      {s.status !== 'cancelled' && (
                        <button
                          type="button"
                          onClick={() => handleCancelSchedule(s.id, s.flight_number)}
                          className="px-2.5 py-1 text-xs text-red-700 border border-red-200 hover:bg-red-50 rounded"
                        >
                          Cancel Schedule
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Users & Roles */}
      {tab === 'users' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-4">User</th>
                <th className="py-2 pr-4">Email</th>
                <th className="py-2 pr-4">Role</th>
                <th className="py-2">Active</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {usersList.map((u) => (
                <tr key={u.id}>
                  <td className="py-3 pr-4 font-medium text-slate-900">{u.fullName}</td>
                  <td className="py-3 pr-4 font-mono">{u.email}</td>
                  <td className="py-3 pr-4">
                    <select
                      aria-label={`Role for ${u.email}`}
                      value={u.role}
                      onChange={(e) => handleRoleChange(u.id, e.target.value, Boolean(u.isActive))}
                      className="h-8 px-2 border border-slate-300 rounded bg-white"
                    >
                      <option value="passenger">passenger</option>
                      <option value="support">support</option>
                      <option value="admin">admin</option>
                    </select>
                  </td>
                  <td className="py-3">
                    <button
                      type="button"
                      onClick={() => handleRoleChange(u.id, u.role, !u.isActive)}
                      className="px-2.5 py-1 border border-slate-300 rounded hover:bg-slate-50"
                    >
                      {u.isActive ? 'Active (Deactivate)' : 'Inactive (Reactivate)'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Audit Trail */}
      {tab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-3">Timestamp</th>
                <th className="py-2 pr-3">Actor</th>
                <th className="py-2 pr-3">Action</th>
                <th className="py-2 pr-3">Entity</th>
                <th className="py-2">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono">
              {auditEvents.map((ev) => (
                <tr key={ev.id}>
                  <td className="py-2.5 pr-3 text-slate-500 whitespace-nowrap">{formatDateShort(ev.created_at)}</td>
                  <td className="py-2.5 pr-3">
                    {ev.actor_email} ({ev.actor_role})
                  </td>
                  <td className="py-2.5 pr-3 font-semibold text-slate-900">{ev.action}</td>
                  <td className="py-2.5 pr-3">
                    {ev.entity_type}:{ev.entity_id}
                  </td>
                  <td className="py-2.5 text-slate-600 max-w-md truncate">{ev.details_json}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Consequential Confirmation Modal */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md bg-white rounded-xl border border-slate-200 p-6 space-y-4">
            <h2 className="text-lg font-semibold text-slate-900">{confirmAction.title}</h2>
            <p className="text-sm text-slate-700">{confirmAction.message}</p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2 text-sm border border-slate-300 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => confirmAction.onConfirm()}
                className="px-4 py-2 text-sm font-medium text-white bg-red-700 hover:bg-red-800 rounded-lg"
              >
                Confirm Deactivation
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
