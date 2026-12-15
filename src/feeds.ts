import { parseFeed, type AnyFeed } from "feedsmith";
import { db } from "./db/index.js";
import { feed, item, itemRead, sectionFeed, subscription } from "./db/feeds-schema.js";
import { eq, asc, and, sql, desc, or, isNull, lte } from "drizzle-orm";

// -------------------------------
// FETCH AND PARSE
// -------------------------------

export type FeedItem = {
  guid: string;
  url: string;
  title: string | null;
  author: string | null;
  publishedAt: Date | null;
};

export type FetchedFeed = {
  format: "rss" | "atom" | "rdf" | "json",
  url: string;
  title: string | null;
  siteUrl: string | null;
  author: string | null;
  etag: string | null;
  lastModified: string | null;
  items: FeedItem[];
};

export class FeedError extends Error { };

const MAX_BYTES = 5_000_000;
const MAX_ITEMS = 50;

export async function fetchFeed(
  url: string,
  cache: {
    etag?: string | null,
    lastModified?: string | null,
  } = {},
): Promise<FetchedFeed | null> {
  if (!URL.canParse(url)) throw new FeedError("That doesn't look like a URL");

  const { protocol } = new URL(url);
  if (protocol !== "http:" && protocol !== "https:") throw new FeedError("Only http(s) URLs are supported");

  const headers = new Headers({
    "user-agent": "hono-rss-reader/0.1",
    accept: "application/rss+xml, application/atom+xml, application/feed+json, application/xml, text/xml, */*"
  });

  if (cache.lastModified) headers.set("if-modified-since", cache.lastModified);
  else if (cache.etag) headers.set("if-none-match", cache.etag);

  let res: Response;
  let text: string;
  try {
    res = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
    if (res.status === 304) return null;
    if (!res.ok) throw new FeedError(`The server answered ${res.status} ${res.statusText}`);
    if (Number(res.headers.get("content-length")) > MAX_BYTES) throw new FeedError("The feed is too large");
    text = await res.text();
  } catch (error) {
    if (error instanceof FeedError) throw error;
    if (error instanceof Error && error.name === "TimeoutError") throw new FeedError("The server took too long to answer");
    throw new FeedError("Couldn't reach that URL");
  }

  if (text.length > MAX_BYTES) throw new FeedError("The feed is too large");

  let parsed: AnyFeed<string>;
  try {
    parsed = parseFeed(text, { maxItems: MAX_ITEMS });
  } catch {
    throw new FeedError("That URL isn't an RSS, Atom or JSON feed");
  }

  return {
    url: res.url,
    etag: res.headers.get("etag"),
    lastModified: res.headers.get("last-modified"),
    ...normalize(parsed),
  };
}

function normalize(parsed: AnyFeed<string>): Omit<FetchedFeed, 'url' | 'etag' | 'lastModified'> {
  switch (parsed.format) {
    case 'rss': {
      const f = parsed.feed;
      return {
        format: 'rss',
        title: f.title ?? null,
        siteUrl: f.link ?? null,
        author: f.dc?.creators?.[0] ?? f.itunes?.author ?? null,
        items: compact((f.items ?? []).map((i) => ({
          guid: i.guid?.value ?? i.link,
          url: i.link,
          title: i.title,
          author: i.dc?.creators?.[0] ?? personName(i.authors?.[0]),
          publishedAt: i.pubDate ?? i.dc?.dates?.[0],
        }))),
      }
    }
    case 'atom': {
      const f = parsed.feed;
      const link = (links?: { href?: string; rel?: string; }[]) =>
        links?.find((l) => !l.rel || l.rel === "alternate")?.href ?? links?.[0]?.href;
      return {
        format: 'atom',
        title: f.title?.value ?? null,
        siteUrl: link(f.links) ?? null,
        author: f.authors?.[0]?.name ?? null,
        items: compact((f.entries ?? []).map((e) => ({
          guid: e.id,
          url: link(e.links),
          title: e.title?.value,
          author: e.authors?.[0]?.name,
          publishedAt: e.published ?? e.updated,
        }))),
      }
    }
    case 'rdf': {
      const f = parsed.feed;
      return {
        format: 'rdf',
        title: f.title ?? null,
        siteUrl: f.link ?? null,
        author: f.dc?.creators?.[0] ?? null,
        items: compact((f.items ?? []).map((i) => ({
          guid: i.link,
          url: i.link,
          title: i.title,
          author: i.dc?.creators?.[0],
          publishedAt: i.dc?.dates?.[0],
        }))),
      }
    }
    case 'json': {
      const f = parsed.feed;
      return {
        format: 'json',
        title: f.title ?? null,
        siteUrl: f.home_page_url ?? null,
        author: f.authors?.[0]?.name ?? null,
        items: compact((f.items ?? []).map((i) => ({
          guid: i.id,
          url: i.url ?? i.external_url,
          title: i.title,
          author: i.authors?.[0]?.name,
          publishedAt: i.date_published ?? i.date_modified,
        }))),
      }
    }
  }
}

