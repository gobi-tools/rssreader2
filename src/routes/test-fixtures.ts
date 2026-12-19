// Must stay the first import: it points DATABASE_URL at a temp file
// before db/index.js (imported below) opens anything.
import { cleanup } from "./test-env.js";

import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

import type { AuthedEnv, Session } from "../middleware/session.js";

import { db } from "../db/index.js";
import { user } from "../db/auth-schema.js";
import { billingSubscription } from "../db/billing-schema.js";
import { createTrialSubscription } from "../billing/store.js";
import {
  feed,
  item,
  itemRead,
  section,
  sectionFeed,
  subscription,
} from "../db/feeds-schema.js";

migrate(db, { migrationsFolder: "./drizzle" });

export { cleanup, db };

/** A user row plus the trial billing row a fresh signup gets. */
export function seedUser(): string {
  const userId = `u-${randomUUID()}`;
  db.insert(user)
    .values({
      id: userId,
      name: "Tester",
      email: `${userId}@example.com`,
      updatedAt: new Date(),
    })
    .run();
  createTrialSubscription(userId);
  return userId;
}

/** End the user's trial now, leaving the trial row's period end in the past. */
export function expireTrial(userId: string): void {
  db.update(billingSubscription)
    .set({ currentPeriodEnd: new Date(Date.now() - 60_000) })
    .where(eq(billingSubscription.userId, userId))
    .run();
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
  db.insert(feed).values({ id: feedId, url, title }).run();
  return feedId;
}

export function seedSubscription(userId: string, feedId: string): string {
  const subscriptionId = `sub-${randomUUID()}`;
  db.insert(subscription).values({ id: subscriptionId, userId, feedId }).run();
  return subscriptionId;
}

export function seedItem(
  feedId: string,
  options: { title?: string; url?: string; guid?: string; publishedAt?: Date } = {},
): string {
  const itemId = `i-${randomUUID()}`;
  db.insert(item)
    .values({
      id: itemId,
      feedId,
      guid: options.guid ?? `guid-${randomUUID()}`,
      url: options.url ?? "https://example.com/article",
      title: options.title ?? "Untitled",
      publishedAt: options.publishedAt ?? null,
    })
    .run();
  return itemId;
}

export function seedSection(userId: string, name: string): string {
  const sectionId = `sec-${randomUUID()}`;
  db.insert(section).values({ id: sectionId, userId, name }).run();
  return sectionId;
}

export function seedSectionFeed(sectionId: string, subscriptionId: string): void {
  db.insert(sectionFeed).values({ sectionId, subscriptionId }).run();
}

export function markItemRead(userId: string, itemId: string): void {
  db.insert(itemRead).values({ userId, itemId }).run();
}
