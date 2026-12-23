ALTER TABLE `audit_events` ADD `source` text DEFAULT 'ui' NOT NULL CONSTRAINT `ae_source_check` CHECK (`source` in ('ui', 'mcp', 'rest'));--> statement-breakpoint
ALTER TABLE `audit_events` ADD `actor` text;--> statement-breakpoint
CREATE INDEX `ae_source_idx` ON `audit_events` (`source`,`id`);
