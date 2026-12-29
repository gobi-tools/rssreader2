import assert from "node:assert/strict";
import test, { after, describe } from "node:test";
import { Hono } from "hono";

// Import order matters: fixtures point DATABASE_URL at a temp file
// before anything below (feeds -> db) opens it.
import {
  authed,
  cleanup,
  listSectionFeeds,
  listSubscriptions,
  listUserItemReads,
  markItemRead,
  seedFeed,
  seedItem,
  seedSection,
  seedSectionFeed,
  seedSubscription,
  seedUser,
  setFeedError,
  setFeedSiteUrl,
  signIn,
} from "./test-fixtures.js";
import { feedsRoutes } from "./web.js";
import type { AuthedEnv } from "../middleware/session.js";

after(cleanup);

// The guarded routes run behind the fixtures' stubbed session...
const app = authed().route("/feeds", feedsRoutes);
// ...and without it requireAuth must bounce guests to the login form.
const guest = new Hono<AuthedEnv>().route("/feeds", feedsRoutes);

const get = (p: string) => app.request(`http://localhost${p}`);
const getAsGuest = (p: string) => guest.request(`http://localhost${p}`);

async function postForm(p: string, fields: Record<string, string> = {}): Promise<Response> {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return await app.request(`http://localhost${p}`, { method: "POST", body: form });
}

function location(res: Response): string {
  const loc = res.headers.get("Location");
  assert.ok(loc, "response has a Location header");
  return loc;
}

