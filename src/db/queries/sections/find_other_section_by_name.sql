select id
from section
where user_id = :userId and name = :name and id <> :exceptId
limit 1;
