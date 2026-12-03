import type { NextFunction, Request, Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { verifySessionToken } from '../utils/crypto.ts';

export interface AuthenticatedUser {
  id: number;
  email: string;
  fullName: string;
  phone: string;
  role: 'passenger' | 'support' | 'admin';
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

export function createAuthMiddleware(db: DatabaseSync) {
  function extractUser(req: AuthenticatedRequest): AuthenticatedUser | null {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) return null;
    const token = header.slice('Bearer '.length).trim();
    if (!token) return null;

    const payload = verifySessionToken(token);
    if (!payload) return null;

    const row = db
      .prepare('SELECT id, email, full_name, phone, role, is_active FROM users WHERE id = ?')
      .get(payload.userId) as
      | {
          id: number;
          email: string;
          full_name: string;
          phone: string;
          role: 'passenger' | 'support' | 'admin';
          is_active: number;
        }
      | undefined;

    if (!row || row.is_active !== 1) return null;

    return {
      id: row.id,
      email: row.email,
      fullName: row.full_name,
      phone: row.phone || '',
      role: row.role,
    };
  }

  function authenticateOptional(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
    const user = extractUser(req);
    if (user) req.user = user;
    next();
  }

  function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
    const user = extractUser(req);
    if (!user) {
      res.status(401).json({
        error: 'Authentication required. Please sign in or renew your session.',
        code: 'UNAUTHORIZED',
      });
      return;
    }
    req.user = user;
    next();
  }

  function requireRole(...roles: Array<'passenger' | 'support' | 'admin'>) {
    return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
      if (!req.user) {
        res.status(401).json({
          error: 'Authentication required.',
          code: 'UNAUTHORIZED',
        });
        return;
      }
      if (!roles.includes(req.user.role)) {
        res.status(403).json({
          error: 'You do not have permission to access this resource.',
          code: 'FORBIDDEN',
        });
        return;
      }
      next();
    };
  }

  return { authenticateOptional, requireAuth, requireRole };
}
