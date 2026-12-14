import express from 'express';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { createAuthMiddleware } from './middleware/auth.ts';
import { createAuthRouter } from './routes/auth.ts';
import { createFlightsRouter } from './routes/flights.ts';
import { createBookingsRouter } from './routes/bookings.ts';
import { createSupportRouter } from './routes/support.ts';
import { createAdminRouter } from './routes/admin.ts';
import { createNotificationsRouter } from './routes/notifications.ts';

export function createApp(db: DatabaseSync) {
  const app = express();
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);

    if (origin && (allowedOrigins.length === 0 || allowedOrigins.includes(origin))) {
      res.header('Access-Control-Allow-Origin', origin);
      res.header('Vary', 'Origin');
    }
    res.header('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');

    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });
  app.use(express.json({ limit: '1mb' }));
  app.use('/diagrams', express.static(path.resolve(process.cwd(), 'docs/diagrams')));

  const { requireAuth, requireRole } = createAuthMiddleware(db);

  app.get('/api/health', (_req, res) => {
    const paymentMode =
      process.env.PAYMENT_MODE === 'stripe_test' && process.env.STRIPE_SECRET_KEY ? 'stripe_test' : 'simulator';
    res.json({
      ok: true,
      service: 'Meridian Air Reservation API',
      paymentMode,
      inventoryMode: 'simulated_demonstration',
      emailMode: 'simulated',
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', createAuthRouter(db, requireAuth));
  app.use('/api', createFlightsRouter(db));
  app.use('/api/bookings', createBookingsRouter(db, requireAuth));
  app.use('/api/notifications', createNotificationsRouter(db, requireAuth));
  app.use('/api/support', createSupportRouter(db, requireAuth, requireRole));
  app.use('/api/admin', createAdminRouter(db, requireAuth, requireRole));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Safe error boundary (never expose stack traces or secrets)
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (process.env.NODE_ENV !== 'test') {
      console.error('[API_ERROR]', err.message);
    }
    res.status(500).json({ error: 'An unexpected server error occurred. Please try again.' });
  });

  return app;
}
