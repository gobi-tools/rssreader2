import { render } from "preact";
import { invoke } from "@tauri-apps/api/core";
import { Hono } from "hono";
import { createRoutes } from "../../src/app-factory.js";
import { refreshFeeds } from "../../src/feeds.js";
import { resolveHttpUrl } from "../../src/url.js";
import { db, migrate } from "./db.js";
import Home from "../../src/frontend/pages/Home.js";
import Feeds from "../../src/frontend/pages/Feeds.js";
import AddFeed from "../../src/frontend/pages/AddFeed.js";
import Feed from "../../src/frontend/pages/Feed.js";
import Confirm from "../../src/frontend/pages/Confirm.js";
import AddSection from "../../src/frontend/pages/AddSection.js";
import Section from "../../src/frontend/pages/Section.js";
import Profile from "../../src/frontend/pages/Profile.js";
import "../../res/theme.default.min.css";
import "../../res/theme.reader.css";
import "../../res/custom.css";

const root = document.getElementById("root")!;
function showFatal(error: unknown) {
  const message = error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error);
  console.error("DESKTOP FATAL", error);
  root.replaceChildren();
  const pre = document.createElement("pre");
  pre.className = "error";
  pre.style.whiteSpace = "pre-wrap";
  pre.textContent = message;
  root.append(pre);
}
window.addEventListener("error", (event) => showFatal(event.error ?? event.message));
window.addEventListener("unhandledrejection", (event) => showFatal(event.reason));
void invoke("write_log", { message: "main module loaded" }).catch(() => {});

const localUser = {
  id: "local",
  email: "local@rssfolio.desktop",
  name: "Local user",
};

const httpFetch = (url: string, init?: { headers?: Record<string, string> }) =>
  invoke<{
    url: string;
    status: number;
    statusText: string;
    headers: Record<string, string>;
    body: string;
  }>("http_fetch", { url, headers: init?.headers ?? {} });

const deps = {
  db,
  render: (c: any, page: string, props: Record<string, unknown>, status?: number) =>
    c.json({ page, ...props }, status),
  fetch: httpFetch,
  requireAuth: async (c: any, next: () => Promise<void>) => {
    c.set("user", localUser);
    await next();
  },
  transaction: async (fn: () => Promise<any>) => fn(),
  mode: "desktop" as const,
};

let routes: ReturnType<typeof createRoutes>;
try {
  routes = createRoutes(deps as any);
  void invoke("write_log", { message: "routes created" }).catch(() => {});
} catch (error) {
  showFatal(error);
  throw error;
}
type DesktopEnv = { Variables: { user: typeof localUser } };
const app = new Hono<DesktopEnv>();
app.use("*", async (c, next) => {
  c.set("user", localUser);
  await next();
});
app.get("/", (c) => c.redirect("/home", 302));
app.route("/", routes);

const pages: Record<string, any> = {
  Home,
  Feeds,
  AddFeed,
  Feed,
  Confirm,
  AddSection,
  Section,
  Profile,
};

let visits = 0;

async function visit(url: string, init?: RequestInit, push = true): Promise<void> {
  const response = await app.request(url, init);
  const redirect = response.headers.get("location");
  if (redirect) {
    if (redirect.startsWith("/") && !redirect.startsWith("//")) {
      return visit(redirect, undefined, push);
    }
    const externalUrl = resolveHttpUrl(redirect, window.location.href);
    if (!externalUrl) throw new Error(`Blocked redirect: ${redirect}`);
    await invoke("open_external", { url: externalUrl });
    return;
  }
  if (!response.ok && response.status !== 422) {
    throw new Error(`${url}: ${response.status}`);
  }

  const payload = (await response.json()) as { page: keyof typeof pages } & Record<string, unknown>;
  const { page, ...props } = payload;
  const Component = pages[page];
  if (!Component) throw new Error(`Unknown page: ${String(page)}`);
  if (push && !init) history.pushState(null, "", url);
  document.title = String(props.title ?? "RSS Folio");
  root.replaceChildren();
  render(<Component key={++visits} {...props} />, root);
  window.scrollTo(0, 0);
}

const showError = (error: unknown) => {
  console.error(error);
  root.replaceChildren();
  render(
    <main>
      <section>
        <h2>Desktop error</h2>
        <pre class="error">{String(error)}</pre>
      </section>
    </main>,
    root,
  );
};

document.addEventListener("click", (event) => {
  const anchor = (event.target as Element).closest("a");
  const href = anchor?.getAttribute("href");
  if (!href) return;
  if (href.startsWith("/") && !href.startsWith("//")) {
    event.preventDefault();
    visit(href).catch(showError);
    return;
  }
  event.preventDefault();
  const externalUrl = resolveHttpUrl(href, window.location.href);
  if (!externalUrl) return;
  invoke("open_external", { url: externalUrl }).catch(showError);
});

document.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.target as HTMLFormElement;
  const action = form.getAttribute("action") ?? "/";
  const data = new FormData(form);
  const request =
    form.method.toLowerCase() === "post"
      ? visit(action, { method: "POST", body: data })
      : visit(`${action}?${new URLSearchParams([...data].map(([k, v]) => [k, String(v)]))}`);
  request.catch(showError);
});

window.addEventListener("popstate", () => {
  visit(location.pathname + location.search, undefined, false).catch(showError);
});

async function ensureLocalUser() {
  const now = new Date().toISOString();
  await db
    .prepare(
      "insert into user (id, name, email, email_verified, image, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?) on conflict(id) do nothing",
    )
    .bind(localUser.id, localUser.name, localUser.email, 0, null, now, now)
    .run();
}

async function start() {
  await invoke("write_log", { message: "start: migrating" });
  await migrate();
  await invoke("write_log", { message: "start: migrated" });
  await ensureLocalUser();
  await invoke("write_log", { message: "start: local user ensured" });
  void refreshFeeds(db, httpFetch).catch(async (error) => { await invoke("write_log", { message: `refresh failed: ${String(error)}` }).catch(() => {}); console.error("initial refresh failed", error); });
  await invoke("write_log", { message: "start: visiting home" });
  await visit("/home", undefined, false);
  await invoke("write_log", { message: "start: done" });
}

start().catch(async (error) => { await invoke("write_log", { message: `start failed: ${String(error)}` }).catch(() => {}); showFatal(error); });
