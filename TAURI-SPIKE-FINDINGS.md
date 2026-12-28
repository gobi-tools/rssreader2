# Tauri Desktop Spike — Phase 1 Findings

Date: 2026-12-28
Branch: `feat/download`
Status: Phase 1 vertical slice implemented and verified on Linux (Wayland). Nothing committed yet.

## Goal

Validate the tiny Tauri architecture from `TAURI-GUIDE.md` before refactoring the real app:

- No Node runtime, sidecar, Chromium, local HTTP server, or bundled browser.
- TypeScript keeps the business logic; Rust is only a thin infrastructure shell.
- Hono runs inside the Tauri webview via `app.request()`.
- Drizzle talks to SQLite through a generic async Rust bridge.
- Arbitrary RSS URLs are fetched from Rust so the webview is not blocked by CORS.
- Measure release size and identify problems before Phase 2.

## What was built

### Shared in-webview app

- `src/app-factory.ts`
  - Minimal platform-independent `createApp(db, render, httpFetch)` Hono factory.
  - `GET /` lists saved feeds through Drizzle.
  - `POST /feeds` validates a URL, fetches it with the injected HTTP fetcher, parses RSS/Atom/RDF/JSON with `feedsmith`, and upserts `feed` with Drizzle.
  - Returns JSON page props through the injected `render(c, page, status)` callback.
  - This is still a spike screen, not the real RSS Folio UI or full route set.

### Desktop shell (`desktop/`)

- Tauri 2 + Vite 8 + Preact 11 client.
- `desktop/src/main.tsx`
  - Creates the Hono app with the Drizzle D1 client, JSON renderer, and Tauri HTTP fetcher.
  - Intercepts forms/links and invokes `app.request()` in-process.
  - Renders a minimal spike page showing the saved feeds.
- `desktop/src/d1.ts`
  - D1-shaped async client over Tauri `invoke("db_run", ...)`.
  - Implements `prepare`, `bind`, `all`, `first`, `run`, `raw`, and `batch`.
  - Converts dates, `Uint8Array`, and `undefined` to wire-friendly values.
- `desktop/src/db.ts`
  - Creates Drizzle using `drizzle-orm/d1`.
  - Loads `drizzle/*.sql` migrations at build time with `import.meta.glob` and runs them through `db_migrate`.
- `desktop/src-tauri/src/main.rs`
  - `db_run`: executes statement lists in a transaction with bundled `rusqlite`; returns rows as ordered JSON objects.
  - `db_migrate`: tracks applied migrations in `_migrations` and executes new ones in a transaction.
  - `http_fetch`: blocking-free async fetch with `reqwest` + rustls; 15s timeout, 10 redirects, 5 MB response cap; returns status, final URL, headers, and body.
  - Formats common SQLite constraint failures in a D1-like shape.
- `desktop/src-tauri/Cargo.toml`
  - `rusqlite` with `bundled` SQLite.
  - `reqwest` with rustls and no compression features.
  - Release profile tuned with `opt-level = "z"`, LTO, one codegen unit, abort panics, and stripped symbols.
- `desktop/src-tauri/tauri.conf.json`
  - Stable identifier: `com.rssfolio.desktop`.
  - Production CSP: `default-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; connect-src 'self' ipc: http://ipc.localhost`.
  - Icons generated from the existing PWA icon.

## Verification

### Automated checks

- Root `npm run typecheck`: passed.
- Root `npm run build`: passed.
- Root `npm test`: 103 tests passed.
- Desktop `npm run typecheck`: passed.
- Desktop `npm run web:build`: passed.
- Desktop `CI=true tauri build`: passed and produced deb, rpm, pacman, and AppImage bundles.

### Real webview smoke test

The release binary was launched on Linux/Wayland and driven through its actual UI:

1. Home page rendered from Hono via `app.request()`.
2. All 8 existing Drizzle migrations ran through `db_migrate` and appeared in `_migrations`.
3. A feed URL (`http://127.0.0.1:3200/feed.xml`) was entered and submitted.
4. The local e2e fixture server sends no CORS headers; Rust `http_fetch` fetched it successfully anyway.
5. `feedsmith` parsed the feed; Drizzle upserted the row through the Rust SQLite bridge.
6. The redirect returned to `/`, and the UI rendered **Fixture Gazette** (`http://127.0.0.1:3200/`), persisted in SQLite.

The test application data directory (`~/.local/share/com.rssfolio.desktop`) was removed and test processes stopped after verification.

## Release sizes (Linux x86_64)

