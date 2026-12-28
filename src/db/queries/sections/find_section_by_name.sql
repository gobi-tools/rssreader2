select id
from section
where user_id = :userId and name = :name
limit 1;
