CREATE TABLE "note_databases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"page_id" uuid NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"detached_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "note_db_columns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"database_id" uuid NOT NULL,
	"type" text NOT NULL,
	"name" text NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"position" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"deleted_batch" uuid
);
--> statement-breakpoint
CREATE TABLE "note_db_rows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"database_id" uuid NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"cells" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"position" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"deleted_batch" uuid
);
--> statement-breakpoint
CREATE TABLE "note_db_views" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"database_id" uuid NOT NULL,
	"type" text NOT NULL,
	"name" text NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"position" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"deleted_batch" uuid
);
--> statement-breakpoint
ALTER TABLE "note_pages" ADD COLUMN "database_row_id" uuid;--> statement-breakpoint
ALTER TABLE "note_databases" ADD CONSTRAINT "note_databases_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_databases" ADD CONSTRAINT "note_databases_page_id_note_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."note_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_db_columns" ADD CONSTRAINT "note_db_columns_database_id_note_databases_id_fk" FOREIGN KEY ("database_id") REFERENCES "public"."note_databases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_db_rows" ADD CONSTRAINT "note_db_rows_database_id_note_databases_id_fk" FOREIGN KEY ("database_id") REFERENCES "public"."note_databases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_db_views" ADD CONSTRAINT "note_db_views_database_id_note_databases_id_fk" FOREIGN KEY ("database_id") REFERENCES "public"."note_databases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "note_databases_page_idx" ON "note_databases" USING btree ("page_id");--> statement-breakpoint
CREATE INDEX "note_databases_user_idx" ON "note_databases" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "note_db_columns_db_idx" ON "note_db_columns" USING btree ("database_id");--> statement-breakpoint
CREATE INDEX "note_db_rows_db_idx" ON "note_db_rows" USING btree ("database_id");--> statement-breakpoint
CREATE INDEX "note_db_views_db_idx" ON "note_db_views" USING btree ("database_id");--> statement-breakpoint
ALTER TABLE "note_pages" ADD CONSTRAINT "note_pages_database_row_id_note_db_rows_id_fk" FOREIGN KEY ("database_row_id") REFERENCES "public"."note_db_rows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "note_pages_db_row_uq" ON "note_pages" USING btree ("database_row_id");