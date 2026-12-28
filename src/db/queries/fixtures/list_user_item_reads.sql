select
  user_id as userId,
  item_id as itemId
from item_read
where user_id = :userId;
