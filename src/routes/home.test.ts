import assert from "node:assert/strict";
import test, { after, describe } from "node:test";
import { Hono } from "hono";

// Import order matters: fixtures point DATABASE_URL at a temp file
// before anything below (home -> db) opens it.
import {
  authed,
  cleanup,
  seedFeed,
  seedItem,
  seedSection,
  seedSectionFeed,
  seedSubscription,
  signIn,
} from "./test-fixtures.js";
import { homeRoutes } from "./home.js";
import type { AuthedEnv } from "../middleware/session.js";

after(cleanup);

// The guarded routes run behind the fixtures' stubbed session...
const app = authed().route("/", homeRoutes);
// ...and without it requireAuth must bounce guests to the login form.
const guest = new Hono<AuthedEnv>().route("/", homeRoutes);

const get = (p: string) => app.request(`http://localhost${p}`);

describe("homeRoutes", () => {
  describe("GET /", () => {
    test("guests are redirected to the login form", async () => {
      const res = await guest.request("http://localhost/");
      assert.equal(res.status, 303);
      assert.equal(res.headers.get("Location"), "/login");
    });

    test("an empty dashboard counts zero sections", async () => {
      signIn();
      const res = await get("/");
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes("<title>Home</title>"));
      assert.ok(html.includes("0 Newsletters"));
    });

    test("sections render A-Z with their unread counts", async () => {
      const userId = signIn();
      const tech = seedSection(userId, "Tech");
      seedSection(userId, "Daily");

      const feedId = seedFeed("https://tech.example/rss", "Tech Digest");
      const subscriptionId = seedSubscription(userId, feedId);
      seedSectionFeed(tech, subscriptionId);
      seedItem(feedId, { title: "One" });
      seedItem(feedId, { title: "Two" });

      const res = await get("/");
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes("2 Newsletters"));
      assert.ok(html.includes("Daily"));
      assert.ok(html.includes("Tech"));
      // Only the section with unread items gets the badge.
      assert.ok(html.includes("(2 new)"));
      assert.ok(!html.includes("(0 new)"));
      // A-Z ordering, not insertion order.
      assert.ok(html.indexOf("Daily") < html.indexOf("Tech"));
      // The client-side search box renders on the page.
      assert.ok(html.includes('id="search-bar"'), "search bar");
    });
  });
});
