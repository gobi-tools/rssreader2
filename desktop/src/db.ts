import { invoke } from "@tauri-apps/api/core";
import { dbClient } from "./d1.js";

export const db = dbClient;

const files = import.meta.glob<string>("../../reylo/migrations/*.sql", {
  query: "?raw",
  import: "default",
  eager: true,
});

export const migrate = () =>
  invoke<string[]>("db_migrate", {
    migrations: Object.entries(files)
      .map(([path, sql]) => ({ name: path.split("/").at(-1)!, sql }))
      .sort((a, b) => (a.name === "init.sql" ? -1 : b.name === "init.sql" ? 1 : a.name.localeCompare(b.name))),
  });
