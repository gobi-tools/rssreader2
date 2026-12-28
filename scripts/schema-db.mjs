/**
 * Creates or updates the ignored schema database used by Reylo for SQL type
 * inference (see .reylo.yaml). Safe to run repeatedly and on a clean checkout.
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from 'reylo';

const url = process.env.REYLO_SCHEMA_DATABASE_URL ?? 'sqlite:./data/schema.sqlite';
if (!url.startsWith('sqlite:')) {
  throw new Error(`REYLO_SCHEMA_DATABASE_URL must be a sqlite: URL, got: ${url}`);
}

const filename = url.slice('sqlite:'.length);
if (filename !== ':memory:') {
  mkdirSync(dirname(filename), { recursive: true });
}

const db = new DatabaseSync(filename);
try {
  await migrate(db);
} finally {
  db.close();
}

console.log(`[schema-db] ready (${filename})`);
