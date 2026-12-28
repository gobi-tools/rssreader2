insert into section (id, user_id, name)
values (:id, :userId, :name)
returning
  id,
  user_id as userId,
  name,
  created_at as createdAt;
