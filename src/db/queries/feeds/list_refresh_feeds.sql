select
  f.id as id,
  f.url as url,
  f.title as title,
  f.site_url as siteUrl,
  f.author as author,
  f.etag as etag,
  f.last_modified as lastModified,
  f.last_fetched_at as lastFetchedAt,
  f.last_error as lastError,
  f.created_at as createdAt
from feed f
where exists (
  select 1 from subscription s where s.feed_id = f.id
)
and (
  f.last_error is null
  or f.last_fetched_at is null
  or f.last_fetched_at <= :cutoff
);
