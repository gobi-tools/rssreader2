import {
  billingState,
  creemRefId,
  findCustomerByEmail,
  isCreemSubscriptionStatus,
  listSubscriptions,
  type CreemSubscription,
  type CreemSubscriptionStatus,
} from "../payments/index.js";
import { and, eq, isNull, lte, or } from "drizzle-orm";
import { db } from "../db/index.js";
import { billingSubscription } from "../db/billing-schema.js";
import { upsertSubscription } from "./store.js";

/** At most one pull per user per throttle window. */
const RECONCILE_THROTTLE_MS = 30_000;
/** Re-check a granting row after this long: missed cancellations matter. */
const RECONCILE_STALE_MS = 6 * 60 * 60 * 1000;

type SubscriptionRow = typeof billingSubscription.$inferSelect;

/**
 * Refresh a row when its state may be stale, and return the row to read
 * from afterwards. One place owns the trigger policy, the throttled pull
 * and the re-read:
 * - pages pull when forced (welcome), non-live, or older than 6 h;
 * - the access guard only pulls paid rows older than 6 h.
 *
 * Webhooks are the source of truth, but delivery can fail for good: a
 * wrong secret, an unregistered endpoint, or an outage that outlives
 * Creem's retries (5 attempts over ~6.5 h, never after 24 h). Pulling
 * closes that gap instead of waiting for a redelivery that will never
 * come.
 */
export async function refreshSubscription(args: {
  userId: string;
  email: string;
  row: SubscriptionRow | undefined;
  /** Pull even when the row is fresh (just back from checkout). */
  force?: boolean;
  /** Only pull rows that already have a granting Creem subscription. */
  paidOnly?: boolean;
}): Promise<SubscriptionRow | undefined> {
  const access = billingState(args.row ?? null).access;
  const paid = access === "paid" || access === "paidThrough";
  const stale = isReconcileStale(args.row);
  const shouldPull =
    args.force || (args.paidOnly ? paid && stale : access !== "paid" || stale);
  if (!shouldPull) return args.row;

  const pulled = await reconcileSubscription({
    userId: args.userId,
    email: args.email,
  });
  if (pulled === null) return args.row;

  return (
    (await db.query.billingSubscription.findFirst({
      where: eq(billingSubscription.userId, args.userId),
    })) ?? args.row
  );
}

/** Whether a row has gone unchecked long enough to pull from Creem. */
function isReconcileStale(
  sub: { lastCheckedAt: Date | null } | null | undefined,
  now: Date = new Date(),
): boolean {
  return (
    !sub?.lastCheckedAt ||
    now.getTime() - sub.lastCheckedAt.getTime() >= RECONCILE_STALE_MS
  );
}

/**
 * Pull this user's subscription from Creem by email and store it,
 * returning the status written (or null when Creem has nothing usable,
 * the pull was throttled, or Creem is not configured). Never throws:
 * the caller is a page render, and a Creem hiccup must not break it.
 */
async function reconcileSubscription(args: {
  userId: string;
  email: string;
}): Promise<CreemSubscriptionStatus | null> {
  const productId = process.env.CREEM_PRODUCT_ID;
  if (!process.env.CREEM_API_KEY || !productId) return null;

  try {
    if (!claimCheck(args.userId, new Date())) return null;
    const customer = await findCustomerByEmail(args.email);
    if (!customer) return null;

    const sub = newest(
      await listSubscriptions({ customerId: customer.id, productId }),
    );
    if (!sub) return null;
    if (!isCreemSubscriptionStatus(sub.status)) {
      console.log(
        `[creem] reconcile: unknown status "${sub.status}" on ${sub.id} — ignored`,
      );
      return null;
    }

    upsertSubscription(args.userId, {
      status: sub.status,
      creemCustomerId: creemRefId(sub.customer) ?? customer.id,
      creemSubscriptionId: sub.id,
      ...(sub.current_period_end_date
        ? { currentPeriodEnd: new Date(sub.current_period_end_date) }
        : {}),
    });
    console.log(
      `[creem] reconcile -> user ${args.userId} status=${sub.status} sub=${sub.id}`,
    );
    return sub.status;
  } catch (err) {
    console.error(
      `[creem] reconcile failed for user ${args.userId}:`,
      err instanceof Error ? err.message : err,
    );
    return null;
  }
}

/**
 * Atomically claim the right to pull this user's subscription. A
 * conditional UPDATE means concurrent requests (and restarts) cannot
 * double-pull.
 */
function claimCheck(userId: string, now: Date): boolean {
  const cutoff = new Date(now.getTime() - RECONCILE_THROTTLE_MS);
  return (
    db
      .update(billingSubscription)
      .set({ lastCheckedAt: now })
      .where(
        and(
          eq(billingSubscription.userId, userId),
          or(
            isNull(billingSubscription.lastCheckedAt),
            lte(billingSubscription.lastCheckedAt, cutoff),
          ),
        ),
      )
      .run().changes > 0
  );
}

/** Newest wins: resubscribing creates a new subscription object. */
function newest(items: CreemSubscription[]): CreemSubscription | undefined {
  return [...items].sort((a, b) =>
    (b.created_at ?? "").localeCompare(a.created_at ?? ""),
  )[0];
}
