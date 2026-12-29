import { parseFeed, type AnyFeed } from "feedsmith";
const randomUUID = () => crypto.randomUUID();
let defaultDb: AppDb;
async function ensureDefaultDb() {
  if (!defaultDb) defaultDb = (await import("./db/client.js")).db;
  return defaultDb;
}
import type { HttpFetcher, HttpFetchResponse } from "./app-factory.js";
export type AppDb = Parameters<typeof listFeedsQuery.run>[0];

const defaultHttpFetch: HttpFetcher = async (url, init) => {
  const res = await fetch(url, init as RequestInit);
  const headers: Record<string, string> = {};
  res.headers.forEach((value, key) => {
    headers[key] = value;
  });
  return {
    url: res.url,
    status: res.status,
    statusText: res.statusText,
    headers,
    body: await res.text(),
  };
};
import { isoToDate, isoToNullableDate } from "./db/mappers.js";
import { resolveHttpUrl } from "./url.js";
import deleteSubscribedFeedQuery from "./db/queries/feeds/delete_subscribed_feed.sql";
import getFeedByUrlQuery from "./db/queries/feeds/get_feed_by_url.sql";
import getSubscribedFeedQuery from "./db/queries/feeds/get_subscribed_feed.sql";
import insertItemQuery from "./db/queries/feeds/insert_item.sql";
import insertSubscriptionQuery from "./db/queries/feeds/insert_subscription.sql";
import listFeedItemsQuery from "./db/queries/feeds/list_feed_items.sql";
import listFeedsQuery from "./db/queries/feeds/list_feeds.sql";
import listRefreshFeedsQuery from "./db/queries/feeds/list_refresh_feeds.sql";
import listSectionFeedsQuery from "./db/queries/feeds/list_section_feeds.sql";
import updateFeedRefreshQuery from "./db/queries/feeds/update_feed_refresh.sql";
import upsertFeedQuery from "./db/queries/feeds/upsert_feed.sql";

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
  httpFetch: HttpFetcher = defaultHttpFetch,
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

  let res: HttpFetchResponse;
  let text: string;
  try {
    res = await httpFetch(url, { headers, signal: AbortSignal.timeout(15_000) } as any);
    if (res.status === 304) return null;
    if (res.status < 200 || res.status >= 300) throw new FeedError(`The server answered ${res.status} ${res.statusText}`);
    if (Number(res.headers["content-length"]) > MAX_BYTES) throw new FeedError("The feed is too large");
    text = res.body;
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
    etag: res.headers["etag"] ?? null,
    lastModified: res.headers["last-modified"] ?? null,
    ...normalize(parsed, res.url || url),
  };
}

