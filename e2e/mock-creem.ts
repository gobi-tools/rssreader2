import { createHmac, randomUUID } from "node:crypto";
import { serve } from "@hono/node-server";
import { Hono } from "hono";

/**
 * Stateful fake of the small slice of Creem the app uses: checkout,
 * customer portal, customer/subscription lookup for reconciliation, and
 * HMAC-signed webhooks back into the app. E2E only — never imported by
 * production code.
 */
const PORT = Number(process.env.MOCK_PORT ?? 3101);
const BASE = process.env.MOCK_BASE_URL ?? `http://localhost:${PORT}`;
const APP_BASE = process.env.APP_BASE_URL ?? "http://localhost:3100";
const WEBHOOK_SECRET = process.env.CREEM_WEBHOOK_SECRET ?? "whsec_e2e";
const PRODUCT_ID = process.env.CREEM_PRODUCT_ID ?? "prod_e2e";
const DAY_MS = 24 * 60 * 60 * 1000;

type SubscriptionStatus =
  | "active"
  | "trialing"
  | "past_due"
  | "scheduled_cancel"
  | "canceled"
  | "expired"
  | "paused"
  | "unpaid"
  | "incomplete"
  | "error";

type MockCustomer = { id: string; email: string };

type MockSubscription = {
  id: string;
  customerId: string;
  productId: string;
  status: SubscriptionStatus;
  referenceId: string;
  current_period_end_date: string;
  created_at: string;
};

type MockCheckout = {
  id: string;
  email: string;
  referenceId: string;
  productId: string;
  successUrl: string;
};

type PortalToken = { token: string; customerId: string };

type WebhookDelivery = { eventType: string; status: number };

let customers: MockCustomer[] = [];
let subscriptions: MockSubscription[] = [];
let checkouts: MockCheckout[] = [];
let portalTokens: PortalToken[] = [];
let webhookDeliveries: WebhookDelivery[] = [];
let lastCreatedMs = 0;

const EVENT_FOR_STATUS: Record<SubscriptionStatus, string> = {
  active: "subscription.active",
  trialing: "subscription.trialing",
  past_due: "subscription.past_due",
  scheduled_cancel: "subscription.scheduled_cancel",
  canceled: "subscription.canceled",
  expired: "subscription.expired",
  paused: "subscription.paused",
  unpaid: "subscription.unpaid",
  incomplete: "subscription.update",
  error: "subscription.update",
};

const daysAhead = (days: number) =>
  new Date(Date.now() + days * DAY_MS).toISOString();

/** Keep resubscription order deterministic even within the same millisecond. */
function nextCreatedAt(): string {
  const ms = Math.max(Date.now(), lastCreatedMs + 1);
  lastCreatedMs = ms;
  return new Date(ms).toISOString();
}

const esc = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (ch) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[ch]!,
  );

const findCustomerByEmail = (email: string) =>
  customers.find((c) => c.email.toLowerCase() === email.toLowerCase());

function ensureCustomer(email: string): MockCustomer {
  const existing = findCustomerByEmail(email);
  if (existing) return existing;
  const customer: MockCustomer = { id: `cust_${randomUUID()}`, email };
  customers.push(customer);
  return customer;
}

const findSubscription = (id: string) =>
  subscriptions.find((s) => s.id === id);

const findCheckout = (id: string) => checkouts.find((c) => c.id === id);

function wireSubscription(sub: MockSubscription) {
  return {
    id: sub.id,
    status: sub.status,
    customer: { id: sub.customerId },
    product: { id: sub.productId },
    metadata: { referenceId: sub.referenceId },
    current_period_end_date: sub.current_period_end_date,
    created_at: sub.created_at,
  };
}

const hasFuturePeriod = (sub: MockSubscription) =>
  new Date(sub.current_period_end_date).getTime() > Date.now();

async function emitWebhook(
  eventType: string,
  object: Record<string, unknown>,
): Promise<void> {
  const body = JSON.stringify({
    id: `evt_${randomUUID()}`,
    eventType,
    object,
  });
  const signature = createHmac("sha256", WEBHOOK_SECRET)
    .update(body)
    .digest("hex");
  const res = await fetch(`${APP_BASE}/webhooks/creem`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "creem-signature": signature,
    },
    body,
  });
  webhookDeliveries.push({ eventType, status: res.status });
  if (!res.ok) {
    throw new Error(
      `mock Creem webhook ${eventType} failed (${res.status}): ${await res.text()}`,
    );
  }
}

function emitSubscriptionEvent(sub: MockSubscription): Promise<void> {
  return emitWebhook(EVENT_FOR_STATUS[sub.status], wireSubscription(sub));
}

