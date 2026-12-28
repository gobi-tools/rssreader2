import { Context, Hono } from "hono";
import type { AppDeps, AppEnv } from "../app-factory.js";
import { listFeeds, refreshSectionFeeds } from "../feeds.js";
import AddSection, { type SectionFeedProp } from "../frontend/pages/AddSection.js";
import { createSection, deleteSection, getSection, SectionError, updateSection } from "../sections.js";
import { listSectionItems, markItemsInSectionAsRead, toViewItems } from "../items.js";
import Section from "../frontend/pages/Section.js";
import Confirm from "../frontend/pages/Confirm.js";

async function readForm(c: Context) {
  const body = await c.req.parseBody({ all: true });
  return {
    name: String(body.name ?? ""),
    checked: [body.subscriptionIds ?? []].flat().map(String),
  };
}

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

export function createSectionsRoutes(deps: AppDeps) {
  const routes = new Hono<AppEnv>();

  routes.get("/new", deps.requireAuth, async (c) => {
    const feeds = await listFeeds(deps.db, c.var.user!.id);
    return deps.render(c, "AddSection", {
      ...addSectionProps(feeds),
      title: "New section",
    });
  });

  routes.post("/", deps.requireAuth, async (c) => {
    const { name, checked } = await readForm(c);
    let created;
    try {
      created = await createSection(deps.db, c.var.user!.id, name, checked, deps.transaction);
    } catch (error) {
      if (!(error instanceof SectionError)) throw error;
      const feeds = await listFeeds(deps.db, c.var.user!.id);
      return deps.render(
        c,
        "AddSection",
        {
          ...addSectionProps(feeds),
          title: "New section",
          name,
          checked,
          formError: error.message,
        },
        422,
      );
    }
    return c.redirect(`/sections/${created.id}`);
  });

  routes.get("/:id/edit", deps.requireAuth, async (c) => {
    const id = c.req.param("id");
    const found = await getSection(deps.db, c.var.user!.id, id);
    if (!found) return c.notFound();
    const feeds = await listFeeds(deps.db, c.var.user!.id);
    return deps.render(c, "AddSection", {
      ...addSectionProps(feeds, id),
      title: found.name,
      name: found.name,
      checked: found.checked,
    });
  });

  routes.post("/:id", deps.requireAuth, async (c) => {
    const id = c.req.param("id");
    const { name, checked } = await readForm(c);
    try {
      if (!(await updateSection(deps.db, c.var.user!.id, id, name, checked, deps.transaction))) {
        return c.notFound();
      }
    } catch (error) {
      if (!(error instanceof SectionError)) throw error;
      const feeds = await listFeeds(deps.db, c.var.user!.id);
      const found = await getSection(deps.db, c.var.user!.id, id);
      return deps.render(
        c,
        "AddSection",
        {
          ...addSectionProps(feeds, id),
          title: found?.name ?? "Edit section",
          name,
          checked,
          formError: error.message,
        },
        422,
      );
    }
    return c.redirect(`/sections/${id}`);
  });

  routes.get("/:id/delete", deps.requireAuth, (c) => {
    const sectionId = c.req.param("id");
    return deps.render(c, "Confirm", {
      title: "Delete section",
      active: "home",
      kind: "delete",
      basePath: `/sections/${sectionId}`,
      subject: "section",
    });
  });

  routes.post("/:id/delete", deps.requireAuth, async (c) => {
    if (!(await deleteSection(deps.db, c.var.user!.id, c.req.param("id")))) return c.notFound();
    return c.redirect("/home");
  });

  routes.get("/:id/read", deps.requireAuth, (c) => {
    const sectionId = c.req.param("id");
    return deps.render(c, "Confirm", {
      title: "Mark section as read",
      active: "home",
      kind: "read",
      basePath: `/sections/${sectionId}`,
      subject: "section",
    });
  });

  routes.post("/:id/read", deps.requireAuth, async (c) => {
    const found = await getSection(deps.db, c.var.user!.id, c.req.param("id"));
    if (!found) return c.notFound();
    await markItemsInSectionAsRead(deps.db, c.var.user!.id, found.id);
    return c.redirect(`/sections/${found.id}`);
  });

  routes.post("/:id/refresh", deps.requireAuth, async (c) => {
    const found = await getSection(deps.db, c.var.user!.id, c.req.param("id"));
    if (!found) return c.notFound();
    await refreshSectionFeeds(deps.db, found.id, deps.fetch);
    return c.redirect(`/sections/${found.id}`);
  });

  routes.get("/:id", deps.requireAuth, async (c) => {
    const found = await getSection(deps.db, c.var.user!.id, c.req.param("id"));
    if (!found) return c.notFound();
    const items = toViewItems(await listSectionItems(deps.db, c.var.user!.id, found.id));
    return deps.render(c, "Section", {
      title: found.name,
      section: { id: found.id, name: found.name, unread: found.unread },
      items,
    });
  });

  return routes;
}

