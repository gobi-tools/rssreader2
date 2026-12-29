import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, describe } from "node:test";
import { Hono } from "hono";

// Import order matters: fixtures point DATABASE_URL at a temp file
// before anything below (items -> db) opens it.
import {
  authed,
  cleanup,
  listItemReads,
  seedFeed,
  seedItem,
  seedSubscription,
  signIn,
} from "./test-fixtures.js";
import { itemsRoute } from "./web.js";
import type { AuthedEnv } from "../middleware/session.js";

after(cleanup);

// The guarded route runs behind the fixtures' stubbed session...
const app = authed().route("/items", itemsRoute);
// ...and without it requireAuth must bounce guests to the login form.
const guest = new Hono<AuthedEnv>().route("/items", itemsRoute);

const get = (p: string) => app.request(`http://localhost${p}`);
const getAsGuest = (p: string) => guest.request(`http://localhost${p}`);

function location(res: Response): string {
  const loc = res.headers.get("Location");
  assert.ok(loc, "response has a Location header");
  return loc;
}

const readsOf = listItemReads;

/** An item behind `userId`'s own subscription. */
function seedOwnItem(userId: string) {
  const feedId = seedFeed(`https://${randomUUID()}.example/rss`, "Feed");
  seedSubscription(userId, feedId);
  const url = `https://${randomUUID()}.example/post`;
  const itemId = seedItem(feedId, { url });
  return { itemId, url };
}

describe("itemsRoute", () => {
  describe("GET /items/:id/open", () => {
    test("guests are redirected to the login form", async () => {
      const res = await getAsGuest("/items/anything/open");
      assert.equal(res.status, 303);
      assert.equal(res.headers.get("Location"), "/login");
    });

    test("marks the item read and redirects to its URL", async () => {
      const userId = signIn();
      const { itemId, url } = seedOwnItem(userId);

      const res = await get(`/items/${itemId}/open`);
      assert.equal(res.status, 302);
      assert.equal(location(res), url);

      const reads = readsOf(itemId);
      assert.equal(reads.length, 1);
      assert.equal(reads[0].userId, userId);
    });

    test("opening the same item twice keeps a single read row", async () => {
      const userId = signIn();
      const { itemId } = seedOwnItem(userId);

      await get(`/items/${itemId}/open`);
      const res = await get(`/items/${itemId}/open`);
      assert.equal(res.status, 302);
      assert.equal(readsOf(itemId).length, 1);
    });

    test("an unknown item id is a 404", async () => {
      signIn();
      const res = await get("/items/nope/open");
      assert.equal(res.status, 404);
    });

    test("an item with a non-http(s) URL is refused and not marked read", async () => {
      const userId = signIn();
      const feedId = seedFeed("https://unsafe.example/rss", "Feed");
      seedSubscription(userId, feedId);
      const itemId = seedItem(feedId, { url: "javascript:alert(1)" });

      const res = await get(`/items/${itemId}/open`);
      assert.equal(res.status, 404);
      assert.equal(readsOf(itemId).length, 0);
    });

    test("an item behind another user's subscription is a 404", async () => {
      const ownerId = signIn();
      const { itemId } = seedOwnItem(ownerId);
      signIn(); // the stub session now speaks for a different user

      const res = await get(`/items/${itemId}/open`);
      assert.equal(res.status, 404);
      assert.equal(readsOf(itemId).length, 0, "nothing was marked read");
    });
  });
});
