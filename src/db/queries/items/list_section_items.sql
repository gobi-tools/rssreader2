with ranked as (
  select
    i.id as id,
    i.title as title,
    i.url as url,
    coalesce(i.published_at, i.created_at) as date,
    f.title as feedTitle,
    ir.read_at as readAt,
    row_number() over (
      partition by i.feed_id, ir.read_at is not null
      order by coalesce(i.published_at, i.created_at) desc
    ) as readRank
  from section_feed sf
  inner join subscription s on s.id = sf.subscription_id
  inner join item i on i.feed_id = s.feed_id
  inner join feed f on f.id = i.feed_id
  left join item_read ir on ir.item_id = i.id and ir.user_id = :userId
  where sf.section_id = :sectionId
)
select
  id,
  title,
  url,
  date,
  feedTitle,
  readAt
from ranked
where readAt is null or readRank <= :readPerFeed
order by date desc;
