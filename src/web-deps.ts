import { db, transaction } from "./db/client.js";
import { requireAuth } from "./middleware/session.js";
import Home from "./frontend/pages/Home.js";
import Feeds from "./frontend/pages/Feeds.js";
import AddFeed from "./frontend/pages/AddFeed.js";
import Feed from "./frontend/pages/Feed.js";
import Confirm from "./frontend/pages/Confirm.js";
import AddSection from "./frontend/pages/AddSection.js";
import Section from "./frontend/pages/Section.js";
import Profile from "./frontend/pages/Profile.js";
import Login from "./frontend/pages/Login.js";
import Register from "./frontend/pages/Register.js";
import r from "./frontend/react-srv.js";
import type { AppDeps } from "./app-factory.js";

const components = {
  Home,
  Feeds,
  AddFeed,
  Feed,
  Confirm,
  AddSection,
  Section,
  Profile,
  Login,
  Register,
};

function render(
  c: any,
  page: keyof typeof components,
  props: Record<string, unknown>,
  status?: number,
) {
  return c.html(r.render(components[page], props), status);
}

export const webDeps: AppDeps = {
  db,
  render: render as AppDeps["render"],
  fetch: async (url, init) => {
    const res = await fetch(url, init as RequestInit);
    const headers: Record<string, string> = {};
    res.headers.forEach((value, key) => {
      headers[key] = value;
    });
    return {
      url: res.url,
      status: res.status,
      statusText: res.statusText,
      headers,
      body: await res.text(),
    };
  },
  requireAuth: requireAuth as unknown as AppDeps["requireAuth"],
  transaction,
  mode: "web",
};
