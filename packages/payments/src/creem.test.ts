import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test, { afterEach, beforeEach, describe } from "node:test";

import {
  CREEM_EVENT_TYPES,
  CREEM_SUBSCRIPTION_STATUSES,
  createCheckout,
  createPortalLink,
  creemRefId,
  findCustomerByEmail,
  impliedSubscriptionStatus,
  isCreemEventType,
  isCreemSubscriptionStatus,
  listSubscriptions,
  verifyWebhookSignature,
} from "../index.js";

const sign = (payload: string, secret: string) =>
  createHmac("sha256", secret).update(payload).digest("hex");

describe("verifyWebhookSignature", () => {
  const payload = '{"eventType":"subscription.paid","object":{}}';
  const secret = "whsec_test-secret";

  test("accepts a correctly signed payload", () => {
    assert.equal(verifyWebhookSignature(payload, sign(payload, secret), secret), true);
  });

  test("rejects a wrong secret, tampered payload and missing signature", () => {
    const good = sign(payload, secret);
    assert.equal(verifyWebhookSignature(payload, good, "other-secret"), false);
    assert.equal(verifyWebhookSignature(payload + " ", good, secret), false);
    assert.equal(verifyWebhookSignature(payload, null, secret), false);
    assert.equal(verifyWebhookSignature(payload, undefined, secret), false);
    assert.equal(verifyWebhookSignature(payload, "", secret), false);
    assert.equal(verifyWebhookSignature(payload, good, ""), false);
  });

  test("a different-length signature fails cleanly instead of throwing", () => {
    assert.equal(verifyWebhookSignature(payload, "abc", secret), false);
  });
});

// --- fetch stubbing -----------------------------------------------------
// The client talks to global fetch; tests swap it for a recorder and
// restore it afterwards (same monkey-patch style as auth.handler).

type Captured = { url: string; init: RequestInit };

const realFetch = globalThis.fetch;
let captured: Captured[] = [];
let canned: () => Response;

function stubFetch(respond: () => Response): void {
  captured = [];
  canned = respond;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    captured.push({ url: String(url), init: init ?? {} });
    return canned();
  }) as typeof fetch;
}

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const ENV_KEYS = ["CREEM_API_KEY", "CREEM_PRODUCT_ID", "CREEM_API_BASE"] as const;
const savedEnv = new Map(ENV_KEYS.map((k) => [k, process.env[k]]));

beforeEach(() => {
  process.env.CREEM_PRODUCT_ID = "prod_test";
});

