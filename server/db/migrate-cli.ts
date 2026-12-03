import { createDatabase } from './database.ts';

const dbPath = process.env.DATABASE_PATH || './data/meridian.db';
const db = createDatabase(dbPath, { autoSeed: false });
db.close();
console.log(`Migrations applied successfully to ${dbPath}`);
