ALTER TABLE `spools` ADD `last_dried_at` text;--> statement-breakpoint
ALTER TABLE `spools` ADD `last_dry_temp_c` real;--> statement-breakpoint
ALTER TABLE `spools` ADD `last_dry_hours` real;--> statement-breakpoint
-- Backfill: the cache of the latest dry event of every spool (greatest at, ties by greatest id). A spool with no dry event
-- keeps NULL. Written by hand: the same rule as the event replay in src/server/stock/spool-state.ts.
UPDATE `spools` SET
  `last_dried_at` = (SELECT `e`.`at` FROM `spool_events` AS `e` WHERE `e`.`spool_id` = `spools`.`id` AND `e`.`type` = 'dry' ORDER BY `e`.`at` DESC, `e`.`id` DESC LIMIT 1),
  `last_dry_temp_c` = (SELECT `e`.`dry_temp_c` FROM `spool_events` AS `e` WHERE `e`.`spool_id` = `spools`.`id` AND `e`.`type` = 'dry' ORDER BY `e`.`at` DESC, `e`.`id` DESC LIMIT 1),
  `last_dry_hours` = (SELECT `e`.`dry_hours` FROM `spool_events` AS `e` WHERE `e`.`spool_id` = `spools`.`id` AND `e`.`type` = 'dry' ORDER BY `e`.`at` DESC, `e`.`id` DESC LIMIT 1);