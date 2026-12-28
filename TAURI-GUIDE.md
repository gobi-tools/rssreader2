# Add a Tauri 2 desktop app to an existing TypeScript web app

Instructions for an AI coding agent. Goal: ship an existing web app as a small desktop app that **shares its
TypeScript business logic**, without bundling Node or Chromium.

This was done for a Hono + Zod + SQLite + React app: a 4.3 MB macOS app, about 2 MB as a `.dmg`. The code below comes
from that project (December 2026: Tauri 2.13, Rust 1.95, Vite 8, React 19, Hono 5, Reylo 0.13). Check current versions.

**Not verified there:** Windows, Linux, Intel Macs, code signing, auto-update, database drivers other than Reylo.

## 1. Decide whether this approach fits

The backend runs *inside the webview*, so it must run without Node. Read the app's server code, then choose:

| Situation | Do this |
| --- | --- |
| Handlers take a `Request` and return a `Response` (Hono and similar), with few Node imports | Follow this guide |
| No backend, or it only calls a remote API | Sections 2, 4 and 8. Skip the database and in-process parts |
| Depends on Node-only packages, native addons, or a Node-bound framework (Express, NestJS) | Stop and ask. Options: port the routes, or bundle Node as a sidecar (the Node binary alone was 117 MB) |

Ask the user, if they haven't said:
1. Which operating systems?
2. Is data local, remote, or synced between the two? This shapes the schema, so settle it early.
3. Must work continue while the window is closed? If so, some of it may have to be written in Rust.

## 2. Check the tools

- Rust, through `rustup`. The current `tauri` crate states its minimum version; if the user's is older, pin a newer one
  in `desktop/src-tauri/rust-toolchain.toml` rather than changing their default.
- macOS: Xcode Command Line Tools. Windows and Linux: follow https://v2.tauri.app/start/prerequisites/.
- If the project isn't in version control, back up any file you will restructure.

## 3. Separate the app from its platform

Do this first, and confirm the web app still works before adding Tauri.

Move routes, validation and queries into a module exporting a factory. The platform supplies the database and the
rendering:

```ts
// src/app.ts: must not import Node, a server-rendering library, or Tauri, even indirectly
export type Render = (c: Context, props: HomeProps, status?: 200 | 422) => Response;
export function createApp(db: SqliteClient, render: Render) {
  const app = new Hono();
  app.get("/", async (c) => render(c, await loadHome(db)));
  return app;
}
```

- Web: `createApp(nodeDb, (c, props, status) => c.html(renderToHtml(Home, props), status))`
- Desktop: `createApp(bridgeDb, (c, props, status) => c.json(props, status))`, and the window renders the props.

With several pages, include a page name in the JSON and pick the component from a map. If the app is already a JSON
API plus a client-side UI, no `render` is needed: send the UI's API calls to `app.request()`.

Replace anything that is Node-only in shared code: `process.env`, `fs`, `Buffer`, `node:crypto`, synchronous database
calls, and manual `begin`/`commit` (see section 6).

## 4. Create the Tauri project

```
desktop/
  package.json  vite.config.ts  tsconfig.json  index.html  .gitignore
  src/          main.tsx  db.ts  d1.ts
  src-tauri/
    Cargo.toml  build.rs  tauri.conf.json  rust-toolchain.toml
    src/main.rs
    icons/
```

The smallest Tauri app that builds is `Cargo.toml`, `build.rs`, `tauri.conf.json`, `src/main.rs`, `icons/icon.png` and
an HTML file. The icon and `build.rs` are both required.

```sh
cd desktop
npm install -D @tauri-apps/cli@2 vite @vitejs/plugin-react
npm install @tauri-apps/api@2
npx tauri icon path/to/square-1024.png     # writes src-tauri/icons; the android and ios folders can go
```

`.gitignore`: `node_modules`, `dist`, `src-tauri/target`, `src-tauri/gen`. Commit `Cargo.lock`.

`package.json` scripts:

```json
{
  "dev": "tauri dev",
  "build": "CI=true tauri build",
  "web:dev": "vite",
  "web:build": "vite build"
}
```

`CI=true` stops Tauri scripting Finder to lay out the macOS installer window. Without it, the `.dmg` step fails with
"Not authorised to send Apple events to Finder" unless the terminal has that permission. The `--ci` flag did not help.
The syntax is Unix-only: on Windows run `npx tauri build`.

`src-tauri/build.rs`:

```rust
fn main() { tauri_build::build() }
```

`src-tauri/Cargo.toml`. `resolver = "3"` matters: without it Cargo may choose dependencies that need a newer Rust.

