-- Store every timestamp as an ISO-8601 UTC string instead of epoch milliseconds.
-- Rebuild all tables together so foreign keys stay valid with foreign_keys = ON.

create table new_feed (
	`id` text PRIMARY KEY NOT NULL,
	`url` text NOT NULL,
	`title` text,
	`site_url` text,
	`author` text,
	`etag` text,
	`last_modified` text,
	`last_fetched_at` text,
	`last_error` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);

create table new_item (
	`id` text PRIMARY KEY NOT NULL,
	`feed_id` text NOT NULL,
	`guid` text NOT NULL,
	`url` text NOT NULL,
	`title` text,
	`author` text,
	`published_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`feed_id`) REFERENCES new_feed(`id`) ON UPDATE no action ON DELETE cascade
);

create table new_user (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);

create table new_account (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` text,
	`refresh_token_expires_at` text,
	`scope` text,
	`password` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES new_user(`id`) ON UPDATE no action ON DELETE cascade
);

create table new_item_read (
	`user_id` text NOT NULL,
	`item_id` text NOT NULL,
	`read_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	PRIMARY KEY(`user_id`, `item_id`),
	FOREIGN KEY (`user_id`) REFERENCES new_user(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`item_id`) REFERENCES new_item(`id`) ON UPDATE no action ON DELETE cascade
);

create table new_section (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES new_user(`id`) ON UPDATE no action ON DELETE cascade
);

create table new_session (
	`id` text PRIMARY KEY NOT NULL,
	`expires_at` text NOT NULL,
	`token` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`user_id` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES new_user(`id`) ON UPDATE no action ON DELETE cascade
);

create table new_subscription (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`feed_id` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES new_user(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`feed_id`) REFERENCES new_feed(`id`) ON UPDATE no action ON DELETE cascade
);

create table new_section_feed (
	`section_id` text NOT NULL,
	`subscription_id` text NOT NULL,
	PRIMARY KEY(`section_id`, `subscription_id`),
	FOREIGN KEY (`section_id`) REFERENCES new_section(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`subscription_id`) REFERENCES new_subscription(`id`) ON UPDATE no action ON DELETE cascade
);

create table new_verification (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);

insert into new_feed (
	rowid, `id`, `url`, `title`, `site_url`, `author`, `etag`, `last_modified`,
	`last_fetched_at`, `last_error`, `created_at`
) select
	rowid, `id`, `url`, `title`, `site_url`, `author`, `etag`, `last_modified`,
	case when `last_fetched_at` is null then null else
		strftime('%Y-%m-%dT%H:%M:%S', `last_fetched_at` / 1000, 'unixepoch') ||
		'.' || printf('%03d', `last_fetched_at` % 1000) || 'Z'
	end,
	`last_error`,
	strftime('%Y-%m-%dT%H:%M:%S', `created_at` / 1000, 'unixepoch') ||
		'.' || printf('%03d', `created_at` % 1000) || 'Z'
from feed;

insert into new_item (
	rowid, `id`, `feed_id`, `guid`, `url`, `title`, `author`, `published_at`, `created_at`
) select
	rowid, `id`, `feed_id`, `guid`, `url`, `title`, `author`,
	case when `published_at` is null then null else
		strftime('%Y-%m-%dT%H:%M:%S', `published_at` / 1000, 'unixepoch') ||
		'.' || printf('%03d', `published_at` % 1000) || 'Z'
	end,
	strftime('%Y-%m-%dT%H:%M:%S', `created_at` / 1000, 'unixepoch') ||
		'.' || printf('%03d', `created_at` % 1000) || 'Z'
from item;

insert into new_user (
	rowid, `id`, `name`, `email`, `email_verified`, `image`, `created_at`, `updated_at`
) select
	rowid, `id`, `name`, `email`, `email_verified`, `image`,
	strftime('%Y-%m-%dT%H:%M:%S', `created_at` / 1000, 'unixepoch') ||
		'.' || printf('%03d', `created_at` % 1000) || 'Z',
	strftime('%Y-%m-%dT%H:%M:%S', `updated_at` / 1000, 'unixepoch') ||
		'.' || printf('%03d', `updated_at` % 1000) || 'Z'
from user;

insert into new_account (
	rowid, `id`, `account_id`, `provider_id`, `user_id`, `access_token`,
	`refresh_token`, `id_token`, `access_token_expires_at`,
	`refresh_token_expires_at`, `scope`, `password`, `created_at`, `updated_at`
) select
	rowid, `id`, `account_id`, `provider_id`, `user_id`, `access_token`,
	`refresh_token`, `id_token`,
	case when `access_token_expires_at` is null then null else
		strftime('%Y-%m-%dT%H:%M:%S', `access_token_expires_at` / 1000, 'unixepoch') ||
		'.' || printf('%03d', `access_token_expires_at` % 1000) || 'Z'
	end,
	case when `refresh_token_expires_at` is null then null else
		strftime('%Y-%m-%dT%H:%M:%S', `refresh_token_expires_at` / 1000, 'unixepoch') ||
		'.' || printf('%03d', `refresh_token_expires_at` % 1000) || 'Z'
	end,
	`scope`, `password`,
	strftime('%Y-%m-%dT%H:%M:%S', `created_at` / 1000, 'unixepoch') ||
		'.' || printf('%03d', `created_at` % 1000) || 'Z',
	strftime('%Y-%m-%dT%H:%M:%S', `updated_at` / 1000, 'unixepoch') ||
		'.' || printf('%03d', `updated_at` % 1000) || 'Z'
from account;

insert into new_item_read (
	rowid, `user_id`, `item_id`, `read_at`
) select
	rowid, `user_id`, `item_id`,
	strftime('%Y-%m-%dT%H:%M:%S', `read_at` / 1000, 'unixepoch') ||
		'.' || printf('%03d', `read_at` % 1000) || 'Z'
from item_read;

insert into new_section (
	rowid, `id`, `user_id`, `name`, `created_at`
) select
	rowid, `id`, `user_id`, `name`,
	strftime('%Y-%m-%dT%H:%M:%S', `created_at` / 1000, 'unixepoch') ||
		'.' || printf('%03d', `created_at` % 1000) || 'Z'
from section;

insert into new_session (
	rowid, `id`, `expires_at`, `token`, `created_at`, `updated_at`,
	`ip_address`, `user_agent`, `user_id`
) select
	rowid, `id`,
	strftime('%Y-%m-%dT%H:%M:%S', `expires_at` / 1000, 'unixepoch') ||
		'.' || printf('%03d', `expires_at` % 1000) || 'Z',
	`token`,
	strftime('%Y-%m-%dT%H:%M:%S', `created_at` / 1000, 'unixepoch') ||
		'.' || printf('%03d', `created_at` % 1000) || 'Z',
	strftime('%Y-%m-%dT%H:%M:%S', `updated_at` / 1000, 'unixepoch') ||
		'.' || printf('%03d', `updated_at` % 1000) || 'Z',
	`ip_address`, `user_agent`, `user_id`
from session;

insert into new_subscription (
	rowid, `id`, `user_id`, `feed_id`, `created_at`
) select
	rowid, `id`, `user_id`, `feed_id`,
	strftime('%Y-%m-%dT%H:%M:%S', `created_at` / 1000, 'unixepoch') ||
		'.' || printf('%03d', `created_at` % 1000) || 'Z'
from subscription;

insert into new_section_feed (
	rowid, `section_id`, `subscription_id`
) select
	rowid, `section_id`, `subscription_id`
from section_feed;

insert into new_verification (
	rowid, `id`, `identifier`, `value`, `expires_at`, `created_at`, `updated_at`
) select
	rowid, `id`, `identifier`, `value`,
	strftime('%Y-%m-%dT%H:%M:%S', `expires_at` / 1000, 'unixepoch') ||
		'.' || printf('%03d', `expires_at` % 1000) || 'Z',
	strftime('%Y-%m-%dT%H:%M:%S', `created_at` / 1000, 'unixepoch') ||
		'.' || printf('%03d', `created_at` % 1000) || 'Z',
	strftime('%Y-%m-%dT%H:%M:%S', `updated_at` / 1000, 'unixepoch') ||
		'.' || printf('%03d', `updated_at` % 1000) || 'Z'
from verification;

drop table section_feed;
drop table item_read;
drop table subscription;
drop table session;
drop table section;
drop table account;
drop table item;
drop table verification;
drop table user;
drop table feed;

alter table new_feed rename to feed;
alter table new_item rename to item;
alter table new_user rename to user;
alter table new_account rename to account;
alter table new_item_read rename to item_read;
alter table new_section rename to section;
alter table new_session rename to session;
alter table new_subscription rename to subscription;
alter table new_section_feed rename to section_feed;
alter table new_verification rename to verification;

CREATE INDEX `account_userId_idx` ON `account` (`user_id`);
CREATE UNIQUE INDEX `feed_url_unique` ON `feed` (`url`);
CREATE INDEX `item_feedId_publishedAt_idx` ON `item` (`feed_id`,`published_at`);
CREATE UNIQUE INDEX `item_feedId_quid_unique` ON `item` (`feed_id`,`guid`);
CREATE INDEX `section_feed_subscriptionId_idx` ON `section_feed` (`subscription_id`);
CREATE UNIQUE INDEX `section_userId_name_unique` ON `section` (`user_id`,`name`);
CREATE UNIQUE INDEX `session_token_unique` ON `session` (`token`);
CREATE INDEX `session_userId_idx` ON `session` (`user_id`);
CREATE UNIQUE INDEX `susbcription_userId_feedId_unique` ON `subscription` (`user_id`,`feed_id`);
CREATE UNIQUE INDEX `user_email_unique` ON `user` (`email`);
CREATE INDEX `verification_identifier_idx` ON `verification` (`identifier`);
