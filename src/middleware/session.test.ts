// Must stay the first import: it points DATABASE_URL at a temp file
// before db/index.js (imported below) opens anything.
import { cleanup, db, seedUser } from "../routes/test-fixtures.js";

import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test, { after, describe } from "node:test";
import { Hono } from "hono";
import { eq } from "drizzle-orm";

import { session as sessionTable } from "../db/auth-schema.js";
import { session, type AuthEnv } from "./session.js";

after(cleanup);

/** Insert a session row; returns its id. */
function insertSession(userId: string, expiresAt: Date): string {
  const id = `s-${randomUUID()}`;
  db.insert(sessionTable)
    .values({
      id,
      expiresAt,
      token: randomBytes(16).toString("hex"),
      updatedAt: new Date(),
      userId,
    })
    .run();
  return id;
}

const rowExists = async (id: string) =>
  (await db.query.session.findFirst({ where: eq(sessionTable.id, id) })) !== undefined;

describe("session middleware", () => {
  test("sweeps expired sessions at most once per interval", async () => {
    const userId = seedUser();
    const expired = insertSession(userId, new Date(Date.now() - 1_000));
    const live = insertSession(userId, new Date(Date.now() + 3_600_000));

    const app = new Hono<AuthEnv>().use(session).get("/", (c) => c.text("ok"));

    // First request through the middleware also clears the backlog.
    const first = await app.request("http://localhost/");
    assert.equal(first.status, 200);
    assert.equal(await rowExists(expired), false, "expired session deleted");
    assert.equal(await rowExists(live), true, "live session kept");

    // Within the interval the gate holds: no second DELETE.
    const expiredAgain = insertSession(userId, new Date(Date.now() - 1_000));
    await app.request("http://localhost/");
    assert.equal(await rowExists(expiredAgain), true, "no sweep within the interval");
  });
});
