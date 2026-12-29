let defaultDb: any;
async function ensureDefaultDb() {
  if (!defaultDb) defaultDb = (await import("./db/client.js")).db;
  return defaultDb;
}
import { isoToDate } from "./db/mappers.js";
export type AppDb = Parameters<typeof listSectionsQuery.run>[0];
import deleteSectionFeedsQuery from "./db/queries/sections/delete_section_feeds.sql";
import deleteSectionQuery from "./db/queries/sections/delete_section.sql";
import findOtherSectionByNameQuery from "./db/queries/sections/find_other_section_by_name.sql";
import findSectionByNameQuery from "./db/queries/sections/find_section_by_name.sql";
import getSectionQuery from "./db/queries/sections/get_section.sql";
import insertSectionFeedQuery from "./db/queries/sections/insert_section_feed.sql";
import insertSectionQuery from "./db/queries/sections/insert_section.sql";
import listSectionFeedIdsQuery from "./db/queries/sections/list_section_feed_ids.sql";
import listSectionsQuery from "./db/queries/sections/list_sections.sql";
import subscriptionOwnedByUserQuery from "./db/queries/sections/subscription_owned_by_user.sql";
import updateSectionQuery from "./db/queries/sections/update_section.sql";

export class SectionError extends Error {};

type RowOf<Q> = Q extends { readonly "~reylo": { readonly element: infer R } } ? R : never;

type SectionSqlRow = RowOf<typeof insertSectionQuery>;

export type SectionRow = Omit<SectionSqlRow, "createdAt"> & { createdAt: Date };

function mapSectionRow(row: SectionSqlRow): SectionRow {
  return { ...row, createdAt: isoToDate(row.createdAt) };
}

export async function listSections(db: AppDb | undefined = undefined, userId: string) {
  db ??= await ensureDefaultDb();
  const rows = await listSectionsQuery.run(db, { userId });
  return rows.map((row) => ({ ...row, unread: Number(row.unread ?? 0) }));
}

export async function getSection(db: AppDb | undefined = undefined, userId: string, id: string) {
  db ??= await ensureDefaultDb();
  const row = await getSectionQuery.run(db, { userId, id });
  if (!row) return null;

  const checked = (await listSectionFeedIdsQuery.run(db, { sectionId: id }))
    .map((r) => r.subscriptionId);
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    createdAt: isoToDate(row.createdAt),
    unread: Number(row.unread ?? 0),
    checked,
  };
}

export async function createSection(
  db: AppDb | undefined = undefined,
  userId: string,
  name: string,
  subscriptionIds: string[],
  transaction: <T>(fn: () => Promise<T>) => Promise<T> = async (fn) => fn(),
) {
  db ??= await ensureDefaultDb();
  return transaction(async () => {
    name = await checkName(db, userId, name);
    const row = await insertSectionQuery.run(db, { id: crypto.randomUUID(), userId, name });
    const section = mapSectionRow(row);
    await setFeeds(db, userId, section.id, subscriptionIds);
    return section;
  });
}

export async function updateSection(
  db: AppDb | undefined = undefined,
  userId: string,
  id: string,
  name: string,
  subscriptionIds: string[],
  transaction: <T>(fn: () => Promise<T>) => Promise<T> = async (fn) => fn(),
) {
  db ??= await ensureDefaultDb();
  return transaction(async () => {
    name = await checkName(db, userId, name, id);
    const row = await updateSectionQuery.run(db, { userId, id, name });
    if (!row) return null;
    const section = mapSectionRow(row);
    await setFeeds(db, userId, id, subscriptionIds);
    return section;
  });
}

export async function deleteSection(db: AppDb | undefined = undefined, userId: string, id: string) {
  db ??= await ensureDefaultDb();
  const row = await deleteSectionQuery.run(db, { userId, id });
  return row !== null && row !== undefined;
}

async function checkName(db: AppDb, userId: string, name: string, exceptId?: string) {
  name = name.trim();
  if (!name) throw new SectionError("Give a section a name");
  const taken = exceptId
    ? await findOtherSectionByNameQuery.run(db, { userId, name, exceptId })
    : await findSectionByNameQuery.run(db, { userId, name });
  if (taken) throw new SectionError("You already have a section called that");
  return name;
}

async function setFeeds(db: AppDb, userId: string, sectionId: string, subscriptionIds: string[]) {
  await deleteSectionFeedsQuery.run(db, { sectionId });

  const uniqueIds = [...new Set(subscriptionIds)];
  for (const subscriptionId of uniqueIds) {
    const owned = await subscriptionOwnedByUserQuery.run(db, { userId, subscriptionId });
    if (owned) {
      await insertSectionFeedQuery.run(db, { sectionId, subscriptionId });
    }
  }
}
