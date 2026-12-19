# Payments — local QA and go-live (Creem)

Everything about running/testing Creem billing for RSS Folio lives
here: where to get test keys, the local Docker test stack, and the
one-time production cutover. (Server setup itself is in SETUP.md.)

RSS Folio's plan is **€3/month**, billed by Creem, with an app-managed
**14-day free trial**. The Creem product should be recurring every
month, €3.00, with **no Creem-managed trial** — every account gets the
14-day trial inside the app first. If you change the price, update the
display copy (Profile / billing policy) to match the Creem product; the
charge itself always comes from the product configured in Creem.

Where to get the three values (test mode):
------------------------------------------

In the Creem dashboard, toggle **Test Mode** at the bottom of the
left sidebar. Test and live data are separate, so use the test-mode
product and test-mode keys locally.

- **`CREEM_API_KEY`** — Dashboard → Developers
  (<https://creem.io/dashboard/developers>) → API Keys. Copy the test
  key (`creem_test_…`). Keys with the `creem_test_` prefix automatically
  use the Creem test API; live keys use the live API. (`CREEM_API_BASE`
  is an optional override, used by the Playwright mock.)
- **`CREEM_PRODUCT_ID`** — Products, still in Test Mode → open the
  **RssFolio** product → copy its ID (`prod_…`). Confirm it is a
  recurring monthly product priced at €3.00 with no Creem trial.
- **`CREEM_WEBHOOK_SECRET`** — for a deployed endpoint: Dashboard →
  Developers → Webhooks (in **Test Mode** for the test endpoint, or
  Live Mode for production) → create the endpoint and copy the
  signing secret (`whsec_…`). For the local Docker QA stack below,
  **leave this empty**: the entrypoint runs `creem listen` and gives
  the app its ephemeral secret automatically.

Never commit `.env`; `.env.example` documents the variable names only.

Local development — payments QA (Docker):
------------------------------------------

Billing is also covered automatically by Playwright
(`npm run test:e2e`): Playwright starts `e2e/mock-creem.ts` on port
3101 and points the app at it through `CREEM_API_BASE`. That stateful
mock serves checkout and customer-portal pages, sends HMAC-signed
webhooks to `/webhooks/creem`, and answers reconciliation lookups —
so checkout, cancel/resume, webhook and pull flows run deterministically
without touching Creem or the network. The live test-mode stack below
remains the manual integration check against real Creem.

For testing Creem billing locally end-to-end (checkout + webhooks),
run the payments stack instead of `npm run dev`:

```bash
# stop `npm run dev` first — both use host port 3000
docker compose -f docker-compose.payments.yml up --build   # first run / after code changes
docker compose -f docker-compose.payments.yml logs -f app  # watch app + webhook traffic
docker compose -f docker-compose.payments.yml down         # stop (keeps the test DB)
```

This runs the app (http://localhost:3000) together with Creem's
`creem listen` forwarder in a single container
(`scripts/payments-entrypoint.sh`): the entrypoint captures the
forwarder's ephemeral signing secret and hands it to the app, so
signed test webhooks reach `POST /webhooks/creem` with no second
terminal and no hand-copied secrets.

Prerequisites: Docker, and test-mode `CREEM_API_KEY` +
`CREEM_PRODUCT_ID` in `.env` (see `env_file` in the compose file;
`CREEM_WEBHOOK_SECRET` is supplied by the entrypoint at runtime —
leave it empty in `.env`).

The database is a throwaway bind mount at `./data-payments/` —
completely separate from dev (`data/`) and prod. Delete that folder
to reset it (fresh accounts and trial rows). Existing local databases
are upgraded by the migration runner; the billing migration also adds
a trial row for every existing account (ending 14 days after the
migration), so users are not locked out by missing rows.


Billing go-live (Creem):
------------------------

One-time cutover, in order. The app side (the Profile subscription
section, checkout, webhook handler, trial gating) ships with the
normal release; this section is the dashboard + server-config half.
Until step 3 below is done, the webhook endpoint fail-closes (401) and
Profile's checkout button will error — deploy code and config together.

1. **Creem dashboard (live store)** — create the product mirroring
   the test one (recurring every month, €3.00, no Creem trial) and
   note its product id. In the store billing settings, set
   customer-portal cancellation to end of period (scheduled) so
   customers keep access through the period they paid for. Complete
   business/payout verification in the dashboard before the first
   payout date.
2. **Dashboard → Developers → Webhooks** — in **Live Mode**, add
   endpoint `https://app.rssfolio.com/webhooks/creem` and copy its
   signing secret. (The Test Mode webhook you may have used during QA
   is a separate endpoint/secret.)
3. **Server `.env`** (never committed) — set:
   ```
   CREEM_API_KEY=creem_live_…
   CREEM_WEBHOOK_SECRET=whsec_…
   CREEM_PRODUCT_ID=prod_…
   ```
   (The test values you used locally must not carry over.)
4. **Deploy + migrate** (see SETUP.md, "Run project remotely"), then
   in the app container:
   ```bash
   docker compose -f docker-compose.prod.yml exec app node scripts/migrate.mjs
   ```
   This creates the `billing_subscription` table on the production
   database (named separately from the existing feed-subscription
   table). It also inserts a trial row for any existing account that
   does not have one, with its trial ending 14 days after the migration;
   every new signup gets its single trial row automatically from the
   auth hook. Access for a `canceled` row still runs until its
   `current_period_end`: Creem keeps that paid period, so the app shows
   a paid-through banner and points the user to Manage billing to
   resume, rather than offering a second checkout that could overlap
   the existing subscription.
5. **Smoke test** — sign up on the live site and confirm a `trial`
   subscription row appears and `/profile` shows the trial copy.
   Then subscribe with a real card: confirm the app log shows
   `[creem] subscription.paid -> …` and that same row becomes
   `active` with the Creem ids and period end filled in. Cancel at
   period end from the customer portal and confirm
   `scheduled_cancel` lands (and shows the ending banner). Refund
   the test subscription from the dashboard if you don't keep it.

Webhook reliability — when delivery fails:
-------------------------------------------

Creem retries a non-2xx delivery 5 times (after 30 s, 5 min, 30 min and
6 h) and never after 24 h — but checkout does **not** fail when a
webhook does. A paid subscription can therefore exist only in Creem
after a wrong signing secret, an unregistered endpoint, or an outage
that outlives the retries (a missed *renewal* is the likeliest case).

The app closes that gap by pulling: a visit to `/profile` by a user
without a granting Creem subscription (including a trial user whose
paid webhook never landed) or right after checkout triggers one
`GET /v1/customers?email=…` + `GET /v1/subscriptions/search` lookup,
and whatever Creem reports is stored exactly like a webhook (same
upsert into the billing row). Both Profile and the gated library
pages also re-check a *granting* subscription once the row's persisted
`last_checked_at` is older than 6 hours, so a missed **cancellation**
does not leave a live row unchecked forever. One pull per user per
30 s is enforced by a conditional update on the row, so it holds across
restarts and processes.
`[creem] reconcile -> user …` in the app log shows it firing.

Manual recovery if someone is still stuck: Dashboard → Developers →
Webhooks → resend the event (a resend has a new event id but the same
payload; the handler ignores ids, and duplicates converge).

Watch at go-live: `[creem] reconcile failed …` means the pull itself is
failing (bad API key / API change); webhook 401s mean the signing
secret doesn't match the dashboard.

Deliberate decision: a lapsed account is blocked from all library UI —
Home, Feeds, Feed detail, Sections (including add/edit/delete/confirm),
and item opens — and bounces to `/profile`. Profile and the auth pages
stay open so the user can pay or sign out. There are no public token
read pages in RSS Folio. Revisit if abuse or revenue leakage shows up
in practice.
