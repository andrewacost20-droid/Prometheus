/**
 * Migration bundle for drizzle-orm/expo-sqlite/migrator.
 *
 * The SQL is embedded as a string literal — no babel-plugin-inline-import needed.
 * When the schema changes, run `npm run db:generate` to produce the new .sql file,
 * then append an entry here following the same pattern.
 */

const m0000 = `
CREATE TABLE \`exercises_in_session\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`session_id\` text NOT NULL,
	\`variation_id\` text NOT NULL,
	\`order_index\` integer NOT NULL,
	\`difficulty_rating\` integer,
	\`note\` text,
	\`swapped_from_variation_id\` text,
	FOREIGN KEY (\`session_id\`) REFERENCES \`sessions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (\`variation_id\`) REFERENCES \`variations\`(\`id\`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (\`swapped_from_variation_id\`) REFERENCES \`variations\`(\`id\`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX \`eis_session_idx\` ON \`exercises_in_session\` (\`session_id\`);--> statement-breakpoint
CREATE INDEX \`eis_variation_idx\` ON \`exercises_in_session\` (\`variation_id\`);--> statement-breakpoint
CREATE TABLE \`movements\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`name\` text NOT NULL,
	\`pattern\` text NOT NULL,
	\`primary_muscle\` text NOT NULL,
	\`secondary_muscles\` text DEFAULT '' NOT NULL,
	\`is_compound\` integer NOT NULL,
	\`default_bilateral\` integer DEFAULT true NOT NULL,
	\`wger_category_id\` integer
);
--> statement-breakpoint
CREATE TABLE \`program_days\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`program_id\` text NOT NULL,
	\`name\` text NOT NULL,
	\`day_index\` integer NOT NULL,
	FOREIGN KEY (\`program_id\`) REFERENCES \`programs\`(\`id\`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX \`program_day_program_idx\` ON \`program_days\` (\`program_id\`);--> statement-breakpoint
CREATE TABLE \`program_exercises\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`program_day_id\` text NOT NULL,
	\`variation_id\` text NOT NULL,
	\`order_index\` integer NOT NULL,
	\`planned_sets\` integer DEFAULT 3 NOT NULL,
	\`rep_range_min\` integer NOT NULL,
	\`rep_range_max\` integer NOT NULL,
	\`rest_seconds\` integer DEFAULT 120 NOT NULL,
	FOREIGN KEY (\`program_day_id\`) REFERENCES \`program_days\`(\`id\`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (\`variation_id\`) REFERENCES \`variations\`(\`id\`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX \`program_exercise_day_idx\` ON \`program_exercises\` (\`program_day_id\`);--> statement-breakpoint
CREATE TABLE \`programs\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`name\` text NOT NULL,
	\`days_per_week\` integer NOT NULL,
	\`split_type\` text NOT NULL,
	\`goal\` text NOT NULL,
	\`experience\` text NOT NULL,
	\`equipment\` text NOT NULL,
	\`created_at\` integer NOT NULL,
	\`ended_at\` integer
);
--> statement-breakpoint
CREATE TABLE \`sessions\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`program_day_id\` text,
	\`name\` text NOT NULL,
	\`started_at\` integer NOT NULL,
	\`completed_at\` integer,
	FOREIGN KEY (\`program_day_id\`) REFERENCES \`program_days\`(\`id\`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE \`sets\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`exercise_in_session_id\` text NOT NULL,
	\`order_index\` integer NOT NULL,
	\`planned_weight\` real,
	\`planned_reps\` integer,
	\`actual_weight\` real,
	\`actual_reps\` integer,
	\`is_done\` integer DEFAULT false NOT NULL,
	\`is_unilateral\` integer DEFAULT false NOT NULL,
	\`left_weight\` real,
	\`left_reps\` integer,
	\`right_weight\` real,
	\`right_reps\` integer,
	FOREIGN KEY (\`exercise_in_session_id\`) REFERENCES \`exercises_in_session\`(\`id\`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX \`set_eis_idx\` ON \`sets\` (\`exercise_in_session_id\`);--> statement-breakpoint
CREATE TABLE \`variations\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`movement_id\` text NOT NULL,
	\`name\` text NOT NULL,
	\`is_custom\` integer DEFAULT false NOT NULL,
	\`is_bilateral\` integer DEFAULT true NOT NULL,
	\`rep_range_min\` integer DEFAULT 8 NOT NULL,
	\`rep_range_max\` integer DEFAULT 12 NOT NULL,
	\`photo_uri\` text,
	\`wger_exercise_id\` integer,
	FOREIGN KEY (\`movement_id\`) REFERENCES \`movements\`(\`id\`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX \`variation_movement_idx\` ON \`variations\` (\`movement_id\`);
`;

const m0001 = `
CREATE TABLE \`user_profile\` (
	\`id\` integer PRIMARY KEY NOT NULL,
	\`days_per_week\` integer,
	\`split_type\` text,
	\`goal\` text,
	\`experience\` text,
	\`equipment\` text,
	\`created_at\` integer,
	\`updated_at\` integer
);
`;

const m0002 = `
ALTER TABLE \`user_profile\` ADD COLUMN \`training_days\` TEXT;
--> statement-breakpoint
ALTER TABLE \`user_profile\` ADD COLUMN \`active_program_id\` TEXT;
`;

