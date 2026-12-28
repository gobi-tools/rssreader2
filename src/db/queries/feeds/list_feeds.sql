select
  f.id as id,
  s.id as subscriptionId,
  f.title as title,
  f.url as url,
  f.site_url as siteUrl,
  f.last_error as lastError,
  not exists (
    select 1
    from section_feed sf
    where sf.subscription_id = s.id
  ) as isOrphan
from subscription s
inner join feed f on f.id = s.feed_id
where s.user_id = :userId
order by isOrphan desc, f.title asc;
