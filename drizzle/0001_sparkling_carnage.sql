CREATE TABLE `market_settlements` (
	`ticker` text PRIMARY KEY NOT NULL,
	`data` text,
	`checked_at` text,
	`attempted_at` text NOT NULL,
	`failed` integer DEFAULT 0 NOT NULL
);
