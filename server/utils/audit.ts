import type { DatabaseSync } from 'node:sqlite';

export interface AuditActor {
  id: number | null;
  email: string;
  role: string;
}

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordHash',
  'password_hash',
  'token',
  'resetToken',
  'cardNumber',
  'cvv',
  'cvc',
  'securityCode',
  'authorization',
]);

function sanitizeDetails(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sanitizeDetails);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeDetails(v);
      }
    }
    return out;
  }
  return value;
}

export function recordAuditEvent(
  db: DatabaseSync,
  actor: AuditActor,
  action: string,
  entityType: string,
  entityId: string | number,
  details: Record<string, unknown> = {},
): void {
  const safeDetails = sanitizeDetails(details);
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO audit_events (actor_id, actor_email, actor_role, action, entity_type, entity_id, details_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    actor.id,
    actor.email,
    actor.role,
    action,
    entityType,
    String(entityId),
    JSON.stringify(safeDetails),
    now,
  );
}

export function logOperationalEvent(level: 'INFO' | 'WARN' | 'ERROR', event: string, meta: Record<string, unknown> = {}): void {
  const timestamp = new Date().toISOString();
  const safeMeta = sanitizeDetails(meta);
  if (process.env.NODE_ENV !== 'test') {
    console.log(JSON.stringify({ timestamp, level, event, ...(safeMeta as Record<string, unknown>) }));
  }
}
