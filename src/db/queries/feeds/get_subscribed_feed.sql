select
  f.id as id,
  s.id as subscriptionId,
  f.title as title,
  f.url as url,
  f.site_url as siteUrl,
  f.last_error as lastError
from subscription s
inner join feed f on f.id = s.feed_id
where s.id = :subscriptionId and s.user_id = :userId
limit 1;
