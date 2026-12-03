import { useState } from 'react';

const DIAGRAMS = [
  { id: '01-use-case-diagram', title: '01. Use-Case Diagram', desc: 'Actors (Guest, Passenger, Support Staff, Administrator) and system boundaries.' },
  { id: '02-sequence-diagram', title: '02. Sequence Diagram', desc: 'Search, live recheck (409 conflict path), payment simulator, atomic persistence, and confirmation.' },
  { id: '03-state-machine-diagram', title: '03. State-Machine Diagram', desc: 'Booking lifecycle states from pending_payment through confirmed, cancellation, and simulated refund.' },
  { id: '04-activity-diagram', title: '04. Activity Diagram', desc: 'End-to-end passenger journey with validation loops, recheck decision, and retry recovery.' },
  { id: '05-class-diagram', title: '05. Domain Class Diagram', desc: 'Normalized relational entities, attributes, methods, and multiplicity associations.' },
];

const FEATURE_MATRIX = [
  { area: 'Flight Search, Filtering & Sorting', status: 'Fully Implemented', notes: 'Live SQLite queries with validation, stops/airline filters, and price/time/duration sorting.' },
  { area: 'Authentication & RBAC', status: 'Fully Implemented', notes: 'scrypt password hashing, HMAC-SHA256 Bearer tokens, passenger/support/admin enforcement.' },
  { area: 'Seat Inventory & Atomic Locking', status: 'Fully Implemented', notes: 'BEGIN IMMEDIATE SQLite transactions prevent double-booking seats and overselling.' },
  { area: 'Live Fare & Seat Recheck', status: 'Fully Implemented', notes: 'Detects stale fare_version or claimed seats before checkout and returns HTTP 409.' },
  { area: 'Idempotent Checkout & Retry', status: 'Fully Implemented', notes: 'UNIQUE idempotency_key prevents duplicate charges or duplicate bookings on retries.' },
  { area: 'Flight Inventory & Schedules', status: 'Simulated (Seeded Data)', notes: 'Uses seeded demonstration schedules (no live GDS/Sabre/Amadeus airline feed).' },
  { area: 'Payment Processing & Refunds', status: 'Simulated (Test Mode)', notes: 'Built-in test-mode gateway simulator supporting approve/decline/cancel/timeout; Stripe key optional.' },
  { area: 'Email & Password Reset Delivery', status: 'Simulated', notes: 'Recorded in notifications table and surfaced in-app without external SMTP server.' },
];

export function ArchitectureDocsView() {
  const [selectedDiagram, setSelectedDiagram] = useState(DIAGRAMS[0]);

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Architecture Diagrams, Scope &amp; Documentation</h1>
        <p className="text-sm text-slate-600 mt-1">
          Interactive viewer for the 5 UML diagrams stored in <span className="font-mono">docs/diagrams/</span>,
          simulated vs. live implementation boundaries, and repository documentation references.
        </p>
      </div>

      {/* Diagram Switcher */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap gap-2">
          {DIAGRAMS.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => setSelectedDiagram(d)}
              className={`px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors ${
                selectedDiagram.id === d.id
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {d.title}
            </button>
          ))}
        </div>

        <div>
          <h2 className="text-lg font-semibold text-slate-900">{selectedDiagram.title}</h2>
          <p className="text-xs text-slate-600 mt-0.5">{selectedDiagram.desc}</p>
        </div>

        <div className="border border-slate-200 rounded-xl overflow-auto bg-slate-50 p-3">
          <img
            src={`/diagrams/${selectedDiagram.id}.svg`}
            alt={selectedDiagram.title}
            className="w-full h-auto min-w-[760px]"
          />
        </div>
      </div>

      {/* Implemented vs Simulated Matrix */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h2 className="text-lg font-semibold text-slate-900">Implemented vs. Simulated Feature Matrix</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-4">Capability</th>
                <th className="py-2 pr-4">Mode</th>
                <th className="py-2">Implementation Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {FEATURE_MATRIX.map((row) => (
                <tr key={row.area}>
                  <td className="py-3 pr-4 font-medium text-slate-900">{row.area}</td>
                  <td className="py-3 pr-4 font-mono text-slate-700">{row.status}</td>
                  <td className="py-3 text-slate-600">{row.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