function normalize(
  parsed: AnyFeed<string>,
  baseUrl: string,
): Omit<FetchedFeed, 'url' | 'etag' | 'lastModified'> {
  switch (parsed.format) {
    case 'rss': {
      const f = parsed.feed;
      return {
        format: 'rss',
        title: f.title ?? null,
        siteUrl: resolveHttpUrl(f.link, baseUrl),
        author: f.dc?.creators?.[0] ?? f.itunes?.author ?? null,
        items: compact((f.items ?? []).map((i) => ({
          guid: i.guid?.value ?? i.link,
          url: resolveHttpUrl(i.link, baseUrl),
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
        siteUrl: resolveHttpUrl(link(f.links), baseUrl),
        author: f.authors?.[0]?.name ?? null,
        items: compact((f.entries ?? []).map((e) => ({
          guid: e.id,
          url: resolveHttpUrl(link(e.links), baseUrl),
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
        siteUrl: resolveHttpUrl(f.link, baseUrl),
        author: f.dc?.creators?.[0] ?? null,
        items: compact((f.items ?? []).map((i) => ({
          guid: i.link,
          url: resolveHttpUrl(i.link, baseUrl),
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
        siteUrl: resolveHttpUrl(f.home_page_url, baseUrl),
        author: f.authors?.[0]?.name ?? null,
        items: compact((f.items ?? []).map((i) => ({
          guid: i.id,
          url: resolveHttpUrl(i.url ?? i.external_url, baseUrl),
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
  url?: string | null;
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

type RowOf<Q> = Q extends { readonly "~reylo": { readonly element: infer R } } ? R : never;

type FeedSqlRow = RowOf<typeof upsertFeedQuery>;

export type FeedRow = Omit<FeedSqlRow, "lastFetchedAt" | "createdAt"> & {
  lastFetchedAt: Date | null;
  createdAt: Date;
};

function mapFeedRow(row: FeedSqlRow): FeedRow {
  return {
    ...row,
    lastFetchedAt: isoToNullableDate(row.lastFetchedAt),
    createdAt: isoToDate(row.createdAt),
  };
}

export async function saveFeed(db: AppDb | undefined = undefined, fetched: FetchedFeed) {
  db ??= await ensureDefaultDb();
  const row = await upsertFeedQuery.run(db, {
    id: randomUUID(),
    url: fetched.url,
    title: fetched.title,
    siteUrl: fetched.siteUrl,
    author: fetched.author,
    etag: fetched.etag,
    lastModified: fetched.lastModified,
    lastFetchedAt: new Date().toISOString(),
  });

  let newItems = 0;
  for (const item of fetched.items) {
    const inserted = await insertItemQuery.run(db, {
      id: randomUUID(),
      feedId: row.id,
      guid: item.guid,
      url: item.url,
      title: item.title,
      author: item.author,
      publishedAt: item.publishedAt ? item.publishedAt.toISOString() : null,
    });
    if (inserted) newItems += 1;
  }

  return { feed: mapFeedRow(row), newItems };
}

export async function subscribe(db: AppDb | undefined = undefined, userId: string, url: string, httpFetch: HttpFetcher = defaultHttpFetch) {
  db ??= await ensureDefaultDb();
  const cached = await getFeedByUrlQuery.run(db, { url });
  let row = cached ? mapFeedRow(cached) : null;
  row ??= (await saveFeed(db, (await fetchFeed(url, httpFetch))!)).feed;

  const inserted = await insertSubscriptionQuery.run(db, {
    id: randomUUID(),
    userId,
    feedId: row.id,
  });

  if (!inserted) throw new FeedError("You're already subscribed to this feed");

  return row;
}

export async function listFeeds(db: AppDb | undefined = undefined, userId: string) {
  db ??= await ensureDefaultDb();
  const rows = await listFeedsQuery.run(db, { userId });
  return rows.map((row) => ({
    ...row,
    siteUrl: resolveHttpUrl(row.siteUrl),
    isOrphan: Boolean(row.isOrphan),
  }));
}

export async function getSubscribedFeed(db: AppDb | undefined = undefined, subscriptionId: string, userId: string) {
  db ??= await ensureDefaultDb();
  const row = await getSubscribedFeedQuery.run(db, { subscriptionId, userId });
  return row ? { ...row, siteUrl: resolveHttpUrl(row.siteUrl) } : row;
}

export async function listFeedItems(db: AppDb | undefined = undefined, feedId: string, userId: string, limit = 100) {
  db ??= await ensureDefaultDb();
  const rows = await listFeedItemsQuery.run(db, { feedId, userId, limit });
  return rows.map((row) => ({
    ...row,
    date: isoToDate(row.date),
    readAt: isoToNullableDate(row.readAt),
  }));
}

export async function deleteSubscribedFeed(db: AppDb | undefined = undefined, subscriptionId: string, userId: string) {
  db ??= await ensureDefaultDb();
  const row = await deleteSubscribedFeedQuery.run(db, { subscriptionId, userId });
  return row !== null && row !== undefined;
}


// -------------------------------
// REFRESH JOB
// -------------------------------

const REFRESH_CONCURRENCY = 5;
let refreshing = false;

async function runRefresh(db: AppDb, feeds: FeedRow[], label: string, httpFetch: HttpFetcher) {
  db ??= await ensureDefaultDb();
  const started = Date.now();
  const results = [];

  for (let i = 0; i < feeds.length; i += REFRESH_CONCURRENCY) {
    const batch = feeds.slice(i, i + REFRESH_CONCURRENCY).map((row) => refreshFeed(db, row, httpFetch));
    results.push(...(await Promise.all(batch)));
  }

  const newItems = results.reduce((sum, r) => sum + r.newItems, 0);
  const errors = results.filter((r) => r.error).length;
  console.log(`[refresh] ${label}: ${feeds.length} feeds, ${newItems} new items, ${errors} errors in ${Date.now() - started}ms`);
  return { newItems, errors };
}

export async function refreshFeeds(db: AppDb | undefined = undefined, httpFetch: HttpFetcher = defaultHttpFetch) {
  db ??= await ensureDefaultDb();
  if (refreshing) return;
  refreshing = true;

  try {
    // Two rules for the hourly job. Only feeds somebody is still
    // subscribed to: deleting a subscription leaves the feed row behind,
    // and re-fetching rows nobody reads is pure noise. And a feed that's
    // failing is retried at most once a day, so a dead server costs one
    // line of log a day instead of twenty-four. The manual section
    // refresh bypasses both — pressing the button means "now".
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const rows = await listRefreshFeedsQuery.run(db, { cutoff });
    const feeds = [...new Map(rows.map((row) => [row.id, mapFeedRow(row)])).values()];
    await runRefresh(db, feeds, "all", httpFetch);
  } finally {
    refreshing = false;
  }
}

// Manual, section-scoped refresh (the button on the section page). No
// re-entrancy flag: saveFeed inserts with onConflictDoNothing, so overlapping
// runs are safe, and gating on the hourly job's flag would make the button
// silently do nothing exactly when it's pressed.
export async function refreshSectionFeeds(db: AppDb | undefined = undefined, sectionId: string, httpFetch: HttpFetcher = defaultHttpFetch) {
  db ??= await ensureDefaultDb();
  const rows = await listSectionFeedsQuery.run(db, { sectionId });

  // a section may hold several subscriptions pointing at the same feed
  const feeds = [...new Map(rows.map((row) => [row.id, mapFeedRow(row)])).values()];
  return runRefresh(db, feeds, `section ${sectionId}`, httpFetch);
}

async function refreshFeed(db: AppDb, row: FeedRow, httpFetch: HttpFetcher) {
  db ??= await ensureDefaultDb();
  try {
    const fetched = await fetchFeed(row.url, httpFetch, row);
    if (!fetched) {
      await updateFeedRefreshQuery.run(db, {
        id: row.id,
        lastFetchedAt: new Date().toISOString(),
        lastError: null,
      });

      return { newItems: 0, error: null };
    }

    const { newItems } = await saveFeed(db, { ...fetched, url: row.url });
    return { newItems, error: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await updateFeedRefreshQuery.run(db, {
      id: row.id,
      lastFetchedAt: new Date().toISOString(),
      lastError: message,
    });

    console.error(`[refresh] ${row.url} ${message}`);

    return { newItems: 0, error: message };
  }
}
