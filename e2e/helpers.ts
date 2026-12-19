import { randomUUID } from "node:crypto";
import { expect, type APIRequestContext, type Cookie } from "@playwright/test";

export const FEED_URL = "http://127.0.0.1:3200/feed.xml";
export const FEED2_URL = "http://127.0.0.1:3200/feed2.xml";

export const MOCK_URL = `http://localhost:${process.env.E2E_MOCK_PORT ?? 3101}`;

export type MockSubscription = {
  id: string;
  customerId: string;
  productId: string;
  status: string;
  referenceId: string;
  current_period_end_date: string;
  created_at: string;
};

export type MockState = {
  customers: { id: string; email: string }[];
  subscriptions: MockSubscription[];
  checkouts: {
    id: string;
    email: string;
    referenceId: string;
    productId: string;
    successUrl: string;
  }[];
  webhookDeliveries: { eventType: string; status: number }[];
};

export async function resetMock(request: APIRequestContext): Promise<void> {
  const res = await request.post(`${MOCK_URL}/__mock/reset`);
  expect(res.ok(), `mock reset failed (${res.status()})`).toBeTruthy();
}

export async function mockState(
  request: APIRequestContext,
): Promise<MockState> {
  const res = await request.get(`${MOCK_URL}/__mock/state`);
  expect(res.ok(), `mock state failed (${res.status()})`).toBeTruthy();
  return (await res.json()) as MockState;
}

export async function mockSeedSubscription(
  request: APIRequestContext,
  args: {
    email: string;
    status?: string;
    referenceId?: string;
    currentPeriodEnd?: string;
  },
): Promise<MockSubscription> {
  const res = await request.post(`${MOCK_URL}/__mock/subscriptions`, {
    data: {
      email: args.email,
      status: args.status ?? "active",
      referenceId: args.referenceId,
      current_period_end_date: args.currentPeriodEnd,
    },
  });
  expect(
    res.ok(),
    `mock seed subscription failed (${res.status()}): ${await res.text()}`,
  ).toBeTruthy();
  const body = (await res.json()) as { subscription: MockSubscription };
  return body.subscription;
}

export async function mockSetSubscriptionStatus(
  request: APIRequestContext,
  id: string,
  status: string,
  currentPeriodEnd?: string,
): Promise<void> {
  const res = await request.post(
    `${MOCK_URL}/__mock/subscriptions/${id}/status`,
    {
      data: {
        status,
        ...(currentPeriodEnd
          ? { current_period_end_date: currentPeriodEnd }
          : {}),
      },
    },
  );
  expect(
    res.ok(),
    `mock status update failed (${res.status()}): ${await res.text()}`,
  ).toBeTruthy();
}

const PASSWORD = "correct-horse-9";

/**
 * Create a fresh user through the auth API (fast) and hand back its
 * session cookies for injection into a browser context. The form-driven
 * journey is covered separately in auth.spec.ts.
 *
 * Emails are random UUIDs, not counters: UI mode keeps one server (and
 * DB) alive across reruns while module state resets, so a counter
 * re-issues addresses that already exist (422 on sign-up).
 */
export async function seedUser(
  request: APIRequestContext,
): Promise<{ email: string; password: string; cookies: Cookie[] }> {
  const email = `e2e-${randomUUID()}@example.com`;
  const res = await request.post("/api/auth/sign-up/email", {
    data: { name: "E2E Reader", email, password: PASSWORD },
  });
  expect(
    res.ok(),
    `sign-up failed (${res.status()}): ${await res.text()}`,
  ).toBeTruthy();
  const { cookies } = await request.storageState();
  return { email, password: PASSWORD, cookies };
}

/** Subscribe the API's signed-in user to a feed, through the real route. */
export async function addFeedViaApi(
  request: APIRequestContext,
  url: string,
): Promise<void> {
  const res = await request.post("/feeds", { form: { url } });
  expect(
    res.ok(),
    `adding ${url} failed (${res.status()}): ${await res.text()}`,
  ).toBeTruthy();
}