```toml
[package]
name = "my-app"
version = "0.1.0"
edition = "2021"
rust-version = "1.95"
resolver = "3" # only pick dependency versions that support rust-version

[build-dependencies]
tauri-build = { version = "2", features = [] }

[dependencies]
tauri = { version = "2", features = [] }
serde = { version = "1", features = ["derive"] }
serde_json = { version = "1", features = ["preserve_order"] }
rusqlite = { version = "0.44", features = ["bundled"] }

[profile.release]
opt-level = "s"
lto = true
codegen-units = 1
panic = "abort"
strip = true
```

`src-tauri/tauri.conf.json`. Change the name and identifier. The identifier also names the user's data folder, so
don't change it after release.

```json
{
  "$schema": "https://schema.tauri.app/config/2",
  "productName": "My App",
  "version": "0.1.0",
  "identifier": "com.example.my-app",
  "build": {
    "beforeDevCommand": "npm run web:dev",
    "devUrl": "http://localhost:5173",
    "beforeBuildCommand": "npm run web:build",
    "frontendDist": "../dist"
  },
  "app": {
    "windows": [{ "title": "My App", "width": 960, "height": 760 }],
    "security": {
      "csp": "default-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; connect-src ipc: http://ipc.localhost"
    }
  },
  "bundle": {
    "active": true,
    "targets": "all",
    "icon": ["icons/32x32.png", "icons/128x128.png", "icons/icon.icns", "icons/icon.ico"]
  }
}
```

`src-tauri/capabilities/` is only needed to grant Tauri plugin permissions. The app's own commands worked with none
granted. Add only the permissions a feature needs.

`vite.config.ts`: use the same file-type plugins as the web app, keep the port equal to `devUrl`, and allow the parent
folder because shared code lives outside `desktop/`:

```ts
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 5173, strictPort: true, fs: { allow: [".."] } },
  build: { target: "es2023" },
});
```

## 5. The Rust side: a generic SQLite bridge

`src-tauri/src/main.rs`. Keep it free of business logic, so new features need no Rust. It stores a real `app.db` in the
operating system's app-data folder.

```rust
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! A generic SQLite bridge. All business logic lives in TypeScript (../../src).

use std::sync::Mutex;

use rusqlite::{ffi, params_from_iter, types::Value as Sql, types::ValueRef, Connection};
use serde::Deserialize;
use serde_json::{Map, Value as Json};
use tauri::{Manager, State};

struct Db(Mutex<Connection>);

type Rows = Vec<Map<String, Json>>;

#[derive(Deserialize)]
struct Statement {
    sql: String,
    params: Vec<Json>,
}

#[derive(Deserialize)]
struct Migration {
    name: String,
    sql: String,
}

/// Formats errors as Cloudflare D1 does, which is how Reylo reads their codes.
fn d1_error(e: rusqlite::Error) -> String {
    if let rusqlite::Error::SqliteFailure(code, message) = &e {
        let message = message.clone().unwrap_or_else(|| code.to_string());
        let extended = match code.extended_code.into() {
            ffi::SQLITE_CONSTRAINT_FOREIGNKEY => "SQLITE_CONSTRAINT_FOREIGNKEY",
            ffi::SQLITE_CONSTRAINT_UNIQUE => "SQLITE_CONSTRAINT_UNIQUE",
            ffi::SQLITE_CONSTRAINT_PRIMARYKEY => "SQLITE_CONSTRAINT_PRIMARYKEY",
            ffi::SQLITE_CONSTRAINT_NOTNULL => "SQLITE_CONSTRAINT_NOTNULL",
            ffi::SQLITE_CONSTRAINT_CHECK => "SQLITE_CONSTRAINT_CHECK",
            _ => return message,
        };
        return format!("D1_ERROR: {message}: SQLITE_CONSTRAINT (extended: {extended})");
    }
    e.to_string()
}

fn to_sql(value: Json) -> Result<Sql, String> {
    Ok(match value {
        Json::Null => Sql::Null,
        Json::Bool(b) => Sql::Integer(b.into()),
        Json::Number(n) => match n.as_i64() {
            Some(i) => Sql::Integer(i),
            None => Sql::Real(n.as_f64().ok_or("number out of range")?),
        },
        Json::String(s) => Sql::Text(s),
        // The shim sends bytes as an array of numbers.
        bytes @ Json::Array(_) => {
            Sql::Blob(serde_json::from_value(bytes).map_err(|e| e.to_string())?)
        }
        Json::Object(_) => return Err("cannot bind an object".into()),
    })
}

fn to_json(value: ValueRef) -> Json {
    match value {
        ValueRef::Null => Json::Null,
        ValueRef::Integer(i) => i.into(),
        ValueRef::Real(f) => f.into(),
        ValueRef::Text(t) => String::from_utf8_lossy(t).into(),
        ValueRef::Blob(b) => b.into(),
    }
}

fn query(conn: &Connection, sql: &str, params: Vec<Json>) -> Result<Rows, String> {
    let params = params.into_iter().map(to_sql).collect::<Result<Vec<_>, _>>()?;
    let mut statement = conn.prepare_cached(sql).map_err(d1_error)?;
    let names: Vec<String> = statement.column_names().into_iter().map(String::from).collect();
    let rows = statement
        .query_map(params_from_iter(params), |row| {
            names
                .iter()
                .enumerate()
                .map(|(i, name)| Ok((name.clone(), to_json(row.get_ref(i)?))))
                .collect()
        })
        .map_err(d1_error)?;
    rows.collect::<Result<_, _>>().map_err(d1_error)
}

/// Runs statements in one transaction and returns each one's rows.
#[tauri::command(async)]
fn db_run(db: State<Db>, statements: Vec<Statement>) -> Result<Vec<Rows>, String> {
    let mut conn = db.0.lock().map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(d1_error)?;
    let results = statements
        .into_iter()
        .map(|s| query(&tx, &s.sql, s.params))
        .collect::<Result<_, _>>()?;
    tx.commit().map_err(d1_error)?;
    Ok(results)
}

/// Runs the migrations this database hasn't had yet, in one transaction.
#[tauri::command(async)]
fn db_migrate(db: State<Db>, migrations: Vec<Migration>) -> Result<Vec<String>, String> {
    let mut conn = db.0.lock().map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(d1_error)?;
    tx.execute_batch("create table if not exists _migrations (name text primary key) strict")
        .map_err(d1_error)?;
    let mut ran = vec![];
    for m in migrations {
        let new = tx
            .execute("insert or ignore into _migrations (name) values (?1)", [&m.name])
            .map_err(d1_error)?;
        if new == 1 {
            tx.execute_batch(&m.sql).map_err(|e| format!("{}: {}", m.name, d1_error(e)))?;
            ran.push(m.name);
        }
    }
    tx.commit().map_err(d1_error)?;
    Ok(ran)
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let conn = Connection::open(dir.join("app.db"))?;
            conn.execute_batch("pragma journal_mode = wal; pragma foreign_keys = on;")?;
            app.manage(Db(Mutex::new(conn)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![db_run, db_migrate])
        .run(tauri::generate_context!())
        .expect("failed to start the app");
}
```

