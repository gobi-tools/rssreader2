// A tiny local RSS source for the e2e suite: two feeds with known
// titles/items, plus plain HTML pages for the items to link to.
import { createServer } from "node:http";

const port = Number(process.env.E2E_FEED_PORT ?? 3200);
const origin = `http://127.0.0.1:${port}`;

const item = (slug, title, day) => `
    <item>
      <title>${title}</title>
      <link>${origin}/items/${slug}</link>
      <guid>${slug}-1</guid>
      <pubDate>${day} 08:00:00 GMT</pubDate>
      <description>${title} body text.</description>
    </item>`;

const feed = (title, items) => `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${title}</title>
    <link>${origin}/</link>
    <description>Local fixture feed for e2e tests.</description>
${items.join("")}
  </channel>
</rss>`;

const feeds = {
  "/feed.xml": feed("Fixture Gazette", [
    item("alpha", "Alpha story", "Tue, 15 Dec 2026"),
    item("beta", "Beta story", "Mon, 14 Dec 2026"),
    item("gamma", "Gamma story", "Sun, 13 Dec 2026"),
  ]),
  "/feed2.xml": feed("Other News Daily", [
    item("delta", "Delta story", "Tue, 15 Dec 2026"),
  ]),
};

const server = createServer((req, res) => {
  const path = new URL(req.url ?? "/", origin).pathname;

  if (path in feeds) {
    res.writeHead(200, { "content-type": "application/rss+xml" });
    res.end(feeds[path]);
    return;
  }

  const slug = /^\/items\/([a-z]+)$/.exec(path)?.[1];
  if (slug) {
    const title = `${slug[0].toUpperCase()}${slug.slice(1)} story`;
    res.writeHead(200, { "content-type": "text/html" });
    res.end(
      `<html><head><title>${title}</title></head><body><h1>${title}</h1><p>${title} body text.</p></body></html>`,
    );
    return;
  }

  res.writeHead(404, { "content-type": "text/plain" });
  res.end("Not found");
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Fixture feed server on http://127.0.0.1:${port}`);
});
