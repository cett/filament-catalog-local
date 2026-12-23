CREATE TABLE `api_tokens` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`prefix` text NOT NULL,
	`hash` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`last_used_at` text,
	`revoked_at` text,
	CONSTRAINT "at_name_check" CHECK(length("api_tokens"."name") between 1 and 64 and "api_tokens"."name" = trim("api_tokens"."name"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `at_name_uq` ON `api_tokens` (`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `at_hash_uq` ON `api_tokens` (`hash`);