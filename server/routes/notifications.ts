import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { AuthenticatedRequest } from '../middleware/auth.ts';

export function createNotificationsRouter(
  db: DatabaseSync,
  requireAuth: (req: AuthenticatedRequest, res: any, next: any) => void,
) {
  const router = Router();

  router.get('/', requireAuth, (req: AuthenticatedRequest, res) => {
    const notifications = db
      .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50')
      .all(req.user!.id);
    res.json({ notifications });
  });

  return router;
}
