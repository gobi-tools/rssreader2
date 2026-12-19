import { Hono } from "hono";
import { type AuthedEnv, requireActive } from "../middleware/session.js";
import { deleteSubscribedFeed, FeedError, getSubscribedFeed, listFeedItems, listFeeds, subscribe } from "../feeds.js";
import { bannerFor } from "../billing/store.js";
import r from '../frontend/react-srv.js';
import Feeds from "../frontend/pages/Feeds.js";
import AddFeed from "../frontend/pages/AddFeed.js";
import Feed from "../frontend/pages/Feed.js";
import Confirm from "../frontend/pages/Confirm.js";
import { markItemsInSubscriptionAsRead, toViewItems } from "../items.js";

export const feedsRoutes = new Hono<AuthedEnv>()
  .get("/", requireActive, async (c) => {
    const feeds = await listFeeds(c.var.user.id);
    return c.html(r.render(Feeds, {
      title: "Feeds",
      feeds,
      banner: await bannerFor(c.var.user.id),
    }));
  })
  .get("/new", requireActive, async (c) =>
    c.html(r.render(AddFeed, {
      title: "New feed",
      banner: await bannerFor(c.var.user.id),
    })),
  )
  .post('/', requireActive, async (c) => {
    const { url } = await c.req.parseBody<Record<string, string>>();
    try {
      await subscribe(c.var.user.id, url?.trim() ?? '');
    } catch (error) {
      if (!(error instanceof FeedError)) throw error;
      return c.html(r.render(AddFeed, {
        title: "New feed",
        url,
        formError: error.message,
        banner: await bannerFor(c.var.user.id),
      }), 422);
    }
    return c.redirect("/feeds");
  })
  .get("/subscription/:subscriptionId", requireActive, async (c) => {
    const subscriptionId = c.req.param("subscriptionId");
    const feed = getSubscribedFeed(subscriptionId, c.var.user.id);
    if (!feed) return c.notFound();

    const items = toViewItems(listFeedItems(feed.id, c.var.user.id));
    return c.html(r.render(Feed, {
      title: feed.title ?? feed.url,
      feed,
      items,
      banner: await bannerFor(c.var.user.id),
    }));
  })
  .get("/subscription/:subscriptionId/read", requireActive, (c) => {
    const subscriptionId = c.req.param("subscriptionId");
    return c.html(r.render(Confirm, {
      title: "Mark feed as read",
      active: "feeds",
      kind: "read",
      basePath: `/feeds/subscription/${subscriptionId}`,
      subject: "feed",
    }));
  })
  .post("/subscription/:subscriptionId/read", requireActive, (c) => {
    const subscriptionId = c.req.param("subscriptionId");
    const found = getSubscribedFeed(subscriptionId, c.var.user.id);
    if (!found) return c.notFound();
    markItemsInSubscriptionAsRead(c.var.user.id, subscriptionId);
    return c.redirect(`/feeds/subscription/${subscriptionId}`)
  })
  .get("/subscription/:subscriptionId/delete", requireActive, (c) => {
    const subscriptionId = c.req.param("subscriptionId");
    return c.html(r.render(Confirm, {
      title: "Delete feed",
      active: "feeds",
      kind: "delete",
      basePath: `/feeds/subscription/${subscriptionId}`,
      subject: "feed",
    }));
  })
  .post("/subscription/:subscriptionId/delete", requireActive, (c) => {
    if (!deleteSubscribedFeed(c.req.param("subscriptionId"), c.var.user.id)) return c.notFound();
    return c.redirect("/feeds");
  });
