CREATE TABLE "mandate_corrections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mandate_id" uuid NOT NULL,
	"decision" varchar(30) NOT NULL,
	"previous_type" varchar(100) NOT NULL,
	"end_date" date,
	"source_url" text,
	"dataset_name" varchar(255) NOT NULL,
	"dataset_fetched_at" date NOT NULL,
	"note" text,
	"decided_by" varchar(255) NOT NULL,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mandate_corrections_decision_check" CHECK ("mandate_corrections"."decision" in ('mission_validee', 'fin_sourcee', 'information_fausse')),
	CONSTRAINT "mandate_corrections_fin_sourcee_check" CHECK ("mandate_corrections"."decision" <> 'fin_sourcee' or ("mandate_corrections"."end_date" is not null and "mandate_corrections"."source_url" is not null)),
	CONSTRAINT "mandate_corrections_source_url_check" CHECK ("mandate_corrections"."source_url" is null or "mandate_corrections"."source_url" ~* '^https?://')
);
--> statement-breakpoint
ALTER TABLE "mandates" ADD COLUMN "erroneous" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "mandate_corrections" ADD CONSTRAINT "mandate_corrections_mandate_id_mandates_id_fk" FOREIGN KEY ("mandate_id") REFERENCES "public"."mandates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mandate_corrections_mandate_idx" ON "mandate_corrections" USING btree ("mandate_id");