| Artifact | Size |
|---|---:|
| Release binary `rssfolio-desktop` | 5.7 MB |
| `.deb` bundle | 2.77 MiB |
| `.rpm` bundle | 2.77 MiB |
| pacman tarball | 2.77 MiB |
| AppImage | 98.42 MiB |
| Frontend JS bundle | 282 KB (96 KB gzip) |
| Frontend CSS bundle | 1.89 KB (0.82 KB gzip) |

Findings:

- No Node or Chromium is bundled. `ldd` shows only system WebKitGTK/GTK/GDK/etc. plus standard system libraries.
- The 5.7 MB binary is close to the 4–5 MB target but slightly above it after adding SQLite and HTTP/TLS support.
- The AppImage is ~98 MB because it bundles WebKitGTK. The `.deb`/`.rpm`/pacman packages rely on system WebKitGTK, like macOS relies on system WebKit. Portable AppImage cannot meet a 4–5 MB target without dropping the bundled WebKit runtime.
- If more size reduction is needed later, the HTTP client/TLS stack is the first place to inspect; optional compression features were already removed.

## Constraints and gotchas

- **Drizzle transactions:** `db_run` wraps each invocation in its own transaction. Drizzle's `db.transaction()` emits `begin`/`commit` as separate calls and will fail inside that wrapper. Use `db.batch()` or refactor affected sections to batch/other patterns before porting them.
- **D1 method coverage:** Drizzle select/insert/upsert paths worked, covering the `raw()` and `run()` paths. `batch()` is implemented but not yet exercised by a UI flow.
- **Async-only Drizzle:** The desktop client must not use sync `.get()`/`.all()`/`.run()` calls; existing routes/sections need to be asyncified during Phase 2/3.
- **Vite `.js` imports:** Shared TypeScript files using NodeNext-style `.js` imports work in Vite with this setup; no extension plugin was needed.
- **CSP:** The production CSP allowed the app and Tauri IPC to work in the built webview.
- **Icons and root `.gitignore`:** The root `.gitignore` globally ignores `icons/`. `desktop/.gitignore` contains negations for `src-tauri/icons/` so Tauri's icons remain visible to git.
- **App data path:** On Linux the SQLite DB lives at `~/.local/share/com.rssfolio.desktop/rssfolio.sqlite`. The identifier must stay stable because it determines this folder.
- **No web behavior changed:** The existing web app was not wired to `src/app-factory.ts` yet; root tests/build still pass.

## How to run the spike

From the repository root:

```sh
cd desktop
npm install
npm run dev        # Tauri dev
npm run build      # release bundles
npm run typecheck
npm run web:build
```

To exercise feed fetching manually:

```sh
# From repo root, in another terminal:
node e2e/fixture-feed-server.mjs
# Add http://127.0.0.1:3200/feed.xml in the desktop UI.
```

## Current git state / branch notes

All Phase 1 work is **untracked**, not committed:

- `src/app-factory.ts`
- `desktop/` (source, icons, lockfiles, config; `node_modules`, `dist`, `target`, and `gen` are ignored)
- This findings file

Pre-existing untracked items left untouched:

- `TAURI-GUIDE.md`
- `data-payments/`

Because these files are untracked, switching branches will normally carry them along. Do not accidentally commit the whole `desktop/` directory together with generated/ignored files; the lockfiles and `src-tauri/icons/` are intended to be committed.

## Next steps — Phase 2

### Step 2A: Real app factory + web adapter

1. Refactor `src/app.ts` from a singleton into `createApp({ db, render, fetch, getCurrentUser })` (or equivalent dependency object).
2. Stop importing Node-only globals directly in shared route modules; inject DB, user/session, and fetch.
3. Add a thin web adapter using existing sync Drizzle + `better-sqlite3`, Better Auth/session middleware, and React-Srv rendering.
4. Keep existing web tests, typecheck, and build green.

### Step 2B: Desktop adapter for the real app

1. Add local default-user middleware; no login or billing/gating routes in desktop mode.
2. Wire existing Rust D1 bridge + migrations.
3. Add JSON renderer + Preact page map/router in the desktop client.
4. Port real routes in order:
   - dashboard / sections
   - feeds / subscriptions
   - items / read state / search
   - add / refresh feed
5. Asyncify Drizzle calls and remove `db.transaction` usage or convert to `batch`.
6. Bundle local fonts/CSS/assets and avoid remote CDN/splash requests.
7. Replace/hide external links so they open in the system browser rather than navigating the Tauri webview.
8. Remove the spike screen once real screens work.

Acceptance: desktop renders the real RSS Folio UI inside the webview, adds/refreshes feeds, displays/reads items, and persists through Rust SQLite while the existing hosted web app still passes its tests/build.

### Still-deferred decisions

- Refresh while the app is fully closed.
- First target OS beyond the current Linux verification.
- Auto-update and pay-once licensing flow.
- Further release-size tuning if 5.7 MB is not acceptable.
