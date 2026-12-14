import assert from "node:assert/strict";
import test, { after, describe } from "node:test";
import { eq } from "drizzle-orm";

// Import order matters: fixtures point DATABASE_URL at a temp file
// before anything below (feeds -> db) opens it.
import {
  cleanup,
  db,
  seedFeed,
  seedSubscription,
  seedUser,
} from "./routes/test-fixtures.js";
import { refreshFeeds } from "./feeds.js";
import { feed } from "./db/feeds-schema.js";

after(cleanup);

const lastErrorOf = (feedId: string) =>
  db.select().from(feed).where(eq(feed.id, feedId)).get()?.lastError;

describe("refreshFeeds", () => {
  // Every seeded URL fails URL.canParse inside fetchFeed, before any
  // network I/O — the same offline trick sections.test.ts uses.
  test("feeds nobody subscribes to are left alone", async () => {
    const userId = seedUser();
    const orphan = seedFeed("not-a-url-orphan", "Orphan");
    const subscribed = seedFeed("not-a-url-subscribed", "Subscribed");
    seedSubscription(userId, subscribed);

    await refreshFeeds();

    // The orphan was never attempted...
    assert.equal(lastErrorOf(orphan), null);
    // ...the subscribed one was, and failed offline as designed.
    assert.equal(lastErrorOf(subscribed), "That doesn't look like a URL");
  });

  test("a feed that failed less than a day ago is not retried", async () => {
    const userId = seedUser();
    const feedId = seedFeed("not-a-url-recent", "Recent failure");
    seedSubscription(userId, feedId);
    db.update(feed)
      .set({
        lastError: "The server answered 404 Not Found",
        lastFetchedAt: new Date(),
      })
      .where(eq(feed.id, feedId))
      .run();

    await refreshFeeds();

    // Untouched: still the old message — no fresh attempt was made.
    assert.equal(lastErrorOf(feedId), "The server answered 404 Not Found");
  });

  test("a feed failing since yesterday is retried", async () => {
    const userId = seedUser();
    const feedId = seedFeed("not-a-url-stale", "Stale failure");
    seedSubscription(userId, feedId);
    db.update(feed)
      .set({
        lastError: "The server answered 404 Not Found",
        lastFetchedAt: new Date(Date.now() - 25 * 60 * 60 * 1000),
      })
      .where(eq(feed.id, feedId))
      .run();

    await refreshFeeds();

    // Attempted again: the retry's own failure replaced the old message.
    assert.equal(lastErrorOf(feedId), "That doesn't look like a URL");
  });
});
