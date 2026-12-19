import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { test, after, afterEach, beforeEach, describe } from "node:test";

// Import order matters: fixtures point DATABASE_URL at a temp file
// before anything below (billing -> db) opens it.
import { authed, cleanup, db, expireTrial, signIn } from "./test-fixtures.js";
import { billingRoutes } from "./billing.js";
import { profileRoutes } from "./profile.js";
import { upsertSubscription, type SubscriptionFields } from "../billing/store.js";
import { billingSubscription } from "../db/billing-schema.js";

after(cleanup);

// The guarded routes run behind the fixtures' stubbed session.
const app = authed()
  .route("/", billingRoutes)
  .route("/profile", profileRoutes);

const get = (p: string) => app.request(`http://localhost${p}`);
const post = (p: string) =>
  app.request(`http://localhost${p}`, { method: "POST" });

const DAY = 24 * 60 * 60 * 1000;
const FUTURE_END = new Date(Date.now() + 30 * DAY);
const FUTURE_END_DATE = FUTURE_END.toISOString().slice(0, 10);

/** Replace the trial row with a Creem subscription state. */
function setSubscription(
  userId: string,
  overrides: Partial<SubscriptionFields> = {},
): void {
  upsertSubscription(userId, {
    status: "active",
    creemCustomerId: "cust_1",
    creemSubscriptionId: `sub_${randomUUID()}`,
    currentPeriodEnd: FUTURE_END,
    lastCheckedAt: new Date(),
    ...overrides,
  });
}

/** Rendered markup only — pages embed their component source. */
const rendered = (html: string) => html.replace(/<script[\s\S]*?<\/script>/g, "");

// --- Creem API stubbing -------------------------------------------------
// The billing client talks to global fetch; swap it for a recorder and
// restore it (and the Creem env) after each test.

const realFetch = globalThis.fetch;
const savedProductId = process.env.CREEM_PRODUCT_ID;
const savedApiKey = process.env.CREEM_API_KEY;
let captured: { url: string; init: RequestInit }[] = [];

function stubFetch(respond: () => Response): void {
  captured = [];
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    captured.push({ url: String(url), init: init ?? {} });
    return respond();
  }) as typeof fetch;
}

/** Serve these responses in order — reconcile makes two calls. */
function stubFetchQueue(...responses: Response[]): void {
  const queue = [...responses];
  captured = [];
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    captured.push({ url: String(url), init: init ?? {} });
    return queue.shift() ?? new Response("unexpected call", { status: 500 });
  }) as typeof fetch;
}

const jsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

beforeEach(() => {
  process.env.CREEM_PRODUCT_ID = "prod_test";
  delete process.env.CREEM_API_KEY;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  if (savedProductId === undefined) delete process.env.CREEM_PRODUCT_ID;
  else process.env.CREEM_PRODUCT_ID = savedProductId;
  if (savedApiKey === undefined) delete process.env.CREEM_API_KEY;
  else process.env.CREEM_API_KEY = savedApiKey;
});

