CREATE TABLE "email_addresses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(320) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_addresses_email_unique" UNIQUE("email"),
	CONSTRAINT "email_addresses_normalized_check" CHECK ("email_addresses"."email" = lower(btrim("email_addresses"."email")) and "email_addresses"."email" like '%@%')
);
--> statement-breakpoint
CREATE TABLE "email_opt_outs" (
	"fingerprint" varchar(64) PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_opt_outs_fingerprint_check" CHECK (char_length("email_opt_outs"."fingerprint") = 64 and "email_opt_outs"."fingerprint" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "email_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"address_id" uuid NOT NULL,
	"kind" varchar(30) NOT NULL,
	"consent_at" timestamp with time zone NOT NULL,
	"consent_version" varchar(40) NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"confirmed_at" timestamp with time zone,
	"unsubscribed_at" timestamp with time zone,
	"last_sent_at" timestamp with time zone,
	"source_path" varchar(200),
	"planned_formula" varchar(20),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_subscriptions_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "email_subscriptions_kind_check" CHECK ("email_subscriptions"."kind" in ('alerte_parrainages', 'liste_attente')),
	CONSTRAINT "email_subscriptions_formula_check" CHECK ("email_subscriptions"."planned_formula" is null or ("email_subscriptions"."kind" = 'liste_attente' and "email_subscriptions"."planned_formula" in ('essentiel', 'suivi', 'ne_sait_pas'))),
	CONSTRAINT "email_subscriptions_source_path_check" CHECK ("email_subscriptions"."source_path" is null or ("email_subscriptions"."source_path" like '/%' and "email_subscriptions"."source_path" not like '%?%' and "email_subscriptions"."source_path" not like '%#%')),
	CONSTRAINT "email_subscriptions_confirmed_check" CHECK ("email_subscriptions"."confirmed_at" is null or "email_subscriptions"."confirmed_at" >= "email_subscriptions"."consent_at")
);
--> statement-breakpoint
ALTER TABLE "email_subscriptions" ADD CONSTRAINT "email_subscriptions_address_id_email_addresses_id_fk" FOREIGN KEY ("address_id") REFERENCES "public"."email_addresses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "email_subscriptions_active_idx" ON "email_subscriptions" USING btree ("address_id","kind") WHERE "email_subscriptions"."unsubscribed_at" is null;--> statement-breakpoint
CREATE INDEX "email_subscriptions_kind_idx" ON "email_subscriptions" USING btree ("kind");