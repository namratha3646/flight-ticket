# Meridian Air — REST API Documentation

Base URL: `/api`
Authentication: `Authorization: Bearer <HMAC-SHA256 Session Token>` (held in client memory).

---

## 1. Health & Auth

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Returns service health and active mode (`simulator` vs `stripe_test`). |
| `POST` | `/api/auth/register` | Public | Registers a `passenger` account with `scrypt` hashed password. |
| `POST` | `/api/auth/login` | Public | Authenticates credentials and returns Bearer token + user profile. |
| `POST` | `/api/auth/logout` | Auth | Audits sign-out event. |
| `POST` | `/api/auth/password-reset/request` | Public | Generates expiring reset token (returns `simulatedResetToken` in demo mode). |
| `POST` | `/api/auth/password-reset/confirm` | Public | Verifies token hash and updates password. |
| `GET` | `/api/auth/me` | Auth | Returns current authenticated user profile. |
| `PATCH` | `/api/auth/me` | Auth | Updates authenticated user's `fullName` and `phone`. |

---

## 2. Flight Search & Seat Inventory

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/airports` | Public | Lists active airports. |
| `GET` | `/api/flights/search` | Public | Searches one-way or round-trip flights. Validates `tripType`, `origin`, `destination`, `departureDate`, `returnDate`, `passengers` (1–6), `cabinClass`. Returns `400` with `fieldErrors` on invalid input. |
| `GET` | `/api/flights/:scheduleId/details` | Public | Returns schedule metadata, cabin fares, baggage/fare rules, and seat map (`seat_inventory`). |

---

## 3. Booking, Recheck, Payment & Requests

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/bookings/recheck` | Auth | Re-validates schedule status, `fare_version`, available seats, and selected seat availability. Returns `409 Conflict` (`FARE_CHANGED`, `SEAT_UNAVAILABLE`, `INSUFFICIENT_SEATS`, `FLIGHT_UNAVAILABLE`) on mismatch. |
| `POST` | `/api/bookings/checkout` | Auth | Transactional (`BEGIN IMMEDIATE`) idempotent checkout. Accepts `idempotencyKey`, `travelers`, tokenized `{ cardBrand, cardLast4 }`, and `simulatedOutcome` (`approve` \| `decline` \| `cancel` \| `timeout` \| `db_error`). Never stores raw PAN/CVV. |
| `POST` | `/api/bookings/:id/retry-payment` | Owner | Retries payment on a `payment_failed` booking after rechecking inventory and seats. |
| `GET` | `/api/bookings` | Auth | Lists bookings belonging to the authenticated user. |
| `GET` | `/api/bookings/:id` | Owner / Staff / Admin | Returns full booking itinerary, travelers, payments, and requests. Returns `403` for non-owners. |
| `POST` | `/api/bookings/:id/requests` | Owner | Submits `change` or `cancellation` request; enforces cutoff & fare rules. |
| `GET` | `/api/notifications` | Auth | Lists in-app and simulated email notifications for the user. |

---

## 4. Support Staff Operations (`role: support | admin`)

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/api/support/bookings?q=&status=` | Searches all bookings by PNR, passenger name/email, or flight number. |
| `GET` | `/api/support/requests` | Lists passenger change and cancellation requests. |
| `POST` | `/api/support/requests/:requestId/resolve` | Approves or rejects request, updates refund status (`simulated_refunded` when applicable), releases inventory on cancellation, and logs audit event. |
| `POST` | `/api/support/bookings/:id/resend-confirmation` | Queues simulated email confirmation notification. |

---

## 5. Administrator Operations (`role: admin`)

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/api/admin/overview` | Operational KPIs (airports, flights, schedules, bookings, revenue). |
| `GET / POST / PATCH` | `/api/admin/airports` | Create, view, update, deactivate airports. |
| `GET / POST / PATCH` | `/api/admin/routes` | Create, view, deactivate routes (`origin != destination`). |
| `GET / POST / PATCH` | `/api/admin/flights` | Create, view, deactivate flights (`409 CONFIRMATION_REQUIRED` if active bookings exist). |
| `GET / POST / PATCH` | `/api/admin/schedules` | Manage schedules (`arrival > departure`; `409 CONFIRMATION_REQUIRED` when cancelling with active bookings). |
| `PATCH` | `/api/admin/fares/:fareId` | Update fares/taxes/fees/seats (`>= 0`, `totalSeats >= confirmedSeats`; increments `fare_version`). |
| `GET / PATCH` | `/api/admin/users` | View users and update roles/active status (self-demotion blocked). |
| `GET` | `/api/admin/audit-events` | Query immutable audit log of system actions. |