afterEach(() => {
  globalThis.fetch = realFetch;
  for (const k of ENV_KEYS) {
    const v = savedEnv.get(k);
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe("createCheckout", () => {
  test("posts snake_case to the test API for a creem_test_ key", async () => {
    process.env.CREEM_API_KEY = "creem_test_abc";
    process.env.CREEM_PRODUCT_ID = "prod_123";
    delete process.env.CREEM_API_BASE;
    stubFetch(() =>
      jsonResponse({ id: "ch_1", checkout_url: "https://creem.io/checkout/ch_1" }),
    );

    const checkout = await createCheckout({
      userId: "user-1",
      email: "reader@example.com",
      successUrl: "http://localhost:3000/profile?welcome=1",
    });

    assert.equal(checkout.checkout_url, "https://creem.io/checkout/ch_1");
    assert.equal(captured.length, 1);
    const { url, init } = captured[0];
    assert.equal(url, "https://test-api.creem.io/v1/checkouts");
    assert.equal(init.method, "POST");
    const headers = init.headers as Record<string, string>;
    assert.equal(headers["x-api-key"], "creem_test_abc");
    assert.deepEqual(JSON.parse(String(init.body)), {
      product_id: "prod_123",
      success_url: "http://localhost:3000/profile?welcome=1",
      customer: { email: "reader@example.com" },
      metadata: { referenceId: "user-1" },
    });
  });

  test("a live key targets the production API", async () => {
    process.env.CREEM_API_KEY = "creem_live_abc";
    delete process.env.CREEM_API_BASE;
    stubFetch(() => jsonResponse({ id: "ch_2", checkout_url: "https://x" }));

    await createCheckout({
      userId: "user-1",
      email: "reader@example.com",
      successUrl: "http://localhost:3000/profile",
    });
    assert.equal(captured[0].url, "https://api.creem.io/v1/checkouts");
  });

  test("without CREEM_PRODUCT_ID it fails fast before any request", async () => {
    process.env.CREEM_API_KEY = "creem_test_abc";
    delete process.env.CREEM_PRODUCT_ID;
    stubFetch(() => new Response("unreachable", { status: 200 }));

    await assert.rejects(
      createCheckout({
        userId: "user-1",
        email: "reader@example.com",
        successUrl: "http://localhost:3000/profile",
      }),
      /CREEM_PRODUCT_ID is not configured/,
    );
    assert.equal(captured.length, 0, "no request was attempted");
  });

  test("CREEM_API_BASE overrides the key-prefix default", async () => {
    process.env.CREEM_API_KEY = "creem_test_abc";
    process.env.CREEM_API_BASE = "http://localhost:9999";
    stubFetch(() => jsonResponse({ id: "ch_3", checkout_url: "https://x" }));

    await createCheckout({
      userId: "user-1",
      email: "reader@example.com",
      successUrl: "http://localhost:3000/profile",
    });
    assert.equal(captured[0].url, "http://localhost:9999/v1/checkouts");
  });

  test("a non-2xx response rejects with the status and body", async () => {
    process.env.CREEM_API_KEY = "creem_test_abc";
    stubFetch(() => new Response("nope", { status: 400 }));

    await assert.rejects(
      createCheckout({
        userId: "user-1",
        email: "reader@example.com",
        successUrl: "http://localhost:3000/profile",
      }),
      /Creem \/v1\/checkouts failed \(400\): nope/,
    );
  });
});

describe("createPortalLink", () => {
  test("posts snake_case customer and subscription ids", async () => {
    process.env.CREEM_API_KEY = "creem_test_abc";
    stubFetch(() =>
      jsonResponse({ customer_portal_link: "https://creem.io/portal/xyz" }),
    );

    const portal = await createPortalLink("cust_1", "sub_1");
    assert.equal(portal.customer_portal_link, "https://creem.io/portal/xyz");
    assert.deepEqual(JSON.parse(String(captured[0].init.body)), {
      customer_id: "cust_1",
      subscription_id: "sub_1",
    });
  });

  test("omits subscription_id when not given", async () => {
    process.env.CREEM_API_KEY = "creem_test_abc";
    stubFetch(() => jsonResponse({ customer_portal_link: "https://x" }));

    await createPortalLink("cust_1");
    assert.deepEqual(JSON.parse(String(captured[0].init.body)), {
      customer_id: "cust_1",
    });
  });
});

describe("findCustomerByEmail", () => {
  test("looks a customer up by the encoded email", async () => {
    process.env.CREEM_API_KEY = "creem_test_abc";
    stubFetch(() =>
      jsonResponse({
        id: "cust_1",
        email: "reader@example.com",
        metadata: { referenceId: "user-1" },
      }),
    );

    const customer = await findCustomerByEmail("reader@example.com");
    assert.equal(customer?.id, "cust_1");
    assert.equal(captured.length, 1);
    assert.equal(
      captured[0].url,
      "https://test-api.creem.io/v1/customers?email=reader%40example.com",
    );
    assert.equal(captured[0].init.method, undefined, "a read, not a POST");
  });

  test("404 means no customer yet, not an error", async () => {
    process.env.CREEM_API_KEY = "creem_test_abc";
    stubFetch(() => new Response("not found", { status: 404 }));

    assert.equal(await findCustomerByEmail("nobody@example.com"), null);
  });

  test("other failures reject without leaking the email into the error", async () => {
    process.env.CREEM_API_KEY = "creem_test_abc";
    stubFetch(() => new Response("boom", { status: 500 }));

    await assert.rejects(
      findCustomerByEmail("reader@example.com"),
      (err: Error) => {
        assert.equal(err.message, "Creem /v1/customers failed (500): boom");
        assert.ok(!err.message.includes("reader@example.com"));
        assert.ok(!err.message.includes("email="));
        return true;
      },
    );
  });
});

describe("listSubscriptions", () => {
  test("searches by customer and product, returning the items", async () => {
    process.env.CREEM_API_KEY = "creem_test_abc";
    stubFetch(() =>
      jsonResponse({
        items: [
          { id: "sub_1", status: "active", created_at: "2026-12-15T16:50:11.189Z" },
        ],
      }),
    );

    const subs = await listSubscriptions({
      customerId: "cust_1",
      productId: "prod_1",
    });
    assert.deepEqual(subs.map((s) => s.id), ["sub_1"]);
    assert.equal(
      captured[0].url,
      "https://test-api.creem.io/v1/subscriptions/search?customer_id=cust_1&product_id=prod_1",
    );
  });

  test("omits the product filter when not given and tolerates no items", async () => {
    process.env.CREEM_API_KEY = "creem_test_abc";
    stubFetch(() => jsonResponse({}));

    assert.deepEqual(await listSubscriptions({ customerId: "cust_1" }), []);
    assert.equal(
      captured[0].url,
      "https://test-api.creem.io/v1/subscriptions/search?customer_id=cust_1",
    );
  });
});

describe("creemRefId", () => {
  test("reads both expanded objects and bare ids", () => {
    assert.equal(creemRefId({ id: "cust_1" }), "cust_1");
    assert.equal(creemRefId("cust_2"), "cust_2");
    assert.equal(creemRefId(undefined), undefined);
    assert.equal(creemRefId({}), undefined);
  });
});

describe("impliedSubscriptionStatus", () => {
  test("a known wire status wins over the event type", () => {
    assert.equal(
      impliedSubscriptionStatus("subscription.paid", "past_due"),
      "past_due",
    );
    assert.equal(
      impliedSubscriptionStatus("subscription.update", "canceled"),
      "canceled",
    );
  });

  test("an unknown or missing wire status falls back to the event type", () => {
    assert.equal(
      impliedSubscriptionStatus("subscription.paid", "weird_new_status"),
      "active",
    );
    assert.equal(impliedSubscriptionStatus("subscription.paid", undefined), "active");
    assert.equal(impliedSubscriptionStatus("checkout.completed", undefined), "active");
    assert.equal(
      impliedSubscriptionStatus("subscription.scheduled_cancel", undefined),
      "scheduled_cancel",
    );
    assert.equal(impliedSubscriptionStatus("subscription.expired", undefined), "expired");
  });

  test("events without status information imply nothing", () => {
    for (const eventType of [
      "subscription.update",
      "refund.created",
      "dispute.created",
      "credits.granted",
      "credits.consumed",
      "credits.reversed",
      "credits.auto_recharged",
      "customer_credits.exhausted",
    ] as const) {
      assert.equal(impliedSubscriptionStatus(eventType, undefined), undefined, eventType);
    }
  });

  test("every event type has an answer", () => {
    for (const eventType of CREEM_EVENT_TYPES) {
      const status = impliedSubscriptionStatus(eventType, undefined);
      assert.ok(
        status === undefined || isCreemSubscriptionStatus(status),
        eventType,
      );
    }
  });
});

describe("status and event guards", () => {
  test("every known Creem subscription status passes its guard", () => {
    for (const s of CREEM_SUBSCRIPTION_STATUSES) {
      assert.equal(isCreemSubscriptionStatus(s), true, s);
    }
  });

  test("unknown status strings are rejected, case-sensitively", () => {
    assert.equal(isCreemSubscriptionStatus("weird_new_status"), false);
    assert.equal(isCreemSubscriptionStatus("Active"), false);
    assert.equal(isCreemSubscriptionStatus(""), false);
  });

  test("known event types pass; novel ones do not", () => {
    assert.equal(isCreemEventType("subscription.paid"), true);
    assert.equal(isCreemEventType("checkout.completed"), true);
    assert.equal(isCreemEventType("subscription.brand_new"), false);
  });
});
