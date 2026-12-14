ALTER TABLE `prints` ADD `printer_profile_id` integer REFERENCES printer_profiles(id) ON DELETE SET NULL;
--> statement-breakpoint
-- data: the existing prints get the printer when there is exactly one printer profile; with zero or two-plus profiles nothing is set
UPDATE `prints` SET `printer_profile_id` = (SELECT `id` FROM `printer_profiles`) WHERE (SELECT count(*) FROM `printer_profiles`) = 1 AND `printer_profile_id` IS NULL;
