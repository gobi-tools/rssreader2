import { expect, test } from "@playwright/test";
import { addFeedViaApi, FEED_URL, seedUser } from "./helpers";

test("creating a section with a feed, then deleting it via the confirm page", async ({
  page,
  request,
}) => {
  const user = await seedUser(request);
  await page.context().addCookies(user.cookies);
  await addFeedViaApi(request, FEED_URL);

  await page.goto("/sections/new");
  await page.locator('input[name="name"]').fill("Tech");
  await page.getByLabel(/Fixture Gazette/).check();
  await page.getByRole("button", { name: "Add" }).click();

  await expect(page).toHaveURL(/\/sections\/[0-9a-f-]+$/);
  await expect(
    page.getByRole("heading", { name: "Tech", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Alpha story")).toBeVisible();

  // Edit page carries the delete (trash) link to the confirm step.
  await page.goto(`${page.url()}/edit`);
  await page.locator('a[href$="/delete"]').click();
  await expect(
    page.getByText("Are you sure you want to delete this?"),
  ).toBeVisible();

  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByText("Tech", { exact: true })).toBeHidden();
});
