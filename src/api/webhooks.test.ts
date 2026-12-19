import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import test, { after, afterEach, beforeEach, describe } from "node:test";
import { Hono } from "hono";

// Import order matters: fixtures point DATABASE_URL at a temp file
// before anything below (webhooks -> db) opens it.
import { cleanup, db, seedUser } from "../routes/test-fixtures.js";
import { webhooksApi } from "./webhooks.js";
import { billingSubscription } from "../db/billing-schema.js";

after(cleanup);

const SECRET = "whsec_test-secret";
const savedSecret = process.env.CREEM_WEBHOOK_SECRET;

beforeEach(() => {
  process.env.CREEM_WEBHOOK_SECRET = SECRET;
});

afterEach(() => {
  if (savedSecret === undefined) delete process.env.CREEM_WEBHOOK_SECRET;
  else process.env.CREEM_WEBHOOK_SECRET = savedSecret;
});

const app = new Hono().route("/webhooks", webhooksApi);

const sign = (body: string) =>
  createHmac("sha256", SECRET).update(body).digest("hex");

async function postEvent(
  event: unknown,
  opts: { signed?: boolean; raw?: string } = {},
): Promise<Response> {
  const body = opts.raw ?? JSON.stringify(event);
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (opts.signed !== false) headers["creem-signature"] = sign(body);
  return app.request("http://localhost/webhooks/creem", {
    method: "POST",
    headers,
    body,
  });
}

const rowOf = (userId: string) =>
  db.query.billingSubscription.findFirst({
    where: eq(billingSubscription.userId, userId),
  });

/** A fresh account starts as a trial row; rejected/ignored events leave it alone. */
async function assertStillTrial(userId: string): Promise<void> {
  const row = await rowOf(userId);
  assert.ok(row, "the signup trial row exists");
  assert.equal(row.status, "trial");
  assert.equal(row.creemCustomerId, null);
  assert.equal(row.creemSubscriptionId, null);
}

const PERIOD_END = "2027-01-15T00:00:00.000Z";
// Unique per test: the fixture DB is shared across tests in this file,
// and creem_subscription_id is unique-indexed.
const freshSubId = () => `sub_${randomUUID()}`;
const paidEvent = (userId: string, subId = freshSubId()) => ({
  id: "evt_1",
  eventType: "subscription.paid",
  object: {
    id: subId,
    status: "active",
    customer: { id: "cust_1" },
    metadata: { referenceId: userId },
    current_period_end_date: PERIOD_END,
  },
});

