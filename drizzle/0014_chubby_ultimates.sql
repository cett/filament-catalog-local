CREATE TABLE `locations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`parent_id` integer,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`kind` text NOT NULL,
	`code` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`notes` text,
	`printer_profile_id` integer,
	`dryer_profile_id` integer,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`parent_id`) REFERENCES `locations`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`printer_profile_id`) REFERENCES `printer_profiles`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`dryer_profile_id`) REFERENCES `dryer_profiles`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `loc_code_uq` ON `locations` (`code`);--> statement-breakpoint
CREATE UNIQUE INDEX `loc_sibling_uq` ON `locations` (coalesce(`parent_id`, 0),`name_key`);--> statement-breakpoint
CREATE INDEX `loc_parent_idx` ON `locations` (`parent_id`);--> statement-breakpoint
CREATE TABLE `spool_moves` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`spool_id` integer NOT NULL,
	`from_location_id` integer,
	`to_location_id` integer,
	`from_path` text,
	`to_path` text,
	`at` text NOT NULL,
	`source` text NOT NULL,
	`actor` text,
	`reason` text NOT NULL,
	FOREIGN KEY (`spool_id`) REFERENCES `spools`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`from_location_id`) REFERENCES `locations`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`to_location_id`) REFERENCES `locations`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `sm_spool_idx` ON `spool_moves` (`spool_id`);--> statement-breakpoint
ALTER TABLE `spools` ADD `location_id` integer REFERENCES locations(id);--> statement-breakpoint
CREATE INDEX `sp_location_idx` ON `spools` (`location_id`);