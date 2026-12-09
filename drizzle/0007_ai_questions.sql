CREATE TABLE "ai_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"scope_type" text NOT NULL,
	"scope_id" uuid,
	"parent_id" uuid,
	"body" text NOT NULL,
	"urgency" text DEFAULT 'NOW' NOT NULL,
	"status" text DEFAULT 'OPEN' NOT NULL,
	"answer" text,
	"detail_markdown" text,
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"answer_report_id" uuid,
	"note_page_id" uuid,
	"served_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answered_at" timestamp with time zone,
	"seen_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "ai_questions" ADD CONSTRAINT "ai_questions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_questions" ADD CONSTRAINT "ai_questions_parent_id_ai_questions_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."ai_questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_questions" ADD CONSTRAINT "ai_questions_answer_report_id_ai_reports_id_fk" FOREIGN KEY ("answer_report_id") REFERENCES "public"."ai_reports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_questions_status_idx" ON "ai_questions" USING btree ("user_id","status","created_at");--> statement-breakpoint
CREATE INDEX "ai_questions_scope_idx" ON "ai_questions" USING btree ("user_id","scope_type","scope_id");