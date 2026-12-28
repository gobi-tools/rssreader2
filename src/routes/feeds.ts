import { Hono } from "hono";
import type { AppDeps, AppEnv } from "../app-factory.js";
import {
  deleteSubscribedFeed,
  FeedError,
  getSubscribedFeed,
  listFeedItems,
  listFeeds,
  subscribe,
} from "../feeds.js";
import r from "../frontend/react-srv.js";
import Feeds from "../frontend/pages/Feeds.js";
import AddFeed from "../frontend/pages/AddFeed.js";
import Feed from "../frontend/pages/Feed.js";
import Confirm from "../frontend/pages/Confirm.js";
import { markItemsInSubscriptionAsRead, toViewItems } from "../items.js";

export function createFeedsRoutes(deps: AppDeps) {
  const routes = new Hono<AppEnv>();

  routes.get("/", deps.requireAuth, async (c) => {
    const feeds = await listFeeds(deps.db, c.var.user!.id);
    return deps.render(c, "Feeds", { title: "Feeds", feeds });
  });

  routes.get("/new", deps.requireAuth, (c) =>
    deps.render(c, "AddFeed", { title: "New feed" }),
  );

  routes.post("/", deps.requireAuth, async (c) => {
    const { url } = await c.req.parseBody<Record<string, string>>();
    try {
      await subscribe(deps.db, c.var.user!.id, url?.trim() ?? "", deps.fetch);
    } catch (error) {
      if (!(error instanceof FeedError)) throw error;
      return deps.render(c, "AddFeed", { title: "New feed", url, formError: error.message }, 422);
    }
    return c.redirect("/feeds");
  });

  routes.get("/subscription/:subscriptionId", deps.requireAuth, async (c) => {
    const subscriptionId = c.req.param("subscriptionId");
    const feed = await getSubscribedFeed(deps.db, subscriptionId, c.var.user!.id);
    if (!feed) return c.notFound();

    const items = toViewItems(await listFeedItems(deps.db, feed.id, c.var.user!.id));
    return deps.render(c, "Feed", {
      title: feed.title ?? feed.url,
      feed,
      items,
    });
  });

  routes.get("/subscription/:subscriptionId/read", deps.requireAuth, (c) => {
    const subscriptionId = c.req.param("subscriptionId");
    return deps.render(c, "Confirm", {
      title: "Mark feed as read",
      active: "feeds",
      kind: "read",
      basePath: `/feeds/subscription/${subscriptionId}`,
      subject: "feed",
    });
  });

  routes.post("/subscription/:subscriptionId/read", deps.requireAuth, async (c) => {
    const subscriptionId = c.req.param("subscriptionId");
    const found = await getSubscribedFeed(deps.db, subscriptionId, c.var.user!.id);
    if (!found) return c.notFound();
    await markItemsInSubscriptionAsRead(deps.db, c.var.user!.id, subscriptionId);
    return c.redirect(`/feeds/subscription/${subscriptionId}`);
  });

  routes.get("/subscription/:subscriptionId/delete", deps.requireAuth, (c) => {
    const subscriptionId = c.req.param("subscriptionId");
    return deps.render(c, "Confirm", {
      title: "Delete feed",
      active: "feeds",
      kind: "delete",
      basePath: `/feeds/subscription/${subscriptionId}`,
      subject: "feed",
    });
  });

  routes.post("/subscription/:subscriptionId/delete", deps.requireAuth, async (c) => {
    if (!(await deleteSubscribedFeed(deps.db, c.req.param("subscriptionId"), c.var.user!.id))) {
      return c.notFound();
    }
    return c.redirect("/feeds");
  });

  return routes;
}

