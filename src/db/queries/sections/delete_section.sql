delete from section
where id = :id and user_id = :userId
returning id;
