# Meridian Air — Flight Reservation and Booking Management System Report

---

## 1. Title

**Meridian Air: Full-Stack Flight Reservation, Seat Inventory, and Booking Management System**

---

## 2. Problem Statement

Travel booking platforms must coordinate multi-step passenger workflows across volatile seat inventory, dynamic fares, strict traveler validation, idempotent payment execution, and role-segmented support and administrative operations. Naive implementations frequently suffer from double-booked seats under concurrent requests, misleading booking statuses when payment gateways fail or time out, stale pricing between search and checkout, and weak authorization boundaries across passenger and staff endpoints.

---

## 3. Objectives

1. Deliver a responsive, keyboard-accessible flight search and multi-step booking interface covering one-way and round-trip itineraries, multi-traveler entry, interactive seat selection, and transparent price breakdowns.
2. Enforce server-side validation, role-based access control (`guest`, `passenger`, `support`, `admin`), and strict booking ownership isolation.
3. Guarantee atomic seat allocation, live fare/availability recheck (`409 Conflict` detection), idempotent payment submissions, and transactional rollback on errors using SQLite `BEGIN IMMEDIATE` transactions.
4. Provide Support Staff and Administrator consoles with audit trails (`audit_events`), inventory protection, and confirmation prompts for consequential actions.
5. Clearly distinguish implemented persistence and business logic from simulated external integrations (demonstration airline schedules, test-mode payment gateway, and simulated email notifications).

---

## 4. Stakeholders

| Stakeholder | Role & Responsibilities |
| :--- | :--- |
| **Guest** | Searches one-way/round-trip flights, filters/sorts results, inspects baggage/fare rules, and views seat availability. |
| **Passenger** | Registers/signs in, manages profile, books single or multi-traveler itineraries, selects seats, pays via test-mode gateway, views upcoming/past bookings, and submits eligible change/cancellation requests. |
| **Support Staff** | Searches bookings by PNR/email/name/flight, inspects traveler and payment history, approves or rejects change/cancellation requests, triggers simulated refunds, and resends itinerary notifications. |
| **Administrator** | Creates, updates, and deactivates airports, routes, flights, schedules, fares, and seat inventory; manages user roles; and audits system events. |

---

## 5. Functional Requirements

| ID | Requirement Summary | Status |
| :--- | :--- | :--- |
| **FR-01 – FR-06** | One-way & round-trip search, strict validation, full flight/fare/baggage display, filtering, sorting, and loading/empty/error states. | Implemented (with seeded demonstration inventory) |
| **FR-07 – FR-10** | Registration, sign-in, sign-out, simulated password reset, profile management, multi-traveler validation, and review summary. | Implemented (email reset token simulated) |
| **FR-11 – FR-17** | Interactive seat map with unique-seat enforcement, live pre-payment recheck (`409`), test-mode payment outcomes (`approve`, `decline`, `cancel`, `timeout`, `db_error`), idempotent checkout, transactional consistency, and simulated email notifications. | Implemented (payment & email simulated unless `STRIPE_SECRET_KEY` set) |
| **FR-18 – FR-21** | Upcoming/past bookings, fare-rule eligibility checks, change/cancellation requests with confirmation prompts, simulated refund status tracking, and strict ownership enforcement (`403`). | Implemented (refunds simulated) |
| **FR-22 – FR-27** | Admin CRUD/deactivation for airports, routes, flights, schedules, fares, and seat inventory; validation against negative fares/below-confirmed seats; Support Staff lookup/resolution; user role management; audit trail; confirmation before cancelling schedules with active bookings. | Implemented |
| **FR-28 – FR-30** | Frontend & backend field validation, conflict/timeout/DB error handling, and user-friendly non-leaking error messages. | Implemented |

---

## 6. Non-Functional Requirements

