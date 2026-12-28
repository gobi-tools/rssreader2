select
  s.id as id,
  s.name as name,
  (
    select count(*)
    from section_feed sf
    inner join subscription sub on sub.id = sf.subscription_id
    inner join item i on i.feed_id = sub.feed_id
    left join item_read ir on ir.item_id = i.id and ir.user_id = :userId
    where sf.section_id = s.id
      and sub.user_id = :userId
      and ir.item_id is null
  ) as unread
from section s
where s.user_id = :userId
order by s.name asc;
