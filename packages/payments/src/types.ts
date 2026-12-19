/**
 * Creem wire vocabulary
 */

export type CreemCheckout = { id: string; checkout_url: string };

export type CreemPortal = { customer_portal_link: string };

export type CreemCustomer = { id: string; };

export type CreemSubscription = {
  id: string;
  status: string;
  customer?: { id?: string } | string;
  product?: { id?: string } | string;
  current_period_end_date?: string | null;
  created_at?: string;
};

export type CreemWebhookEvent = {
  id?: string;
  eventType: string;
  object: {
    id?: string;
    status?: string;
    customer?: { id?: string } | string;
    subscription?: { id?: string } | string;
    metadata?: { referenceId?: string };
    current_period_end_date?: string;
  };
};

export const CREEM_SUBSCRIPTION_STATUSES = [
  "active",
  "trialing",
  "past_due",
  "scheduled_cancel",
  "paused",
  "unpaid",
  "canceled",
  "expired",
  "incomplete",
  "error",
] as const;

export type CreemSubscriptionStatus =
  (typeof CREEM_SUBSCRIPTION_STATUSES)[number];

export function isCreemSubscriptionStatus(
  s: string,
): s is CreemSubscriptionStatus {
  return (CREEM_SUBSCRIPTION_STATUSES as readonly string[]).includes(s);
}

export const CREEM_EVENT_TYPES = [
  "checkout.completed",
  "subscription.active",
  "subscription.paid",
  "subscription.trialing",
  "subscription.past_due",
  "subscription.scheduled_cancel",
  "subscription.canceled",
  "subscription.expired",
  "subscription.paused",
  "subscription.unpaid",
  "subscription.update",
  "refund.created",
  "dispute.created",
  "credits.granted",
  "credits.consumed",
  "credits.reversed",
  "credits.auto_recharged",
  "customer_credits.exhausted",
] as const;

export type CreemEventType = (typeof CREEM_EVENT_TYPES)[number];

export function isCreemEventType(s: string): s is CreemEventType {
  return (CREEM_EVENT_TYPES as readonly string[]).includes(s);
}

/**
 * The subscription status an event implies: the object's own status when
 * it is one Creem is known to report, else the status its event type
 * denotes. `undefined` means the event carries no status information
 * (`subscription.update` without one) — the stored status is left
 * untouched. The switch is exhaustive over CreemEventType: a new Creem
 * event type fails compilation here until it is handled.
 */
export function impliedSubscriptionStatus(
  eventType: CreemEventType,
  wireStatus: string | undefined,
): CreemSubscriptionStatus | undefined {
  if (wireStatus && isCreemSubscriptionStatus(wireStatus)) return wireStatus;
  switch (eventType) {
    case "subscription.paid":
    case "subscription.active":
    case "checkout.completed":
      return "active";
    case "subscription.trialing":
      return "trialing";
    case "subscription.past_due":
      return "past_due";
    case "subscription.scheduled_cancel":
      return "scheduled_cancel";
    case "subscription.canceled":
      return "canceled";
    case "subscription.expired":
      return "expired";
    case "subscription.paused":
      return "paused";
    case "subscription.unpaid":
      return "unpaid";
    case "subscription.update":
    case "refund.created":
    case "dispute.created":
    case "credits.granted":
    case "credits.consumed":
    case "credits.reversed":
    case "credits.auto_recharged":
    case "customer_credits.exhausted":
      return undefined;
    default: {
      const exhaustive: never = eventType;
      return exhaustive;
    }
  }
}
