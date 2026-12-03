ALTER TABLE "committees" ADD COLUMN "role" varchar(120);--> statement-breakpoint
-- Missions d'information et commissions d'enquête du Sénat : jusqu'ici
-- projetées sur « special_committee » faute de type dédié (voir
-- sources/senat-commissions.ts). Le type entre dans la clé d'upsert, donc
-- sans ce réétiquetage la prochaine ingestion créerait des lignes en double
-- au lieu de retrouver les existantes. Seules les lignes du Sénat sont
-- visées (`an_uid IS NULL`) ; les commissions spéciales de l'Assemblée
-- s'appellent « Commission spéciale … » et ne matchent pas.
UPDATE "committees" SET "type" = 'information_mission'
WHERE "type" = 'special_committee'
  AND "an_uid" IS NULL
  AND "name" ILIKE 'mission d%information%';--> statement-breakpoint
UPDATE "committees" SET "type" = 'inquiry_committee'
WHERE "type" = 'special_committee'
  AND "an_uid" IS NULL
  AND "name" ILIKE 'commission d%enqu%te%';
