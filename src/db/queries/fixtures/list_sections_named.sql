select
  id,
  user_id as userId,
  name
from section
where user_id = :userId and name = :name;
