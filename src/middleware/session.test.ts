// Must stay the first import: it points DATABASE_URL at a temp file
// before db/client.js (imported by the fixtures below) opens anything.
import {
  cleanup,
  seedSession,
  seedUser,
  sessionExists,
} from "../routes/test-fixtures.js";

import assert from "node:assert/strict";
import test, { after, describe } from "node:test";
import { Hono } from "hono";

import { session, type AuthEnv } from "./session.js";

after(cleanup);

/** Insert a session row; returns its id. */
const insertSession = seedSession;

describe("session middleware", () => {
  test("sweeps expired sessions at most once per interval", async () => {
    const userId = seedUser();
    const expired = insertSession(userId, new Date(Date.now() - 1_000));
    const live = insertSession(userId, new Date(Date.now() + 3_600_000));

    const app = new Hono<AuthEnv>().use(session).get("/", (c) => c.text("ok"));

    // First request through the middleware also clears the backlog.
    const first = await app.request("http://localhost/");
    assert.equal(first.status, 200);
    assert.equal(sessionExists(expired), false, "expired session deleted");
    assert.equal(sessionExists(live), true, "live session kept");

    // Within the interval the gate holds: no second DELETE.
    const expiredAgain = insertSession(userId, new Date(Date.now() - 1_000));
    await app.request("http://localhost/");
    assert.equal(sessionExists(expiredAgain), true, "no sweep within the interval");
  });
});
