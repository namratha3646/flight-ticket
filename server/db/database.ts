import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { runMigrations } from './migrations.ts';
import { seedDatabase } from './seed.ts';

let sharedDb: DatabaseSync | null = null;

export function createDatabase(dbPath: string, options?: { autoSeed?: boolean }): DatabaseSync {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(path.resolve(dbPath));
    fs.mkdirSync(dir, { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA busy_timeout = 5000;');
  }
  runMigrations(db);
  if (options?.autoSeed !== false) {
    seedDatabase(db);
  }
  return db;
}

export function getDb(): DatabaseSync {
  if (!sharedDb) {
    const dbPath = process.env.DATABASE_PATH || './data/meridian.db';
    sharedDb = createDatabase(dbPath, { autoSeed: true });
  }
  return sharedDb;
}

export function runInTransaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback errors if transaction already aborted
    }
    throw err;
  }
}
