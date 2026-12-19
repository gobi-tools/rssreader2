import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import test, { after, afterEach, beforeEach, describe } from "node:test";

// Import order matters: fixtures point DATABASE_URL at a temp file
// before anything below (reconcile -> db) opens it.
import { cleanup, db, seedUser } from "../routes/test-fixtures.js";
import { refreshSubscription } from "./reconcile.js";
import { billingSubscription } from "../db/billing-schema.js";
import { upsertSubscription } from "./store.js";

after(cleanup);

const realFetch = globalThis.fetch;
const savedKey = process.env.CREEM_API_KEY;
const savedProductId = process.env.CREEM_PRODUCT_ID;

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

/** Serve these responses in order, recording each request URL. */
let queue: Response[] = [];
let captured: string[] = [];

function stubFetch(...responses: Response[]): void {
  queue = [...responses];
  captured = [];
  globalThis.fetch = (async (url: string | URL) => {
    captured.push(String(url));
    return queue.shift() ?? new Response("unexpected call", { status: 500 });
  }) as typeof fetch;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const rowOf = (userId: string) =>
  db.query.billingSubscription.findFirst({
    where: eq(billingSubscription.userId, userId),
  });

async function assertStillTrial(userId: string): Promise<void> {
  const row = await rowOf(userId);
  assert.ok(row, "the signup trial row exists");
  assert.equal(row.status, "trial");
  assert.equal(row.creemCustomerId, null);
  assert.equal(row.creemSubscriptionId, null);
}

const customer = (id = "cust_1") =>
  json({ id, email: "reader@example.com", metadata: { referenceId: "user-1" } });

const sub = (overrides: Record<string, unknown> = {}) => ({
  id: "sub_1",
  status: "active",
  customer: "cust_1",
  current_period_end_date: "2027-01-15T00:00:00.000Z",
  created_at: "2026-12-15T16:50:11.189Z",
  ...overrides,
});

describe("refreshSubscription", () => {
  test("pulls the customer by email and updates the trial row with their newest subscription", async () => {
    const userId = seedUser();
    const before = await rowOf(userId);
    stubFetch(
      customer(),
      json({
        items: [
          sub({ id: "sub_new", created_at: "2026-12-15T16:50:11.189Z" }),
          sub({
            id: "sub_old",
            status: "canceled",
            created_at: "2025-01-01T00:00:00.000Z",
            current_period_end_date: "2025-02-01T00:00:00.000Z",
          }),
        ],
      }),
    );

    const after = await refreshSubscription({
      userId,
      email: "reader@example.com",
      row: before,
    });

    assert.equal(after?.status, "active");
    assert.equal(captured.length, 2);
    assert.equal(
      captured[0],
      "https://test-api.creem.io/v1/customers?email=reader%40example.com",
    );
    assert.equal(
      captured[1],
      "https://test-api.creem.io/v1/subscriptions/search?customer_id=cust_1&product_id=prod_test",
    );

    const row = await rowOf(userId);
    assert.equal(row?.id, before?.id, "the signup row was updated, not duplicated");
    assert.equal(row?.status, "active");
    assert.equal(row?.creemCustomerId, "cust_1");
    assert.equal(row?.creemSubscriptionId, "sub_new");
    assert.equal(
      row?.currentPeriodEnd?.toISOString(),
      "2027-01-15T00:00:00.000Z",
    );
  });

  test("a customer Creem doesn't know yet writes nothing", async () => {
    const userId = seedUser();
    stubFetch(new Response("not found", { status: 404 }));

    const after = await refreshSubscription({
      userId,
      email: "new@example.com",
      row: await rowOf(userId),
    });
    assert.equal(after?.status, "trial");
    await assertStillTrial(userId);
  });

  test("a customer with no subscription leaves the trial row alone", async () => {
    const userId = seedUser();
    stubFetch(customer(), json({ items: [] }));

    const after = await refreshSubscription({
      userId,
      email: "reader@example.com",
      row: await rowOf(userId),
    });
    assert.equal(after?.status, "trial");
    await assertStillTrial(userId);
  });

  test("an unknown wire status is never stored raw", async () => {
    const userId = seedUser();
    stubFetch(customer(), json({ items: [sub({ status: "weird_new_status" })] }));

    const after = await refreshSubscription({
      userId,
      email: "reader@example.com",
      row: await rowOf(userId),
    });
    assert.equal(after?.status, "trial");
    await assertStillTrial(userId);
  });

  test("a Creem failure is logged, not thrown, and leaves the trial row alone", async () => {
    const userId = seedUser();
    stubFetch(new Response("boom", { status: 500 }));

    const after = await refreshSubscription({
      userId,
      email: "reader@example.com",
      row: await rowOf(userId),
    });
    assert.equal(after?.status, "trial");
    await assertStillTrial(userId);
  });

  test("without Creem configuration it makes no request at all", async () => {
    const userId = seedUser();
    delete process.env.CREEM_API_KEY;
    stubFetch(json({}));

    const after = await refreshSubscription({
      userId,
      email: "reader@example.com",
      row: await rowOf(userId),
    });
    assert.equal(after?.status, "trial");
    assert.equal(captured.length, 0);
    await assertStillTrial(userId);
  });

  test("at most one pull per user per 30 seconds", async () => {
    const userId = seedUser();
    const subId = `sub_${randomUUID()}`;
    stubFetch(customer(), json({ items: [sub({ id: subId })] }));

    const first = await refreshSubscription({
      userId,
      email: "reader@example.com",
      row: await rowOf(userId),
    });
    assert.equal(first?.status, "active");
    assert.equal(captured.length, 2);

    const blocked = await refreshSubscription({
      userId,
      email: "reader@example.com",
      row: first,
      force: true,
    });
    assert.equal(blocked?.status, "active");
    assert.equal(captured.length, 2, "the throttled call made no requests");

    db.update(billingSubscription)
      .set({ lastCheckedAt: new Date(Date.now() - 31_000) })
      .where(eq(billingSubscription.userId, userId))
      .run();
    stubFetch(customer(), json({ items: [sub({ id: subId })] }));

    const again = await refreshSubscription({
      userId,
      email: "reader@example.com",
      row: await rowOf(userId),
      force: true,
    });
    assert.equal(again?.status, "active");
    assert.equal(captured.length, 2, "after the window it pulls again");
  });

  test("paidOnly leaves a trial alone even when Creem has a subscription", async () => {
    const userId = seedUser();
    stubFetch(customer(), json({ items: [sub()] }));

    const after = await refreshSubscription({
      userId,
      email: "reader@example.com",
      row: await rowOf(userId),
      paidOnly: true,
    });

    assert.equal(captured.length, 0);
    assert.equal(after?.status, "trial");
  });

  test("a fresh live row is not pulled", async () => {
    const userId = seedUser();
    upsertSubscription(userId, {
      status: "active",
      creemCustomerId: "cust_1",
      creemSubscriptionId: `sub_${randomUUID()}`,
      currentPeriodEnd: new Date("2027-01-15T00:00:00.000Z"),
      lastCheckedAt: new Date(),
    });
    stubFetch();

    const after = await refreshSubscription({
      userId,
      email: "reader@example.com",
      row: await rowOf(userId),
    });

    assert.equal(captured.length, 0);
    assert.equal(after?.status, "active");
  });

  test("a stale paid row is pulled and returned fresh", async () => {
    const userId = seedUser();
    upsertSubscription(userId, {
      status: "active",
      creemCustomerId: "cust_1",
      creemSubscriptionId: `sub_${randomUUID()}`,
      currentPeriodEnd: new Date("2027-01-15T00:00:00.000Z"),
      lastCheckedAt: new Date(Date.now() - 7 * 60 * 60 * 1000),
    });
    const subId = `sub_${randomUUID()}`;
    stubFetch(
      customer(),
      json({ items: [sub({ id: subId, status: "canceled" })] }),
    );

    const after = await refreshSubscription({
      userId,
      email: "reader@example.com",
      row: await rowOf(userId),
    });

    assert.equal(captured.length, 2);
    assert.equal(after?.status, "canceled");
    assert.equal(after?.creemSubscriptionId, subId);
  });
});
