import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, describe } from "node:test";
import { Hono } from "hono";
import { and, eq } from "drizzle-orm";

// Import order matters: fixtures point DATABASE_URL at a temp file
// before anything below (sections -> db) opens it.
import {
  authed,
  cleanup,
  db,
  markItemRead,
  seedFeed,
  seedItem,
  seedSection,
  seedSectionFeed,
  seedSubscription,
  seedUser,
  signIn,
} from "./test-fixtures.js";
import { sectionsRoutes } from "./sections.js";
import { feed, itemRead, section, sectionFeed } from "../db/feeds-schema.js";
import type { AuthedEnv } from "../middleware/session.js";

after(cleanup);

// The guarded routes run behind the fixtures' stubbed session...
const app = authed().route("/sections", sectionsRoutes);
// ...and without it requireAuth must bounce guests to the login form.
const guest = new Hono<AuthedEnv>().route("/sections", sectionsRoutes);

const get = (p: string) => app.request(`http://localhost${p}`);
const getAsGuest = (p: string) => guest.request(`http://localhost${p}`);

async function postForm(
  p: string,
  fields: Record<string, string | string[]> = {},
): Promise<Response> {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    for (const v of [value].flat()) form.append(name, v);
  }
  return await app.request(`http://localhost${p}`, { method: "POST", body: form });
}

function location(res: Response): string {
  const loc = res.headers.get("Location");
  assert.ok(loc, "response has a Location header");
  return loc;
}

/** The section id out of a `/sections/<id>` redirect. */
function sectionIdFrom(res: Response): string {
  const m = /^\/sections\/([^/]+)$/.exec(location(res));
  assert.ok(m, `unexpected redirect: ${location(res)}`);
  return m[1];
}

const sectionRow = (id: string) =>
  db.select().from(section).where(eq(section.id, id)).get();

const linksOf = (sectionId: string) =>
  db.select().from(sectionFeed).where(eq(sectionFeed.sectionId, sectionId)).all();

/** A section with one subscribed feed behind it. */
function seedSectionWithFeed(userId: string, name: string) {
  // feed.url is globally unique, so the URL must not come from the name.
  const feedId = seedFeed(`https://${randomUUID()}.example/rss`, `${name} Feed`);
  const subId = seedSubscription(userId, feedId);
  const sectionId = seedSection(userId, name);
  seedSectionFeed(sectionId, subId);
  return { feedId, subId, sectionId };
}

