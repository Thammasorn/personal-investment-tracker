CREATE TABLE "ai_asset_analyses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"instrument_id" uuid NOT NULL,
	"ai_report_id" uuid NOT NULL,
	"as_of" date NOT NULL,
	"kind" text,
	"depth" text DEFAULT 'NEWS' NOT NULL,
	"action" text NOT NULL,
	"prev_action" text,
	"conviction" numeric(3, 1),
	"headline" text NOT NULL,
	"risk_level" text,
	"payload" jsonb NOT NULL,
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"recommendation_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_follow_ups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"instrument_id" uuid,
	"key" text,
	"due_date" date NOT NULL,
	"task" text NOT NULL,
	"reason" text,
	"check_depth" text DEFAULT 'NEWS' NOT NULL,
	"status" text DEFAULT 'OPEN' NOT NULL,
	"created_by" text DEFAULT 'AI' NOT NULL,
	"created_report_id" uuid,
	"resolved_report_id" uuid,
	"result" text,
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "ai_research" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_asset_analyses" ADD CONSTRAINT "ai_asset_analyses_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_asset_analyses" ADD CONSTRAINT "ai_asset_analyses_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."instruments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_asset_analyses" ADD CONSTRAINT "ai_asset_analyses_ai_report_id_ai_reports_id_fk" FOREIGN KEY ("ai_report_id") REFERENCES "public"."ai_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_asset_analyses" ADD CONSTRAINT "ai_asset_analyses_recommendation_id_ai_recommendations_id_fk" FOREIGN KEY ("recommendation_id") REFERENCES "public"."ai_recommendations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_follow_ups" ADD CONSTRAINT "ai_follow_ups_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_follow_ups" ADD CONSTRAINT "ai_follow_ups_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."instruments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_follow_ups" ADD CONSTRAINT "ai_follow_ups_created_report_id_ai_reports_id_fk" FOREIGN KEY ("created_report_id") REFERENCES "public"."ai_reports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_follow_ups" ADD CONSTRAINT "ai_follow_ups_resolved_report_id_ai_reports_id_fk" FOREIGN KEY ("resolved_report_id") REFERENCES "public"."ai_reports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_asset_analyses_uq" ON "ai_asset_analyses" USING btree ("user_id","instrument_id","as_of");--> statement-breakpoint
CREATE INDEX "ai_asset_analyses_user_date_idx" ON "ai_asset_analyses" USING btree ("user_id","as_of");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_follow_ups_key_uq" ON "ai_follow_ups" USING btree ("user_id","key");--> statement-breakpoint
CREATE INDEX "ai_follow_ups_due_idx" ON "ai_follow_ups" USING btree ("user_id","status","due_date");