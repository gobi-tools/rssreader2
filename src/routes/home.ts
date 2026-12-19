import { Hono } from "hono";
import { requireActive, type AuthedEnv } from "../middleware/session.js";
import { listSections } from "../sections.js";
import { bannerFor } from "../billing/store.js";
import r from '../frontend/react-srv.js';
import Home from "../frontend/pages/Home.js";

export const homeRoutes = new Hono<AuthedEnv>()
  .get('/', requireActive, async (c) => {
      const sections = await listSections(c.var.user.id);
      return c.html(r.render(Home, {
        title: "Home",
        sections,
        banner: await bannerFor(c.var.user.id),
      }));
  });
