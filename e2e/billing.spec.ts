import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import {
  mockSeedSubscription,
  mockSetSubscriptionStatus,
  mockState,
  resetMock,
  seedUser,
} from "./helpers";

const DAY = 24 * 60 * 60 * 1000;

async function signedIn(page: Page, request: APIRequestContext) {
  const user = await seedUser(request);
  await page.context().addCookies(user.cookies);
  return user;
}

/** Trial user completes checkout on the mock Creem page. */
async function subscribeThroughCheckout(page: Page) {
  await page.goto("/profile");
  await page.locator('form[action="/billing/checkout"] button').click();
  await expect(page).toHaveURL(/\/checkout\//);
  await expect(
    page.getByRole("heading", { name: "Mock Creem checkout" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Pay/ }).click();
  await expect(page).toHaveURL(/\/profile\?welcome=1$/);
  await expect(page.locator("main")).toContainText("Thanks for subscribing.");
}

test.beforeEach(async ({ request }) => {
  await resetMock(request);
});

test("checkout emits webhooks and activates the subscription", async ({
  page,
  request,
}) => {
  const user = await signedIn(page, request);

  await page.goto("/home");
  await expect(page.locator("aside.primary.inverted")).toContainText(
    "Free trial",
  );
  await expect(page.locator("aside.primary.inverted")).toContainText(
    "14 days left",
  );

  await page.goto("/profile");
  await expect(page.locator("main")).toContainText(
    "You're on your free trial",
  );
  await subscribeThroughCheckout(page);

  await expect(page.locator("main")).toContainText("Thanks for subscribing.");
  await expect(page.locator('form[action="/billing/checkout"]')).toHaveCount(
    0,
  );
  await expect(page.locator('form[action="/billing/portal"]')).toHaveCount(1);

  await page.goto("/home");
  await expect(page.locator("aside.primary.inverted")).toHaveCount(0);

  const state = await mockState(request);
  expect(state.subscriptions).toHaveLength(1);
  expect(state.subscriptions[0].status).toBe("active");
  expect(state.checkouts).toHaveLength(1);
  expect(state.checkouts[0].email).toBe(user.email);
  expect(state.webhookDeliveries.map((d) => d.eventType)).toEqual([
    "checkout.completed",
    "subscription.paid",
  ]);
  expect(state.webhookDeliveries.every((d) => d.status === 200)).toBeTruthy();
});

test("portal cancel at period end shows the ending banner and resume restores access", async ({
  page,
  request,
}) => {
  await signedIn(page, request);
  await subscribeThroughCheckout(page);

  await page.getByRole("button", { name: "Manage billing" }).click();
  await expect(page).toHaveURL(/\/portal\//);
  await expect(
    page.getByRole("heading", { name: "Mock Creem portal" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Cancel subscription" }).click();
  await expect(page.locator("article")).toContainText("scheduled_cancel");
  await expect(
    page.getByRole("button", { name: "Resume subscription" }),
  ).toBeVisible();

  await page.getByRole("link", { name: "Back to RSS Folio" }).click();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.locator("main")).toContainText("will end on");
  await expect(page.locator("main")).toContainText(
    "Resume it from Manage billing",
  );
  await expect(page.locator('form[action="/billing/checkout"]')).toHaveCount(
    0,
  );

  await page.goto("/home");
  const banner = page.locator("aside.primary.inverted");
  await expect(banner).toContainText("Subscription ending");
  await expect(banner).toContainText("Manage billing");

  await page.goto("/profile");
  await page.getByRole("button", { name: "Manage billing" }).click();
  await expect(page).toHaveURL(/\/portal\//);
  await page.getByRole("button", { name: "Resume subscription" }).click();
  await expect(page.locator("article")).toContainText("Status: active");

  await page.getByRole("link", { name: "Back to RSS Folio" }).click();
  await expect(page.locator("main")).toContainText("Thanks for subscribing.");
  await page.goto("/home");
  await expect(page.locator("aside.primary.inverted")).toHaveCount(0);

  const state = await mockState(request);
  expect(state.webhookDeliveries.map((d) => d.eventType)).toEqual([
    "checkout.completed",
    "subscription.paid",
    "subscription.scheduled_cancel",
    "subscription.active",
  ]);
});

test("canceled paid-through access hides checkout and cannot start a second subscription", async ({
  page,
  request,
}) => {
  await signedIn(page, request);
  await subscribeThroughCheckout(page);
  let state = await mockState(request);
  const subId = state.subscriptions[0].id;
  await mockSetSubscriptionStatus(request, subId, "canceled");

  await page.goto("/home");
  const banner = page.locator("aside.primary.inverted");
  await expect(banner).toContainText("Subscription canceled");
  await expect(banner).toContainText("access until");
  await expect(banner).toContainText("Manage billing");
  await expect(banner).not.toContainText("Free trial");

  await page.goto("/profile");
  await expect(page.locator("main")).toContainText(
    "Your subscription is canceled",
  );
  await expect(page.locator("main")).toContainText(
    "Resume it from Manage billing",
  );
  await expect(page.locator("main")).toContainText(
    "Your subscription is canceled",
  );
  await expect(page.locator("main")).toContainText("have access until");
  await expect(page.locator('form[action="/billing/checkout"]')).toHaveCount(
    0,
  );
  await expect(page.locator('form[action="/billing/portal"]')).toHaveCount(1);

  // A stale/direct checkout POST is redirected and never reaches the mock.
  const appOrigin = new URL(page.url()).origin;
  const direct = await page.request.post(`${appOrigin}/billing/checkout`, {
    maxRedirects: 0,
  });
  expect(direct.status()).toBe(303);
  expect(direct.headers()["location"]).toBe("/profile");

  state = await mockState(request);
  expect(state.subscriptions).toHaveLength(1);
  expect(state.checkouts).toHaveLength(1);

  // The portal can resume the existing canceled subscription in place.
  await page.reload();
  await page.getByRole("button", { name: "Manage billing" }).click();
  await expect(page).toHaveURL(/\/portal\//);
  await page.getByRole("button", { name: "Resume subscription" }).click();
  await expect(page.locator("article")).toContainText("Status: active");
  await page.getByRole("link", { name: "Back to RSS Folio" }).click();
  await expect(page.locator("main")).toContainText("Thanks for subscribing.");

  state = await mockState(request);
  expect(state.subscriptions).toHaveLength(1);
  expect(state.subscriptions[0].status).toBe("active");
});

test("a past-due subscription shows the payment banner and Manage billing only", async ({
  page,
  request,
}) => {
  await signedIn(page, request);
  await subscribeThroughCheckout(page);
  const state = await mockState(request);
  await mockSetSubscriptionStatus(
    request,
    state.subscriptions[0].id,
    "past_due",
  );

  await page.goto("/home");
  const banner = page.locator("aside.primary.inverted");
  await expect(banner).toContainText("Payment failed");
  await expect(banner).toContainText("update your card");

  await page.goto("/profile");
  await expect(page.locator("main")).toContainText(
    "Your last payment didn't go through",
  );
  await expect(page.locator('form[action="/billing/checkout"]')).toHaveCount(
    0,
  );
  await expect(page.locator('form[action="/billing/portal"]')).toHaveCount(1);
});

test("a lapsed canceled subscription can check out again", async ({
  page,
  request,
}) => {
  await signedIn(page, request);
  await subscribeThroughCheckout(page);
  let state = await mockState(request);
  const firstId = state.subscriptions[0].id;
  await mockSetSubscriptionStatus(
    request,
    firstId,
    "canceled",
    new Date(Date.now() - DAY).toISOString(),
  );

  await page.goto("/home");
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.locator("main")).toContainText("no longer active");
  await expect(page.locator('form[action="/billing/checkout"]')).toHaveCount(
    1,
  );
  await expect(page.locator('form[action="/billing/portal"]')).toHaveCount(0);

  await subscribeThroughCheckout(page);
  await expect(page.locator("main")).toContainText("Thanks for subscribing.");

  state = await mockState(request);
  expect(state.subscriptions).toHaveLength(2);
  expect(state.subscriptions.map((s) => s.status)).toEqual([
    "canceled",
    "active",
  ]);
});

test("reconciliation pulls an active subscription when no webhook arrived", async ({
  page,
  request,
}) => {
  const user = await signedIn(page, request);
  await mockSeedSubscription(request, {
    email: user.email,
    status: "active",
  });

  await page.goto("/profile");
  await expect(page.locator("main")).toContainText("Thanks for subscribing.");
  await expect(page.locator("main")).toContainText("Thanks for subscribing.");
  await expect(page.locator('form[action="/billing/checkout"]')).toHaveCount(
    0,
  );
  await expect(page.locator('form[action="/billing/portal"]')).toHaveCount(1);

  await page.goto("/home");
  await expect(page.locator("aside.primary.inverted")).toHaveCount(0);

  const state = await mockState(request);
  expect(state.webhookDeliveries).toHaveLength(0);
});

test("a canceled webhook with a stale referenceId updates the stored subscription", async ({
  page,
  request,
}) => {
  const user = await signedIn(page, request);
  const sub = await mockSeedSubscription(request, {
    email: user.email,
    status: "active",
    referenceId: `old-account-${Date.now()}`,
  });

  await page.goto("/profile");
  await expect(page.locator("main")).toContainText("Thanks for subscribing.");

  await mockSetSubscriptionStatus(request, sub.id, "canceled");

  await page.goto("/home");
  const banner = page.locator("aside.primary.inverted");
  await expect(banner).toContainText("Subscription canceled");
  await expect(banner).toContainText("Manage billing");
  const state = await mockState(request);
  expect(state.subscriptions).toHaveLength(1);
  expect(state.subscriptions[0].status).toBe("canceled");
});
