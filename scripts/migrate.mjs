/**
 * Applies pending Reylo migrations to DATABASE_URL.
 *
 * Existing databases created by Drizzle must be baselined once before their
 * first Reylo migration, running nothing:
 *   npx reylo migrate history push --url sqlite:./data/app.sqlite
 *
 * Run inside the container:
 *   docker compose -f docker-compose.prod.yml exec app node scripts/migrate.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from 'reylo';

const url = process.env.DATABASE_URL ?? './data/app.sqlite';
const filename = url.startsWith('sqlite:') ? url.slice('sqlite:'.length) : url;

if (filename !== ':memory:') {
  fs.mkdirSync(path.dirname(filename), { recursive: true });
}

const sqlite = new DatabaseSync(filename);
try {
  sqlite.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  await migrate(sqlite);
  console.log(`[migrate] migrations up to date (${filename})`);
} finally {
  sqlite.close();
}