const m0003 = `
ALTER TABLE \`variations\` ADD COLUMN \`equipment\` TEXT;
`;

const m0004 = `
ALTER TABLE \`user_profile\` ADD COLUMN \`equipment_items\` TEXT;
--> statement-breakpoint
ALTER TABLE \`user_profile\` ADD COLUMN \`injuries\` TEXT;
--> statement-breakpoint
ALTER TABLE \`user_profile\` ADD COLUMN \`session_minutes\` INTEGER;
--> statement-breakpoint
ALTER TABLE \`user_profile\` ADD COLUMN \`baseline_squat\` REAL;
--> statement-breakpoint
ALTER TABLE \`user_profile\` ADD COLUMN \`baseline_bench\` REAL;
--> statement-breakpoint
ALTER TABLE \`user_profile\` ADD COLUMN \`baseline_deadlift\` REAL;
`;

const m0005 = `
ALTER TABLE \`user_profile\` ADD COLUMN \`bar_weight\` REAL;
`;

const m0006 = `
ALTER TABLE \`user_profile\` ADD COLUMN \`age\` INTEGER;
--> statement-breakpoint
ALTER TABLE \`user_profile\` ADD COLUMN \`sex\` TEXT;
--> statement-breakpoint
ALTER TABLE \`user_profile\` ADD COLUMN \`bodyweight\` REAL;
`;

const m0007 = `
ALTER TABLE \`user_profile\` ADD COLUMN \`units\` TEXT;
`;

const m0008 = `
ALTER TABLE \`user_profile\` ADD COLUMN \`last_deload_at\` INTEGER;
--> statement-breakpoint
ALTER TABLE \`user_profile\` ADD COLUMN \`deload_week_start\` INTEGER;
`;

const m0009 = `
ALTER TABLE \`user_profile\` ADD COLUMN \`cardio_enabled\` INTEGER;
--> statement-breakpoint
ALTER TABLE \`user_profile\` ADD COLUMN \`cardio_placement\` TEXT;
--> statement-breakpoint
ALTER TABLE \`user_profile\` ADD COLUMN \`cardio_minutes\` INTEGER;
--> statement-breakpoint
ALTER TABLE \`user_profile\` ADD COLUMN \`cardio_liked\` TEXT;
--> statement-breakpoint
ALTER TABLE \`user_profile\` ADD COLUMN \`cardio_disliked\` TEXT;
--> statement-breakpoint
CREATE TABLE \`cardio_logs\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`session_id\` text NOT NULL,
	\`modality_id\` text NOT NULL,
	\`label\` text NOT NULL,
	\`prescribed_minutes\` integer NOT NULL,
	\`actual_minutes\` integer,
	\`note\` text,
	\`created_at\` integer,
	FOREIGN KEY (\`session_id\`) REFERENCES \`sessions\`(\`id\`) ON UPDATE no action ON DELETE cascade
);
`;

const m0010 = `
ALTER TABLE \`cardio_logs\` ADD COLUMN \`source\` TEXT;
`;

const m0011 = `
ALTER TABLE \`user_profile\` ADD COLUMN \`reminder_hour\` INTEGER;
`;

export default {
  journal: {
    version: "7",
    dialect: "sqlite",
    entries: [
      {
        idx: 0,
        version: "7",
        when: 1749999600000,
        tag: "0000_useful_black_cat",
        breakpoints: true,
      },
      {
        idx: 1,
        version: "7",
        when: 1750100000000,
        tag: "0001_user_profile",
        breakpoints: true,
      },
      {
        idx: 2,
        version: "7",
        when: 1750300000000,
        tag: "0002_training_days",
        breakpoints: true,
      },
      {
        idx: 3,
        version: "7",
        when: 1750500000000,
        tag: "0003_variation_equipment",
        breakpoints: true,
      },
      {
        idx: 4,
        version: "7",
        when: 1750700000000,
        tag: "0004_intake_v2",
        breakpoints: true,
      },
      {
        idx: 5,
        version: "7",
        when: 1750900000000,
        tag: "0005_bar_weight",
        breakpoints: true,
      },
      {
        idx: 6,
        version: "7",
        when: 1751100000000,
        tag: "0006_about_you",
        breakpoints: true,
      },
      {
        idx: 7,
        version: "7",
        when: 1751300000000,
        tag: "0007_units",
        breakpoints: true,
      },
      {
        idx: 8,
        version: "7",
        when: 1751500000000,
        tag: "0008_deload",
        breakpoints: true,
      },
      {
        idx: 9,
        version: "7",
        when: 1751700000000,
        tag: "0009_cardio",
        breakpoints: true,
      },
      {
        idx: 10,
        version: "7",
        when: 1751900000000,
        tag: "0010_cardio_source",
        breakpoints: true,
      },
      {
        idx: 11,
        version: "7",
        when: 1752100000000,
        tag: "0011_reminder_hour",
        breakpoints: true,
      },
    ],
  },
  migrations: {
    "m0000": m0000,
    "m0001": m0001,
    "m0002": m0002,
    "m0003": m0003,
    "m0004": m0004,
    "m0005": m0005,
    "m0006": m0006,
    "m0007": m0007,
    "m0008": m0008,
    "m0009": m0009,
    "m0010": m0010,
    "m0011": m0011,
  },
};