describe("feedsRoutes", () => {
  describe("GET /feeds", () => {
    test("guests are redirected to the login form", async () => {
      const res = await getAsGuest("/feeds");
      assert.equal(res.status, 303);
      assert.equal(res.headers.get("Location"), "/login");
    });

    test("lists subscriptions: orphans first, then A-Z", async () => {
      const userId = signIn();
      const zebra = seedFeed("https://zebra.example/rss", "Zebra Times");
      const apple = seedFeed("https://apple.example/rss", "Apple Daily");
      seedSubscription(userId, zebra); // in no section → orphan
      const appleSub = seedSubscription(userId, apple);
      const sectionId = seedSection(userId, "News");
      seedSectionFeed(sectionId, appleSub);

      const res = await get("/feeds");
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes("<title>Feeds</title>"));
      assert.ok(html.includes("2 Feeds"));
      assert.ok(html.includes("zebra.example"), "hostname rendered");
      assert.ok(html.includes("Zebra Times"));
      assert.ok(html.includes("Apple Daily"));
      // The orphan floats above the A-Z title order.
      assert.ok(html.indexOf("Zebra Times") < html.indexOf("Apple Daily"));
      // The client-side search box renders on the page.
      assert.ok(html.includes('id="search-bar"'), "search bar");
    });

    test("a failing feed shows its last error next to it", async () => {
      const userId = signIn();
      const feedId = seedFeed("https://broken.example/rss", "Broken News");
      seedSubscription(userId, feedId);
      setFeedError(feedId, "The server answered 404 Not Found");

      const res = await get("/feeds");
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes("Broken News"));
      // The rendered badge, not the component source (which the page
      // embeds for hydration).
      assert.ok(
        html.includes(
          '<small class="error">Last fetch failed: The server answered 404 Not Found</small>',
        ),
      );
    });
  });

  describe("GET /feeds/new", () => {
    test("renders the add form", async () => {
      signIn();
      const res = await get("/feeds/new");
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes("<title>New feed</title>"));
      assert.ok(html.includes("New feed"));
      assert.ok(html.includes('action="/feeds"'));
    });
  });

  describe("POST /feeds", () => {
    test("a cached feed URL subscribes, a duplicate gets the form error", async () => {
      const userId = signIn();
      seedFeed("https://cached.example/rss", "Cached");

      const res = await postForm("/feeds", { url: "https://cached.example/rss" });
      assert.equal(res.status, 302); // c.redirect()'s default
      assert.equal(location(res), "/feeds");
      assert.equal(listSubscriptions(userId).length, 1);

      const again = await postForm("/feeds", { url: "https://cached.example/rss" });
      assert.equal(again.status, 422);
      assert.ok((await again.text()).includes("You're already subscribed to this feed"));
      assert.equal(listSubscriptions(userId).length, 1);
    });

    test("junk URLs are refused without a fetch", async () => {
      signIn();
      const cases: [string, string][] = [
        ["", "That doesn't look like a URL"],
        ["not-a-url", "That doesn't look like a URL"],
        ["ftp://files.example/rss", "Only http(s) URLs are supported"],
      ];
      for (const [url, message] of cases) {
        const res = await postForm("/feeds", { url });
        assert.equal(res.status, 422, url);
        assert.ok((await res.text()).includes(message), `${url} → ${message}`);
      }
    });
  });

  describe("GET /feeds/subscription/:subscriptionId", () => {
    test("renders the feed and its items, read ones marked", async () => {
      const userId = signIn();
      const feedId = seedFeed("https://daily.example/rss", "Daily Digest");
      const subId = seedSubscription(userId, feedId);
      seedItem(feedId, { title: "Fresh news", publishedAt: new Date() });
      const readId = seedItem(feedId, {
        title: "Stale news",
        publishedAt: new Date(Date.now() - 86_400_000),
      });
      markItemRead(userId, readId);

      const res = await get(`/feeds/subscription/${subId}`);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes("<title>Daily Digest</title>"));
      assert.ok(html.includes("Daily Digest"));
      assert.ok(html.includes("Fresh news"));
      assert.ok(html.includes("Stale news"));
      // Read items render inside the .read span, unread ones plain.
      assert.match(html, /<span class="read">Stale news<\/span>/);
      assert.ok(!html.includes('<span class="read">Fresh news'));
      // Single-column row: the bare link, no feed-title cell (that column
      // belongs to the section view only).
      assert.match(
        html,
        /<li class="row disable-mobile padding-bottom"><a href="\/items\/[^"]+\/open"/,
        "item rows stay bare on the feed page",
      );
      // The page embeds the component source, so match the rendered
      // element rather than the bare phrase.
      assert.ok(!html.includes('<p class="error">Last fetch failed'));
      // The client-side search box renders on the page.
      assert.ok(html.includes('id="search-bar"'), "search bar");
    });

    test("a failing feed explains itself on its page", async () => {
      const userId = signIn();
      const feedId = seedFeed("https://flaky.example/rss", "Flaky Feed");
      const subId = seedSubscription(userId, feedId);
      setFeedError(feedId, "The server answered 410 Gone");

      const res = await get(`/feeds/subscription/${subId}`);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(
        html.includes(
          '<p class="error">Last fetch failed: The server answered 410 Gone</p>',
        ),
      );
    });

    test("a feed with no site URL still links to something", async () => {
      const userId = signIn();
      // seedFeed leaves site_url NULL — the common case for bare /rss URLs.
      const feedId = seedFeed("https://plain.example/rss", "Plain Feed");
      const subId = seedSubscription(userId, feedId);

      const res = await get(`/feeds/subscription/${subId}`);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(
        html.includes('href="https://plain.example/rss"'),
        "falls back to the feed URL instead of an href-less anchor",
      );
    });

    test("the heading links to the site URL when there is one", async () => {
      const userId = signIn();
      const feedId = seedFeed("https://withsite.example/rss", "Site Feed");
      setFeedSiteUrl(feedId, "https://withsite.example");
      const subId = seedSubscription(userId, feedId);

      const res = await get(`/feeds/subscription/${subId}`);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes('href="https://withsite.example"'));
    });

    test("an unsafe stored site URL falls back to the feed URL", async () => {
      const userId = signIn();
      const feedId = seedFeed("https://safe.example/rss", "Unsafe Site Feed");
      setFeedSiteUrl(feedId, "javascript:alert(1)");
      const subId = seedSubscription(userId, feedId);

      const res = await get(`/feeds/subscription/${subId}`);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(!html.includes('href="javascript:'));
      assert.ok(html.includes('href="https://safe.example/rss"'));
    });

    test("a feed with no items says so", async () => {
      const userId = signIn();
      const feedId = seedFeed("https://empty.example/rss", "Empty Feed");
      const subId = seedSubscription(userId, feedId);

      const res = await get(`/feeds/subscription/${subId}`);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(
        html.includes("<p>Nothing here yet.</p>"),
        "empty state renders (guards the line the search filter shares)",
      );
    });

    test("somebody else's subscription is a 404", async () => {
      const otherId = seedUser();
      const otherFeed = seedFeed("https://private.example/rss", "Private");
      const otherSub = seedSubscription(otherId, otherFeed);
      signIn();

      const res = await get(`/feeds/subscription/${otherSub}`);
      assert.equal(res.status, 404);
    });

    test("an unknown subscription id is a 404", async () => {
      signIn();
      const res = await get("/feeds/subscription/nope");
      assert.equal(res.status, 404);
    });
  });

  describe("mark as read", () => {
    test("the confirmation page renders", async () => {
      signIn();
      const res = await get("/feeds/subscription/anything/read");
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes("<title>Mark feed as read</title>"));
      assert.ok(html.includes("<h1>Read?</h1>"));
      assert.ok(
        html.includes("Are you sure you want to mark this feed as read?"),
      );
      assert.ok(html.includes('action="/feeds/subscription/anything/read"'));
      assert.ok(
        html.includes('href="/feeds/subscription/anything"'),
        "cancel returns",
      );
      assert.ok(html.includes(">Read all</button>"));
      assert.ok(!html.includes('class="error"'), "read is not danger-styled");
    });

    test("POST marks every item read and redirects back", async () => {
      const userId = signIn();
      const feedId = seedFeed("https://batch.example/rss", "Batch");
      const subId = seedSubscription(userId, feedId);
      seedItem(feedId, { title: "One" });
      seedItem(feedId, { title: "Two" });

      const res = await postForm(`/feeds/subscription/${subId}/read`);
      assert.equal(res.status, 302); // c.redirect()'s default
      assert.equal(location(res), `/feeds/subscription/${subId}`);
      const reads = listUserItemReads(userId);
      assert.equal(reads.length, 2);
    });

    test("POST for an unknown subscription is a 404", async () => {
      signIn();
      const res = await postForm("/feeds/subscription/nope/read");
      assert.equal(res.status, 404);
    });
  });

  describe("delete", () => {
    test("the confirmation page renders", async () => {
      signIn();
      const res = await get("/feeds/subscription/anything/delete");
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes("<title>Delete feed</title>"));
      assert.ok(html.includes("<h1>Delete?</h1>"));
      assert.ok(html.includes("Are you sure you want to delete this?"));
      assert.ok(html.includes('action="/feeds/subscription/anything/delete"'));
      assert.ok(
        html.includes('href="/feeds/subscription/anything"'),
        "cancel returns",
      );
      assert.ok(
        html.includes('class="error" type="submit"'),
        "delete is the danger-styled button",
      );
      assert.ok(html.includes(">Delete</button>"));
    });

    test("POST removes a sectioned subscription and its links", async () => {
      const userId = signIn();
      const feedId = seedFeed("https://doomed.example/rss", "Doomed");
      const subId = seedSubscription(userId, feedId);
      const sectionId = seedSection(userId, "Keep");
      seedSectionFeed(sectionId, subId);

      const res = await postForm(`/feeds/subscription/${subId}/delete`);
      assert.equal(res.status, 302); // c.redirect()'s default
      assert.equal(location(res), "/feeds");
      assert.equal(listSubscriptions(userId).length, 0);
      // The section survives; only its link row cascades away.
      const links = listSectionFeeds(sectionId);
      assert.equal(links.length, 0);
    });

    test("POST for an unknown subscription is a 404", async () => {
      signIn();
      const res = await postForm("/feeds/subscription/nope/delete");
      assert.equal(res.status, 404);
    });
  });
});
