insert into item_read (user_id, item_id, read_at)
select :userId, i.id, :readAt
from subscription s
inner join item i on i.feed_id = s.feed_id
where s.id = :subscriptionId
on conflict do nothing;
