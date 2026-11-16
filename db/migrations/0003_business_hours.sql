ALTER TABLE "organizations" ADD COLUMN "timezone" text DEFAULT 'America/New_York' NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "business_hours_start_minutes" integer DEFAULT 540 NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "business_hours_end_minutes" integer DEFAULT 1020 NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "business_days" integer[] DEFAULT '{1,2,3,4,5}'::integer[] NOT NULL;