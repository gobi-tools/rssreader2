import type { AppDeps, AppEnv } from "../app-factory.js";
import { Hono } from "hono";
import Profile from "../frontend/pages/Profile.js";

export function createProfileRoutes(deps: AppDeps) {
  const routes = new Hono<AppEnv>();

  routes.get("/", deps.requireAuth, (c) =>
    deps.render(c, "Profile", {
      title: "Profile",
      email: c.var.user!.email,
    }),
  );

  return routes;
}

