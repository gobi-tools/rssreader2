insert into item_read (user_id, item_id, read_at)
select :userId, i.id, :readAt
from section_feed sf
inner join subscription s on s.id = sf.subscription_id
inner join item i on i.feed_id = s.feed_id
where sf.section_id = :sectionId
on conflict do nothing;