describe("POST /webhooks/creem", () => {
  test("a valid paid event promotes the trial row and stores the ids", async () => {
    const userId = seedUser();
    const before = await rowOf(userId);
    assert.equal(before?.status, "trial");
    const subId = freshSubId();
    const res = await postEvent(paidEvent(userId, subId));
    assert.equal(res.status, 200);

    const row = await rowOf(userId);
    assert.ok(row, "a subscription row exists");
    assert.equal(row.id, before?.id, "the signup row was updated, not duplicated");
    assert.equal(row.status, "active");
    assert.equal(row.creemCustomerId, "cust_1");
    assert.equal(row.creemSubscriptionId, subId);
    assert.equal(row.currentPeriodEnd?.toISOString(), PERIOD_END);
    assert.ok(row.lastCheckedAt instanceof Date);
  });

  test("an unsigned request is refused and writes nothing", async () => {
    const userId = seedUser();
    const res = await postEvent(paidEvent(userId), { signed: false });
    assert.equal(res.status, 401);
    await assertStillTrial(userId);
  });

  test("a signature from the wrong secret is refused", async () => {
    const userId = seedUser();
    const body = JSON.stringify(paidEvent(userId));
    const res = await app.request("http://localhost/webhooks/creem", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "creem-signature": createHmac("sha256", "whsec_wrong")
          .update(body)
          .digest("hex"),
      },
      body,
    });
    assert.equal(res.status, 401);
    await assertStillTrial(userId);
  });

  test("malformed JSON with a valid signature is a 400", async () => {
    const res = await postEvent(null, { raw: "{not json" });
    assert.equal(res.status, 400);
  });

  test("state transitions update the same row", async () => {
    const userId = seedUser();
    const subId = freshSubId();
    await postEvent(paidEvent(userId, subId));

    const pastDue = await postEvent({
      eventType: "subscription.past_due",
      object: {
        id: subId,
        status: "past_due",
        customer: { id: "cust_1" },
        metadata: { referenceId: userId },
        current_period_end_date: PERIOD_END,
      },
    });
    assert.equal(pastDue.status, 200);
    let row = await rowOf(userId);
    assert.equal(row?.status, "past_due");

    const scheduled = await postEvent({
      eventType: "subscription.scheduled_cancel",
      object: {
        id: subId,
        status: "scheduled_cancel",
        metadata: { referenceId: userId },
        current_period_end_date: PERIOD_END,
      },
    });
    assert.equal(scheduled.status, 200);
    row = await rowOf(userId);
    assert.equal(row?.status, "scheduled_cancel");
    // The second event carried no customer — the stored one survives.
    assert.equal(row?.creemCustomerId, "cust_1");
  });

  test("expiry revokes by status", async () => {
    const userId = seedUser();
    const subId = freshSubId();
    await postEvent(paidEvent(userId, subId));
    await postEvent({
      eventType: "subscription.expired",
      object: { id: subId, status: "expired", metadata: { referenceId: userId } },
    });
    const row = await rowOf(userId);
    assert.equal(row?.status, "expired");
  });

  test("checkout.completed without a status falls back to active", async () => {
    const userId = seedUser();
    const res = await postEvent({
      eventType: "checkout.completed",
      object: {
        customer: { id: "cust_9" },
        subscription: { id: "sub_9" },
        metadata: { referenceId: userId },
      },
    });
    assert.equal(res.status, 200);
    const row = await rowOf(userId);
    assert.equal(row?.status, "active");
    assert.equal(row?.creemSubscriptionId, "sub_9");
    assert.equal(row?.creemCustomerId, "cust_9");
  });

  test("an event without referenceId is acknowledged and ignored", async () => {
    const res = await postEvent({
      eventType: "subscription.paid",
      object: { id: "sub_x", status: "active" },
    });
    assert.equal(res.status, 200);
  });

  test("unrelated event types are acknowledged and ignored", async () => {
    const userId = seedUser();
    const res = await postEvent({
      eventType: "refund.created",
      object: { status: "refunded", metadata: { referenceId: userId } },
    });
    assert.equal(res.status, 200);
    await assertStillTrial(userId);
  });

  test("redelivery of the same event converges on one row", async () => {
    const userId = seedUser();
    const subId = freshSubId();
    await postEvent(paidEvent(userId, subId));
    const again = await postEvent(paidEvent(userId, subId));
    assert.equal(again.status, 200);
    const rows = await db.query.billingSubscription.findMany();
    assert.equal(
      rows.filter((r) => r.userId === userId).length,
      1,
      "exactly one row for the user",
    );
  });

  test("a stored subscription ignores a stale metadata referenceId", async () => {
    const userId = seedUser();
    const subId = freshSubId();
    await postEvent(paidEvent(userId, subId));

    const res = await postEvent({
      eventType: "subscription.canceled",
      object: {
        id: subId,
        status: "canceled",
        customer: { id: "cust_1" },
        metadata: { referenceId: `stale-${randomUUID()}` },
        current_period_end_date: PERIOD_END,
      },
    });
    assert.equal(res.status, 200);

    const row = await rowOf(userId);
    assert.equal(row?.status, "canceled");
    assert.equal(row?.creemSubscriptionId, subId);
    assert.equal(row?.creemCustomerId, "cust_1");
  });

  test("a stored subscription id wins over another user's referenceId", async () => {
    const ownerId = seedUser();
    const otherId = seedUser();
    const subId = freshSubId();
    await postEvent(paidEvent(ownerId, subId));

    const res = await postEvent({
      eventType: "subscription.canceled",
      object: {
        id: subId,
        status: "canceled",
        metadata: { referenceId: otherId },
      },
    });
    assert.equal(res.status, 200);

    assert.equal((await rowOf(ownerId))?.status, "canceled");
    const other = await rowOf(otherId);
    assert.equal(other?.status, "trial");
    assert.equal(other?.creemSubscriptionId, null);
  });

  test("a stored subscription can be updated without any referenceId", async () => {
    const userId = seedUser();
    const subId = freshSubId();
    await postEvent(paidEvent(userId, subId));

    const res = await postEvent({
      eventType: "subscription.canceled",
      object: { id: subId, status: "canceled" },
    });
    assert.equal(res.status, 200);
    assert.equal((await rowOf(userId))?.status, "canceled");
  });

  test("an unknown subscription with a stale referenceId is ignored, not 500", async () => {
    const res = await postEvent({
      eventType: "subscription.canceled",
      object: {
        id: freshSubId(),
        status: "canceled",
        metadata: { referenceId: `ghost-${randomUUID()}` },
      },
    });
    assert.equal(res.status, 200);
  });

  test("an unknown wire status falls back to the event's status", async () => {
    const userId = seedUser();
    const subId = freshSubId();
    const res = await postEvent({
      eventType: "subscription.paid",
      object: {
        id: subId,
        status: "weird_new_status",
        metadata: { referenceId: userId },
      },
    });
    assert.equal(res.status, 200);
    const row = await rowOf(userId);
    assert.equal(row?.status, "active", "derived from the paid event, not stored raw");
  });

  test("a paid event with no status at all still grants active", async () => {
    const userId = seedUser();
    const subId = freshSubId();
    await postEvent({
      eventType: "subscription.paid",
      object: { id: subId, metadata: { referenceId: userId } },
    });
    assert.equal((await rowOf(userId))?.status, "active");
  });

  test("an update without a status leaves the stored status alone", async () => {
    const userId = seedUser();
    const subId = freshSubId();
    await postEvent(paidEvent(userId, subId));
    await postEvent({
      eventType: "subscription.update",
      object: { id: subId, metadata: { referenceId: userId } },
    });
    assert.equal((await rowOf(userId))?.status, "active");
  });

  test("an update as the first event records the id and leaves the stored status alone", async () => {
    const userId = seedUser();
    const subId = freshSubId();
    await postEvent({
      eventType: "subscription.update",
      object: { id: subId, metadata: { referenceId: userId } },
    });
    const row = await rowOf(userId);
    assert.equal(row?.status, "trial");
    assert.equal(row?.creemSubscriptionId, subId);
  });

  test("a novel event type is acknowledged and ignored", async () => {
    const userId = seedUser();
    const res = await postEvent({
      eventType: "subscription.brand_new",
      object: {
        id: freshSubId(),
        status: "active",
        metadata: { referenceId: userId },
      },
    });
    assert.equal(res.status, 200);
    await assertStillTrial(userId);
  });
});
