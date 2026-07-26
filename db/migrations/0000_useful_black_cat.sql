CREATE TABLE `exercises_in_session` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`variation_id` text NOT NULL,
	`order_index` integer NOT NULL,
	`difficulty_rating` integer,
	`note` text,
	`swapped_from_variation_id` text,
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`variation_id`) REFERENCES `variations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`swapped_from_variation_id`) REFERENCES `variations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `eis_session_idx` ON `exercises_in_session` (`session_id`);--> statement-breakpoint
CREATE INDEX `eis_variation_idx` ON `exercises_in_session` (`variation_id`);--> statement-breakpoint
CREATE TABLE `movements` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`pattern` text NOT NULL,
	`primary_muscle` text NOT NULL,
	`secondary_muscles` text DEFAULT '' NOT NULL,
	`is_compound` integer NOT NULL,
	`default_bilateral` integer DEFAULT true NOT NULL,
	`wger_category_id` integer
);
--> statement-breakpoint
CREATE TABLE `program_days` (
	`id` text PRIMARY KEY NOT NULL,
	`program_id` text NOT NULL,
	`name` text NOT NULL,
	`day_index` integer NOT NULL,
	FOREIGN KEY (`program_id`) REFERENCES `programs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `program_day_program_idx` ON `program_days` (`program_id`);--> statement-breakpoint
CREATE TABLE `program_exercises` (
	`id` text PRIMARY KEY NOT NULL,
	`program_day_id` text NOT NULL,
	`variation_id` text NOT NULL,
	`order_index` integer NOT NULL,
	`planned_sets` integer DEFAULT 3 NOT NULL,
	`rep_range_min` integer NOT NULL,
	`rep_range_max` integer NOT NULL,
	`rest_seconds` integer DEFAULT 120 NOT NULL,
	FOREIGN KEY (`program_day_id`) REFERENCES `program_days`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`variation_id`) REFERENCES `variations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `program_exercise_day_idx` ON `program_exercises` (`program_day_id`);--> statement-breakpoint
CREATE TABLE `programs` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`days_per_week` integer NOT NULL,
	`split_type` text NOT NULL,
	`goal` text NOT NULL,
	`experience` text NOT NULL,
	`equipment` text NOT NULL,
	`created_at` integer NOT NULL,
	`ended_at` integer
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`program_day_id` text,
	`name` text NOT NULL,
	`started_at` integer NOT NULL,
	`completed_at` integer,
	FOREIGN KEY (`program_day_id`) REFERENCES `program_days`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `sets` (
	`id` text PRIMARY KEY NOT NULL,
	`exercise_in_session_id` text NOT NULL,
	`order_index` integer NOT NULL,
	`planned_weight` real,
	`planned_reps` integer,
	`actual_weight` real,
	`actual_reps` integer,
	`is_done` integer DEFAULT false NOT NULL,
	`is_unilateral` integer DEFAULT false NOT NULL,
	`left_weight` real,
	`left_reps` integer,
	`right_weight` real,
	`right_reps` integer,
	FOREIGN KEY (`exercise_in_session_id`) REFERENCES `exercises_in_session`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `set_eis_idx` ON `sets` (`exercise_in_session_id`);--> statement-breakpoint
CREATE TABLE `variations` (
	`id` text PRIMARY KEY NOT NULL,
	`movement_id` text NOT NULL,
	`name` text NOT NULL,
	`is_custom` integer DEFAULT false NOT NULL,
	`is_bilateral` integer DEFAULT true NOT NULL,
	`rep_range_min` integer DEFAULT 8 NOT NULL,
	`rep_range_max` integer DEFAULT 12 NOT NULL,
	`photo_uri` text,
	`wger_exercise_id` integer,
	FOREIGN KEY (`movement_id`) REFERENCES `movements`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `variation_movement_idx` ON `variations` (`movement_id`);