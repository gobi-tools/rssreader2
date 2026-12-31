// Starts the app with a throwaway database, seeds a dedicated demo account
// with live feeds, logs in through the UI, and saves website screenshots.
//
// Usage: npm run website:screenshots
import { chromium, request } from "@playwright/test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputDir = path.join(root, "icons", "website");
const email = "screenshot@test.com";
const password = "screenshot-password-1";

const sections = {
  History: ["https://acoup.blog/feed/"],
  Longreads: [
    "https://www.astralcodexten.com/feed",
    "https://samkriss.substack.com/feed",
  ],
  Travel: ["https://mattlakeman.org/feed/"],
};

const allFeedUrls = Object.values(sections).flat();

async function findFreePort() {
  return await new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

function startDevServer(dbPath, port) {
  const baseUrl = `http://localhost:${port}`;
  const child = spawn("npm", ["run", "dev"], {
    cwd: root,
    env: {
      ...process.env,
      DATABASE_URL: dbPath,
      PORT: String(port),
      BETTER_AUTH_URL: baseUrl,
    },
    stdio: ["ignore", "pipe", "pipe"],
    detached: process.platform !== "win32",
  });

  let serverLogs = "";
  const collectLogs = (chunk) => {
    serverLogs += chunk.toString();
    if (serverLogs.length > 20_000) serverLogs = serverLogs.slice(-20_000);
  };
  child.stdout.on("data", collectLogs);
  child.stderr.on("data", collectLogs);

  return { child, baseUrl, getLogs: () => serverLogs };
}

async function stopDevServer(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;

  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    try {
      child.kill("SIGTERM");
    } catch {}
  }

  const exited = await Promise.race([
    once(child, "exit").then(() => true),
    new Promise((resolve) => setTimeout(() => resolve(false), 3_000)),
  ]);
  if (exited) return;

  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    try {
      child.kill("SIGKILL");
    } catch {}
  }
  await Promise.race([
    once(child, "exit"),
    new Promise((resolve) => setTimeout(resolve, 1_000)),
  ]);
}

async function waitForServer({ child, baseUrl, getLogs }) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Dev server exited with code ${child.exitCode}:\n${getLogs()}`);
    }
    try {
      const res = await fetch(`${baseUrl}/login`);
      if (res.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${baseUrl}:\n${getLogs()}`);
}

function findSubscriptions(db, userId) {
  return db
    .prepare(
      `select sub.id as subscriptionId, f.url as url, f.title as title
       from subscription sub
       inner join feed f on f.id = sub.feed_id
       where sub.user_id = ?`,
    )
    .all(userId);
}

