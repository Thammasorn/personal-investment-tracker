CREATE TABLE "goal_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"goal_id" uuid NOT NULL,
	"portfolio_id" uuid NOT NULL,
	"share_pct" numeric(11, 8) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "goal_allocations_share_range" CHECK ("goal_allocations"."share_pct" > 0 AND "goal_allocations"."share_pct" <= 100)
);
--> statement-breakpoint
ALTER TABLE "goal_allocations" ADD CONSTRAINT "goal_allocations_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal_allocations" ADD CONSTRAINT "goal_allocations_goal_id_goals_id_fk" FOREIGN KEY ("goal_id") REFERENCES "public"."goals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal_allocations" ADD CONSTRAINT "goal_allocations_portfolio_id_portfolios_id_fk" FOREIGN KEY ("portfolio_id") REFERENCES "public"."portfolios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "goal_allocations_goal_portfolio_uq" ON "goal_allocations" USING btree ("goal_id","portfolio_id");--> statement-breakpoint
CREATE INDEX "goal_allocations_portfolio_idx" ON "goal_allocations" USING btree ("portfolio_id");--> statement-breakpoint
CREATE INDEX "goal_allocations_user_idx" ON "goal_allocations" USING btree ("user_id");--> statement-breakpoint
-- GOAL-08 data step 1: `portfolios.goal_id` is frozen from here on. A bucket without a goal whose
-- portfolio had one takes it over, so that money keeps counting for the goal.
UPDATE "buckets" b SET "linked_goal_id" = p."goal_id" FROM "portfolios" p
 WHERE p."id" = b."portfolio_id" AND b."archived_at" IS NULL
   AND b."linked_goal_id" IS NULL AND p."goal_id" IS NOT NULL;--> statement-breakpoint
-- GOAL-08 data step 2: every ordinary portfolio that was linked to a goal becomes a 100 % share.
-- A portfolio behind an active bucket is skipped: it counts whole through the bucket's goal.
INSERT INTO "goal_allocations" ("user_id", "goal_id", "portfolio_id", "share_pct")
SELECT p."user_id", p."goal_id", p."id", 100 FROM "portfolios" p
 WHERE p."goal_id" IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM "buckets" b WHERE b."portfolio_id" = p."id" AND b."archived_at" IS NULL)
ON CONFLICT ("goal_id", "portfolio_id") DO NOTHING;