const personName = (p?: string | { name?: string }) => (typeof p === "string" ? p : p?.name);

type RawItem = {
  guid?: string;
  url?: string;
  title?: string;
  author?: string;
  publishedAt?: string;
};

function compact(items: RawItem[]): FeedItem[] {
  return items.flatMap(({ guid, url, title, author, publishedAt }) => {
    if (!url) return [];
    const date = publishedAt ? new Date(publishedAt) : null;
    return [{
      guid: guid || url,
      url,
      title: title?.trim() || null,
      author: author?.trim() || null,
      publishedAt: date && !Number.isNaN(date.getTime()) ? date : null,
    }];
  });
}

// -------------------------------
// DB OPERATIONS
// -------------------------------

export async function saveFeed(fetched: FetchedFeed) {
  const { items, ...meta } = fetched;
  const values = { ...meta, lastFetchedAt: new Date(), lastError: null };
  const [row] = await db
    .insert(feed)
    .values(values)
    .onConflictDoUpdate({ target: feed.url, set: values })
    .returning();

  const inserted =
    items.length > 0
      ? await db
        .insert(item)
        .values(items.map((i) => ({ ...i, feedId: row!.id })))
        .onConflictDoNothing()
        .returning({ id: item.id })
      : [];

  return { feed: row, newItems: inserted.length };
}

export async function subscribe(userId: string, url: string) {
  let row = await db.query.feed.findFirst({ where: eq(feed.url, url) });
  row ??= (await saveFeed((await fetchFeed(url))!)).feed;

  const inserted = await db
    .insert(subscription)
    .values({ userId, feedId: row!.id })
    .onConflictDoNothing()
    .returning();

  if (inserted.length === 0) throw new FeedError("You're already subscribed to this feed");

  return row;
}

// The subscription row both queries expose — listFeeds adds isOrphan on
// top. Kept in one place so the two projections can't drift apart.
const subscribedFeedProjection = {
  id: feed.id,
  subscriptionId: subscription.id,
  title: feed.title,
  url: feed.url,
  siteUrl: feed.siteUrl,
  lastError: feed.lastError,
};

export function listFeeds(userId: string) {
  // true when this subscription sits in no section at all.
  // Column refs are literal text: drizzle drops the table qualifier when
  // serializing Column objects inside sql templates, which would leave
  // `id` ambiguous (subscription and feed both have one).
  const isOrphan = sql<boolean>`not exists (
    select 1 from ${sectionFeed} sf
    where sf.subscription_id = ${subscription}.id
  )`;

  return db
    .select({ ...subscribedFeedProjection, isOrphan: isOrphan.mapWith(Boolean) })
    .from(subscription)
    .innerJoin(feed, eq(feed.id, subscription.feedId))
    .where(eq(subscription.userId, userId))
    // orphans (brand-new, unsectioned feeds) float to the top, then A-Z
    .orderBy(desc(isOrphan), asc(feed.title));
}

export function getSubscribedFeed(subscriptionId: string, userId: string) {
  return db
    .select(subscribedFeedProjection)
    .from(subscription)
    .innerJoin(feed, eq(feed.id, subscription.feedId))
    .where(and(eq(subscription.id, subscriptionId), eq(subscription.userId, userId)))
    .get();
}


