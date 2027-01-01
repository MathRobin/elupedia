CREATE TABLE "commune_slug_redirects" (
	"old_slug" varchar(220) PRIMARY KEY NOT NULL,
	"commune_code" varchar(5) NOT NULL,
	"commune_type" varchar(30) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "communes" (
	"code_insee" varchar(5) NOT NULL,
	"type" varchar(30) NOT NULL,
	"name" varchar(200) NOT NULL,
	"slug" varchar(220) NOT NULL,
	"department_code" varchar(3),
	"department_name" varchar(120),
	"region_code" varchar(3),
	"region_name" varchar(120),
	"parent_code" varchar(5),
	"is_active" boolean DEFAULT true NOT NULL,
	"millesime" smallint NOT NULL,
	"source" varchar(60) NOT NULL,
	"source_url" varchar(300) NOT NULL,
	"licence" varchar(60) NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "communes_code_insee_type_pk" PRIMARY KEY("code_insee","type")
);
--> statement-breakpoint
ALTER TABLE "commune_slug_redirects" ADD CONSTRAINT "commune_slug_redirects_commune_code_commune_type_communes_code_insee_type_fk" FOREIGN KEY ("commune_code","commune_type") REFERENCES "public"."communes"("code_insee","type") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "commune_slug_redirects_commune_idx" ON "commune_slug_redirects" USING btree ("commune_code","commune_type");--> statement-breakpoint
CREATE UNIQUE INDEX "communes_slug_commune_uidx" ON "communes" USING btree ("slug") WHERE type = 'commune';--> statement-breakpoint
CREATE INDEX "communes_parent_code_idx" ON "communes" USING btree ("parent_code");--> statement-breakpoint
CREATE INDEX "communes_department_code_idx" ON "communes" USING btree ("department_code");