## 6. The TypeScript side of the bridge

The client has the shape of Cloudflare D1's, because many SQL libraries accept D1 and D1 is asynchronous, as the bridge
is.

`src/d1.ts`:

```ts
/** The part of Cloudflare D1's client that Reylo uses, and checks for to recognise one. */
export type D1Result = { results: unknown[] };
export type D1Statement = {
  bind(...values: unknown[]): D1Statement;
  all(): Promise<D1Result>;
  first(): Promise<unknown>;
};
export type D1Client = {
  prepare(sql: string): D1Statement;
  /** Runs every statement in one transaction: all of them, or none. */
  batch(statements: D1Statement[]): Promise<D1Result[]>;
};
```

`src/db.ts`. Point the glob at the project's migrations; they must sort into order by file name.

```ts
import { invoke } from "@tauri-apps/api/core";
import type { D1Client, D1Result, D1Statement } from "./d1.ts";

// Reylo recognises clients by shape. This one has Cloudflare D1's, and hands finished SQL
// to the generic `db_run` command in src-tauri/src/main.rs.
class Statement implements D1Statement {
  readonly sql: string;
  readonly values: unknown[];
  constructor(sql: string, values: unknown[] = []) {
    this.sql = sql;
    this.values = values;
  }
  bind(...values: unknown[]) {
    return new Statement(this.sql, values);
  }
  async all() {
    return (await run([this]))[0]!;
  }
  async first() {
    return (await this.all()).results[0] ?? null;
  }
}

async function run(statements: Statement[]): Promise<D1Result[]> {
  try {
    const sets = await invoke<unknown[][]>("db_run", {
      statements: statements.map(({ sql, values }) => ({
        sql,
        params: values.map((v) => (v instanceof Uint8Array ? [...v] : v)),
      })),
    });
    return sets.map((results) => ({ results }));
  } catch (message) {
    throw new Error(String(message)); // invoke rejects with a bare string
  }
}

export const db: D1Client = {
  prepare: (sql) => new Statement(sql),
  batch: (statements) => run(statements as Statement[]),
};

// The same migration files the web app uses, bundled as text.
const files = import.meta.glob<string>("../../migrations/*.sql", {
  query: "?raw",
  import: "default",
  eager: true,
});

export const migrate = () =>
  invoke<string[]>("db_migrate", {
    migrations: Object.entries(files)
      .map(([path, sql]) => ({ name: path.split("/").at(-1)!, sql }))
      .sort((a, b) => (a.name < b.name ? -1 : 1)),
  });
```

