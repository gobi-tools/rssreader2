import { Hono, type Context, type MiddlewareHandler } from "hono";
import listFeedsQuery from "./db/queries/feeds/list_feeds.sql";
import { createHomeRoutes } from "./routes/home.js";
import { createFeedsRoutes } from "./routes/feeds.js";
import { createSectionsRoutes } from "./routes/sections.js";
import { createItemsRoutes } from "./routes/items.js";
import { createProfileRoutes } from "./routes/profile.js";

export type AppDb = Parameters<typeof listFeedsQuery.run>[0];

export type HttpFetchResponse = {
  url: string;
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
};

export type HttpFetcher = (
  url: string,
  init?: { headers?: Record<string, string>; signal?: AbortSignal },
) => Promise<HttpFetchResponse>;

export type PageName =
  | "Home"
  | "Feeds"
  | "AddFeed"
  | "Feed"
  | "Confirm"
  | "AddSection"
  | "Section"
  | "Profile"
  | "Login"
  | "Register";

export type PageProps = Record<string, unknown>;

export type AppUser = {
  id: string;
  email: string;
  name?: string | null;
};

export type AppEnv = {
  Variables: {
    user: AppUser | null;
  };
};

export type Render = (
  c: Context<AppEnv>,
  page: PageName,
  props: PageProps,
  status?: number,
) => Response;

export type AppDeps = {
  db: AppDb;
  render: Render;
  fetch: HttpFetcher;
  requireAuth: MiddlewareHandler<AppEnv>;
  transaction: <T>(fn: () => Promise<T>) => Promise<T>;
  mode: "web" | "desktop";
};

export function createRoutes(deps: AppDeps) {
  const routes = new Hono<AppEnv>();

  routes.route("/home", createHomeRoutes(deps));
  routes.route("/feeds", createFeedsRoutes(deps));
  routes.route("/sections", createSectionsRoutes(deps));
  routes.route("/items", createItemsRoutes(deps));
  routes.route("/profile", createProfileRoutes(deps));

  return routes;
}
