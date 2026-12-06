import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const DEFAULT_DATABASE_PATH = fileURLToPath(new URL('../../data/ticketing.sqlite', import.meta.url));
const SCHEMA_PATH = fileURLToPath(new URL('./schema.sql', import.meta.url));

export function createDatabase(databasePath = DEFAULT_DATABASE_PATH) {
  if (databasePath !== ':memory:') {
    mkdirSync(path.dirname(path.resolve(databasePath)), { recursive: true });
  }

  const database = new DatabaseSync(databasePath);
  database.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 10000;');
  database.exec(readFileSync(SCHEMA_PATH, 'utf8'));
  addMissingColumns(database);
  return database;
}

// CREATE TABLE IF NOT EXISTS does not change a table that already exists,
// so a database made before Build 8 needs the refund column added by hand.
function addMissingColumns(database) {
  const bookingColumns = database.prepare('PRAGMA table_info(bookings)').all().map(column => column.name);
  if (!bookingColumns.includes('refund_cents')) {
    database.exec('ALTER TABLE bookings ADD COLUMN refund_cents INTEGER');
  }
}

export { DEFAULT_DATABASE_PATH };
