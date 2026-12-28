select
  i.id as id,
  i.title as title,
  i.url as url,
  coalesce(i.published_at, i.created_at) as date,
  ir.read_at as readAt
from item i
left join item_read ir on ir.item_id = i.id and ir.user_id = :userId
where i.feed_id = :feedId
order by date desc
limit :limit;