function createSubscription(args: {
  customerId: string;
  productId?: string;
  status?: SubscriptionStatus;
  referenceId: string;
  currentPeriodEnd?: string;
}): MockSubscription {
  const sub: MockSubscription = {
    id: `sub_${randomUUID()}`,
    customerId: args.customerId,
    productId: args.productId ?? PRODUCT_ID,
    status: args.status ?? "active",
    referenceId: args.referenceId,
    current_period_end_date: args.currentPeriodEnd ?? daysAhead(30),
    created_at: nextCreatedAt(),
  };
  subscriptions.push(sub);
  return sub;
}

function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>${esc(title)}</title></head>
<body>
${body}
</body>
</html>`;
}

function portalSubscriptions(customer: MockCustomer): string {
  const subs = subscriptions.filter((s) => s.customerId === customer.id);
  if (subs.length === 0) return "<p>No subscriptions.</p>";
  return subs
    .map((sub) => {
      const canCancel = ["active", "trialing", "past_due"].includes(sub.status);
      const canResume =
        ["scheduled_cancel", "canceled"].includes(sub.status) &&
        hasFuturePeriod(sub);
      return `<article data-subscription-id="${esc(sub.id)}">
  <p>Subscription: <code>${esc(sub.id)}</code></p>
  <p>Status: <strong>${esc(sub.status)}</strong></p>
  <p>Current period end: ${esc(sub.current_period_end_date)}</p>
  ${
    canCancel
      ? `<form method="post" action="/portal/__TOKEN__/cancel">
          <input type="hidden" name="subscription_id" value="${esc(sub.id)}">
          <button type="submit">Cancel subscription</button>
        </form>`
      : ""
  }
  ${
    canResume
      ? `<form method="post" action="/portal/__TOKEN__/resume">
          <input type="hidden" name="subscription_id" value="${esc(sub.id)}">
          <button type="submit">Resume subscription</button>
        </form>`
      : ""
  }
</article>`;
    })
    .join("\n");
}

const app = new Hono();

// --- Creem API surface --------------------------------------------------

app.post("/v1/checkouts", async (c) => {
  const body = (await c.req.json()) as {
    product_id?: string;
    success_url?: string;
    customer?: { email?: string };
    metadata?: { referenceId?: string };
  };
  const email = body.customer?.email;
  const referenceId = body.metadata?.referenceId;
  if (!email || !referenceId || !body.success_url) {
    return c.json({ error: "missing checkout fields" }, 400);
  }
  const checkout: MockCheckout = {
    id: `ch_${randomUUID()}`,
    email,
    referenceId,
    productId: body.product_id ?? PRODUCT_ID,
    successUrl: body.success_url,
  };
  checkouts.push(checkout);
  return c.json({ id: checkout.id, checkout_url: `${BASE}/checkout/${checkout.id}` });
});

app.post("/v1/customers/billing", async (c) => {
  const body = (await c.req.json()) as { customer_id?: string };
  const customer = customers.find((cu) => cu.id === body.customer_id);
  if (!customer) return c.json({ error: "customer not found" }, 404);
  const token: PortalToken = {
    token: randomUUID(),
    customerId: customer.id,
  };
  portalTokens.push(token);
  return c.json({
    customer_portal_link: `${BASE}/portal/${token.token}`,
  });
});

app.get("/v1/customers", (c) => {
  const email = c.req.query("email");
  const customer = email ? findCustomerByEmail(email) : undefined;
  if (!customer) return c.json({ error: "customer not found" }, 404);
  return c.json({ id: customer.id, email: customer.email });
});

app.get("/v1/subscriptions/search", (c) => {
  const customerId = c.req.query("customer_id");
  const productId = c.req.query("product_id");
  const items = subscriptions
    .filter(
      (s) =>
        s.customerId === customerId && (!productId || s.productId === productId),
    )
    .map(wireSubscription);
  return c.json({ items });
});

// --- Hosted checkout page ----------------------------------------------

app.get("/checkout/:id", (c) => {
  const checkout = findCheckout(c.req.param("id"));
  if (!checkout) return c.text("Checkout not found", 404);
  return c.html(
    page(
      "Mock Creem checkout",
      `<h1>Mock Creem checkout</h1>
<p>Email: ${esc(checkout.email)}</p>
<p>Plan: €3/month</p>
<form method="post" action="/checkout/${esc(checkout.id)}/pay">
  <button type="submit">Pay €3</button>
