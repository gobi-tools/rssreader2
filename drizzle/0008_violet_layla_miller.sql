CREATE TABLE `billing_subscription` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`creem_customer_id` text,
	`creem_subscription_id` text,
	`status` text NOT NULL,
	`current_period_end` integer,
	`last_checked_at` integer,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `billing_subscription_user_id_unique` ON `billing_subscription` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `billing_subscription_creem_subscription_id_unique` ON `billing_subscription` (`creem_subscription_id`);
--> statement-breakpoint
-- Existing accounts (created before billing shipped) get one full
-- 14-day trial starting when this migration runs.
INSERT INTO `billing_subscription` (`id`, `user_id`, `status`, `current_period_end`, `updated_at`)
SELECT
  lower(hex(randomblob(16))),
  `user`.`id`,
  'trial',
  (cast(unixepoch('subsecond') * 1000 as integer) + 1209600000),
  (cast(unixepoch('subsecond') * 1000 as integer))
FROM `user`
WHERE NOT EXISTS (
  SELECT 1 FROM `billing_subscription`
  WHERE `billing_subscription`.`user_id` = `user`.`id`
);