update feed
set
  last_error = :lastError,
  last_fetched_at = :lastFetchedAt
where id = :id;
