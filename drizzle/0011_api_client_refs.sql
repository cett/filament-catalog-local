CREATE TABLE `api_client_refs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`token_id` integer NOT NULL,
	`client_ref` text NOT NULL,
	`capability` text NOT NULL,
	`input_hash` text NOT NULL,
	`result_json` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`token_id`) REFERENCES `api_tokens`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "acr_ref_check" CHECK(length("api_client_refs"."client_ref") between 1 and 128)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `acr_token_ref_uq` ON `api_client_refs` (`token_id`,`client_ref`);