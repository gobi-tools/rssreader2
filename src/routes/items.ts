import { Hono } from "hono";
import type { AppDeps, AppEnv } from "../app-factory.js";
import { openItem } from "../items.js";

export function createItemsRoutes(deps: AppDeps) {
  const routes = new Hono<AppEnv>();

  routes.get("/:id/open", deps.requireAuth, async (c) => {
    const url = await openItem(deps.db, c.var.user!.id, c.req.param("id"));
    if (!url) return c.notFound();
    return c.redirect(url);
  });

  return routes;
}

