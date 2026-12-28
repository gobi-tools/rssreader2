import { invoke } from "@tauri-apps/api/core";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "../../src/db/schema.js";
import { dbClient } from "./d1.js";

export const db = drizzle(dbClient as any, { schema });

const files = import.meta.glob<string>("../../drizzle/*.sql", {
  query: "?raw",
  import: "default",
  eager: true,
});

export const migrate = () =>
  invoke<string[]>("db_migrate", {
    migrations: Object.entries(files)
      .map(([path, sql]) => ({ name: path.split("/").at(-1)!, sql }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  });
