import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Throwaway database for the route tests. This module's side effects run
 * first, so every module imported after it (db, routes) opens the temp
 * file instead of ./data/app.sqlite. Import it before anything else.
 */
export const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rssreader2-routes-"));
process.env.DATABASE_URL = path.join(tmpDir, "app.sqlite");

export function cleanup(): void {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
