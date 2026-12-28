import { Context, Hono } from "hono";
import { requireAuth, type AuthedEnv } from "../middleware/session.js";
import { listFeeds, refreshSectionFeeds } from "../feeds.js";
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
  .get("/new", requireAuth, async (c) => {
    const feeds = await listFeeds(c.var.user.id);
    return c.html(r.render(AddSection, { ...addSectionProps(feeds), title: "New section" }));
  })
  .post("/", requireAuth, async (c) => {
    const { name, checked } = await readForm(c);
    let created;
    try {
      created = await createSection(c.var.user.id, name, checked);
    } catch (error) {
      if (!(error instanceof SectionError)) throw error;
      const feeds = await listFeeds(c.var.user.id);
      const props = {
        ...addSectionProps(feeds),
        title: "New section",
        name,
        checked,
        formError: error.message,
      };
      return c.html(r.render(AddSection, props), 422);
    }
    return c.redirect(`/sections/${created.id}`);
  })
  .get("/:id/edit", requireAuth, async (c) => {
    const id = c.req.param("id");
    const found = await getSection(c.var.user.id, id);
    if (!found) return c.notFound();
    const feeds = await listFeeds(c.var.user.id);
    const props = {
      ...addSectionProps(feeds, id),
      title: found.name,
      name: found.name,
      checked: found.checked,
    };
    return c.html(r.render(AddSection, props));
  })
  .post("/:id", requireAuth, async (c) => {
    const id = c.req.param("id");
    const { name, checked } = await readForm(c);
    try {
      if (!(await updateSection(c.var.user.id, id, name, checked))) return c.notFound();
    } catch (error) {
      if (!(error instanceof SectionError)) throw error;
      const feeds = await listFeeds(c.var.user.id);
      const found = await getSection(c.var.user.id, id);
      const props = {
        ...addSectionProps(feeds, id),
        title: found?.name ?? "Edit section",
        name,
        checked,
        formError: error.message,
      };
      return c.html(r.render(AddSection, props), 422);
    }
    return c.redirect(`/sections/${id}`);
  })
  .get("/:id/delete", requireAuth, (c) => {
    const sectionId = c.req.param("id");
    return c.html(r.render(Confirm, {
      title: "Delete section",
      active: "home",
      kind: "delete",
      basePath: `/sections/${sectionId}`,
      subject: "section",
    }));
  })
  .post("/:id/delete", requireAuth, async (c) => {
    if (!(await deleteSection(c.var.user.id, c.req.param("id")))) return c.notFound();
    return c.redirect("/home");
  })
  .get("/:id/read", requireAuth, (c) => {
    const sectionId = c.req.param("id");
    return c.html(r.render(Confirm, {
      title: "Mark section as read",
      active: "home",
      kind: "read",
      basePath: `/sections/${sectionId}`,
      subject: "section",
    }));
  })
  .post("/:id/read", requireAuth, async (c) => {
    const found = await getSection(c.var.user.id, c.req.param("id"));
    if (!found) return c.notFound();
    await markItemsInSectionAsRead(c.var.user.id, found.id);
    return  c.redirect(`/sections/${found.id}`);
  })
  // manual refresh: fetch the section's feeds, then come back with fresh items
  .post("/:id/refresh", requireAuth, async (c) => {
    const found = await getSection(c.var.user.id, c.req.param("id"));
    if (!found) return c.notFound();
    await refreshSectionFeeds(found.id);
    return c.redirect(`/sections/${found.id}`);
  })
  // the reading view
  .get("/:id", requireAuth, async (c) => {
    const found = await getSection(c.var.user.id, c.req.param("id"));
    if (!found) return c.notFound();
    const items = toViewItems(await listSectionItems(c.var.user.id, found.id));
    return c.html(r.render(Section, { title: found.name, section: { id: found.id, name: found.name, unread: found.unread }, items }));
  });