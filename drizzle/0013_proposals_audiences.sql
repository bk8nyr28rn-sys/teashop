CREATE TABLE "community_proposal" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"reason" text,
	"status" "application_status" DEFAULT 'pending' NOT NULL,
	"community_id" text,
	"reviewer_id" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "announcement" ADD COLUMN "community_id" text;--> statement-breakpoint
ALTER TABLE "community" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "community_proposal" ADD CONSTRAINT "community_proposal_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_proposal" ADD CONSTRAINT "community_proposal_community_id_community_id_fk" FOREIGN KEY ("community_id") REFERENCES "public"."community"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_proposal" ADD CONSTRAINT "community_proposal_reviewer_id_user_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "community_proposal_queue_idx" ON "community_proposal" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "community_proposal_one_pending" ON "community_proposal" USING btree ("user_id") WHERE "community_proposal"."status" = 'pending';--> statement-breakpoint
ALTER TABLE "announcement" ADD CONSTRAINT "announcement_community_id_community_id_fk" FOREIGN KEY ("community_id") REFERENCES "public"."community"("id") ON DELETE cascade ON UPDATE no action;