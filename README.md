# Meridian Air — Flight Reservation and Booking Management System

A full-stack flight reservation, seat selection, transactional booking, passenger management, support desk, and airline administration system built with React, TypeScript, Tailwind CSS, Express, and SQLite (`node:sqlite`).

> **Demonstration & Simulation Notice:** Flight schedules, airline inventory, email notifications, password reset token delivery, and payment processing (when no Stripe key is configured) operate in clearly labeled **Simulated Demonstration Mode**.

## Prerequisites

- **Node.js:** v22.13+ (tested with the built-in `node:sqlite` module)
- **npm:** v10+

## Installation & Configuration

1. Install dependencies:
   ```bash
   npm install
   ```
2. Optionally copy `.env.example` to `.env` and configure the app. Never commit real API keys or secrets.

## Database Setup & Seed Data

Database migrations and seed data run automatically on server startup if the database is empty. They can also be run manually:

```bash
npm run db:migrate
npm run db:seed
```

The demonstration data includes nine airports (`SFO`, `JFK`, `LHR`, `HND`, `ZRH`, `SIN`, `CDG`, `DXB`, and `DEL`), daily flights in both directions between every airport pair, and schedules from today through 30 days ahead. Each schedule includes four cabin classes and interactive seat inventory. Three sample bookings are also included (`MR842K`, `MR109P`, `MR551X`).

The generated SQLite database is stored under `data/` and is excluded from Git.

## Demo Accounts

All demonstration accounts use password `MeridianDemo!2026`.

| Role | Email | Capabilities |
| :--- | :--- | :--- |
| **Passenger** | `passenger@meridianair.demo` | Search, book, select seats, manage upcoming/past bookings, request changes/cancellations |
| **Passenger 2** | `alex.rivera@meridianair.demo` | Secondary passenger for ownership isolation testing (`MR551X`) |
| **Support Staff** | `support@meridianair.demo` | Look up bookings, resolve change/cancellation requests, issue simulated refunds |
| **Administrator** | `admin@meridianair.demo` | Manage airports, routes, flights, schedules, fares, seat inventory, user roles, audit log |

## Running the Application

Start the development server (Vite + Express API on port 3000 by default):

```bash
npm run dev
```

Other useful commands:

```bash
npm run lint   # Type-check
npm run build  # Production build
npm test       # Integration and unit tests
```

## Deploying the frontend and API

Netlify only hosts static files and cannot run this project's Express and SQLite
backend. Deploy the repository as a Render web service using [`render.yaml`](./render.yaml),
then set the Netlify build environment variable:

```text
VITE_API_BASE_URL=https://your-render-service.onrender.com
```

Redeploy Netlify after setting the variable. The Render service allows CORS from
`https://flightsdfnamratha.netlify.app` by default.

## Project Documentation

- **API Reference:** [`docs/API.md`](./docs/API.md)
- **System Diagrams (SVG and JPEG):** [`docs/diagrams/`](./docs/diagrams/)
- **Full Project Report:** [`REPORT.md`](./REPORT.md)
