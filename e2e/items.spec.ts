import { expect, test } from "@playwright/test";
import { addFeedViaApi, FEED_URL, seedUser } from "./helpers";

async function openFixtureFeed(page, request) {
  const user = await seedUser(request);
  await page.context().addCookies(user.cookies);
  await addFeedViaApi(request, FEED_URL);
  await page.goto("/feeds");
  await page.getByRole("link", { name: /Fixture Gazette/ }).click();
  await expect(page.getByText("Alpha story")).toBeVisible();
}

test("opening an item strikes it read, and it stays read after reload", async ({
  page,
  request,
}) => {
  await openFixtureFeed(page, request);

  await expect(
    page.locator("span.read", { hasText: "Alpha story" }),
  ).toHaveCount(0);

  // Items open in a new tab, through the open-tracking route.
  const popupPromise = page.waitForEvent("popup");
  await page.getByRole("link", { name: "Alpha story" }).click();
  const popup = await popupPromise;
  await popup.waitForURL(/127\.0\.0\.1:3200\/items\/alpha/);
  await popup.close();

  // The click itself strikes the title through, before navigation settles.
  await expect(
    page.locator("span.read", { hasText: "Alpha story" }),
  ).toBeVisible();

  // And the open was recorded server-side.
  await page.reload();
  await expect(
    page.locator("span.read", { hasText: "Alpha story" }),
  ).toBeVisible();
});

test("marking a whole feed read goes through the confirmation page", async ({
  page,
  request,
}) => {
  await openFixtureFeed(page, request);

  await page.locator('a[href$="/read"]').click();
  await expect(
    page.getByText("Are you sure you want to mark this feed as read?"),
  ).toBeVisible();

  await page.getByRole("button", { name: "Read all" }).click();

  await expect(page).toHaveURL(/\/feeds\/subscription\//);
  await expect(page.locator("span.read")).toHaveCount(3);
});
