import type { CreemSubscriptionStatus } from "./types.js";

/**
 * Billing state lives in the user's single billing row (see
 * billing/store.ts). Every account starts with a "trial" row; once Creem
 * takes over, webhooks and reconciliation overwrite it with Creem's own
 * statuses. Access and banners are pure functions of that row plus the
 * clock — the trial is not a second, parallel source of truth.
 */
export type BillingStatus = "trial" | CreemSubscriptionStatus;

/**
 * The library-access level: none, an app trial, a paid subscription that
 * is still inside its period, or a canceled paid-through period. The last
 * two are paid; only "paid" is live (not canceled).
 */
export type BillingAccess = "none" | "trial" | "paidThrough" | "paid";

/** The subscription fields access decisions read (a drizzle row fits). */
export type SubscriptionState = {
  status: BillingStatus;
  currentPeriodEnd: Date | null;
  creemCustomerId?: string | null;
} | null;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Statuses that keep the door open while the row's period is still
 * running: our own app-side trial, Creem's active/trialing states, plus
 * the grace/paid-through states. `past_due` rides out payment retries,
 * `scheduled_cancel` keeps access until the period it was cancelled for
 * ends, and `canceled` keeps it until the period the customer already
 * paid for ends (Creem does not refund that period automatically).
 */
const GRANTING_STATUSES = new Set<BillingStatus>([
  "trial",
  "active",
  "trialing",
  "past_due",
  "scheduled_cancel",
  "canceled",
]);

/** Whether the row currently grants access to the library. */
export function isSubscriptionGranting(
  sub: SubscriptionState,
  now: Date = new Date(),
): boolean {
  if (!sub || !sub.currentPeriodEnd) return false;
  return GRANTING_STATUSES.has(sub.status) && sub.currentPeriodEnd > now;
}

/** What the banner at the top of the app pages should say. */
export type Banner =
  | { kind: "trial"; daysLeft: number }
  | { kind: "ending"; daysLeft: number; endsOn: string }
  | { kind: "canceled"; endsOn: string }
  | { kind: "payment" };

/**
 * Only actionable, still-accessible states get a banner:
 * - a running trial shows its whole countdown;
 * - scheduled_cancel shows how long until access ends;
 * - canceled shows the paid-through date and points to Manage billing;
 * - past_due asks for a card update.
 * Active/trialing need nothing, and non-granting states are bounced to
 * /profile before an app banner could render.
 */
export function billingBanner(
  sub: SubscriptionState,
  now: Date = new Date(),
): Banner | undefined {
  if (!sub?.currentPeriodEnd || sub.currentPeriodEnd <= now) return undefined;
  const daysLeft = Math.ceil(
    (sub.currentPeriodEnd.getTime() - now.getTime()) / DAY_MS,
  );
  switch (sub.status) {
    case "trial":
      return { kind: "trial", daysLeft };
    case "scheduled_cancel":
      return {
        kind: "ending",
        daysLeft,
        endsOn: sub.currentPeriodEnd.toISOString().slice(0, 10),
      };
    case "canceled":
      return {
        kind: "canceled",
        endsOn: sub.currentPeriodEnd.toISOString().slice(0, 10),
      };
    case "past_due":
      return { kind: "payment" };
    default:
      return undefined;
  }
}

/** Everything a page needs to render the subscription section. */
export type BillingState = {
  access: BillingAccess;
  message: string;
  showCheckout: boolean;
  showPortal: boolean;
};

/**
 * The single read-side policy: access, banner, copy and the one relevant
 * action, all derived from the billing row and the clock.
 */
export function billingState(
  sub: SubscriptionState,
  now: Date = new Date(),
): BillingState {
  const grantsAccess = isSubscriptionGranting(sub, now);
  const access: BillingAccess = !grantsAccess
    ? "none"
    : sub?.status === "trial"
      ? "trial"
      : sub?.status === "canceled"
        ? "paidThrough"
        : "paid";
  const hasPaidAccess = access === "paid" || access === "paidThrough";
  const periodEnd = sub?.currentPeriodEnd?.toISOString().slice(0, 10);

  let message: string;
  if (sub?.status === "trial") {
    message = grantsAccess
      ? `You're on your free trial, which ends on ${periodEnd}. Subscribe for €3/month to keep using RSS Folio without interruption — your feeds, sections and read state are untouched either way.`
      : "Your free trial has ended. Your feeds, sections and read state are untouched — subscribe to keep using RSS Folio.";
  } else if (sub?.status === "past_due") {
    message =
      "Your last payment didn't go through. Update your card in Manage billing to keep your subscription — your feeds and read state are untouched meanwhile.";
  } else if (grantsAccess && sub?.status === "scheduled_cancel") {
    message = `Your subscription will end on ${periodEnd} — you keep access until then. Resume it from Manage billing to continue without a break.`;
  } else if (grantsAccess && sub?.status === "canceled") {
    message = `Your subscription is canceled, but you have access until ${periodEnd}. Resume it from Manage billing to keep using RSS Folio — your feeds, sections and read state are untouched either way.`;
  } else if (grantsAccess) {
    message = "Thanks for subscribing.";
  } else if (sub) {
    message =
      "Your subscription is no longer active. Your feeds, sections and read state are untouched — resubscribe to keep using RSS Folio.";
  } else {
    message =
      "Your free trial has ended. Your feeds, sections and read state are untouched — subscribe to keep using RSS Folio.";
  }

  return {
    access,
    message,
    showCheckout: !hasPaidAccess,
    showPortal:
      sub?.creemCustomerId != null &&
      (grantsAccess || sub.status === "past_due"),
  };
}
