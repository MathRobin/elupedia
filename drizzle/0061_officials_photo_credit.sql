ALTER TABLE "officials" ADD COLUMN "photo_credit_author" text;--> statement-breakpoint
ALTER TABLE "officials" ADD COLUMN "photo_credit_license" varchar(100);--> statement-breakpoint
ALTER TABLE "officials" ADD COLUMN "photo_credit_license_url" varchar(1024);--> statement-breakpoint
ALTER TABLE "officials" ADD COLUMN "photo_credit_source_url" varchar(1024);--> statement-breakpoint
ALTER TABLE "officials" ADD CONSTRAINT "officials_photo_credit_license_url_check" CHECK ("officials"."photo_credit_license_url" is null or "officials"."photo_credit_license_url" ~ '^https://[^[:space:]]+$');--> statement-breakpoint
ALTER TABLE "officials" ADD CONSTRAINT "officials_photo_credit_source_url_check" CHECK ("officials"."photo_credit_source_url" is null or "officials"."photo_credit_source_url" ~ '^https://[^[:space:]]+$');