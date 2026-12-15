import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { seedUser } from "./helpers";

// Random, like seedUser: UI-mode reruns must never collide with the
// users a previous run left in the still-running server's database.
const uniqueEmail = () => `e2e-ui-${randomUUID()}@example.com`;

test("registering through the UI lands on Home", async ({ page }) => {
  await page.goto("/register");
  await page.locator("#email").fill(uniqueEmail());
  await page.locator("#password").fill("correct-horse-9");
  await page.locator("#confirm").fill("correct-horse-9");
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page).toHaveURL(/\/home$/);
  await expect(
    page.getByRole("heading", { name: "Home", exact: true }),
  ).toBeVisible();
});

test("signing in with a wrong password shows the error", async ({
  page,
  request,
}) => {
  const user = await seedUser(request);
  await page.goto("/login");
  await page.locator("#email").fill(user.email);
  await page.locator("#password").fill("wrong-password-1");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page.locator(".error")).toContainText(
    "Invalid email or password",
  );
  await expect(page).toHaveURL(/\/login/);
});

test("signing in with the right password lands on Home", async ({
  page,
  request,
}) => {
  const user = await seedUser(request);
  await page.goto("/login");
  await page.locator("#email").fill(user.email);
  await page.locator("#password").fill(user.password);
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page).toHaveURL(/\/home$/);
  await expect(
    page.getByRole("heading", { name: "Home", exact: true }),
  ).toBeVisible();
});

test("signing out returns to Login, and /home bounces logged-out visitors", async ({
  page,
  request,
}) => {
  const user = await seedUser(request);
  await page.context().addCookies(user.cookies);

  await page.goto("/home");
  await expect(
    page.getByRole("heading", { name: "Home", exact: true }),
  ).toBeVisible();

  await page.goto("/profile");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);

  await page.goto("/home");
  await expect(page).toHaveURL(/\/login/);
});
