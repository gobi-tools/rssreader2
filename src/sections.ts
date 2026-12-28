import { randomUUID } from "node:crypto";
import { db, transaction } from "./db/client.js";
import { isoToDate } from "./db/mappers.js";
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

export async function listSections(userId: string) {
  const rows = await listSectionsQuery.run(db, { userId });
  return rows.map((row) => ({ ...row, unread: Number(row.unread ?? 0) }));
}

export async function getSection(userId: string, id: string) {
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

export async function createSection(userId: string, name: string, subscriptionIds: string[]) {
  return transaction(() => {
    name = checkName(userId, name);
    const row = insertSectionQuery.runSync(db, { id: randomUUID(), userId, name });
    const section = mapSectionRow(row);
    setFeeds(userId, section.id, subscriptionIds);
    return section;
  });
}

export async function updateSection(userId: string, id: string, name: string, subscriptionIds: string[]) {
  return transaction(() => {
    name = checkName(userId, name, id);
    const row = updateSectionQuery.runSync(db, { userId, id, name });
    if (!row) return null;
    const section = mapSectionRow(row);
    setFeeds(userId, id, subscriptionIds);
    return section;
  });
}

export async function deleteSection(userId: string, id: string) {
  const row = await deleteSectionQuery.run(db, { userId, id });
  return row !== null && row !== undefined;
}

function checkName(userId: string, name: string, exceptId?: string) {
  name = name.trim();
  if (!name) throw new SectionError("Give a section a name");
  const taken = exceptId
    ? findOtherSectionByNameQuery.runSync(db, { userId, name, exceptId })
    : findSectionByNameQuery.runSync(db, { userId, name });
  if (taken) throw new SectionError("You already have a section called that");
  return name;
}

function setFeeds(userId: string, sectionId: string, subscriptionIds: string[]) {
  deleteSectionFeedsQuery.runSync(db, { sectionId });

  const uniqueIds = [...new Set(subscriptionIds)];
  for (const subscriptionId of uniqueIds) {
    const owned = subscriptionOwnedByUserQuery.runSync(db, { userId, subscriptionId });
    if (owned) {
      insertSectionFeedQuery.runSync(db, { sectionId, subscriptionId });
    }
  }
}
