CREATE TABLE "video_short_stats" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"video_short_id" uuid NOT NULL,
	"youtube_video_id" varchar(32) NOT NULL,
	"captured_at" timestamp with time zone DEFAULT now() NOT NULL,
	"views" integer NOT NULL,
	"likes" integer,
	"comments" integer
);
--> statement-breakpoint
ALTER TABLE "video_short_stats" ADD CONSTRAINT "video_short_stats_video_short_id_video_shorts_id_fk" FOREIGN KEY ("video_short_id") REFERENCES "public"."video_shorts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "video_short_stats_short_captured_idx" ON "video_short_stats" USING btree ("video_short_id","captured_at");