async function main() {
  mkdirSync(outputDir, { recursive: true });
  const tempDir = mkdtempSync(path.join(tmpdir(), "rssfolio-screenshots-"));
  const dbPath = path.join(tempDir, "app.sqlite");
  const port = await findFreePort();
  const server = startDevServer(dbPath, port);
  let browser;

  try {
    console.log("Starting dev server...");
    await waitForServer(server);

    console.log("Creating screenshot account...");
    const signup = await request.newContext();
    try {
      const res = await signup.post(`${server.baseUrl}/api/auth/sign-up/email`, {
        data: { name: "Screenshot Reader", email, password },
        timeout: 60_000,
      });
      if (!res.ok()) {
        throw new Error(`Account creation failed (${res.status()}): ${await res.text()}`);
      }
    } finally {
      await signup.dispose();
    }

    browser = await chromium.launch();
    const context = await browser.newContext({
      baseURL: server.baseUrl,
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
      colorScheme: "light",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(60_000);

    console.log("Signing in through the login page...");
    await page.goto(`${server.baseUrl}/login`, { waitUntil: "networkidle" });
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await Promise.all([
      page.waitForURL(`${server.baseUrl}/home`, { waitUntil: "networkidle" }),
      page.getByRole("button", { name: "Sign in" }).click(),
    ]);

    for (const url of allFeedUrls) {
      console.log(`Subscribing to ${url}...`);
      const res = await context.request.post(`${server.baseUrl}/feeds`, {
        form: { url },
        timeout: 90_000,
      });
      if (!res.ok()) {
        throw new Error(`Adding ${url} failed (${res.status()}): ${await res.text()}`);
      }
    }

    const db = new DatabaseSync(dbPath);
    let user;
    let sectionIds;
    let travelItemCount;
    try {
      user = db
        .prepare("select id, email from user where email = ?")
        .get(email);
      if (!user) throw new Error(`User ${email} was not created`);

      const subscriptions = findSubscriptions(db, user.id);
      const subscriptionByUrl = new Map(
        subscriptions.map((row) => [row.url, row.subscriptionId]),
      );
      for (const url of allFeedUrls) {
        if (!subscriptionByUrl.has(url)) {
          const stored = subscriptions.map((row) => row.url).join(", ");
          throw new Error(`No subscription found for ${url}. Stored feeds: ${stored}`);
        }
      }
      if (subscriptions.length !== allFeedUrls.length) {
        throw new Error(
          `Expected ${allFeedUrls.length} feeds, found ${subscriptions.length}`,
        );
      }

      sectionIds = {};
      for (const [name, urls] of Object.entries(sections)) {
        const body = new URLSearchParams();
        body.append("name", name);
        for (const url of urls) {
          body.append("subscriptionIds", subscriptionByUrl.get(url));
        }
        const res = await context.request.post(`${server.baseUrl}/sections`, {
          headers: { "content-type": "application/x-www-form-urlencoded" },
          data: body.toString(),
          timeout: 60_000,
        });
        if (!res.ok()) {
          throw new Error(
            `Creating section ${name} failed (${res.status()}): ${await res.text()}`,
          );
        }
        const section = db
          .prepare("select id from section where user_id = ? and name = ?")
          .get(user.id, name);
        if (!section) throw new Error(`Section ${name} was not created`);
        sectionIds[name] = section.id;
        console.log(`Created section ${name}.`);
      }

      travelItemCount = db
        .prepare(
          `select count(*) as count
           from section_feed sf
           inner join subscription sub on sub.id = sf.subscription_id
           inner join item i on i.feed_id = sub.feed_id
           left join item_read ir on ir.item_id = i.id and ir.user_id = ?
           where sf.section_id = ? and ir.item_id is null`,
        )
        .get(user.id, sectionIds.Travel).count;
      if (travelItemCount === 0) {
        throw new Error("Travel section has no items to screenshot");
      }
    } finally {
      db.close();
    }

    for (const colorScheme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme });

      console.log(`Capturing Home (${colorScheme})...`);
      await page.goto(`${server.baseUrl}/home`, { waitUntil: "networkidle" });
      await page.evaluate(() => document.fonts.ready);
      for (const name of Object.keys(sections)) {
        await page
          .getByRole("link", { name: new RegExp(`^${name}\\b`) })
          .waitFor();
      }
      await page.screenshot({
        path: path.join(outputDir, `home-${colorScheme}.png`),
        fullPage: false,
        animations: "disabled",
      });

      console.log(`Capturing Travel (${colorScheme})...`);
      await page.goto(`${server.baseUrl}/sections/${sectionIds.Travel}`, {
        waitUntil: "networkidle",
      });
      await page.evaluate(() => document.fonts.ready);
      await page.getByRole("heading", { name: "Travel", exact: true }).waitFor();
      const travelItems = page.locator('main ul.main-list li a[href^="/items/"]');
      await page.waitForFunction(
        (expected) =>
          document.querySelectorAll('main ul.main-list li a[href^="/items/"]').length >= expected,
        travelItemCount,
      );
      const visibleTravelItems = await travelItems.count();
      if (visibleTravelItems !== travelItemCount) {
        throw new Error(
          `Travel section shows ${visibleTravelItems} items, expected ${travelItemCount}`,
        );
      }
      await page.screenshot({
        path: path.join(outputDir, `travel-${colorScheme}.png`),
        fullPage: false,
        animations: "disabled",
      });

      console.log(`Capturing Feeds (${colorScheme})...`);
      await page.goto(`${server.baseUrl}/feeds`, { waitUntil: "networkidle" });
      await page.evaluate(() => document.fonts.ready);
      await page.getByRole("heading", { name: "Feeds", exact: true }).waitFor();
      const feedCount = await page.locator("main ul.main-list > li").count();
      if (feedCount !== allFeedUrls.length) {
        throw new Error(`Feeds page shows ${feedCount} feeds, expected ${allFeedUrls.length}`);
      }
      const feedListText = await page.locator("main ul.main-list").innerText();
      for (const host of [
        "acoup.blog",
        "astralcodexten.com",
        "samkriss.substack.com",
        "mattlakeman.org",
      ]) {
        if (!feedListText.includes(host)) {
          throw new Error(`Feeds page is missing ${host}`);
        }
      }
      await page.screenshot({
        path: path.join(outputDir, `feeds-${colorScheme}.png`),
        fullPage: false,
        animations: "disabled",
      });
    }

    console.log(`Saved light and dark screenshots to ${path.relative(root, outputDir)}/`);
  } catch (error) {
    if (server.child.exitCode !== null || /Dev server|Timed out waiting/.test(String(error))) {
      console.error(server.getLogs());
    }
    throw error;
  } finally {
    if (browser) await browser.close();
    await stopDevServer(server.child);
    rmSync(tempDir, { recursive: true, force: true });
  }
}

await main();
