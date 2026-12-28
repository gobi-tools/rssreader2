insert into section_feed (section_id, subscription_id)
values (:sectionId, :subscriptionId)
on conflict do nothing;
