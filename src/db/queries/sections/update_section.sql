update section
set name = :name
where id = :id and user_id = :userId
returning
  id,
  user_id as userId,
  name,
  created_at as createdAt;
