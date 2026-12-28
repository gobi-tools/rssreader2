update feed
set
  last_fetched_at = :lastFetchedAt,
  last_error = :lastError
where id = :id;
