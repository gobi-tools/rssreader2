import { Hono, type Context } from "hono";
import { asc } from "drizzle-orm";
import { parseFeed, type AnyFeed } from "feedsmith";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { feed } from "./db/feeds-schema.js";
import type * as schema from "./db/schema.js";

/**
 * Shared, platform-independent Hono app for the Tauri spike.
 *
 * It receives its database, renderer and HTTP fetcher from the platform:
 * the web build keeps Node/Drizzle/better-sqlite3 + React-Srv; the desktop
 * build supplies the Tauri D1-shaped SQLite bridge, JSON renderer and
 * Rust HTTP fetcher.
 */
export type AppDb = DrizzleD1Database<typeof schema>;

export type HttpFetchResponse = {
  url: string;
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
};

export type HttpFetcher = (
  url: string,
  init?: { headers?: Record<string, string> },
) => Promise<HttpFetchResponse>;

export type SpikeFeed = {
  id: string;
  url: string;
  title: string | null;
  siteUrl: string | null;
  lastFetchedAt: string | null;
};

export type SpikePage = {
  page: "SpikeHome";
  title: string;
  feeds: SpikeFeed[];
  url?: string;
  formError?: string;
};

export type Render = (
  c: Context,
  page: SpikePage,
  status?: 200 | 422,
) => Response;

export class FeedError extends Error {}

const MAX_BYTES = 5_000_000;
const MAX_ITEMS = 50;

type ParsedFeed = {
  url: string;
  format: string;
  title: string | null;
  siteUrl: string | null;
  author: string | null;
  etag: string | null;
  lastModified: string | null;
  itemCount: number;
};

function feedLink(links?: { href?: string; rel?: string }[]): string | null {
  return links?.find((l) => !l.rel || l.rel === "alternate")?.href ?? links?.[0]?.href ?? null;
}

function normalizeParsedFeed(parsed: AnyFeed<string>): Omit<ParsedFeed, "url" | "etag" | "lastModified"> {
  switch (parsed.format) {
    case "rss": {
      const f = parsed.feed;
      return {
        format: "rss",
        title: f.title ?? null,
        siteUrl: f.link ?? null,
        author: f.dc?.creators?.[0] ?? f.itunes?.author ?? null,
        itemCount: (f.items ?? []).length,
      };
    }
    case "atom": {
      const f = parsed.feed;
      return {
        format: "atom",
        title: f.title?.value ?? null,
        siteUrl: feedLink(f.links),
        author: f.authors?.[0]?.name ?? null,
        itemCount: (f.entries ?? []).length,
      };
    }
    case "rdf": {
      const f = parsed.feed;
      return {
        format: "rdf",
        title: f.title ?? null,
        siteUrl: f.link ?? null,
        author: f.dc?.creators?.[0] ?? null,
        itemCount: (f.items ?? []).length,
      };
    }
    case "json": {
      const f = parsed.feed;
      return {
        format: "json",
        title: f.title ?? null,
        siteUrl: f.home_page_url ?? null,
        author: f.authors?.[0]?.name ?? null,
        itemCount: (f.items ?? []).length,
      };
    }
  }
}

async function fetchAndParse(url: string, httpFetch: HttpFetcher): Promise<ParsedFeed> {
  if (!URL.canParse(url)) throw new FeedError("That doesn't look like a URL");

  const { protocol } = new URL(url);
  if (protocol !== "http:" && protocol !== "https:") {
    throw new FeedError("Only http(s) URLs are supported");
  }

  const headers: Record<string, string> = {
    "user-agent": "rssfolio-desktop/0.1",
    accept: "application/rss+xml, application/atom+xml, application/feed+json, application/xml, text/xml, */*",
  };

  let res: HttpFetchResponse;
  try {
    res = await httpFetch(url, { headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === "The feed is too large") throw new FeedError(message);
    if (message.toLowerCase().includes("too long") || message.toLowerCase().includes("timeout")) {
      throw new FeedError("The server took too long to answer");
    }
    throw new FeedError("Couldn't reach that URL");
  }

  if (res.status < 200 || res.status >= 300) {
    throw new FeedError(`The server answered ${res.status} ${res.statusText}`);
  }

  const header = (name: string) => res.headers[name.toLowerCase()] ?? null;
  if (Number(header("content-length")) > MAX_BYTES) throw new FeedError("The feed is too large");
  if (res.body.length > MAX_BYTES) throw new FeedError("The feed is too large");

  let parsed: AnyFeed<string>;
  try {
    parsed = parseFeed(res.body, { maxItems: MAX_ITEMS });
  } catch {
    throw new FeedError("That URL isn't an RSS, Atom or JSON feed");
  }

  return {
    url: res.url || url,
    ...normalizeParsedFeed(parsed),
    etag: header("etag"),
    lastModified: header("last-modified"),
  };
}

async function listFeeds(db: AppDb): Promise<SpikeFeed[]> {
  const rows = await db
    .select({
      id: feed.id,
      url: feed.url,
      title: feed.title,
      siteUrl: feed.siteUrl,
      lastFetchedAt: feed.lastFetchedAt,
    })
    .from(feed)
    .orderBy(asc(feed.createdAt))
    .all();

  return rows.map((row) => ({
    ...row,
    lastFetchedAt: row.lastFetchedAt ? new Date(row.lastFetchedAt).toISOString() : null,
  }));
}

export function createApp(db: AppDb, render: Render, httpFetch: HttpFetcher) {
  const renderHome = async (
    c: Context,
    extra: Partial<SpikePage> = {},
    status?: 200 | 422,
  ) => {
    const feeds = await listFeeds(db);
    return render(c, {
      page: "SpikeHome",
      title: "RSS Folio — Tauri spike",
      feeds,
      ...extra,
    }, status);
  };

  return new Hono()
    .get("/", (c) => renderHome(c))
    .post("/feeds", async (c) => {
      const body = await c.req.parseBody<Record<string, string>>();
      const url = (body.url ?? "").trim();

      try {
        const parsed = await fetchAndParse(url, httpFetch);
        const values = {
          id: crypto.randomUUID(),
          url: parsed.url,
          title: parsed.title,
          siteUrl: parsed.siteUrl,
          author: parsed.author,
          etag: parsed.etag,
          lastModified: parsed.lastModified,
          lastFetchedAt: new Date(),
          lastError: null,
        };

        await db
          .insert(feed)
          .values(values)
          .onConflictDoUpdate({
            target: feed.url,
            set: {
              title: values.title,
              siteUrl: values.siteUrl,
              author: values.author,
              etag: values.etag,
              lastModified: values.lastModified,
              lastFetchedAt: values.lastFetchedAt,
              lastError: null,
            },
          });

        return c.redirect("/", 303);
      } catch (error) {
        if (!(error instanceof FeedError)) throw error;
        return renderHome(c, { url, formError: error.message }, 422);
      }
    });
}
