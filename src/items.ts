let defaultDb: any;
async function ensureDefaultDb() {
  if (!defaultDb) defaultDb = (await import("./db/client.js")).db;
  return defaultDb;
}
import { isoToDate, isoToNullableDate } from "./db/mappers.js";
import { resolveHttpUrl } from "./url.js";
export type AppDb = Parameters<typeof listSectionItemsQuery.run>[0];
import getItemForUserQuery from "./db/queries/items/get_item_for_user.sql";
import insertItemReadQuery from "./db/queries/items/insert_item_read.sql";
import listSectionItemsQuery from "./db/queries/items/list_section_items.sql";
import markSectionItemsReadQuery from "./db/queries/items/mark_section_items_read.sql";
import markSubscriptionItemsReadQuery from "./db/queries/items/mark_subscription_items_read.sql";

/**
 * Shape raw item rows for the pages: the DB's `readAt` join column becomes
 * a plain `read` flag and the date becomes the ISO string the views parse.
 * Both reading routes fed the identical map inline.
 */
export function toViewItems<T extends { readAt: Date | null; date: Date }>(
  rows: T[],
): (Omit<T, "readAt" | "date"> & { date: string; read: boolean })[] {
  return rows.map(({ readAt, date, ...rest }) => ({
    ...rest,
    date: date.toISOString(),
    read: readAt !== null,
  }));
}

export async function listSectionItems(db: AppDb | undefined = undefined, userId: string, sectionId: string, readPerFeed = 10) {
  db ??= await ensureDefaultDb();
  const rows = await listSectionItemsQuery.run(db, { userId, sectionId, readPerFeed });
  return rows.map((row) => ({
    ...row,
    date: isoToDate(row.date),
    readAt: isoToNullableDate(row.readAt),
  }));
}

export async function openItem(db: AppDb | undefined = undefined, userId: string, itemId: string) {
  db ??= await ensureDefaultDb();
  const row = await getItemForUserQuery.run(db, { userId, itemId });
  if (!row) return null;
  const url = resolveHttpUrl(row.url);
  if (!url) return null;
  await insertItemReadQuery.run(db, { userId, itemId });
  return url;
}

export async function markItemsInSectionAsRead(db: AppDb | undefined = undefined, userId: string, sectionId: string) {
  db ??= await ensureDefaultDb();
  await markSectionItemsReadQuery.run(db, { userId, sectionId, readAt: new Date().toISOString() });
}

export async function markItemsInSubscriptionAsRead(db: AppDb | undefined = undefined, userId: string, subscriptionId: string) {
  db ??= await ensureDefaultDb();
  await markSubscriptionItemsReadQuery.run(db, { userId, subscriptionId, readAt: new Date().toISOString() });
}
