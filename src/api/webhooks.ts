import { Hono } from "hono";
import {
  creemRefId,
  impliedSubscriptionStatus,
  isCreemEventType,
  isCreemSubscriptionStatus,
  verifyWebhookSignature,
  type CreemWebhookEvent,
} from "../payments/index.js";
import {
  findSubscriptionByCreemSubscriptionId,
  upsertSubscription,
  userExists,
  type SubscriptionFields,
} from "../billing/store.js";

/**
 * Machine-to-machine endpoints (no pages, no session): Creem webhooks
 * land here, verify their HMAC signature over the raw body, and update
 * the signup billing row (alongside pull-based reconciliation).
 * Creem retries non-200s, so applying an event must be idempotent —
 * upserts by user make redeliveries converge to the same row.
 */
export const webhooksApi = new Hono().post("/creem", async (c) => {
  const payload = await c.req.text();
  const secret = process.env.CREEM_WEBHOOK_SECRET ?? "";
  if (!verifyWebhookSignature(payload, c.req.header("creem-signature"), secret)) {
    return c.text("bad signature", 401);
  }
  let event: CreemWebhookEvent;
  try {
    event = JSON.parse(payload) as CreemWebhookEvent;
  } catch {
    return c.text("bad json", 400);
  }
  await applyCreemEvent(event);
  return c.text("ok");
});

/**
 * Upsert the billing row from a webhook event. State travels with each
 * event (current status, period end), so applying events in any order —
 * or twice — converges to the latest known state.
 */
async function applyCreemEvent(event: CreemWebhookEvent): Promise<void> {
  if (!isCreemEventType(event.eventType)) {
    console.log(`[creem] unknown event type "${event.eventType}" — ignored`);
    return;
  }
  if (
    event.eventType !== "checkout.completed" &&
    !event.eventType.startsWith("subscription.")
  ) {
    return; // refunds/disputes/credits: money-side only, no access change
  }
  const obj = event.object ?? ({} as CreemWebhookEvent["object"]);
  if (obj.status && !isCreemSubscriptionStatus(obj.status)) {
    console.log(
      `[creem] unknown status "${obj.status}" on ${event.eventType} — deriving from event type`,
    );
  }

  const customerId = creemRefId(obj.customer);
  const subscriptionId =
    creemRefId(obj.subscription) ??
    (event.eventType.startsWith("subscription.") ? obj.id : undefined);
  const metadataUserId = obj.metadata?.referenceId;

  // A known subscription id is authoritative: Creem can carry a stale
  // metadata.referenceId (e.g. from an older subscription/account), and
  // the row already tracking this subscription is the one to update.
  const existing = subscriptionId
    ? await findSubscriptionByCreemSubscriptionId(subscriptionId)
    : undefined;
  const userId = existing?.userId ?? metadataUserId;
  if (!userId) {
    console.log(
      `[creem] ${event.eventType} without referenceId (object keys: ${Object.keys(obj).join(",")}) — ignored`,
    );
    return;
  }
  if (existing && metadataUserId && metadataUserId !== userId) {
    console.log(
      `[creem] ${event.eventType}: sub ${subscriptionId} belongs to user ${userId} — ignoring stale referenceId`,
    );
  }
  if (!existing && !(await userExists(userId))) {
    console.log(
      `[creem] ${event.eventType} for unknown user ${userId} — ignored`,
    );
    return;
  }

  const periodEnd = obj.current_period_end_date
    ? new Date(obj.current_period_end_date)
    : undefined;
  const status = impliedSubscriptionStatus(event.eventType, obj.status);

  const fields: SubscriptionFields = {};
  if (status) fields.status = status;
  if (customerId) fields.creemCustomerId = customerId;
  if (subscriptionId) fields.creemSubscriptionId = subscriptionId;
  if (periodEnd) fields.currentPeriodEnd = periodEnd;
  // The webhook just told us the current state; don't pull again soon.
  fields.lastCheckedAt = new Date();

  upsertSubscription(userId, fields);
  console.log(
    `[creem] ${event.eventType} -> user ${userId} status=${status ?? "(unchanged)"} sub=${subscriptionId ?? "-"}`,
  );
}
