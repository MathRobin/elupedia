CREATE TABLE "official_slug_redirects" (
	"old_slug" varchar(512) PRIMARY KEY NOT NULL,
	"official_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "official_slug_redirects" ADD CONSTRAINT "official_slug_redirects_official_id_officials_id_fk" FOREIGN KEY ("official_id") REFERENCES "public"."officials"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "official_slug_redirects_official_id_idx" ON "official_slug_redirects" USING btree ("official_id");