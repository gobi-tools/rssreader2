import { Hono } from "hono";
import type { AppDeps, AppEnv } from "../app-factory.js";
import { listSections } from "../sections.js";
import r from "../frontend/react-srv.js";
import Home from "../frontend/pages/Home.js";

export function createHomeRoutes(deps: AppDeps) {
  const routes = new Hono<AppEnv>();

  routes.get("/", deps.requireAuth, async (c) => {
    const sections = await listSections(deps.db, c.var.user!.id);
    return deps.render(c, "Home", { title: "Home", sections });
  });

  return routes;
}

