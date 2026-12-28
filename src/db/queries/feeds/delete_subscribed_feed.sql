delete from subscription
where id = :subscriptionId and user_id = :userId
returning id;
