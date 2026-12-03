import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  generateResetToken,
  hashPassword,
  hashResetToken,
  signSessionToken,
  verifyPassword,
} from '../utils/crypto.ts';
import { isValidEmail } from '../utils/validation.ts';
import { recordAuditEvent } from '../utils/audit.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';

export function createAuthRouter(
  db: DatabaseSync,
  requireAuth: (req: AuthenticatedRequest, res: any, next: any) => void,
) {
  const router = Router();

  router.post('/register', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const fullName = String(req.body?.fullName || '').trim();
    const phone = String(req.body?.phone || '').trim();

    const fieldErrors: Record<string, string> = {};
    if (!isValidEmail(email)) fieldErrors.email = 'Enter a valid email address.';
    if (password.length < 8) fieldErrors.password = 'Password must be at least 8 characters.';
    if (fullName.length < 2 || fullName.length > 80) fieldErrors.fullName = 'Full name must be 2–80 characters.';
    if (phone && (phone.length < 7 || phone.length > 24)) fieldErrors.phone = 'Enter a valid phone number.';

    if (Object.keys(fieldErrors).length > 0) {
      res.status(400).json({ error: 'Please fix the highlighted registration fields.', fieldErrors });
      return;
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: number } | undefined;
    if (existing) {
      res.status(409).json({
        error: 'An account with this email already exists.',
        fieldErrors: { email: 'Email is already registered.' },
      });
      return;
    }

    const now = new Date().toISOString();
    const passwordHash = hashPassword(password);
    const result = db
      .prepare(
        `INSERT INTO users (email, password_hash, full_name, phone, role, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'passenger', 1, ?, ?)`,
      )
      .run(email, passwordHash, fullName, phone, now, now);

    const userId = Number(result.lastInsertRowid);
    const token = signSessionToken({ userId, email, role: 'passenger' });

    recordAuditEvent(db, { id: userId, email, role: 'passenger' }, 'USER_REGISTERED', 'user', userId, {
      email,
    });

    res.status(201).json({
      token,
      user: { id: userId, email, fullName, phone, role: 'passenger' },
    });
  });

  router.post('/login', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!isValidEmail(email) || !password) {
      res.status(400).json({
        error: 'Email and password are required.',
        fieldErrors: {
          ...(!isValidEmail(email) ? { email: 'Enter a valid email address.' } : {}),
          ...(!password ? { password: 'Enter your password.' } : {}),
        },
      });
      return;
    }

    const row = db
      .prepare('SELECT id, email, password_hash, full_name, phone, role, is_active FROM users WHERE email = ?')
      .get(email) as
      | {
          id: number;
          email: string;
          password_hash: string;
          full_name: string;
          phone: string;
          role: 'passenger' | 'support' | 'admin';
          is_active: number;
        }
      | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (row.is_active !== 1) {
      res.status(403).json({ error: 'This account has been deactivated. Contact an administrator.' });
      return;
    }

    const token = signSessionToken({ userId: row.id, email: row.email, role: row.role });
    recordAuditEvent(db, { id: row.id, email: row.email, role: row.role }, 'USER_SIGNED_IN', 'user', row.id, {});

    res.json({
      token,
      user: {
        id: row.id,
        email: row.email,
        fullName: row.full_name,
        phone: row.phone || '',
        role: row.role,
      },
    });
  });

  router.post('/logout', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.user) {
      recordAuditEvent(
        db,
        { id: req.user.id, email: req.user.email, role: req.user.role },
        'USER_SIGNED_OUT',
        'user',
        req.user.id,
        {},
      );
    }
    res.json({ ok: true });
  });

  router.post('/password-reset/request', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Enter a valid email address.', fieldErrors: { email: 'Invalid email.' } });
      return;
    }

    const user = db.prepare('SELECT id, email, role, is_active FROM users WHERE email = ?').get(email) as
      | { id: number; email: string; role: string; is_active: number }
      | undefined;

    if (!user || user.is_active !== 1) {
      // Do not leak user existence in production wording, though indicate simulated delivery
      res.json({
        message: 'If an active account exists for that email, a simulated password reset link has been issued.',
        simulated: true,
      });
      return;
    }

    const rawToken = generateResetToken();
    const tokenHash = hashResetToken(rawToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 30 * 60_000).toISOString();

    db.prepare(
      `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, created_at)
       VALUES (?, ?, ?, ?)`,
    ).run(user.id, tokenHash, expiresAt, now.toISOString());

    recordAuditEvent(
      db,
      { id: user.id, email: user.email, role: user.role },
      'PASSWORD_RESET_REQUESTED',
      'user',
      user.id,
      { simulatedEmail: true },
    );

    res.json({
      message: 'Simulated email reset token generated (expires in 30 minutes).',
      simulated: true,
      simulatedResetToken: rawToken,
      expiresAt,
    });
  });

  router.post('/password-reset/confirm', (req, res) => {
    const rawToken = String(req.body?.token || '').trim();
    const newPassword = String(req.body?.newPassword || '');

    const fieldErrors: Record<string, string> = {};
    if (!rawToken) fieldErrors.token = 'Reset token is required.';
    if (newPassword.length < 8) fieldErrors.newPassword = 'New password must be at least 8 characters.';
    if (Object.keys(fieldErrors).length > 0) {
      res.status(400).json({ error: 'Invalid password reset submission.', fieldErrors });
      return;
    }

    const tokenHash = hashResetToken(rawToken);
    const record = db
      .prepare(
        `SELECT prt.id, prt.user_id, prt.expires_at, prt.used_at, u.email, u.role
         FROM password_reset_tokens prt
         JOIN users u ON u.id = prt.user_id
         WHERE prt.token_hash = ?`,
      )
      .get(tokenHash) as
      | { id: number; user_id: number; expires_at: string; used_at: string | null; email: string; role: string }
      | undefined;

    if (!record || record.used_at || record.expires_at < new Date().toISOString()) {
      res.status(400).json({ error: 'Reset token is invalid or has expired.' });
      return;
    }

    const now = new Date().toISOString();
    const newHash = hashPassword(newPassword);
    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(newHash, now, record.user_id);
    db.prepare('UPDATE password_reset_tokens SET used_at = ? WHERE id = ?').run(now, record.id);

    recordAuditEvent(
      db,
      { id: record.user_id, email: record.email, role: record.role },
      'PASSWORD_RESET_COMPLETED',
      'user',
      record.user_id,
      {},
    );

    res.json({ message: 'Your password has been updated. You may now sign in.' });
  });

  router.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  router.patch('/me', requireAuth, (req: AuthenticatedRequest, res) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const fullName = String(req.body?.fullName || '').trim();
    const phone = String(req.body?.phone || '').trim();
    const fieldErrors: Record<string, string> = {};
    if (fullName.length < 2 || fullName.length > 80) fieldErrors.fullName = 'Full name must be 2–80 characters.';
    if (phone && (phone.length < 7 || phone.length > 24)) fieldErrors.phone = 'Enter a valid phone number.';
    if (Object.keys(fieldErrors).length > 0) {
      res.status(400).json({ error: 'Please fix the highlighted profile fields.', fieldErrors });
      return;
    }

    const now = new Date().toISOString();
    db.prepare('UPDATE users SET full_name = ?, phone = ?, updated_at = ? WHERE id = ?').run(
      fullName,
      phone,
      now,
      req.user.id,
    );

    recordAuditEvent(
      db,
      { id: req.user.id, email: req.user.email, role: req.user.role },
      'PROFILE_UPDATED',
      'user',
      req.user.id,
      {},
    );

    res.json({
      user: {
        ...req.user,
        fullName,
        phone,
      },
    });
  });

  return router;
}