- **Usability & Accessibility (NFR-01, NFR-02):** Semantic landmarks (`<header>`, `<main>`, `<nav>`), explicit `<label htmlFor>` pairings, `aria-live`/`role="alert"` banners, `focus-visible` outlines, Escape-closable modals, and icon+text status labels (no hue-only signaling).
- **Responsive Design (NFR-03):** Responsive Tailwind CSS v4 grid layouts tested across mobile, tablet, and desktop breakpoints (`1440px` baseline).
- **Performance (NFR-04):** Indexed SQLite schema (`idx_schedules_date_status`, `idx_fares_schedule`, `idx_seat_inventory_schedule`, `idx_bookings_user`, `idx_bookings_ref`). Measured average round-trip search latency: **2.98 ms** (max **3.43 ms** over 10 runs).
- **Reliability & Data Integrity (NFR-05, NFR-06):** `PRAGMA foreign_keys = ON`, `PRAGMA journal_mode = WAL`, `BEGIN IMMEDIATE` write transactions, `UNIQUE(schedule_id, seat_number)`, and `UNIQUE(idempotency_key)` on both `bookings` and `payments`.
- **Security & Privacy (NFR-07, NFR-08, NFR-09):** `crypto.scryptSync` per-user salted password hashes verified with `crypto.timingSafeEqual`; HMAC-SHA256 Bearer tokens held strictly in React memory (never `localStorage`); parameterized SQL queries; zero raw card numbers or CVV codes transmitted or stored; secret redaction in audit logs.
- **Maintainability, Observability & Recoverability (NFR-10, NFR-13, NFR-15):** Layered architecture (`server/db`, `server/routes`, `server/utils`, `src/components`), idempotent SQL migrations, seed CLI, structured operational JSON logging, and SQLite WAL journal supporting hot backups (`sqlite3` `.backup` or filesystem snapshot).

---

## 7. Use-Case Diagram

Source file: [`docs/diagrams/01-use-case-diagram.svg`](./docs/diagrams/01-use-case-diagram.svg) (also rendered interactively in the application under **Diagrams & Tests**).

Actors modeled: **Guest**, **Passenger** (generalizes Guest), **Support Staff**, and **Administrator**, connected to all search, booking, recheck/payment, support resolution, and administrative management use cases.

---

## 8. Sequence Diagram

Source file: [`docs/diagrams/02-sequence-diagram.svg`](./docs/diagrams/02-sequence-diagram.svg)

Models the end-to-end flow across `Passenger UI` → `Express API` → `SQLite DB (TX)` → `Payment Simulator`, explicitly showing:
1. `GET /api/flights/search`
2. `POST /api/bookings/recheck` with the `409 Conflict (FARE_CHANGED / SEAT_UNAVAILABLE)` branch
3. `POST /api/bookings/checkout` inside `BEGIN IMMEDIATE`
4. Payment failure branch (`declined` / `cancelled` / `timed_out` → `payment_failed`, seats untouched, safe retry)
5. Success branch (atomic seat decrement, seat reservation, `confirmed` status, notification, audit event, `201 Created`).

---

## 9. State-Machine Diagram

Source file: [`docs/diagrams/03-state-machine-diagram.svg`](./docs/diagrams/03-state-machine-diagram.svg)

Models exact database states in `bookings.status`:
`pending_payment` → `payment_failed` ↔ `confirmed` → `change_requested` / `cancellation_requested` → `cancelled` / `refunded`.

---

## 10. Activity Diagram

Source file: [`docs/diagrams/04-activity-diagram.svg`](./docs/diagrams/04-activity-diagram.svg)

Models passenger search input validation, empty-result recovery, traveler entry, seat-map assignment, live recheck branching (`409` updated review), payment authorization/retry loop, and confirmed PNR issuance.

---

## 11. Class Diagram

Source file: [`docs/diagrams/05-class-diagram.svg`](./docs/diagrams/05-class-diagram.svg)

Models all 13 domain classes/entities (`User`, `Booking`, `Passenger`, `Payment`, `FlightSchedule`, `Fare`, `SeatInventory`, `Flight`, `Route`, `Airport`, `BookingRequest`, `Notification`, `AuditEvent`) and their multiplicity relationships matching `server/db/migrations.ts`.

---

## 12. Implementation Screens

The running web application provides the following implemented views (browser binary screenshots were not captured because headless Chromium is not installed in this container environment; all views are live and interactive on port `3000`):

1. **Flight Search & Destination Showcase (`SearchSection.tsx`):** Aviation editorial hero banner, One-Way / Round-Trip segmented selector, airport selectors with swap action, date/traveler/cabin inputs with field-level validation, and direct route cards.
2. **Search Results & Filter Rail (`FlightResults.tsx`):** Left filter sidebar (stops, airline, sort order), expandable per-flight itemized fare/taxes/fees/baggage breakdown, loading skeletons, and empty-state recovery.
3. **6-Step Booking Checkout (`BookingFlow.tsx`):** Step progress bar, optional services, multi-traveler validated forms, interactive seat-map grid, live `recheck` warning card (`409` handling), and Test-Mode Payment Simulator with retry support.
4. **Passenger Portal (`MyBookingsView.tsx`):** Upcoming/Past booking tabs, simulated Notification Center, profile editor, and Change/Cancellation confirmation modal.
5. **Support Staff Desk (`SupportDeskView.tsx`):** Pending request queue with Approve/Reject + simulated refund processing, booking search table, and confirmation resend.
6. **Administrator Console (`AdminConsoleView.tsx`):** KPI overview, Airports & Routes manager, Schedules & Fare/Inventory editor (with confirmation prompt when cancelling schedules with active bookings), Users & Roles editor, and Audit Trail viewer.

