import { expect, test } from "@playwright/test";
import { addFeedViaApi, FEED2_URL, FEED_URL, seedUser } from "./helpers";

async function signedIn(page, request) {
  const user = await seedUser(request);
  await page.context().addCookies(user.cookies);
  return user;
}

test("adding a feed through the UI lists it and its items", async ({
  page,
  request,
}) => {
  await signedIn(page, request);

  await page.goto("/feeds/new");
  await page.getByLabel("Feed URL").fill(FEED_URL);
  await page.getByRole("button", { name: "Add" }).click();

  await expect(page).toHaveURL(/\/feeds$/);
  await expect(page.getByText("Fixture Gazette")).toBeVisible();

  await page.getByRole("link", { name: /Fixture Gazette/ }).click();
  await expect(page.getByText("Alpha story")).toBeVisible();
  await expect(page.getByText("Beta story")).toBeVisible();
  await expect(page.getByText("Gamma story")).toBeVisible();
});

test("a feed URL that answers 404 shows the server's error", async ({
  page,
  request,
}) => {
  await signedIn(page, request);

  await page.goto("/feeds/new");
  await page
    .getByLabel("Feed URL")
    .fill("http://127.0.0.1:3200/nope.xml");
  await page.getByRole("button", { name: "Add" }).click();

  await expect(page.locator("p.error")).toContainText("404");
});

test("searching filters the feed list without a reload", async ({
  page,
  request,
}) => {
  await signedIn(page, request);
  await addFeedViaApi(request, FEED_URL);
  await addFeedViaApi(request, FEED2_URL);

  // The search bar only renders at mobile widths.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/feeds");
  await expect(page.getByText("Fixture Gazette")).toBeVisible();
  await expect(page.getByText("Other News Daily")).toBeVisible();

  await page.locator("#search-bar").fill("Fixture");
  await expect(page.getByText("Fixture Gazette")).toBeVisible();
  await expect(page.getByText("Other News Daily")).toBeHidden();

  await page.locator("#search-bar").fill("zzz-no-match");
  await expect(page.getByText("Fixture Gazette")).toBeHidden();
});
