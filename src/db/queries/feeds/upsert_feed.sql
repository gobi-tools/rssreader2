insert into feed (
  id,
  url,
  title,
  site_url,
  author,
  etag,
  last_modified,
  last_fetched_at,
  last_error
)
values (
  :id,
  :url,
  :title,
  :siteUrl,
  :author,
  :etag,
  :lastModified,
  :lastFetchedAt,
  null
)
on conflict (url) do update set
  url = excluded.url,
  title = excluded.title,
  site_url = excluded.site_url,
  author = excluded.author,
  etag = excluded.etag,
  last_modified = excluded.last_modified,
  last_fetched_at = excluded.last_fetched_at,
  last_error = excluded.last_error
returning
  id,
  url,
  title,
  site_url as siteUrl,
  author,
  etag,
  last_modified as lastModified,
  last_fetched_at as lastFetchedAt,
  last_error as lastError,
  created_at as createdAt;
