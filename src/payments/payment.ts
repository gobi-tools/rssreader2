import { createHmac, timingSafeEqual } from "node:crypto";
import type {
  CreemCheckout,
  CreemCustomer,
  CreemPortal,
  CreemSubscription,
} from "./types.js";

/**
 * Minimal Creem API client: just the calls the billing routes need.
 * The API base follows the key prefix (`creem_test_` → test API), so
 * going live is purely a key swap. The raw HTTP API is snake_case
 * (`product_id`) — camelCase is the SDK's mapping, not the wire's.
 */
function apiBase(): string {
  if (process.env.CREEM_API_BASE) return process.env.CREEM_API_BASE;
  return (process.env.CREEM_API_KEY ?? "").startsWith("creem_test_")
    ? "https://test-api.creem.io"
    : "https://api.creem.io";
}

function creemFetch(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${apiBase()}${path}`, {
    ...init,
    // A page render may await this; never hang on a stalled API.
    signal: init.signal ?? AbortSignal.timeout(5_000),
    headers: {
      "x-api-key": process.env.CREEM_API_KEY ?? "",
      ...init.headers,
    },
  });
}

async function creemPost<T>(path: string, body: unknown): Promise<T> {
  const res = await creemFetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`Creem ${path} failed (${res.status}): ${await res.text()}`);
  }
  return (await res.json()) as T;
}

async function creemGet<T>(path: string): Promise<T> {
  const res = await creemFetch(path);
  if (!res.ok) {
    throw new Error(`Creem ${path} failed (${res.status}): ${await res.text()}`);
  }
  return (await res.json()) as T;
}

/** Creem sends related objects either expanded or as bare ids. */
export function creemRefId(
  v: { id?: string } | string | undefined,
): string | undefined {
  return typeof v === "string" ? v : v?.id;
}

/** Hosted checkout for the monthly product, bound to our user via metadata. */
export async function createCheckout(args: {
  userId: string;
  email: string;
  successUrl: string;
}): Promise<CreemCheckout> {
  const productId = process.env.CREEM_PRODUCT_ID;
  if (!productId) {
    throw new Error("CREEM_PRODUCT_ID is not configured");
  }
  return creemPost<CreemCheckout>("/v1/checkouts", {
    product_id: productId,
    success_url: args.successUrl,
    customer: { email: args.email },
    metadata: { referenceId: args.userId },
  });
}

/** Customer-portal link (update card, cancel, invoices) — fetch per click. */
export function createPortalLink(
  customerId: string,
  subscriptionId?: string,
): Promise<CreemPortal> {
  return creemPost<CreemPortal>("/v1/customers/billing", {
    customer_id: customerId,
    ...(subscriptionId ? { subscription_id: subscriptionId } : {}),
  });
}

/**
 * The Creem customer for an email, or null when there is none yet.
 * Checkout passes the account email, so this is the handle to pull
 * state for a user whose webhooks never landed.
 */
export async function findCustomerByEmail(
  email: string,
): Promise<CreemCustomer | null> {
  const path = "/v1/customers";
  const res = await creemFetch(`${path}?${new URLSearchParams({ email })}`);
  // 404 is Creem's "no such customer" — a normal answer, not a failure.
  if (res.status === 404) return null;
  if (!res.ok) {
    // Never put the query string in the error: callers log the message,
    // and it would carry the user's email into the app logs.
    throw new Error(`Creem ${path} failed (${res.status}): ${await res.text()}`);
  }
  return (await res.json()) as CreemCustomer;
}

/** This customer's subscriptions, optionally narrowed to one product. */
export async function listSubscriptions(args: {
  customerId: string;
  productId?: string;
}): Promise<CreemSubscription[]> {
  const qs = new URLSearchParams({ customer_id: args.customerId });
  if (args.productId) qs.set("product_id", args.productId);
  const body = await creemGet<{ items?: CreemSubscription[] }>(
    `/v1/subscriptions/search?${qs}`,
  );
  return body.items ?? [];
}

/** Creem signs webhook bodies with HMAC-SHA256 over the raw payload. */
export function verifyWebhookSignature(
  payload: string,
  signature: string | null | undefined,
  secret: string,
): boolean {
  if (!signature || !secret) return false;
  const computed = createHmac("sha256", secret).update(payload).digest("hex");
  const expected = Buffer.from(computed);
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
