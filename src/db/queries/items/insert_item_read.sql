insert into item_read (user_id, item_id)
values (:userId, :itemId)
on conflict do nothing;
