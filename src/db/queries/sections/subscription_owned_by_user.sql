select id
from subscription
where id = :subscriptionId and user_id = :userId
limit 1;
