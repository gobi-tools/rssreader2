To setup a remote machine:
--------------------------

```bash
# Update your package lists
sudo apt update

# Install Docker
sudo apt install docker.io

# Start and enable Docker
sudo systemctl start docker
sudo systemctl enable docker

# Install Docker Compose
sudo apt install docker-compose

# Install unzip
sudo apt install unzip
```


Cutting a release:
------------------

On your local machine, from the project root:

```bash
# release named <timestamp>-<git-hash>
./scripts/release.sh

# or give the release an explicit name
./scripts/release.sh 1.4.0
```

This writes `release/rssreader2-<name>.zip`. It contains everything the
server needs to build and run the app — and never the `data/` folder, so
the production database can't be overwritten.


Copy files:
-----------

```bash
scp release/rssreader2-<name>.zip root@116.203.52.35:/root/rssreader2/
```

Unzip:
------

The zip contains a top-level `rssreader2-<name>/` folder, so it unpacks
into a clean directory:

```bash
unzip rssreader2-<name>.zip -d /path/to/destination/
```

The production database lives in `data/` **on the server** and is mounted
into the container with a bind mount. It is never part of the zip, so
unzipping a new release never touches it.


Run project remotely:
---------------------

```bash
cd rssreader2-<name>

# (optional) stop a previous run — does NOT delete the database:
# data/ is a bind mount, not a named volume, so `-v` can't touch it
docker-compose -f docker-compose.prod.yml down

# run the app (the first build takes several minutes)
docker-compose -f docker-compose.prod.yml up --build --remove-orphans -d
```

The server builds everything itself: `npm ci` downloads the dependencies
and `tsc`/`react-srv` compile the app **inside the Docker image**. There is
no `node_modules/` or `dist/` in the project folder — check inside the
container with:

```bash
docker-compose -f docker-compose.prod.yml exec app ls /app
```

To watch (or force) the full build — e.g. when it seems to finish too
fast, which means Docker reused its layer cache:

```bash
docker-compose -f docker-compose.prod.yml build --no-cache app
```

If the build prints almost nothing, check which compose you have:
`docker-compose version` is the legacy v1 — prefer the v2 plugin
(`docker compose version`, package `docker-compose-v2` or
`docker-compose-plugin`).


Domain and DNS (once):
----------------------

Create two A records at your registrar, both pointing at `116.203.52.35`:

    app.rssfolio.com   →   116.203.52.35
    rssfolio.com       →   116.203.52.35

Only `app.rssfolio.com` is strictly required — if you skip the apex
record, drop `-d rssfolio.com` from the certbot command below and the
apex name from `server_name` in `reverse-proxy/nginx.conf`.

Verify they resolve before continuing:

```bash
dig +short app.rssfolio.com    # expect 116.203.52.35
```


First certificate (one time, ~10 seconds of downtime):
-------------------------------------------------------

certbot's standalone mode binds port 80 itself, so the old proxy must
be stopped first. Run this in the freshly unzipped release directory —
it replaces the optional `down` from "Run project remotely" for this
one deploy:

```bash
cd rssreader2-<name>

docker-compose -f docker-compose.prod.yml down

mkdir -p certs
docker run --rm -p80:80 -v "$PWD/certs:/etc/letsencrypt" \
  certbot/certbot certonly --standalone \
  -d app.rssfolio.com -d rssfolio.com \
  --agree-tos -m YOUR_EMAIL@example.com --non-interactive

# start as usual — this build already serves HTTPS
docker-compose -f docker-compose.prod.yml up --build --remove-orphans -d
```

The certificate lands in `certs/live/app.rssfolio.com/` (certbot names
the folder after the first `-d`), which the proxy mounts read-only.
Let's Encrypt uses the email for expiry warnings.

`BETTER_AUTH_URL` in the compose file is already
`https://app.rssfolio.com`, and `.env` ships `TRUSTED_ORIGINS=https://rssfolio.com`
so the apex URL can log you in too.


Automatic renewal:
------------------

Certificates last 90 days and are renewed automatically once under 30
are left. Install a daily cron on the server — the script pauses the
proxy for a few seconds (standalone needs port 80), renews, and
restarts the proxy no matter what happens:

```bash
crontab -e
```

```cron
# daily at 03:17 — certbot itself only acts when renewal is due
173 * * * * /root/rssreader2/rssreader2-<name>/scripts/renew-certs.sh
```

Use the absolute path of the release directory you run compose from.
The script talks to the fixed container name (`proxy`), so it keeps
working across releases as long as that path is right.


Local testing:
--------------

The compose file now also listens on 443, so a local
`docker-compose -f docker-compose.prod.yml up --build` needs files in
`certs/` or nginx refuses to start. A self-signed certificate is enough
(you keep browsing `http://localhost`, which ignores it):

```bash
mkdir -p certs/live/app.rssfolio.com
openssl req -x509 -nodes -newkey rsa:2048 -days 3650 \
  -keyout certs/live/app.rssfolio.com/privkey.pem \
  -out certs/live/app.rssfolio.com/fullchain.pem \
  -subj "/CN=localhost"
```

`certs/` is gitignored and is never packaged by `release.sh` — the
server issues its own certificate in the step above.


Notes:
------

- The app is only reachable through the reverse proxy: HTTPS on port
  443 (`https://app.rssfolio.com`), with plain HTTP redirecting there
  (bare-IP visitors are redirected to the domain too); the app
  container publishes no host port.
- `BETTER_AUTH_URL` in `docker-compose.prod.yml` must match the public
  URL you use to reach the app (e.g. `https://app.rssfolio.com`).
- Port 443 must be open — check your cloud firewall / `ufw`
  if the domain doesn't load after the first HTTPS deploy.
- Pending Reylo migrations are applied automatically when the app starts.
  To apply them manually (for example on a running container):

  ```bash
  docker-compose -f docker-compose.prod.yml exec app node scripts/migrate.mjs
  ```

Baseline an existing Drizzle database (one time)
-------------------------------------------------

Databases created before the Reylo switch must be baselined once, before
the first start of the new version, so Reylo records the existing schema
without re-running `init.sql`. Back up `data/app.sqlite` first, then build
the new image and run the baseline command. Building explicitly matters:
`docker compose run` reuses an existing `rssreader2:prod` image, which may
still be the old image without Reylo.

```bash
cp data/app.sqlite data/app.sqlite.bak
docker compose -f docker-compose.prod.yml build app
docker compose -f docker-compose.prod.yml run --rm app node_modules/.bin/reylo migrate history push --url sqlite:/app/data/app.sqlite
```

The baseline records only `init.sql`. The next app start applies
`20261228115746_iso_timestamps.sql`, which rebuilds the tables and converts
all existing epoch-millisecond timestamps to ISO-8601 UTC strings for the
official Better Auth SQLite adapter. No separate conversion script is
needed.