export function listFeedItems(feedId: string, userId: string, limit = 100) {
  const date = sql<number>`coalesce(${item.publishedAt}, ${item.createdAt})`;
  return db
    .select({
      id: item.id,
      title: item.title,
      url: item.url,
      date: date.mapWith(item.publishedAt),
      readAt: itemRead.readAt,
    })
    .from(item)
    .leftJoin(itemRead, and(eq(itemRead.itemId, item.id), eq(itemRead.userId, userId)))
    .where(eq(item.feedId, feedId))
    .orderBy(desc(date))
    .limit(limit)
    .all();
}

export function deleteSubscribedFeed(subscriptionid: string, userId: string) {
  const { changes } = db 
    .delete(subscription)
    .where(and(eq(subscription.id, subscriptionid), eq(subscription.userId, userId)))
    .run();
  return changes > 0;
}


// -------------------------------
// REFRESH JOB
// -------------------------------

const REFRESH_CONCURRENCY = 5;
let refreshing = false;

type FeedRow = typeof feed.$inferSelect;

async function runRefresh(feeds: FeedRow[], label: string) {
  const started = Date.now();
  const results = [];

  for (let i = 0; i < feeds.length; i += REFRESH_CONCURRENCY) {
    results.push(...(await Promise.all(feeds.slice(i, i + REFRESH_CONCURRENCY).map(refreshFeed))));
  }

  const newItems = results.reduce((sum, r) => sum + r.newItems, 0);
  const errors = results.filter((r) => r.error).length;
  console.log(`[refresh] ${label}: ${feeds.length} feeds, ${newItems} new items, ${errors} errors in ${Date.now() - started}ms`);
  return { newItems, errors };
}

export async function refreshFeeds() {
  if (refreshing) return;
  refreshing = true;

  try {
    // Two rules for the hourly job. Only feeds somebody is still
    // subscribed to: deleting a subscription leaves the feed row behind,
    // and re-fetching rows nobody reads is pure noise. And a feed that's
    // failing is retried at most once a day, so a dead server costs one
    // line of log a day instead of twenty-four. The manual section
    // refresh bypasses both — pressing the button means "now".
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const rows = await db
      .select({ feed })
      .from(feed)
      .innerJoin(subscription, eq(subscription.feedId, feed.id))
      .where(
        or(
          isNull(feed.lastError),
          isNull(feed.lastFetchedAt),
          lte(feed.lastFetchedAt, cutoff),
        ),
      );
    const feeds = [...new Map(rows.map((r) => [r.feed.id, r.feed])).values()];
    await runRefresh(feeds, "all");
  } finally {
    refreshing = false;
  }
}

// Manual, section-scoped refresh (the button on the section page). No
// re-entrancy flag: saveFeed inserts with onConflictDoNothing, so overlapping
// runs are safe, and gating on the hourly job's flag would make the button
// silently do nothing exactly when it's pressed.
export async function refreshSectionFeeds(sectionId: string) {
  const rows = await db
    .select({ feed })
    .from(sectionFeed)
    .innerJoin(subscription, eq(subscription.id, sectionFeed.subscriptionId))
    .innerJoin(feed, eq(feed.id, subscription.feedId))
    .where(eq(sectionFeed.sectionId, sectionId));

  // a section may hold several subscriptions pointing at the same feed
  const feeds = [...new Map(rows.map((r) => [r.feed.id, r.feed])).values()];
  return runRefresh(feeds, `section ${sectionId}`);
}

async function refreshFeed(row: typeof feed.$inferSelect) {
  try {
    const fetched = await fetchFeed(row.url, row);
    if (!fetched) {
      await db
        .update(feed)
        .set({ lastFetchedAt: new Date(), lastError: null })
        .where(eq(feed.id, row.id));

      return { newItems: 0, error: null };
    }

    const { newItems } = await saveFeed({ ...fetched, url: row.url });
    return { newItems, error: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await db
      .update(feed)
      .set({ lastFetchedAt: new Date(), lastError: message })
      .where(eq(feed.id, row.id));

    console.error(`[refresh] ${row.url} ${message}`);

    return { newItems: 0, error: message };
  }
}