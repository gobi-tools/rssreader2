select
  id,
  url,
  title,
  site_url as siteUrl,
  last_error as lastError
from feed
where id = :id
limit 1;
