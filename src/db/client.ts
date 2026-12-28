import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { migrate } from "reylo";
import { DATABASE_URL } from "./db.url.js";

const databasePath = DATABASE_URL.startsWith("sqlite:")
  ? DATABASE_URL.slice("sqlite:".length)
  : DATABASE_URL;

if (databasePath !== ":memory:") {
  mkdirSync(dirname(databasePath), { recursive: true });
}

export const db = new DatabaseSync(databasePath);
db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");

export async function initDb(): Promise<void> {
  await migrate(db);
}

/**
 * Runs synchronous work in a SQLite transaction. Reylo queries inside the
 * callback must use `.runSync()`: SQLite transactions cannot await.
 */
export async function transaction<T>(fn: () => T | Promise<T>): Promise<T> {
  db.exec("BEGIN");
  try {
    const result = await fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
