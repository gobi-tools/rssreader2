import assert from "node:assert/strict";
import test, { after, describe } from "node:test";
import { Hono } from "hono";

// Import order matters: fixtures point DATABASE_URL at a temp file
// before anything below (profile -> db) opens it.
import { authed, cleanup, signIn } from "./test-fixtures.js";
import { profileRoutes } from "./profile.js";
import type { AuthedEnv } from "../middleware/session.js";

after(cleanup);

// The guarded routes run behind the fixtures' stubbed session...
const app = authed().route("/profile", profileRoutes);
// ...and without it requireAuth must bounce guests to the login form.
const guest = new Hono<AuthedEnv>().route("/profile", profileRoutes);

const get = (p: string) => app.request(`http://localhost${p}`);

describe("profileRoutes", () => {
  describe("GET /profile", () => {
    test("guests are redirected to the login form", async () => {
      const res = await guest.request("http://localhost/profile");
      assert.equal(res.status, 303);
      assert.equal(res.headers.get("Location"), "/login");
    });

    test("shows the signed-in email behind the sign-out form", async () => {
      const userId = signIn();
      const res = await get("/profile");
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes(`Welcome, ${userId}@example.com`));
      assert.ok(html.includes("<title>Profile</title>"));
      assert.ok(html.includes('action="/logout"'));
    });
  });
});
