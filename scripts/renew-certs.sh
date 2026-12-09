#!/usr/bin/env bash
#
# Renew the Let's Encrypt certificate and bring the proxy back up with
# it. The certificate was issued with certbot's standalone authenticator,
# which binds port 80 — so the proxy is paused for the few seconds the
# renewal takes, and is restarted no matter what happens below.
#
# Install in the SERVER's crontab, pointing at the release directory you
# currently run compose from:
#
#   173 * * * * /root/rssreader2/rssreader2-<name>/scripts/renew-certs.sh
#
# Talks to the fixed container name ("proxy"), so it keeps working across
# releases regardless of which directory is deployed.
set -euo pipefail

CERTS="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/certs"

# Always restart the proxy, even when the renewal fails.
trap 'docker start proxy' EXIT

docker stop proxy
docker run --rm -p80:80 -v "$CERTS:/etc/letsencrypt" certbot/certbot renew
