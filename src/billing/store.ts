import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { user } from "../db/auth-schema.js";
import { billingSubscription } from "../db/billing-schema.js";
import { billingBanner, type BillingStatus, type Banner } from "../payments/index.js";

const DAY_MS = 24 * 60 * 60 * 1000;
export const TRIAL_DAYS = 14;

/**
 * The subscription columns a webhook event, a reconciliation pull or a
 * test can set. Callers only include keys they actually know: an absent
 * key leaves the stored value untouched on update.
 */
export type SubscriptionFields = {
  status?: BillingStatus;
  creemCustomerId?: string;
  creemSubscriptionId?: string;
  currentPeriodEnd?: Date;
  lastCheckedAt?: Date;
};

/** Give a freshly created account its single trial subscription row. */
export function createTrialSubscription(
  userId: string,
  now: Date = new Date(),
): void {
  db.insert(billingSubscription)
    .values({
      id: randomUUID(),
      userId,
      status: "trial",
      currentPeriodEnd: new Date(now.getTime() + TRIAL_DAYS * DAY_MS),
      updatedAt: now,
    })
    .run();
}

/** The user's billing row, if it exists. */
export function billingRowFor(userId: string) {
  return db.query.billingSubscription.findFirst({
    where: eq(billingSubscription.userId, userId),
  });
}

/** The banner a gated app page should render for this user. */
export async function bannerFor(userId: string): Promise<Banner | undefined> {
  return billingBanner((await billingRowFor(userId)) ?? null);
}

/** The row already tracking a Creem subscription, if we have seen it. */
export async function findSubscriptionByCreemSubscriptionId(
  creemSubscriptionId: string,
) {
  return db.query.billingSubscription.findFirst({
    where: eq(billingSubscription.creemSubscriptionId, creemSubscriptionId),
  });
}

/** Guard webhook metadata against stale ids from deleted/old accounts. */
export async function userExists(userId: string): Promise<boolean> {
  return (
    (await db.query.user.findFirst({ where: eq(user.id, userId) })) !==
    undefined
  );
}

/**
 * Upsert the user's billing row. Signup creates the trial row; webhooks
 * and pull-based reconciliation update it through here, so retries,
 * redeliveries and pulls converge on one row per user.
 */
export function upsertSubscription(
  userId: string,
  fields: SubscriptionFields,
): void {
  const { status, ...rest } = fields;
  db.insert(billingSubscription)
    .values({
      id: randomUUID(),
      userId,
      status: status ?? "incomplete",
      ...rest,
    })
    .onConflictDoUpdate({
      target: billingSubscription.userId,
      set: { ...fields, updatedAt: new Date() },
    })
    .run();
}
