import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, afterEach, beforeEach, describe } from "node:test";

// Import order matters: fixtures point DATABASE_URL at a temp file
// before anything below (routes -> db) opens it.
import {
  authed,
  cleanup,
  expireTrial,
  seedFeed,
  seedItem,
  seedSection,
  seedSectionFeed,
  seedSubscription,
  signIn,
} from "../routes/test-fixtures.js";
import { homeRoutes } from "../routes/home.js";
import { feedsRoutes } from "../routes/feeds.js";
import { sectionsRoutes } from "../routes/sections.js";
import { itemsRoute } from "../routes/items.js";
import { profileRoutes } from "../routes/profile.js";
import { upsertSubscription } from "./store.js";

after(cleanup);

const app = authed()
  .route("/home", homeRoutes)
  .route("/feeds", feedsRoutes)
  .route("/sections", sectionsRoutes)
  .route("/items", itemsRoute)
  .route("/profile", profileRoutes);

const DAY = 24 * 60 * 60 * 1000;
const daysAhead = (d: number) => new Date(Date.now() + d * DAY);
const freshSubId = () => `sub_${randomUUID()}`;

/** Render markup only: pages embed their component source, which
 *  contains banner copy verbatim. */
async function rendered(path: string): Promise<string> {
  const html = await (await app.request(`http://localhost${path}`)).text();
  return html.replace(/<script[\s\S]*?<\/script>/g, "");
}

function seedSectionWithFeed(userId: string, name: string) {
  const feedId = seedFeed(`https://${randomUUID()}.example/rss`, `${name} Feed`);
  const subId = seedSubscription(userId, feedId);
  const sectionId = seedSection(userId, name);
  seedSectionFeed(sectionId, subId);
  const itemId = seedItem(feedId, { title: `${name} story` });
  return { feedId, subId, sectionId, itemId };
}

