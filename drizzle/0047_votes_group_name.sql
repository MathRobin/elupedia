ALTER TABLE "votes" ADD COLUMN "group_name" varchar(255);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "votes_official_id_idx" ON "votes" USING btree ("official_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "votes_ballot_id_idx" ON "votes" USING btree ("ballot_id");