</form>`,
    ),
  );
});

app.post("/checkout/:id/pay", async (c) => {
  const checkout = findCheckout(c.req.param("id"));
  if (!checkout) return c.text("Checkout not found", 404);

  const customer = ensureCustomer(checkout.email);
  const sub = createSubscription({
    customerId: customer.id,
    productId: checkout.productId,
    referenceId: checkout.referenceId,
    status: "active",
  });

  await emitWebhook("checkout.completed", {
    id: checkout.id,
    customer: { id: customer.id },
    subscription: { id: sub.id },
    metadata: { referenceId: checkout.referenceId },
    current_period_end_date: sub.current_period_end_date,
  });
  await emitWebhook("subscription.paid", wireSubscription(sub));

  return c.redirect(checkout.successUrl, 303);
});

// --- Customer portal ----------------------------------------------------

app.get("/portal/:token", (c) => {
  const token = portalTokens.find((t) => t.token === c.req.param("token"));
  if (!token) return c.text("Portal link not found", 404);
  const customer = customers.find((cu) => cu.id === token.customerId);
  if (!customer) return c.text("Customer not found", 404);
  return c.html(
    page(
      "Mock Creem portal",
      `<h1>Mock Creem portal</h1>
<p>Customer: ${esc(customer.email)}</p>
${portalSubscriptions(customer).replaceAll("__TOKEN__", token.token)}
<p><a href="${esc(APP_BASE)}/profile">Back to RSS Folio</a></p>`,
    ),
  );
});

app.post("/portal/:token/cancel", async (c) => {
  const token = portalTokens.find((t) => t.token === c.req.param("token"));
  if (!token) return c.text("Portal link not found", 404);
  const body = await c.req.parseBody();
  const sub = findSubscription(String(body.subscription_id ?? ""));
  if (!sub || sub.customerId !== token.customerId) {
    return c.text("Subscription not found", 404);
  }
  sub.status = "scheduled_cancel";
  await emitSubscriptionEvent(sub);
  return c.redirect(`/portal/${token.token}`, 303);
});

app.post("/portal/:token/resume", async (c) => {
  const token = portalTokens.find((t) => t.token === c.req.param("token"));
  if (!token) return c.text("Portal link not found", 404);
  const body = await c.req.parseBody();
  const sub = findSubscription(String(body.subscription_id ?? ""));
  if (!sub || sub.customerId !== token.customerId) {
    return c.text("Subscription not found", 404);
  }
  if (
    !["scheduled_cancel", "canceled"].includes(sub.status) ||
    !hasFuturePeriod(sub)
  ) {
    return c.text("Subscription cannot be resumed", 409);
  }
  sub.status = "active";
  await emitSubscriptionEvent(sub);
  return c.redirect(`/portal/${token.token}`, 303);
});

// --- E2E controls -------------------------------------------------------

app.get("/__mock/health", (c) => c.json({ ok: true }));

app.post("/__mock/reset", (c) => {
  customers = [];
  subscriptions = [];
  checkouts = [];
  portalTokens = [];
  webhookDeliveries = [];
  lastCreatedMs = 0;
  return c.json({ ok: true });
});

app.get("/__mock/state", (c) =>
  c.json({
    customers,
    subscriptions,
    checkouts,
    portalTokens,
    webhookDeliveries,
  }),
);

/**
 * Seed a customer/subscription without sending a webhook. Used to test
 * pull-based reconciliation (the state exists in Creem, but the app has
 * not heard about it yet).
 */
app.post("/__mock/subscriptions", async (c) => {
  const body = (await c.req.json()) as {
    email?: string;
    referenceId?: string;
    status?: SubscriptionStatus;
    current_period_end_date?: string;
  };
  if (!body.email) return c.json({ error: "email is required" }, 400);
  const status = body.status ?? "active";
  if (!(status in EVENT_FOR_STATUS)) {
    return c.json({ error: "unknown status" }, 400);
  }
  const customer = ensureCustomer(body.email);
  const sub = createSubscription({
    customerId: customer.id,
    status,
    referenceId: body.referenceId ?? body.email,
    currentPeriodEnd: body.current_period_end_date,
  });
  return c.json({ customer, subscription: wireSubscription(sub) });
});

app.post("/__mock/subscriptions/:id/status", async (c) => {
  const sub = findSubscription(c.req.param("id"));
  if (!sub) return c.json({ error: "subscription not found" }, 404);
  const body = (await c.req.json()) as {
    status?: SubscriptionStatus;
    current_period_end_date?: string;
  };
  if (!body.status || !(body.status in EVENT_FOR_STATUS)) {
    return c.json({ error: "unknown status" }, 400);
  }
  sub.status = body.status;
  if (body.current_period_end_date) {
    sub.current_period_end_date = body.current_period_end_date;
  }
  await emitSubscriptionEvent(sub);
  return c.json({ subscription: wireSubscription(sub) });
});

serve({ fetch: app.fetch, port: PORT }, (info) => {
  console.log(`Mock Creem listening on ${BASE} (port ${info.port})`);
});
