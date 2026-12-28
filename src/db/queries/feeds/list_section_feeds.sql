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
from section_feed sf
inner join subscription s on s.id = sf.subscription_id
inner join feed f on f.id = s.feed_id
where sf.section_id = :sectionId;
