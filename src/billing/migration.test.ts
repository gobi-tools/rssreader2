import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after, describe } from "node:test";
import Database from "better-sqlite3";

const DAY_MS = 24 * 60 * 60 * 1000;
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "rssfolio-migration-"));

after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

function applySql(db: Database.Database, file: string): void {
  const sql = fs.readFileSync(path.join("drizzle", file), "utf8");
  for (const statement of sql.split("--> statement-breakpoint")) {
    if (statement.trim()) db.exec(statement);
  }
}

describe("billing migration backfill", () => {
  test("existing accounts get a 14-day trial row when billing ships", () => {
    const db = new Database(path.join(tempDir, "backfill.sqlite"));

    // Everything before billing, then an account created without one.
    for (const file of fs
      .readdirSync("drizzle")
      .filter((name) => /^000[0-7]_.*\.sql$/.test(name))
      .sort()) {
      applySql(db, file);
    }
    const before = Date.now();
    db.prepare(
      "insert into user (id, name, email, email_verified, created_at, updated_at) values (?, ?, ?, ?, ?, ?)",
    ).run("u-existing", "Existing", "existing@example.com", 0, before, before);

    applySql(db, "0008_violet_layla_miller.sql");

    const row = db
      .prepare(
        "select user_id, status, current_period_end from billing_subscription where user_id = ?",
      )
      .get("u-existing") as
      | {
          user_id: string;
          status: string;
          current_period_end: number;
        }
      | undefined;
    assert.ok(row, "the existing account has a billing row");
    assert.equal(row.user_id, "u-existing");
    assert.equal(row.status, "trial");
    const days = (row.current_period_end - before) / DAY_MS;
    assert.ok(days > 13.99 && days < 14.01, `trial ends 14 days out (got ${days})`);

    db.close();
  });
});
