#!/bin/sh
# Test-only entrypoint (docker-compose.payments.yml): run `creem listen`
# alongside the app in one container, capture its ephemeral webhook
# signing secret from its startup output, and hand it to the app.
# Replaces the two-terminal dance (listen + hand-copied secret + dev).
set -eu

# creem listen needs a logged-in CLI config; the key arrives via compose
# env_file (.env). Login stores it in ~/.creem/config.json (this
# container only) and is idempotent.
npx -y @creem_io/cli login --api-key "$CREEM_API_KEY" >/dev/null

npx -y @creem_io/cli listen --forward-to http://localhost:3000/webhooks/creem \
  > /tmp/creem-listen.log 2>&1 &

secret=""
for i in $(seq 1 180); do
  secret=$(grep -o 'whsec_[A-Za-z0-9]*' /tmp/creem-listen.log 2>/dev/null | head -1 || true)
  [ -n "$secret" ] && break
  sleep 1
done
if [ -z "$secret" ]; then
  echo "creem listen did not print a signing secret; its output was:" >&2
  cat /tmp/creem-listen.log >&2
  exit 1
fi
echo "creem listen signing secret captured; streaming its log:"
tail -f /tmp/creem-listen.log &

# The test database lives on the ./data-payments bind mount. Prod images
# deliberately never auto-migrate; doing it here is test convenience.
node scripts/migrate.mjs

CREEM_WEBHOOK_SECRET="$secret" exec node dist/server.js
