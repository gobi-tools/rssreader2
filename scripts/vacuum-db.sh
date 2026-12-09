#!/usr/bin/env bash
#
# Shrink the SQLite database file with VACUUM — SQLite never returns
# freed pages to the OS on its own, so deleted rows leave the file at
# its high-water mark. Safe to run while the app is live (WAL, 10 s
# lock timeout). Requires the sqlite3 CLI.
#
# Install in the SERVER's crontab, weekly is plenty:
#
#   41 4 * * 0 /root/rssreader2/rssreader2-<name>/scripts/vacuum-db.sh
set -euo pipefail

DB="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/data/app.sqlite"
before=$(stat -c%s "$DB")

sqlite3 "$DB" 'PRAGMA busy_timeout=10000; PRAGMA wal_checkpoint(TRUNCATE); VACUUM;' >/dev/null

echo "[vacuum] $DB: $before -> $(stat -c%s "$DB") bytes"
