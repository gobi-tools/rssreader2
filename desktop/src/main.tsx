import { render } from "preact";
import { invoke } from "@tauri-apps/api/core";
import {
  createApp,
  type HttpFetcher,
  type SpikePage,
} from "../../src/app-factory.js";
import { db, migrate } from "./db.js";
import "./style.css";

const root = document.getElementById("root")!;

const httpFetch: HttpFetcher = (url, init) =>
  invoke("http_fetch", { url, headers: init?.headers ?? {} });

const app = createApp(
  db,
  (c, page, status) => c.json(page, status),
  httpFetch,
);

function SpikeHome(props: SpikePage) {
  return (
    <main class="shell">
      <header class="hero">
        <p class="eyebrow">Tauri 2 vertical slice</p>
        <h1>RSS Folio</h1>
        <p>
          Hono in the webview · Drizzle over Rust SQLite · Rust HTTP feed fetch.
        </p>
      </header>

      <section class="card">
        <h2>Add a feed</h2>
        <form method="post" action="/feeds">
          <label>
            Feed URL
            <input
              name="url"
              type="url"
              required
              placeholder="https://example.com/feed.xml"
              value={props.url ?? ""}
            />
          </label>
          <button type="submit">Fetch &amp; save</button>
        </form>
        {props.formError && <p class="error">{props.formError}</p>}
      </section>

      <section class="card">
        <h2>Saved feeds ({props.feeds.length})</h2>
        {props.feeds.length === 0 ? (
          <p class="muted">
            No feeds yet. Add one above; it will be fetched by Rust, parsed in
            TypeScript, and stored through Drizzle.
          </p>
        ) : (
          <ul class="feeds">
            {props.feeds.map((feed) => (
              <li key={feed.id}>
                <strong>{feed.title ?? "Untitled feed"}</strong>
                <span class="url">{feed.url}</span>
                {feed.siteUrl && <span class="site">{feed.siteUrl}</span>}
                {feed.lastFetchedAt && (
                  <small>Fetched {new Date(feed.lastFetchedAt).toLocaleString()}</small>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

let visits = 0;

async function visit(url: string, init?: RequestInit, push = true): Promise<void> {
  const response = await app.request(url, init);
  const location = response.headers.get("location");
  if (location) return visit(location, undefined, push);
  if (!response.ok && response.status !== 422) {
    throw new Error(`${url}: ${response.status}`);
  }

  const page = (await response.json()) as SpikePage;
  if (push && !init) history.pushState(null, "", url);
  document.title = page.title;
  root.replaceChildren();
  render(<SpikeHome key={++visits} {...page} />, root);
  window.scrollTo(0, 0);
}

const showError = (error: unknown) => {
  console.error(error);
  root.replaceChildren();
  render(
    <main class="shell">
      <section class="card">
        <h2>Spike error</h2>
        <pre class="error">{String(error)}</pre>
      </section>
    </main>,
    root,
  );
};

document.addEventListener("click", (event) => {
  const anchor = (event.target as Element).closest("a");
  const href = anchor?.getAttribute("href");
  if (!href?.startsWith("/")) return;
  event.preventDefault();
  visit(href).catch(showError);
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

async function start() {
  await migrate();
  await visit("/", undefined, false);
}

start().catch(showError);