describe("requireActive gating", () => {
  test("a fresh trial user reaches Home, Feeds and Sections", async () => {
    const userId = signIn();
    const { subId, sectionId } = seedSectionWithFeed(userId, "Tech");

    for (const path of [
      "/home",
      "/feeds",
      "/feeds/new",
      `/feeds/subscription/${subId}`,
      "/sections/new",
      `/sections/${sectionId}`,
    ]) {
      assert.equal(
        (await app.request(`http://localhost${path}`)).status,
        200,
        path,
      );
    }
  });

  test("a lapsed user bounces to Profile from the library pages", async () => {
    const userId = signIn();
    const { subId, sectionId, itemId } = seedSectionWithFeed(userId, "Tech");
    expireTrial(userId);

    for (const path of [
      "/home",
      "/feeds",
      "/feeds/new",
      `/feeds/subscription/${subId}`,
      "/sections/new",
      `/sections/${sectionId}`,
      `/items/${itemId}/open`,
    ]) {
      const res = await app.request(`http://localhost${path}`);
      assert.equal(res.status, 303, path);
      assert.equal(res.headers.get("Location"), "/profile", path);
    }

    const profile = await app.request("http://localhost/profile");
    assert.equal(profile.status, 200);
  });

  test("an active subscription gets in even after the old trial window", async () => {
    const userId = signIn();
    expireTrial(userId);
    upsertSubscription(userId, {
      status: "active",
      creemCustomerId: "cust_1",
      creemSubscriptionId: freshSubId(),
      currentPeriodEnd: daysAhead(20),
    });

    assert.equal(
      (await app.request("http://localhost/home")).status,
      200,
    );
  });

  test("an expired subscription bounces", async () => {
    const userId = signIn();
    upsertSubscription(userId, {
      status: "expired",
      creemCustomerId: "cust_1",
      creemSubscriptionId: freshSubId(),
      currentPeriodEnd: daysAhead(20),
    });

    const res = await app.request("http://localhost/home");
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("Location"), "/profile");
  });

  test("a canceled subscription keeps access through its paid period", async () => {
    const userId = signIn();
    upsertSubscription(userId, {
      status: "canceled",
      creemCustomerId: "cust_1",
      creemSubscriptionId: freshSubId(),
      currentPeriodEnd: daysAhead(20),
    });

    assert.equal(
      (await app.request("http://localhost/home")).status,
      200,
    );
  });

  test("a canceled subscription bounces once its paid period has ended", async () => {
    const userId = signIn();
    upsertSubscription(userId, {
      status: "canceled",
      creemCustomerId: "cust_1",
      creemSubscriptionId: freshSubId(),
      currentPeriodEnd: new Date(Date.now() - DAY),
    });

    const res = await app.request("http://localhost/home");
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("Location"), "/profile");
  });

  test("Home shows the trial countdown for a running trial", async () => {
    const soon = signIn();
    upsertSubscription(soon, { currentPeriodEnd: daysAhead(2) });
    let html = await rendered("/home");
    assert.ok(html.includes("Free trial"), "banner on trial access");
    assert.ok(html.includes("2 days left"), "banner at 2 days left");

    signIn();
    html = await rendered("/home");
    assert.ok(html.includes("14 days left"), "banner for the whole trial");
  });

  test("a paid subscription hides the trial banner on library pages", async () => {
    const userId = signIn();
    const { subId, sectionId } = seedSectionWithFeed(userId, "Tech");
    upsertSubscription(userId, {
      status: "active",
      creemCustomerId: "cust_1",
      creemSubscriptionId: freshSubId(),
      currentPeriodEnd: daysAhead(20),
    });

    for (const path of [
      "/home",
      "/feeds",
      `/feeds/subscription/${subId}`,
      `/sections/${sectionId}`,
    ]) {
      const html = await rendered(path);
      assert.ok(!html.includes("Free trial"), `${path} has no trial banner`);
      assert.ok(!html.includes("Subscription ending"), `${path} has no ending banner`);
      assert.ok(!html.includes("Subscription canceled"), `${path} has no canceled banner`);
      assert.ok(!html.includes("Payment failed"), `${path} has no payment banner`);
    }
  });

  test("a scheduled cancellation shows the ending banner on library pages", async () => {
    const userId = signIn();
    const { subId, sectionId } = seedSectionWithFeed(userId, "Tech");
    const ends = daysAhead(5);
    upsertSubscription(userId, {
      status: "scheduled_cancel",
      creemCustomerId: "cust_1",
      creemSubscriptionId: freshSubId(),
      currentPeriodEnd: ends,
    });
    const endsOn = ends.toISOString().slice(0, 10);

    for (const path of [
      "/home",
      "/feeds",
      `/feeds/subscription/${subId}`,
      `/sections/${sectionId}`,
    ]) {
      const html = await rendered(path);
      assert.ok(html.includes("Subscription ending"), `${path} ending banner`);
      assert.ok(html.includes("5 days left"), `${path} countdown`);
      assert.ok(html.includes(`until ${endsOn}`), `${path} end date`);
      assert.ok(html.includes("Manage billing"), `${path} resume path`);
      assert.ok(!html.includes("Free trial"), `${path} no trial banner`);
    }
  });

  test("a canceled subscription shows its paid-through banner on library pages", async () => {
    const userId = signIn();
    const { subId, sectionId } = seedSectionWithFeed(userId, "Tech");
    const ends = daysAhead(20);
    upsertSubscription(userId, {
      status: "canceled",
      creemCustomerId: "cust_1",
      creemSubscriptionId: freshSubId(),
      currentPeriodEnd: ends,
    });
    const endsOn = ends.toISOString().slice(0, 10);

    for (const path of [
      "/home",
      "/feeds",
      `/feeds/subscription/${subId}`,
      `/sections/${sectionId}`,
    ]) {
      const html = await rendered(path);
      assert.ok(html.includes("Subscription canceled"), `${path} canceled banner`);
      assert.ok(html.includes(`access until ${endsOn}`), `${path} paid-through date`);
      assert.ok(html.includes("Manage billing"), `${path} resume path`);
      assert.ok(html.includes("to resume"), `${path} resume copy`);
      assert.ok(!html.includes("Resubscribe"), `${path} no second-subscription CTA`);
      assert.ok(!html.includes("Free trial"), `${path} no trial banner`);
    }
  });

  describe("stale live checks", () => {
    const realFetch = globalThis.fetch;
    const savedKey = process.env.CREEM_API_KEY;
    const savedProductId = process.env.CREEM_PRODUCT_ID;
    let captured: string[] = [];
    let queue: Response[] = [];

    const json = (body: unknown) =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      });

    function stubFetch(...responses: Response[]): void {
      queue = [...responses];
      captured = [];
      globalThis.fetch = (async (url: string | URL) => {
        captured.push(String(url));
        return queue.shift() ?? new Response("unexpected call", { status: 500 });
      }) as typeof fetch;
    }

    beforeEach(() => {
      process.env.CREEM_API_KEY = "creem_test_abc";
      process.env.CREEM_PRODUCT_ID = "prod_test";
    });

    afterEach(() => {
      globalThis.fetch = realFetch;
      if (savedKey === undefined) delete process.env.CREEM_API_KEY;
      else process.env.CREEM_API_KEY = savedKey;
      if (savedProductId === undefined) delete process.env.CREEM_PRODUCT_ID;
      else process.env.CREEM_PRODUCT_ID = savedProductId;
    });

    test("a live row checked recently skips Creem", async () => {
      const userId = signIn();
      upsertSubscription(userId, {
        status: "active",
        creemCustomerId: "cust_1",
        creemSubscriptionId: freshSubId(),
        currentPeriodEnd: daysAhead(20),
        lastCheckedAt: new Date(),
      });
      stubFetch();

      const res = await app.request("http://localhost/home");
      assert.equal(res.status, 200);
      assert.equal(captured.length, 0);
    });

    test("a live row older than six hours is pulled before access is decided", async () => {
      const userId = signIn();
      upsertSubscription(userId, {
        status: "active",
        creemCustomerId: "cust_1",
        creemSubscriptionId: freshSubId(),
        currentPeriodEnd: daysAhead(20),
        lastCheckedAt: new Date(Date.now() - 7 * 60 * 60 * 1000),
      });
      stubFetch(
        json({ id: "cust_1", email: "tester@example.com" }),
        json({
          items: [
            {
              id: freshSubId(),
              status: "expired",
              customer: "cust_1",
              current_period_end_date: new Date(Date.now() - DAY).toISOString(),
            },
          ],
        }),
      );

      const res = await app.request("http://localhost/home");
      assert.equal(res.status, 303);
      assert.equal(res.headers.get("Location"), "/profile");
      assert.equal(captured.length, 2);
    });

    test("a failed pull does not block a granting row", async () => {
      const userId = signIn();
      upsertSubscription(userId, {
        status: "active",
        creemCustomerId: "cust_1",
        creemSubscriptionId: freshSubId(),
        currentPeriodEnd: daysAhead(20),
        lastCheckedAt: new Date(Date.now() - 7 * 60 * 60 * 1000),
      });
      stubFetch(new Response("boom", { status: 500 }));

      const res = await app.request("http://localhost/home");
      assert.equal(res.status, 200);
      assert.equal(captured.length, 1);
    });
  });

  test("a past-due subscription asks for a card update on library pages", async () => {
    const userId = signIn();
    const { subId, sectionId } = seedSectionWithFeed(userId, "Tech");
    upsertSubscription(userId, {
      status: "past_due",
      creemCustomerId: "cust_1",
      creemSubscriptionId: freshSubId(),
      currentPeriodEnd: daysAhead(5),
    });

    for (const path of [
      "/home",
      `/feeds/subscription/${subId}`,
      `/sections/${sectionId}`,
    ]) {
      const html = await rendered(path);
      assert.ok(html.includes("Payment failed"), `${path} payment banner`);
      assert.ok(html.includes("update your card"), `${path} card CTA`);
      assert.ok(!html.includes("Free trial"), `${path} no trial banner`);
    }
  });
});