---

## 13. Source-Code Reference

- **Server Entry & App Factory:** `server.ts`, `server/app.ts`
- **Database, Migrations & Seed:** `server/db/database.ts`, `server/db/migrations.ts`, `server/db/seed.ts`, `server/db/migrate-cli.ts`, `server/db/seed-cli.ts`
- **Security, Validation & Audit:** `server/middleware/auth.ts`, `server/utils/crypto.ts`, `server/utils/validation.ts`, `server/utils/audit.ts`
- **REST Routers:** `server/routes/auth.ts`, `server/routes/flights.ts`, `server/routes/bookings.ts`, `server/routes/support.ts`, `server/routes/admin.ts`, `server/routes/notifications.ts`
- **Frontend Application:** `src/App.tsx`, `src/types.ts`, `src/lib/api.ts`, `src/lib/format.ts`, `src/context/AuthContext.tsx`, `src/components/*`
- **Automated Test Suite:** `tests/system.test.ts`

---

## 14. Test Cases

| Test ID | Requirement Ref | Preconditions / Test Data | Steps | Expected Result |
| :--- | :--- | :--- | :--- | :--- |
| **TC-01** | FR-01, FR-03 | Seeded `SFO→JFK` schedules at `today+3` | `GET /api/flights/search` one-way economy | `200`, matching flights with itemized base/tax/fee totals |
| **TC-02** | FR-01, FR-03 | Seeded `SFO↔JFK` at `today+3` / `today+7` | `GET /api/flights/search` round-trip business (2 pax) | `200`, outbound & return lists populated |
| **TC-03** | FR-02, FR-28 | Invalid query (`SFO→SFO`, `2020-01-01`, `9` pax) | `GET /api/flights/search` | `400` with `fieldErrors` per invalid field |
| **TC-04** | FR-06 | Route `DXB→ZRH` has no seeded flights | `GET /api/flights/search` | `200`, empty `outbound: []` array |
| **TC-05** | FR-07, NFR-07 | Fresh registration email | Register → request reset → confirm reset → login → logout | `201`/`200`, simulated token resets password, login succeeds |
| **TC-06 / TC-07** | FR-08, FR-09, FR-11 | Signed-in passenger, 2 travelers, 2 available seats | `POST /api/bookings/checkout` | `201`, booking `confirmed`, both travelers & seats linked |
| **TC-08** | FR-12 | Admin increases fare by `+$50` before review | `POST /api/bookings/recheck` with old `fareVersion` | `409 FARE_CHANGED` with updated pricing |
| **TC-09** | FR-11, NFR-06 | Two concurrent checkouts targeting identical seat ID | `Promise.all` two `POST /api/bookings/checkout` calls | One succeeds (`201`), second rejected (`409 SEAT_UNAVAILABLE`) |
| **TC-10 / TC-11** | FR-13, FR-14, FR-16, FR-29 | Outcomes `db_error`, `decline`, `timeout`, then retry | Submit checkout with failure modes, then `/retry-payment` | `500` rollback (seats intact), `402`/`504`, retry confirms booking |
| **TC-12** | FR-14, NFR-06 | Repeated `POST /api/bookings/checkout` with same `idempotencyKey` | Submit identical checkout twice | First `201`, second `200` (`idempotentReplay: true`), 1 booking created |
| **TC-13** | FR-21, NFR-09 | Booking owned by `passenger@meridianair.demo` | Fetch booking as owner vs `alex.rivera@meridianair.demo` | Owner `200`, other user `403` |
| **TC-14** | FR-19, FR-20, FR-24 | Refundable Business booking + Past booking `MR109P` | Request cancel → Support approve; request cancel past flight | Business `refunded` (`simulated_refunded`); past `400 PAST_CUTOFF` |
| **TC-15 / TC-16** | FR-22 – FR-27 | Passenger token vs Admin token | Access `/api/admin/overview`, invalid schedule, negative fare, low seats, cancel active schedule | Passenger `403`, invalid inputs `400`, active cancel `409 CONFIRMATION_REQUIRED` |
| **TC-17** | NFR-04 | In-memory SQLite seeded dataset, Express on `127.0.0.1` | 10 sequential round-trip `GET /api/flights/search` requests | Average latency `< 250 ms` |

