select
  id,
  user_id as userId,
  feed_id as feedId
from subscription
where user_id = :userId;
