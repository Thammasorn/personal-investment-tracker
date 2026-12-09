CREATE TABLE "instrument_fundamentals" (
	"instrument_id" uuid PRIMARY KEY NOT NULL,
	"source" text DEFAULT 'yahoo' NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"fetched_at" timestamp with time zone,
	"error" text,
	"period_end" date,
	"quarter_end" date,
	"currency" text,
	"data" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_ideas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"ai_report_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"symbol" text NOT NULL,
	"market" text NOT NULL,
	"name" text,
	"instrument_id" uuid,
	"lenses" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"headline" text NOT NULL,
	"why" text,
	"risks" text,
	"what_to_check" text,
	"entry_note" text,
	"conviction" integer,
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"price_at_idea" numeric(20, 6),
	"status" text DEFAULT 'NEW' NOT NULL,
	"note_page_id" uuid,
	"followed_at" timestamp with time zone,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "price_history" ADD COLUMN "volume" bigint;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "idea_settings" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "instrument_fundamentals" ADD CONSTRAINT "instrument_fundamentals_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."instruments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ideas" ADD CONSTRAINT "stock_ideas_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ideas" ADD CONSTRAINT "stock_ideas_ai_report_id_ai_reports_id_fk" FOREIGN KEY ("ai_report_id") REFERENCES "public"."ai_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ideas" ADD CONSTRAINT "stock_ideas_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."instruments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ideas" ADD CONSTRAINT "stock_ideas_note_page_id_note_pages_id_fk" FOREIGN KEY ("note_page_id") REFERENCES "public"."note_pages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "stock_ideas_report_pos_uq" ON "stock_ideas" USING btree ("ai_report_id","position");--> statement-breakpoint
CREATE INDEX "stock_ideas_status_idx" ON "stock_ideas" USING btree ("user_id","status","created_at");--> statement-breakpoint
CREATE INDEX "stock_ideas_symbol_idx" ON "stock_ideas" USING btree ("user_id","symbol","market");