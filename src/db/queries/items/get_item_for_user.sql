select i.url as url
from item i
inner join subscription s
  on s.feed_id = i.feed_id and s.user_id = :userId
where i.id = :itemId
limit 1;
