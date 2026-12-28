import { defineConfig } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const APP_PORT = 3100;
const FEED_PORT = 3200;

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
      command: "node scripts/migrate.mjs && node --import tsx --import reylo/register src/server.ts",
      url: `http://localhost:${APP_PORT}/login`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        DATABASE_URL: path.join(dbDir, "app.sqlite"),
        PORT: String(APP_PORT),
        BETTER_AUTH_URL: `http://localhost:${APP_PORT}`,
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