describe("billingRoutes", () => {
  describe("GET /profile", () => {
    test("a trial user sees trial copy, the checkout form and no status table", async () => {
      signIn();
      const res = await get("/profile?welcome=1");
      assert.equal(res.status, 200);
      const html = await res.text();
      const markup = rendered(html);
      assert.ok(html.includes("<title>Profile</title>"));
      assert.ok(html.includes("if you just paid"));
      assert.ok(html.includes("free trial, which ends on"));
      assert.ok(html.includes("Subscribe — €3/month"));
      assert.ok(html.includes('action="/billing/checkout"'));
      assert.ok(!html.includes('action="/billing/portal"'));
      assert.ok(!markup.includes("<td>Subscription</td>"));
    });

    test("with an active subscription it shows status, period end and portal", async () => {
      const userId = signIn();
      setSubscription(userId);

      const html = rendered(await (await get("/profile")).text());
      assert.ok(html.includes("Thanks for subscribing."));
      assert.ok(html.includes("Manage billing"));
      assert.ok(html.includes('action="/billing/portal"'));
      assert.ok(!html.includes('action="/billing/checkout"'));
      assert.ok(!html.includes("free trial"));
    });

    test("a scheduled cancellation shows when access ends and hides checkout", async () => {
      const userId = signIn();
      setSubscription(userId, { status: "scheduled_cancel" });

      const html = rendered(await (await get("/profile")).text());
      assert.ok(html.includes("will end on"));
      assert.ok(html.includes(FUTURE_END_DATE));
      assert.ok(html.includes("you keep access until then"));
      assert.ok(html.includes("Resume it from Manage billing"));
      assert.ok(html.includes('action="/billing/portal"'));
      assert.ok(!html.includes('action="/billing/checkout"'));
    });

    test("a past-due subscription shows the payment-failed notice", async () => {
      const userId = signIn();
      setSubscription(userId, { status: "past_due" });

      const html = await (await get("/profile")).text();
      assert.ok(html.includes("Update your card in Manage billing"));
    });

    test("a lapsed trial explains itself and reassures about feeds and read state", async () => {
      const userId = signIn();
      expireTrial(userId);

      const html = rendered(await (await get("/profile")).text());
      assert.ok(html.includes("free trial has ended"));
      assert.ok(html.includes("untouched"));
      assert.ok(html.includes('action="/billing/checkout"'));
      assert.ok(!html.includes("<td>Subscription</td>"));
    });

    test("an ended subscription says so and hides the stale period end", async () => {
      const userId = signIn();
      setSubscription(userId, { status: "expired" });

      const html = rendered(await (await get("/profile")).text());
      assert.ok(html.includes("no longer active"));
      assert.ok(html.includes("untouched"));
      assert.ok(!html.includes(FUTURE_END_DATE));
      assert.ok(html.includes('action="/billing/checkout"'));
      assert.ok(!html.includes('action="/billing/portal"'));
    });

    test("a canceled subscription keeps paid-through access but shows cancellation copy", async () => {
      const userId = signIn();
      setSubscription(userId, { status: "canceled" });

      const html = rendered(await (await get("/profile")).text());
      assert.ok(html.includes("Your subscription is canceled"));
      assert.ok(html.includes("have access until"));
      assert.ok(html.includes("Resume it from Manage billing"));
      assert.ok(html.includes(FUTURE_END_DATE));
      assert.ok(!html.includes('action="/billing/checkout"'));
      assert.ok(html.includes('action="/billing/portal"'));
      assert.ok(!html.includes("Resubscribe"));
      assert.ok(!html.includes("free trial, which ends on"));
      assert.ok(!html.includes("You're on your free trial"));
    });

    test("a canceled subscription whose paid period ended says so and hides the date", async () => {
      const userId = signIn();
      setSubscription(userId, {
        status: "canceled",
        currentPeriodEnd: new Date(Date.now() - DAY),
      });

      const html = rendered(await (await get("/profile")).text());
      assert.ok(html.includes("no longer active"));
      assert.ok(html.includes("untouched"));
      assert.ok(html.includes('action="/billing/checkout"'));
      assert.ok(!html.includes('action="/billing/portal"'));
      assert.ok(!html.includes(FUTURE_END_DATE));
    });

    test("a canceled subscription still reconciles so a resubscribe is picked up", async () => {
      const userId = signIn();
      setSubscription(userId, {
        status: "canceled",
        lastCheckedAt: new Date(Date.now() - 60_000),
      });
      process.env.CREEM_API_KEY = "creem_test_abc";
      const subId = `sub_${randomUUID()}`;
      stubFetchQueue(
        jsonResponse({ id: "cust_9", email: "tester@example.com" }),
        jsonResponse({
          items: [
            {
              id: subId,
              status: "active",
              customer: "cust_9",
              current_period_end_date: FUTURE_END.toISOString(),
            },
          ],
        }),
      );

      const html = rendered(await (await get("/profile")).text());
      assert.ok(html.includes("Thanks for subscribing."));
      assert.ok(!html.includes('action="/billing/checkout"'));
      assert.equal(captured.length, 2, "canceled rows still pull from Creem");

      const row = await db.query.billingSubscription.findFirst({
        where: eq(billingSubscription.userId, userId),
      });
      assert.equal(row?.status, "active");
      assert.equal(row?.creemSubscriptionId, subId);
    });

    test("a live subscription older than six hours is pulled again", async () => {
      const userId = signIn();
      setSubscription(userId, {
        lastCheckedAt: new Date(Date.now() - 7 * 60 * 60 * 1000),
      });
      process.env.CREEM_API_KEY = "creem_test_abc";
      const subId = `sub_${randomUUID()}`;
      stubFetchQueue(
        jsonResponse({ id: "cust_9", email: "tester@example.com" }),
        jsonResponse({
          items: [
            {
              id: subId,
              status: "canceled",
              customer: "cust_9",
              current_period_end_date: FUTURE_END.toISOString(),
              created_at: "2026-12-15T00:00:00.000Z",
            },
          ],
        }),
      );

      const html = rendered(await (await get("/profile")).text());
      assert.ok(html.includes("Your subscription is canceled"));
      assert.equal(captured.length, 2, "the stale live row pulled from Creem");

      const row = await db.query.billingSubscription.findFirst({
        where: eq(billingSubscription.userId, userId),
      });
      assert.equal(row?.status, "canceled");
      assert.equal(row?.creemSubscriptionId, subId);
    });

    test("a paid user whose webhook was lost is pulled back in", async () => {
      const userId = signIn();
      expireTrial(userId);
      process.env.CREEM_API_KEY = "creem_test_abc";
      const subId = `sub_${randomUUID()}`;
      stubFetchQueue(
        jsonResponse({ id: "cust_9", email: "tester@example.com" }),
        jsonResponse({
          items: [
            {
              id: subId,
              status: "active",
              customer: "cust_9",
              current_period_end_date: FUTURE_END.toISOString(),
              created_at: "2026-12-15T00:00:00.000Z",
            },
          ],
        }),
      );

      const html = rendered(await (await get("/profile")).text());
      assert.ok(html.includes("Thanks for subscribing."));
      assert.ok(html.includes('action="/billing/portal"'));
      assert.ok(!html.includes('action="/billing/checkout"'));

      const row = await db.query.billingSubscription.findFirst({
        where: eq(billingSubscription.userId, userId),
      });
      assert.equal(row?.status, "active");
      assert.equal(row?.creemSubscriptionId, subId);
      assert.equal(row?.creemCustomerId, "cust_9");
    });

    test("the welcome page reconciles even while the trial still runs", async () => {
      const userId = signIn();
      process.env.CREEM_API_KEY = "creem_test_abc";
      stubFetchQueue(
        jsonResponse({ id: "cust_9", email: "tester@example.com" }),
        jsonResponse({
          items: [
            {
              id: `sub_${randomUUID()}`,
              status: "active",
              customer: "cust_9",
              current_period_end_date: FUTURE_END.toISOString(),
            },
          ],
        }),
      );

      const html = rendered(await (await get("/profile?welcome=1")).text());
      assert.ok(html.includes("Thanks for subscribing."));
      assert.ok(!html.includes("if you just paid"));
      assert.ok(!html.includes('action="/billing/checkout"'));

      const row = await db.query.billingSubscription.findFirst({
        where: eq(billingSubscription.userId, userId),
      });
      assert.equal(row?.status, "active");
    });

    test("a Creem failure on the denied page still renders it", async () => {
      const userId = signIn();
      expireTrial(userId);
      process.env.CREEM_API_KEY = "creem_test_abc";
      stubFetchQueue(new Response("boom", { status: 500 }));

      const res = await get("/profile");
      assert.equal(res.status, 200);
      assert.ok((await res.text()).includes("free trial has ended"));
    });

    test("without Creem configuration the denied page makes no API call", async () => {
      const userId = signIn();
      expireTrial(userId);
      delete process.env.CREEM_API_KEY;
      stubFetchQueue(jsonResponse({}));

      const html = await (await get("/profile")).text();
      assert.ok(html.includes("free trial has ended"));
      assert.equal(captured.length, 0);
    });

    test("a trial user whose webhook was lost is reconciled on /profile", async () => {
      const userId = signIn();
      process.env.CREEM_API_KEY = "creem_test_abc";
      stubFetchQueue(
        jsonResponse({ id: "cust_9", email: "tester@example.com" }),
        jsonResponse({
          items: [
            {
              id: `sub_${randomUUID()}`,
              status: "active",
              customer: "cust_9",
              current_period_end_date: FUTURE_END.toISOString(),
            },
          ],
        }),
      );

      const html = rendered(await (await get("/profile")).text());
      assert.ok(html.includes("Thanks for subscribing."));
      assert.ok(!html.includes('action="/billing/checkout"'));
      assert.equal(captured.length, 2);

      const row = await db.query.billingSubscription.findFirst({
        where: eq(billingSubscription.userId, userId),
      });
      assert.equal(row?.status, "active");
    });

    test("an unsubscribed trial user still sees the trial message", async () => {
      signIn();
      process.env.CREEM_API_KEY = "creem_test_abc";
      stubFetchQueue(new Response("not found", { status: 404 }));

      const html = await (await get("/profile")).text();
      assert.ok(html.includes("free trial, which ends on"));
      assert.ok(html.includes('action="/billing/checkout"'));
      assert.equal(captured.length, 1, "looks up the customer, stops at 404");
    });
  });

  describe("POST /billing/checkout", () => {
    test("redirects to the hosted checkout bound to the signed-in user", async () => {
      const userId = signIn();
      stubFetch(
        () =>
          new Response(
            JSON.stringify({
              id: "ch_1",
              checkout_url: "https://creem.io/checkout/ch_1",
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
      );

      const res = await post("/billing/checkout");
      assert.equal(res.status, 303);
      assert.equal(res.headers.get("Location"), "https://creem.io/checkout/ch_1");

      assert.equal(captured.length, 1);
      assert.ok(captured[0].url.endsWith("/v1/checkouts"));
      const body = JSON.parse(String(captured[0].init.body));
      assert.equal(body.product_id, "prod_test");
      assert.equal(body.customer.email, `${userId}@example.com`);
      assert.equal(body.metadata.referenceId, userId);
      assert.ok(String(body.success_url).endsWith("/profile?welcome=1"));
    });

    test("a paid subscription that still grants access cannot start a second checkout", async () => {
      for (const status of [
        "active",
        "trialing",
        "past_due",
        "scheduled_cancel",
        "canceled",
      ] as const) {
        const userId = signIn();
        setSubscription(userId, { status });
        stubFetch(() => jsonResponse({ checkout_url: "https://creem.io/checkout/ch_1" }));

        const res = await post("/billing/checkout");
        assert.equal(res.status, 303, status);
        assert.equal(res.headers.get("Location"), "/profile", status);
        assert.equal(captured.length, 0, `${status} made no checkout call`);
      }
    });

    test("an ended subscription can start a new checkout", async () => {
      for (const status of ["canceled", "expired"] as const) {
        const userId = signIn();
        setSubscription(userId, {
          status,
          currentPeriodEnd: new Date(Date.now() - DAY),
        });
        stubFetch(
          () =>
            new Response(
              JSON.stringify({
                id: "ch_1",
                checkout_url: "https://creem.io/checkout/ch_1",
              }),
              { status: 200, headers: { "content-type": "application/json" } },
            ),
        );

        const res = await post("/billing/checkout");
        assert.equal(res.status, 303, status);
        assert.equal(
          res.headers.get("Location"),
          "https://creem.io/checkout/ch_1",
          status,
        );
        assert.equal(captured.length, 1, `${status} started checkout`);
      }
    });

    test("a Creem failure surfaces as 502, not a redirect", async () => {
      signIn();
      stubFetch(() => new Response("boom", { status: 400 }));

      const res = await post("/billing/checkout");
      assert.equal(res.status, 502);
      assert.ok((await res.text()).includes("Could not start checkout"));
    });
  });

  describe("POST /billing/portal", () => {
    test("without a billing account it is a 404", async () => {
      signIn();
      const res = await post("/billing/portal");
      assert.equal(res.status, 404);
    });

    test("redirects to the portal link for the stored customer", async () => {
      const userId = signIn();
      setSubscription(userId, { creemSubscriptionId: "sub_42" });
      stubFetch(
        () =>
          new Response(
            JSON.stringify({
              customer_portal_link: "https://creem.io/portal/xyz",
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
      );

      const res = await post("/billing/portal");
      assert.equal(res.status, 303);
      assert.equal(res.headers.get("Location"), "https://creem.io/portal/xyz");
      assert.deepEqual(JSON.parse(String(captured[0].init.body)), {
        customer_id: "cust_1",
        subscription_id: "sub_42",
      });
    });
  });
});
