CREATE TABLE "senate_seats" (
	"official_id" uuid PRIMARY KEY NOT NULL,
	"seat_number" integer NOT NULL,
	"source_fetched_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "senate_seats_seat_number_check" CHECK ("senate_seats"."seat_number" between 1 and 348)
);
--> statement-breakpoint
ALTER TABLE "senate_seats" ADD CONSTRAINT "senate_seats_official_id_officials_id_fk" FOREIGN KEY ("official_id") REFERENCES "public"."officials"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "senate_seats_seat_number_idx" ON "senate_seats" USING btree ("seat_number");