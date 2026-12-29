import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { auth } from "./auth.js";
import { authRoutes } from "./routes/auth.js";
import { session } from "./middleware/session.js";
import { createRoutes } from "./app-factory.js";
import { webDeps } from "./web-deps.js";
import type { AppEnv } from "./app-types.js";

export const app = new Hono<AppEnv>()
  .use("/*", serveStatic({ root: "./public" }))
  .on(["POST", "GET"], "/api/auth/*", (c) => auth.handler(c.req.raw))
  .use("*", session as any)
  .route("/", authRoutes)
  .route("/", createRoutes(webDeps));

export type AppType = typeof app;
