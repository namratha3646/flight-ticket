import { createDatabase } from './database.ts';

const dbPath = process.env.DATABASE_PATH || './data/meridian.db';
const db = createDatabase(dbPath, { autoSeed: true });
db.close();
console.log(`Seed data verified/applied in ${dbPath}`);
