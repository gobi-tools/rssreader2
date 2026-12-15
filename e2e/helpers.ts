import { randomUUID } from "node:crypto";
import { expect, type APIRequestContext, type Cookie } from "@playwright/test";

export const FEED_URL = "http://127.0.0.1:3200/feed.xml";
export const FEED2_URL = "http://127.0.0.1:3200/feed2.xml";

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
