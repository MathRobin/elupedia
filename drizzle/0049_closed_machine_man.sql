CREATE TABLE "mandate_proposals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" varchar(20) NOT NULL,
	"mandate_id" uuid,
	"official_id" uuid NOT NULL,
	"mandate_type" varchar(100) NOT NULL,
	"portfolio" varchar(255),
	"proposed_date" date,
	"reason" text NOT NULL,
	"source" varchar(255) NOT NULL,
	"dataset" varchar(255) NOT NULL,
	"snapshot_date" date NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"decided_by" varchar(255),
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mandate_proposals" ADD CONSTRAINT "mandate_proposals_mandate_id_mandates_id_fk" FOREIGN KEY ("mandate_id") REFERENCES "public"."mandates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mandate_proposals" ADD CONSTRAINT "mandate_proposals_official_id_officials_id_fk" FOREIGN KEY ("official_id") REFERENCES "public"."officials"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mandate_proposals_kind_mandate_idx" ON "mandate_proposals" USING btree ("kind","mandate_id");