select
  id,
  url,
  title,
  site_url as siteUrl,
  author,
  etag,
  last_modified as lastModified,
  last_fetched_at as lastFetchedAt,
  last_error as lastError,
  created_at as createdAt
from feed
where url = :url
limit 1;