- **Transactions:** each `db_run` call is its own transaction, so `begin` and `commit` can't span calls. Use `batch()`.
  If a later write needs an ID from an earlier one, express it in SQL or add a dedicated Rust command.
- **Reylo:** it picks a driver from the client's shape. Without `batch()` on the client and `first()` on statements it
  chooses a synchronous driver and fails with `all is not a function`.
- **Other libraries** (Drizzle's D1 driver, for example) may call D1 methods missing here, such as `raw()` or `run()`.
  Read the library's D1 driver and implement what it calls.
- **Large integers** beyond 2^53 lose precision crossing the bridge. Store them as text.

## 7. The window: call the app in-process

`src/main.tsx`, for an app built on ordinary links and forms. It does what a browser would: follows links, submits
forms, follows redirects and handles Back.

```tsx
// Desktop entry point: the same Hono app as the web, called in-process instead of over HTTP.
import { createRoot } from "react-dom/client";
import "./theme.css";
import { createApp } from "../../src/app.ts";
import Home from "../../src/views/pages/Home.tsx";
import type { HomeProps } from "../../src/views/types.ts";
import { db, migrate } from "./db.ts";

const root = createRoot(document.getElementById("root")!);
const app = createApp(db, (c, props, status) => c.json(props, status));

let visits = 0;

/** Sends a request to the app and shows the page it answers with, as a browser would. */
async function visit(url: string, init?: RequestInit, push = true) {
  const response = await app.request(url, init);
  const location = response.headers.get("location");
  if (location) return visit(location);
  if (!response.ok && response.status !== 422) throw new Error(`${url}: ${response.status}`);

  const props: HomeProps = await response.json();
  if (push && !init) history.pushState(null, "", url);
  // A new key per visit resets form and toggle state, like a full page load.
  root.render(<Home key={++visits} {...props} />);
  window.scrollTo(0, 0);
}

const showError = (error: unknown) => {
  console.error(error);
  root.render(<p className="error">{String(error)}</p>);
};

document.addEventListener("click", (event) => {
  const href = (event.target as Element).closest("a")?.getAttribute("href");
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
    form.method === "post"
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
```

`index.html` needs `<main id="root"></main>` and `<script type="module" src="/src/main.tsx"></script>`.

Extend it if the app uses `target="_blank"`, external links (open them in the system browser), file downloads, cookies,
or submit buttons with a `name`.

## 8. Things that break

| Symptom | Cause and fix |
| --- | --- |
| Styles or fonts missing | The security policy blocks CDNs, and they'd fail offline. Bundle CSS and fonts locally, and check the CSS for `@import url(...)` |
| `CSP script-src eval` from Zod | Harmless. To silence it, call `z.config({ jitless: true })` in a module imported before any schema |
| Vite dev: `Failed to resolve import ".../migrations"` | Reylo's plugin watches that folder. Add a `serve`-only plugin with `enforce: "pre"` whose `resolveId` returns that exact path unchanged |
| Requests to other sites fail | CORS applies in a webview. Fetch through Rust, for example with Tauri's HTTP plugin limited to the hosts needed |
| `error: rustc X is not supported by the following package` | Set `rust-version` and `resolver = "3"`, delete `Cargo.lock`, rebuild |

**Security:** `db_run` runs any SQL the window sends. Any script injected into the page therefore controls the
database. Never render untrusted HTML without sanitising it, never load remote pages in this window, and keep the
security policy strict.

## 9. Verify before saying it works

Type-checking isn't enough: in the original project the types passed while the database client failed at runtime.

1. Re-test the web app after section 3.
2. Type-check both apps.
3. Run `npm run dev` and `npm run build`. Read the real exit codes: piping through `tail` hides failures.
4. Test in the real webview, not only Chrome. macOS uses WebKit, Windows uses Chromium-based WebView2, Linux uses
   WebKitGTK. One method: build a copy with a different identifier
   (`npx tauri build --config '{"identifier":"..."}'`) and an extra script in its `dist`. The script clicks through the
   app and saves results with `db_run`; read them with `sqlite3`. Delete the copy and its data folder afterwards.
5. Cover: first launch with an empty database, second launch, every form including invalid input, a constraint error, a
   batch that must roll back, Back, and use without a network connection.
6. Measure the app and report its size.

On macOS the data is in `~/Library/Application Support/<identifier>/`. Don't delete a folder there unless you created it.

## 10. Tell the user

- What was tested, and on which operating systems.
- Builds target the machine they run on. Build on each operating system, for example in CI.
- An unsigned app will be blocked or trigger warnings on other people's computers. Distribution needs signing, plus
  notarization on macOS.
- `src-tauri/target` can reach a few GB and is safe to delete.
