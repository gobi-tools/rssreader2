import { defineConfig } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const APP_PORT = 3100;
const MOCK_PORT = 3101;
const FEED_PORT = 3200;
const APP_URL = `http://localhost:${APP_PORT}`;
const MOCK_URL = `http://localhost:${MOCK_PORT}`;
const WEBHOOK_SECRET = "whsec_e2e";

// A throwaway database per run: migrations create the schema, tests
// create their own users, and nothing touches the dev database.
const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), "rssfolio-e2e-"));

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  fullyParallel: false,
  timeout: 30_000,
  reporter: "list",
  use: {
    baseURL: `http://localhost:${APP_PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
  webServer: [
    {
      // Local fake Creem API + hosted checkout/portal + signed webhooks.
      command: "node --import tsx e2e/mock-creem.ts",
      url: `${MOCK_URL}/__mock/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        MOCK_PORT: String(MOCK_PORT),
        MOCK_BASE_URL: MOCK_URL,
        APP_BASE_URL: APP_URL,
        CREEM_WEBHOOK_SECRET: WEBHOOK_SECRET,
        CREEM_PRODUCT_ID: "prod_e2e",
      },
    },
    {
      command: "node scripts/migrate.mjs && node --import tsx src/server.ts",
      url: `${APP_URL}/login`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        DATABASE_URL: path.join(dbDir, "app.sqlite"),
        PORT: String(APP_PORT),
        BETTER_AUTH_URL: APP_URL,
        CREEM_API_BASE: MOCK_URL,
        CREEM_API_KEY: "creem_test_e2e",
        CREEM_PRODUCT_ID: "prod_e2e",
        CREEM_WEBHOOK_SECRET: WEBHOOK_SECRET,
      },
    },
    {
      // A local RSS source: tests must never depend on the real internet.
      command: "node e2e/fixture-feed-server.mjs",
      url: `http://127.0.0.1:${FEED_PORT}/feed.xml`,
      reuseExistingServer: false,
      env: { E2E_FEED_PORT: String(FEED_PORT) },
    },
  ],
});
