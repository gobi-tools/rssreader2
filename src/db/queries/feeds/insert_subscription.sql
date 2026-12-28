insert into subscription (id, user_id, feed_id)
values (:id, :userId, :feedId)
on conflict do nothing
returning id;
