import { Context, Hono } from "hono";
import { requireActive, type AuthedEnv } from "../middleware/session.js";
import { listFeeds, refreshSectionFeeds } from "../feeds.js";
import { bannerFor } from "../billing/store.js";
import r from '../frontend/react-srv.js';
import AddSection, { type SectionFeedProp } from "../frontend/pages/AddSection.js";
import { createSection, deleteSection, getSection, SectionError, updateSection } from "../sections.js";
import { listSectionItems, markItemsInSectionAsRead, toViewItems } from "../items.js";
import Section from "../frontend/pages/Section.js";
import Confirm from "../frontend/pages/Confirm.js";

async function readForm(c: Context) {
  const body = await c.req.parseBody({ all: true });
  return {
    name: String(body.name ?? ''),
    checked: [body.subscriptionIds ?? []].flat().map(String),
  }
}

// The four AddSection renders share one skeleton: heading/action derive
// from new-vs-edit, and the rest is whatever the route has in hand
// (prefilled fields on GET, rejected values + formError on a 422).
function addSectionProps(feeds: SectionFeedProp[], id?: string) {
  const editing = id !== undefined;
  return {
    id,
    heading: editing ? "Edit section" : "New section",
    action: editing ? `/sections/${id}` : "/sections",
    isEditing: editing,
    feeds,
  };
}

export const sectionsRoutes = new Hono<AuthedEnv>()
  .get("/new", requireActive, async (c) => {
    const feeds = await listFeeds(c.var.user.id);
    return c.html(r.render(AddSection, {
      ...addSectionProps(feeds),
      title: "New section",
      banner: await bannerFor(c.var.user.id),
    }));
  })
  .post("/", requireActive, async (c) => {
    const { name, checked } = await readForm(c);
    let created;
    try {
      created = createSection(c.var.user.id, name, checked);
    } catch (error) {
      if (!(error instanceof SectionError)) throw error;
      const feeds = await listFeeds(c.var.user.id);
      const props = {
        ...addSectionProps(feeds),
        title: "New section",
        name,
        checked,
        formError: error.message,
        banner: await bannerFor(c.var.user.id),
      };
      return c.html(r.render(AddSection, props), 422);
    }
    return c.redirect(`/sections/${created.id}`);
  })
  .get("/:id/edit", requireActive, async (c) => {
    const id = c.req.param("id");
    const found = getSection(c.var.user.id, id);
    if (!found) return c.notFound();
    const feeds = await listFeeds(c.var.user.id);
    const props = {
      ...addSectionProps(feeds, id),
      title: found.name,
      name: found.name,
      checked: found.checked,
      banner: await bannerFor(c.var.user.id),
    };
    return c.html(r.render(AddSection, props));
  })
  .post("/:id", requireActive, async (c) => {
    const id = c.req.param("id");
    const { name, checked } = await readForm(c);
    try {
      if (!updateSection(c.var.user.id, id, name, checked)) return c.notFound();
    } catch (error) {
      if (!(error instanceof SectionError)) throw error;
      const feeds = await listFeeds(c.var.user.id);
      const props = {
        ...addSectionProps(feeds, id),
        title: getSection(c.var.user.id, id)?.name ?? "Edit section",
        name,
        checked,
        formError: error.message,
        banner: await bannerFor(c.var.user.id),
      };
      return c.html(r.render(AddSection, props), 422);
    }
    return c.redirect(`/sections/${id}`);
  })
  .get("/:id/delete", requireActive, (c) => {
    const sectionId = c.req.param("id");
    return c.html(r.render(Confirm, {
      title: "Delete section",
      active: "home",
      kind: "delete",
      basePath: `/sections/${sectionId}`,
      subject: "section",
    }));
  })
  .post("/:id/delete", requireActive, (c) => {
    if (!deleteSection(c.var.user.id, c.req.param("id"))) return c.notFound();
    return c.redirect("/home");
  })
  .get("/:id/read", requireActive, (c) => {
    const sectionId = c.req.param("id");
    return c.html(r.render(Confirm, {
      title: "Mark section as read",
      active: "home",
      kind: "read",
      basePath: `/sections/${sectionId}`,
      subject: "section",
    }));
  })
  .post("/:id/read", requireActive, (c) => {
    const found = getSection(c.var.user.id, c.req.param("id"));
    if (!found) return c.notFound();
    markItemsInSectionAsRead(c.var.user.id, found.id);
    return  c.redirect(`/sections/${found.id}`);
  })
  // manual refresh: fetch the section's feeds, then come back with fresh items
  .post("/:id/refresh", requireActive, async (c) => {
    const found = getSection(c.var.user.id, c.req.param("id"));
    if (!found) return c.notFound();
    await refreshSectionFeeds(found.id);
    return c.redirect(`/sections/${found.id}`);
  })
  // the reading view
  .get("/:id", requireActive, async (c) => {
    const found = getSection(c.var.user.id, c.req.param("id"));
    if (!found) return c.notFound();
    const items = toViewItems(listSectionItems(c.var.user.id, found.id));
    return c.html(r.render(Section, {
      title: found.name,
      section: { id: found.id, name: found.name, unread: found.unread },
      items,
      banner: await bannerFor(c.var.user.id),
    }));
  });