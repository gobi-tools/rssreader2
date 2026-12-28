// Must stay the first import: it points DATABASE_URL at a temp file
// before db/client.js (imported below) opens anything.
import { cleanup } from "./test-env.js";

import { randomBytes, randomUUID } from "node:crypto";
import { Hono } from "hono";

import type { AuthedEnv, Session } from "../middleware/session.js";

import { db, initDb } from "../db/client.js";
import getFeedQuery from "../db/queries/fixtures/get_feed.sql";
import getSectionRowQuery from "../db/queries/fixtures/get_section_row.sql";
import insertFeedQuery from "../db/queries/fixtures/insert_feed.sql";
import insertItemQuery from "../db/queries/fixtures/insert_item.sql";
import insertSectionQuery from "../db/queries/fixtures/insert_section.sql";
import insertSessionQuery from "../db/queries/fixtures/insert_session.sql";
import insertSubscriptionQuery from "../db/queries/fixtures/insert_subscription.sql";
import insertUserQuery from "../db/queries/fixtures/insert_user.sql";
import listItemReadsQuery from "../db/queries/fixtures/list_item_reads.sql";
import listSectionsNamedQuery from "../db/queries/fixtures/list_sections_named.sql";
import listSubscriptionsByUserQuery from "../db/queries/fixtures/list_subscriptions_by_user.sql";
import listUserItemReadsQuery from "../db/queries/fixtures/list_user_item_reads.sql";
import listUsersByEmailQuery from "../db/queries/fixtures/list_users_by_email.sql";
import sessionExistsQuery from "../db/queries/fixtures/session_exists.sql";
import updateFeedFailureQuery from "../db/queries/fixtures/update_feed_failure.sql";
import updateFeedLastErrorQuery from "../db/queries/fixtures/update_feed_last_error.sql";
import updateFeedSiteUrlQuery from "../db/queries/fixtures/update_feed_site_url.sql";
import updateFeedUrlQuery from "../db/queries/fixtures/update_feed_url.sql";
import insertItemReadQuery from "../db/queries/items/insert_item_read.sql";
import insertSectionFeedQuery from "../db/queries/sections/insert_section_feed.sql";
import listSectionFeedIdsQuery from "../db/queries/sections/list_section_feed_ids.sql";

await initDb();

export { cleanup };

/** A bare user row — for route tests that sign someone in first. */
export function seedUser(): string {
  const userId = `u-${randomUUID()}`;
  insertUserQuery.runSync(db, {
    id: userId,
    name: "Tester",
    email: `${userId}@example.com`,
    updatedAt: new Date().toISOString(),
  });
  return userId;
}

// --- signed-in requests for the guarded route trees -------------------

let activeUserId = "";

/** Sign in as a brand-new user for the requests that follow. */
export function signIn(): string {
  activeUserId = seedUser();
  return activeUserId;
}

/**
 * A stub session middleware to mount before session-guarded routes:
 * `requireAuth` sees a truthy session (the temp user `signIn` created)
 * without better-auth ever entering the picture.
 */
export function authed(): Hono<AuthedEnv> {
  return new Hono<AuthedEnv>().use((c, next) => {
    const s = {
      session: {
        id: "sess",
        token: "tok",
        userId: activeUserId,
        expiresAt: new Date(Date.now() + 3_600_000),
        createdAt: new Date(),
      },
      user: {
        id: activeUserId,
        name: "Tester",
        email: `${activeUserId}@example.com`,
        emailVerified: false,
        image: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    } as unknown as Session;
    c.set("session", s);
    c.set("user", s.user);
    return next();
  });
}

// --- feeds/sections rows for the route tests --------------------------

export function seedFeed(url: string, title: string | null = null): string {
  const feedId = `f-${randomUUID()}`;
  insertFeedQuery.runSync(db, { id: feedId, url, title });
  return feedId;
}

export function seedSubscription(userId: string, feedId: string): string {
  const subscriptionId = `sub-${randomUUID()}`;
  insertSubscriptionQuery.runSync(db, { id: subscriptionId, userId, feedId });
  return subscriptionId;
}

export function seedItem(
  feedId: string,
  options: { title?: string; url?: string; guid?: string; publishedAt?: Date } = {},
): string {
  const itemId = `i-${randomUUID()}`;
  insertItemQuery.runSync(db, {
    id: itemId,
    feedId,
    guid: options.guid ?? `guid-${randomUUID()}`,
    url: options.url ?? "https://example.com/article",
    title: options.title ?? "Untitled",
    publishedAt: options.publishedAt ? options.publishedAt.toISOString() : null,
  });
  return itemId;
}

export function seedSection(userId: string, name: string): string {
  const sectionId = `sec-${randomUUID()}`;
  insertSectionQuery.runSync(db, { id: sectionId, userId, name });
  return sectionId;
}

export function seedSectionFeed(sectionId: string, subscriptionId: string): void {
  insertSectionFeedQuery.runSync(db, { sectionId, subscriptionId });
}

export function markItemRead(userId: string, itemId: string): void {
  insertItemReadQuery.runSync(db, { userId, itemId });
}

export function seedSession(userId: string, expiresAt: Date): string {
  const sessionId = `s-${randomUUID()}`;
  insertSessionQuery.runSync(db, {
    id: sessionId,
    expiresAt: expiresAt.toISOString(),
    token: randomBytes(16).toString("hex"),
    updatedAt: new Date().toISOString(),
    userId,
  });
  return sessionId;
}

export function sessionExists(id: string): boolean {
  return sessionExistsQuery.runSync(db, { id }) !== null;
}

export function getFeed(feedId: string) {
  return getFeedQuery.runSync(db, { id: feedId });
}

export function setFeedError(feedId: string, lastError: string): void {
  updateFeedLastErrorQuery.runSync(db, { id: feedId, lastError });
}

export function setFeedFailure(
  feedId: string,
  lastError: string,
  lastFetchedAt: Date,
): void {
  updateFeedFailureQuery.runSync(db, {
    id: feedId,
    lastError,
    lastFetchedAt: lastFetchedAt.toISOString(),
  });
}

export function setFeedUrl(feedId: string, url: string): void {
  updateFeedUrlQuery.runSync(db, { id: feedId, url });
}

export function setFeedSiteUrl(feedId: string, siteUrl: string): void {
  updateFeedSiteUrlQuery.runSync(db, { id: feedId, siteUrl });
}

export function listSubscriptions(userId: string) {
  return listSubscriptionsByUserQuery.runSync(db, { userId });
}

export function listUserItemReads(userId: string) {
  return listUserItemReadsQuery.runSync(db, { userId });
}

export function listItemReads(itemId: string) {
  return listItemReadsQuery.runSync(db, { itemId });
}

export function getSectionRow(id: string) {
  return getSectionRowQuery.runSync(db, { id }) ?? undefined;
}

export function listSectionFeeds(sectionId: string) {
  return listSectionFeedIdsQuery.runSync(db, { sectionId });
}

export function listSectionsNamed(userId: string, name: string) {
  const row = listSectionsNamedQuery.runSync(db, { userId, name });
  return row ? [row] : [];
}

export function listUsersByEmail(email: string) {
  const row = listUsersByEmailQuery.runSync(db, { email });
  return row ? [row] : [];
}
