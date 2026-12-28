select
  id,
  user_id as userId,
  name,
  created_at as createdAt
from section
where id = :id
limit 1;