describe("sectionsRoutes", () => {
  describe("GET /sections/new", () => {
    test("guests are redirected to the login form", async () => {
      const res = await getAsGuest("/sections/new");
      assert.equal(res.status, 303);
      assert.equal(res.headers.get("Location"), "/login");
    });

    test("renders the empty form when there are no feeds yet", async () => {
      signIn();
      const res = await get("/sections/new");
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes("<title>New section</title>"));
      assert.ok(html.includes("New section"));
      assert.ok(html.includes('action="/sections"'));
      assert.ok(html.includes("No feeds yet."));
    });

    test("offers every subscription as a checkbox", async () => {
      const userId = signIn();
      const { subId } = seedSectionWithFeed(userId, "Tech");

      const res = await get("/sections/new");
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes("Tech Feed"));
      assert.ok(html.includes(`value="${subId}"`));
    });
  });

  describe("POST /sections", () => {
    test("creates the section with its feeds and lands on it", async () => {
      const userId = signIn();
      const feedId = seedFeed("https://mix.example/rss", "Mix");
      const subId = seedSubscription(userId, feedId);

      const res = await postForm("/sections", {
        name: "Tech",
        subscriptionIds: subId,
      });
      assert.equal(res.status, 302); // c.redirect()'s default
      const createdId = sectionIdFrom(res);

      const row = sectionRow(createdId);
      assert.equal(row?.name, "Tech");
      assert.equal(row?.userId, userId);
      assert.deepEqual(
        linksOf(createdId).map((l) => l.subscriptionId),
        [subId],
      );

      // The redirect target renders the fresh section.
      const page = await get(`/sections/${createdId}`);
      assert.equal(page.status, 200);
      const html = await page.text();
      assert.ok(html.includes("<title>Tech</title>"));
      assert.ok(html.includes("Tech"));
    });

    test("an empty name is rejected with the form error", async () => {
      signIn();
      const res = await postForm("/sections", { name: "" });
      const html = await res.text();
      assert.equal(res.status, 422);
      assert.ok(html.includes("Give a section a name"));
      // The error re-renders the NEW form.
      assert.ok(html.includes("New section"));
      assert.ok(html.includes('action="/sections"'));
    });

    test("a duplicate name is rejected with the form error", async () => {
      const userId = signIn();
      seedSection(userId, "Tech");

      const res = await postForm("/sections", { name: "Tech" });
      assert.equal(res.status, 422);
      assert.ok((await res.text()).includes("You already have a section called that"));
      // Still exactly one section with that name.
      const rows = db
        .select()
        .from(section)
        .where(and(eq(section.userId, userId), eq(section.name, "Tech")))
        .all();
      assert.equal(rows.length, 1);
    });
  });

  describe("GET /sections/:id/edit", () => {
    test("renders the form prefilled with name and checked feeds", async () => {
      const userId = signIn();
      const { subId, sectionId } = seedSectionWithFeed(userId, "Tech");

      const res = await get(`/sections/${sectionId}/edit`);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes("Edit section"));
      assert.ok(html.includes(`action="/sections/${sectionId}"`));
      // isEditing gates the delete affordance.
      assert.ok(html.includes(`href="/sections/${sectionId}/delete"`));
      assert.ok(html.includes("<title>Tech</title>"));
      assert.ok(html.includes('value="Tech"'));
      assert.ok(html.includes(`value="${subId}"`));
    });

    test("an unknown section id is a 404", async () => {
      signIn();
      const res = await get("/sections/nope/edit");
      assert.equal(res.status, 404);
    });

    test("somebody else's section is a 404", async () => {
      const otherId = seedUser();
      const otherSection = seedSection(otherId, "Private");
      signIn();

      const res = await get(`/sections/${otherSection}/edit`);
      assert.equal(res.status, 404);
    });
  });

  describe("POST /sections/:id", () => {
    test("renames the section and replaces its feed links", async () => {
      const userId = signIn();
      const { subId, sectionId } = seedSectionWithFeed(userId, "Tech");
      const otherFeed = seedFeed("https://other.example/rss", "Other");
      const otherSub = seedSubscription(userId, otherFeed);

      const res = await postForm(`/sections/${sectionId}`, {
        name: "News",
        subscriptionIds: otherSub,
      });
      assert.equal(res.status, 302);
      assert.equal(location(res), `/sections/${sectionId}`);

      assert.equal(sectionRow(sectionId)?.name, "News");
      assert.deepEqual(
        linksOf(sectionId).map((l) => l.subscriptionId),
        [otherSub], // the old link to subId is gone
      );
      assert.notDeepEqual(
        linksOf(sectionId).map((l) => l.subscriptionId),
        [subId],
      );
    });

    test("an empty name is rejected with the form error", async () => {
      const userId = signIn();
      const { sectionId } = seedSectionWithFeed(userId, "Tech");

      const res = await postForm(`/sections/${sectionId}`, { name: "" });
      const html = await res.text();
      assert.equal(res.status, 422);
      assert.ok(html.includes("Give a section a name"));
      // The error re-renders the EDIT form, not the new one.
      assert.ok(html.includes("Edit section"));
      assert.ok(html.includes(`action="/sections/${sectionId}"`));
      assert.ok(html.includes(`href="/sections/${sectionId}/delete"`));
      assert.equal(sectionRow(sectionId)?.name, "Tech");
    });

    test("a duplicate name is rejected with the form error", async () => {
      const userId = signIn();
      seedSectionWithFeed(userId, "Tech");
      const { sectionId } = seedSectionWithFeed(userId, "Other");

      const res = await postForm(`/sections/${sectionId}`, { name: "Tech" });
      assert.equal(res.status, 422);
      assert.ok((await res.text()).includes("You already have a section called that"));
      assert.equal(sectionRow(sectionId)?.name, "Other");
    });

    test("an unknown section id is a 404", async () => {
      signIn();
      const res = await postForm("/sections/nope", { name: "Whatever" });
      assert.equal(res.status, 404);
    });
  });

  describe("GET /sections/:id/delete", () => {
    test("renders the confirmation page", async () => {
      signIn();
      const res = await get("/sections/anything/delete");
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes("<title>Delete section</title>"));
      assert.ok(html.includes("<h1>Delete?</h1>"));
      assert.ok(html.includes("Are you sure you want to delete this?"));
      assert.ok(html.includes('action="/sections/anything/delete"'));
      assert.ok(html.includes('href="/sections/anything"'), "cancel returns");
      assert.ok(
        html.includes('class="error" type="submit"'),
        "delete is the danger-styled button",
      );
      assert.ok(html.includes(">Delete</button>"));
    });
  });

  describe("POST /sections/:id/delete", () => {
    test("removes the section without touching other sections", async () => {
      const userId = signIn();
      const { sectionId } = seedSectionWithFeed(userId, "Doomed");
      const survivor = seedSectionWithFeed(userId, "Survivor");

      const res = await postForm(`/sections/${sectionId}/delete`);
      assert.equal(res.status, 302);
      assert.equal(location(res), "/home");
      assert.equal(sectionRow(sectionId), undefined);
      assert.deepEqual(linksOf(sectionId), []);
      // The other section keeps its own feed link.
      assert.equal(linksOf(survivor.sectionId).length, 1);
    });

    test("an unknown section id is a 404", async () => {
      signIn();
      const res = await postForm("/sections/nope/delete");
      assert.equal(res.status, 404);
    });
  });

  describe("GET /sections/:id/read", () => {
    test("renders the confirmation page", async () => {
      signIn();
      const res = await get("/sections/anything/read");
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes("<title>Mark section as read</title>"));
      assert.ok(html.includes("<h1>Read?</h1>"));
      assert.ok(
        html.includes("Are you sure you want to mark this section as read?"),
      );
      assert.ok(html.includes('action="/sections/anything/read"'));
      assert.ok(html.includes('href="/sections/anything"'), "cancel returns");
      assert.ok(html.includes(">Read all</button>"));
      assert.ok(!html.includes('class="error"'), "read is not danger-styled");
    });
  });

  describe("POST /sections/:id/read", () => {
    test("marks every item read and redirects back", async () => {
      const userId = signIn();
      const { feedId, sectionId } = seedSectionWithFeed(userId, "Tech");
      seedItem(feedId, { title: "One" });
      seedItem(feedId, { title: "Two" });

      const res = await postForm(`/sections/${sectionId}/read`);
      assert.equal(res.status, 302);
      assert.equal(location(res), `/sections/${sectionId}`);
      const reads = db.select().from(itemRead).where(eq(itemRead.userId, userId)).all();
      assert.equal(reads.length, 2);
    });

    test("an unknown section id is a 404", async () => {
      signIn();
      const res = await postForm("/sections/nope/read");
      assert.equal(res.status, 404);
    });
  });

  describe("POST /sections/:id/refresh", () => {
    test("runs the refresh and records the fetch error offline", async () => {
      const userId = signIn();
      const { feedId, sectionId } = seedSectionWithFeed(userId, "Tech");
      // An unparseable URL makes fetchFeed fail before any network I/O;
      // refreshFeed records that as lastError instead of crashing.
      db.update(feed).set({ url: "not-a-url" }).where(eq(feed.id, feedId)).run();

      const res = await postForm(`/sections/${sectionId}/refresh`);
      assert.equal(res.status, 302);
      assert.equal(location(res), `/sections/${sectionId}`);
      const row = db.select().from(feed).where(eq(feed.id, feedId)).get();
      assert.equal(row?.lastError, "That doesn't look like a URL");
    });

    test("an unknown section id is a 404", async () => {
      signIn();
      const res = await postForm("/sections/nope/refresh");
      assert.equal(res.status, 404);
    });
  });

  describe("GET /sections/:id", () => {
    test("renders the section with its items and unread count", async () => {
      const userId = signIn();
      const { feedId, sectionId } = seedSectionWithFeed(userId, "Tech");
      seedItem(feedId, { title: "Fresh news", publishedAt: new Date() });
      const readId = seedItem(feedId, {
        title: "Stale news",
        publishedAt: new Date(Date.now() - 86_400_000),
      });
      markItemRead(userId, readId);

      const res = await get(`/sections/${sectionId}`);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes("Tech"));
      assert.ok(html.includes("2 articles"));
      assert.ok(html.includes("(1 new)"));
      assert.ok(html.includes("Fresh news"));
      assert.ok(html.includes("Stale news"));
      assert.ok(html.includes("Tech Feed"), "feed title column");
      assert.match(html, /<span class="read">Stale news<\/span>/);
      // Two-column row: the feed-title cell, then the link in its own cell.
      assert.match(
        html,
        /<li class="row disable-mobile padding-bottom"><div class="col-3 text-light ellipsis">Tech Feed<\/div><div><a href="\/items\/[^"]+\/open"/,
        "item rows keep the feed-title column",
      );
      // The client-side search box renders on the page.
      assert.ok(html.includes('id="search-bar"'), "search bar");
    });

    test("the unread toggle renders no literal false class", async () => {
      const userId = signIn();
      const { sectionId } = seedSectionWithFeed(userId, "Toggle");

      const res = await get(`/sections/${sectionId}`);
      assert.equal(res.status, 200);
      const html = await res.text();
      // showUnread starts false — a `${showUnread && 'success'}` template
      // would ship class="button-small false" to the browser.
      assert.ok(!html.includes("button-small false"));
      assert.ok(html.includes('class="button-small"'), "toggle renders plainly");
    });

    test("an unknown section id is a 404", async () => {
      signIn();
      const res = await get("/sections/nope");
      assert.equal(res.status, 404);
    });

    test("somebody else's section is a 404", async () => {
      const otherId = seedUser();
      const otherSection = seedSection(otherId, "Private");
      signIn();

      const res = await get(`/sections/${otherSection}`);
      assert.equal(res.status, 404);
    });
  });
});
