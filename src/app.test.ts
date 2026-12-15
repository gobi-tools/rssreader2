import assert from "node:assert/strict";
import test, { after, describe } from "node:test";

// Import order matters: fixtures point DATABASE_URL at a temp file
// before anything below (app -> routes -> db) opens it.
import { cleanup } from "./routes/test-fixtures.js";
import { app } from "./app.js";
import { auth } from "./auth.js";

after(cleanup);

/** Run `fn` with a call counter wrapped around better-auth's session lookup. */
async function countSessionLookups(fn: () => unknown): Promise<number> {
  const original = auth.api.getSession;
  let calls = 0;
  auth.api.getSession = ((...args: Parameters<typeof original>) => {
    calls++;
    return original.apply(auth.api, args);
  }) as typeof original;
  try {
    await fn();
    return calls;
  } finally {
    auth.api.getSession = original;
  }
}

describe("app", () => {
  test("the session lookup runs once per request", async () => {
    // Each request used to pass through every registered copy of the
    // session middleware before reaching its handler (2× for /home,
    // 6× for /items) — six identical cookie lookups.
    const home = await countSessionLookups(() =>
      app.request("http://localhost/home"),
    );
    assert.equal(home, 1, "GET /home");

    const item = await countSessionLookups(() =>
      app.request("http://localhost/items/no-such-item/open"),
    );
    assert.equal(item, 1, "GET /items/:id/open");
  });
});
