import assert from "node:assert/strict";
import test, { after, afterEach, describe } from "node:test";

// Import order matters: fixtures point DATABASE_URL at a temp file
// before anything below (feeds -> db) opens it.
import {
  cleanup,
  getFeed,
  seedFeed,
  seedSubscription,
  seedUser,
  setFeedFailure,
} from "./routes/test-fixtures.js";
import { fetchFeed, FeedError, refreshFeeds } from "./feeds.js";

after(cleanup);

const lastErrorOf = (feedId: string) => getFeed(feedId)?.lastError;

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
    setFeedFailure(feedId, "The server answered 404 Not Found", new Date());

    await refreshFeeds();

    // Untouched: still the old message — no fresh attempt was made.
    assert.equal(lastErrorOf(feedId), "The server answered 404 Not Found");
  });

  test("a feed failing since yesterday is retried", async () => {
    const userId = seedUser();
    const feedId = seedFeed("not-a-url-stale", "Stale failure");
    seedSubscription(userId, feedId);
    setFeedFailure(
      feedId,
      "The server answered 404 Not Found",
      new Date(Date.now() - 25 * 60 * 60 * 1000),
    );

    await refreshFeeds();

    // Attempted again: the retry's own failure replaced the old message.
    assert.equal(lastErrorOf(feedId), "That doesn't look like a URL");
  });
});

// --- fetchFeed against a stubbed network ------------------------------

describe("fetchFeed", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  const respondWith = (body: BodyInit, init?: ResponseInit) => {
    globalThis.fetch = (async () => new Response(body, init)) as typeof fetch;
  };

  const jsonFeed = (item: object) =>
    JSON.stringify({
      version: "https://jsonfeed.org/version/1.1",
      title: "Example",
      items: [item],
    });

  test("a JSON feed item reads date_published, not date_modified", async () => {
    respondWith(
      jsonFeed({
        id: "1",
        url: "https://example.com/post",
        title: "Post",
        date_published: "2026-01-02T03:04:05Z",
        date_modified: "2026-03-04T05:06:07Z",
      }),
    );

    const result = await fetchFeed("https://example.com/feed.json");

    assert.ok(result, "the feed parsed");
    assert.equal(result.format, "json");
    assert.equal(
      result.items[0].publishedAt?.toISOString(),
      "2026-01-02T03:04:05.000Z",
      "the publish date wins over the later modification date",
    );
  });

  test("an oversized declared content-length is refused up front", async () => {
    respondWith(jsonFeed({ id: "1", url: "https://example.com/post" }), {
      headers: { "content-length": "99999999" },
    });

    await assert.rejects(
      () => fetchFeed("https://example.com/feed.json"),
      (error: unknown) =>
        error instanceof FeedError && error.message === "The feed is too large",
      "rejected from the header alone, before the body is read",
    );
  });

  test("unsafe link schemes are dropped and relative links are resolved", async () => {
    respondWith(
      JSON.stringify({
        version: "https://jsonfeed.org/version/1.1",
        title: "Unsafe links",
        home_page_url: "javascript:alert(1)",
        items: [
          { id: "bad-js", url: "javascript:alert(1)", title: "JS" },
          { id: "bad-data", url: "data:text/html,<script>alert(1)</script>", title: "Data" },
          { id: "relative", url: "/post", title: "Relative" },
        ],
      }),
    );

    const result = await fetchFeed("https://example.com/feed.json");

    assert.ok(result, "the feed parsed");
    assert.equal(result.siteUrl, null);
    assert.deepEqual(
      result.items.map((item) => item.url),
      ["https://example.com/post"],
      "only the safe, resolved link survives",
    );
  });
});