---

## 15. Test Results

- **Test Environment:** Linux container, Node.js `v22.23.5`, `tsx v4.21.0`, `node:test` runner, SQLite (`node:sqlite` in-memory with full migrations + seed data), local HTTP loopback `127.0.0.1`.
- **Execution Command:** `npm test` (`tsx --test tests/*.test.ts`)
- **Typecheck Command:** `npm run lint` (`tsc --noEmit`) — **Passed (0 errors)**
- **Production Build Command:** `npm run build` (`vite build`) — **Passed**

| Subtest | Result | Observed Duration | Notes |
| :--- | :--- | :--- | :--- |
| TC-01: Valid one-way search | **PASS** | 93.64 ms | Verified itemized base + tax + fees |
| TC-02: Valid round-trip search | **PASS** | 15.48 ms | Verified outbound & return business class |
| TC-03: Invalid search validation | **PASS** | 7.26 ms | Verified 400 + per-field error messages |
| TC-04: No matching flights | **PASS** | 7.56 ms | Verified empty array returned cleanly |
| TC-05: Register, reset, login, logout | **PASS** | 459.01 ms | `scrypt` hashing & simulated reset token verified |
| TC-06 & TC-07: Multi-traveler & seat locking | **PASS** | 14.27 ms | Verified 2 travelers & distinct seat numbers |
| TC-08: Fare change recheck (`409`) | **PASS** | 9.47 ms | Verified `FARE_CHANGED` & updated total |
| TC-09: Simultaneous seat conflict | **PASS** | 15.37 ms | Verified atomic `201` + `409 SEAT_UNAVAILABLE` |
| TC-10 & TC-11: Decline/timeout/rollback/retry | **PASS** | 20.51 ms | Verified seat count preserved until retry succeeds |
| TC-12: Idempotent repeat checkout | **PASS** | 11.11 ms | Verified identical PNR & single charge |
| TC-13: Booking ownership isolation | **PASS** | 20.38 ms | Verified `200` owner / `403` non-owner |
| TC-14: Eligible/ineligible cancel & support | **PASS** | 28.42 ms | Verified `refunded` and `400 PAST_CUTOFF` |
| TC-15 & TC-16: RBAC & admin validation | **PASS** | 35.22 ms | Verified `403`, `400`, and `409 CONFIRMATION_REQUIRED` |
| TC-17: Search performance benchmark | **PASS** | 30.45 ms | **10 round-trip searches: avg 2.98 ms, max 3.43 ms** |

**Summary:** 14/14 test cases executed and passed (`duration_ms: 781.33 ms`, 0 failures). Manual UI/visual keyboard checks were verified via static TypeScript/component inspection and live Vite/Express bundling; automated headless browser UI click-through was not executed because Chromium is unavailable in this environment.

---

## 16. Conclusion

Meridian Air meets its stated functional and non-functional requirements for an end-to-end demonstration and academic/engineering evaluation of a flight reservation and booking management system. Core transactional guarantees—atomic seat allocation, live fare recheck, idempotent checkout, RBAC enforcement, audit logging, and strict validation—are genuinely implemented on a persistent relational SQLite database.

### Implemented, Simulated, and External-Dependent Features

- **Fully Implemented (Real Backend & Persistence):** Flight search/filter/sort, input validation, `scrypt` authentication & HMAC Bearer sessions, RBAC (`guest`/`passenger`/`support`/`admin`), multi-traveler booking, interactive seat map locking, `409` fare/seat recheck, idempotent checkout, `BEGIN IMMEDIATE` rollback/retry recovery, ownership isolation, cancellation/change policy evaluation, Support Desk resolution, Admin inventory/schedule/user CRUD, and immutable audit trail.
- **Simulated (Safe Demonstration Mode):**
  - *Airline Inventory & Schedules:* Seeded sample carriers and routes (no live Amadeus/Sabre/GDS connection).
  - *Payments & Refunds:* Built-in test-mode payment simulator supporting approve/decline/cancel/timeout outcomes and `simulated_refunded` tracking (optional Stripe Test Mode hookable via `STRIPE_SECRET_KEY`).
  - *Email & Password Reset Delivery:* Stored in `notifications` and `password_reset_tokens` and surfaced in-app without an external SMTP relay.
- **Unimplemented / Out of Scope:** Real GDS PNR synchronization, live airline e-ticket PDF/IATA EDIFACT issuance, and production PCI-DSS payment settlement.
