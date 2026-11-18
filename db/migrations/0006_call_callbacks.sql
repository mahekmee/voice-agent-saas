ALTER TYPE "public"."call_outcome" ADD VALUE 'callback_requested';--> statement-breakpoint
ALTER TABLE "calls" ADD COLUMN "callback_reason" text;--> statement-breakpoint
ALTER TABLE "calls" ADD COLUMN "callback_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "calls" ADD COLUMN "callback_resolved_at" timestamp with time zone;