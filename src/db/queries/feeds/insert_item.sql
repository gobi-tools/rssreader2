insert into item (
  id,
  feed_id,
  guid,
  url,
  title,
  author,
  published_at
)
values (
  :id,
  :feedId,
  :guid,
  :url,
  :title,
  :author,
  :publishedAt
)
on conflict do nothing
returning id;
