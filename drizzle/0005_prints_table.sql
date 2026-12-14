CREATE TABLE `prints` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`note` text,
	`failed` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `spool_events` ADD `print_id` integer REFERENCES prints(id);--> statement-breakpoint
CREATE INDEX `se_print_idx` ON `spool_events` (`print_id`);--> statement-breakpoint
-- Backfill: every existing print_use event becomes its own print. The event id is used as the print id, so the mapping is
-- deterministic and needs no matching rule. The event note (the name of the print) moves into the print name; the event keeps no note.
INSERT INTO `prints` (`id`, `name`, `note`, `failed`, `created_at`) SELECT `id`, COALESCE(`note`, ''), NULL, 0, `created_at` FROM `spool_events` WHERE `type` = 'print_use';
--> statement-breakpoint
UPDATE `spool_events` SET `print_id` = `id`, `note` = NULL WHERE `type` = 'print_use';
