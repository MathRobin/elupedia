/**
 * Upsert des maires à partir du Répertoire national des élus
 * (`sources/rne-maires.ts`). Appelé par `run-maires.ts` (étape 1, avant
 * adresses de mairie, photos et scrape des sites).
 *
 * Tables écrites : `officials` (création uniquement, jamais de mise à jour
 * d'une fiche existante) et `mandates` (type 'maire', `commune_code` = code
 * INSEE, `district` = nom de commune, `department` = nom de département).
 * Clé de rapprochement official : (prénom, nom, date de naissance), en
 * minuscules — le RNE ne fournit aucun identifiant stable. Mandat : un seul
 * mandat 'maire' actif par commune ; pour un maire donné,
 * (official_id, type, commune_code) actif (end_date NULL).
 * Clôture ignorée (#759) : si la prise de fonction du successeur n'est pas
 * postérieure au début du mandat du prédécesseur, la clôture donnerait une plage
 * vide : le prédécesseur est clos à la date du constat (aujourd'hui, il ne figure
 * plus au RNE) avec une provenance « fin constatée » (summary.endedConstatee). Seul
 * cas restant : prédécesseur commencé le jour même, compté en skippedZeroLength
 * (doublon transitoire, résorbé à la passe suivante). Rattrapage des lignes déjà
 * créées : `ingest:mandats:repair --rule plages-doublons`.
 *
 * Idempotent : date inchangée ou antérieure -> réécriture en place ; date de
 * prise de fonction plus récente -> clôture + nouveau mandat (réélection
 * historisée) ; commune absente du RNE -> mandat actif clôturé à la date du
 * run ; autre titulaire dans le RNE -> mandat du prédécesseur clôturé à la
 * date de prise de fonction du successeur. Une violation de l'index unique
 * (official_id, type, start_date) est absorbée et comptée en `skipped`.
 * Reprise : un checkpoint fichier (`utils/checkpoint.ts`) mémorise la
 * dernière clé de tri traitée ; un run interrompu reprend après elle (les
 * maires sont triés par commune/nom pour rendre ce curseur stable).
 *
 * Lecture de `officials` (ou `mandates`) paginée par `selectAllById` (#575) :
 * une requête sans limite dépasse la limite Neon HTTP à ~500 000 lignes.
 * Voir docs/INGEST.md, « Lectures en une requête ».

 *
 * Attribution du slug à la création : `upsert/slug-pool.ts` (#608), qui tient compte de
 * `official_slug_redirects`.
 */
import { loadTakenSlugs, uniqueSlug } from './slug-pool.js';
import { isClosureAfterStart } from './mandate-match.js';
import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { officials, mandates, normalizePersonName } from '@elupedia/shared';
import { eq, and, isNull, gt } from 'drizzle-orm';
import type { RneMaire } from '../sources/rne-maires.js';
import { RNE_MAIRES_URL } from '../sources/rne-maires.js';
import { writeProvenance } from './provenance.js';
import { logger } from '../logger.js';
import {
  applyOfficialAliases,
  loadOfficialAliases,
} from './official-aliases.js';
import {
  loadCheckpoint,
  saveCheckpoint,
  clearCheckpoint,
} from '../utils/checkpoint.js';
import { putIfAbsent, selectAllById } from '../utils/paged-select.js';

const MANDATE_TYPE = 'maire' as const;
/** Provenance des fins constatées (#778) : source RNE, Licence Ouverte 2.0. */
const RNE_SOURCE_NAME = 'Répertoire national des élus (RNE) - data.gouv.fr';
const RNE_LEGAL_BASIS = 'Licence Ouverte 2.0 (Etalab) - RNE';
const BATCH_SIZE = 200;
const CHECKPOINT_NAME = 'upsert-mayors';
// Pause entre deux lots pour limiter le débit de requêtes vers Neon
// (~35 000 maires, plusieurs requêtes par maire).
const BATCH_PAUSE_MS = 1200;

// Code SQLSTATE Postgres "unique_violation", éventuellement enveloppé dans
// `cause` par le driver Neon HTTP.
function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  if ('code' in error && (error as { code?: unknown }).code === '23505') {
    return true;
  }
  if ('cause' in error) {
    return isUniqueViolation((error as { cause?: unknown }).cause);
  }
  return false;
}

function slugify(firstName: string, lastName: string): string {
  return `${firstName}-${lastName}`
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

// Clé d'identité d'une personne, faute d'identifiant RNE stable.
function officialKey(
  firstName: string,
  lastName: string,
  birthDate: string | null,
): string {
  return `${normalizePersonName(firstName)}|${normalizePersonName(lastName)}|${birthDate ?? ''}`;
}

// Ordre de traitement stable, également utilisé comme valeur de checkpoint.
function sortKey(maire: RneMaire): string {
  return `${maire.communeCode}|${maire.lastName}|${maire.firstName}`;
}

/**
 * Crée les officials manquants puis synchronise les mandats de maire avec le
 * RNE (écriture DB, checkpoint fichier). Retourne les compteurs officials
 * créés / mandates upsertés / ended / reelected / skipped.
 * `options.batchPauseMs` : pause entre deux lots (1200 ms par défaut, débit Neon) ;
 * les tests la mettent à 0 pour ne pas attendre réellement.
 */
export async function upsertMayors(
  db: NeonHttpDatabase,
  maires: RneMaire[],
  options: { batchPauseMs?: number } = {},
) {
  const batchPauseMs = options.batchPauseMs ?? BATCH_PAUSE_MS;
  const summary = {
    officials: 0,
    mandates: 0,
    ended: 0,
    skippedZeroLength: 0,
    endedConstatee: 0,
    reelected: 0,
    skipped: 0,
  };

  const sorted = [...maires].sort((a, b) =>
    sortKey(a).localeCompare(sortKey(b)),
  );

  const checkpoint = loadCheckpoint(CHECKPOINT_NAME);
  let startIndex = 0;
  if (checkpoint) {
    startIndex = sorted.findIndex((maire) => sortKey(maire) > checkpoint);
    if (startIndex === -1) startIndex = sorted.length;
    logger.info(
      `  Checkpoint found — resuming after "${checkpoint}" (skipping ${startIndex}/${sorted.length})`,
    );
  }

  const allOfficials = await selectAllById((afterId, limit) =>
    db
      .select({
        id: officials.id,
        firstName: officials.firstName,
        lastName: officials.lastName,
        birthDate: officials.birthDate,
        slug: officials.slug,
      })
      .from(officials)
      .where(afterId === null ? undefined : gt(officials.id, afterId))
      .orderBy(officials.id)
      .limit(limit),
  );

  const officialByKey = new Map<string, { id: string; slug: string | null }>();
  for (const official of allOfficials) {
    putIfAbsent(
      officialByKey,
      officialKey(official.firstName, official.lastName, official.birthDate),
      { id: official.id, slug: official.slug },
    );
  }
  // Identités alternatives (fusions de doublons, corrections) : la clé source
  // redirige vers la fiche cible au lieu de recréer une fiche.
  applyOfficialAliases(officialByKey, await loadOfficialAliases(db), (id) => {
    const o = allOfficials.find((x) => x.id === id);
    return o ? { id: o.id, slug: o.slug } : undefined;
  });

  const usedSlugs = await loadTakenSlugs(
    db,
    allOfficials.map((o) => o.slug),
  );

  // Un seul maire actif par commune : cette Map sert à détecter les
  // changements de titulaire et est tenue à jour au fil des insertions.
  const activeMandatesByCommune = new Map<
    string,
    { id: string; officialId: string; startDate: string }
  >();
  const activeMandates = await db
    .select({
      id: mandates.id,
      officialId: mandates.officialId,
      communeCode: mandates.communeCode,
      startDate: mandates.startDate,
    })
    .from(mandates)
    .where(and(eq(mandates.type, MANDATE_TYPE), isNull(mandates.endDate)));

  for (const mandate of activeMandates) {
    if (mandate.communeCode) {
      activeMandatesByCommune.set(mandate.communeCode, {
        id: mandate.id,
        officialId: mandate.officialId,
        startDate: mandate.startDate,
      });
    }
  }

  const rneCommuneCodes = new Set(sorted.map((maire) => maire.communeCode));
  const today = new Date().toISOString().split('T')[0];

  // Clôture des mandats des communes disparues du RNE (maire parti, commune
  // fusionnée, etc.). Exécuté à chaque run, y compris en reprise sur
  // checkpoint.
  for (const [communeCode, mandate] of activeMandatesByCommune) {
    if (!rneCommuneCodes.has(communeCode)) {
      await db
        .update(mandates)
        .set({ endDate: today, updatedAt: new Date() })
        .where(eq(mandates.id, mandate.id));
      summary.ended++;
    }
  }

  const totalBatches = Math.ceil((sorted.length - startIndex) / BATCH_SIZE);

  for (let start = startIndex; start < sorted.length; start += BATCH_SIZE) {
    const batch = sorted.slice(start, start + BATCH_SIZE);
    const batchNum = Math.floor((start - startIndex) / BATCH_SIZE) + 1;
    logger.info(
      `  Processing batch ${batchNum}/${totalBatches} (${batch.length} maires)`,
    );

    for (const maire of batch) {
      const key = officialKey(maire.firstName, maire.lastName, maire.birthDate);
      let official = officialByKey.get(key);

      if (!official) {
        const slug = uniqueSlug(
          usedSlugs,
          slugify(maire.firstName, maire.lastName),
        );
        const [inserted] = await db
          .insert(officials)
          .values({
            firstName: maire.firstName,
            lastName: maire.lastName,
            birthDate: maire.birthDate,
            slug,
          })
          .returning({ id: officials.id });
        official = { id: inserted!.id, slug };
        officialByKey.set(key, official);
        summary.officials++;
      }

      // Changement de titulaire : le mandat du prédécesseur est clos à la
      // date de prise de fonction du successeur (à défaut, aujourd'hui).
      const previous = activeMandatesByCommune.get(maire.communeCode);

      const closeAt =
        maire.functionStartDate || maire.mandateStartDate || today;
      // Successeur pris en fonction le jour même où le prédécesseur a commencé
      // (#759) : la clôture à cette date donnerait une plage vide. Le
      // prédécesseur est alors clos à la date du constat (aujourd'hui : il ne
      // figure plus au RNE), avec une provenance « fin constatée ». Sans cette
      // clôture, deux maires seraient en cours sur la commune. Voir
      // docs/INGEST.md, « ingest:mandats:repair ».
      if (previous && previous.officialId !== official.id) {
        const constatee = !isClosureAfterStart(previous.startDate, closeAt);
        const endDate = constatee ? today : closeAt;
        if (!isClosureAfterStart(previous.startDate, endDate)) {
          logger.warn(
            `  Clôture ignorée pour ${maire.communeCode} : mandat précédent commencé le ${previous.startDate}, le jour du constat ${today} n'est pas postérieur ; doublon transitoire jusqu'à la passe du lendemain`,
          );
          summary.skippedZeroLength++;
        } else {
          await db
            .update(mandates)
            .set({
              endDate,
              updatedAt: new Date(),
            })
            .where(eq(mandates.id, previous.id));
          if (constatee) {
            await writeProvenance(db, {
              sourceTable: 'mandates',
              sourceRecordId: previous.id,
              sourceName: RNE_SOURCE_NAME,
              sourceUrl: RNE_MAIRES_URL,
              legalBasis: RNE_LEGAL_BASIS,
              rawData: {
                motif: 'fin-constatee',
                successeurPriseDeFonction: closeAt,
                dateConstat: today,
              },
            });
            summary.endedConstatee++;
          }
          summary.ended++;
          activeMandatesByCommune.delete(maire.communeCode);
        }
      }

      const activeMandateRows = await db
        .select({ id: mandates.id, startDate: mandates.startDate })
        .from(mandates)
        .where(
          and(
            eq(mandates.officialId, official.id),
            eq(mandates.type, MANDATE_TYPE),
            eq(mandates.communeCode, maire.communeCode),
            isNull(mandates.endDate),
          ),
        )
        .limit(1);
      const activeMandate = activeMandateRows[0];

      // functionStartDate (prise de fonction de CET élu) plutôt que
      // mandateStartDate (élection du conseil municipal, inchangée lors
      // d'un remplacement en cours de mandat — ex. démission) : sinon un
      // remplacement se voit attribuer la date de début du prédécesseur.
      const newStartDate = maire.functionStartDate || maire.mandateStartDate;

      const label = `${maire.firstName} ${maire.lastName} (${maire.communeName}, ${maire.communeCode})`;

      if (!newStartDate) {
        logger.warn(
          `  Skipping mandate for ${label}: ` +
            `no mandate/function start date in source data`,
        );
        summary.skipped++;
        continue;
      }

      const mandateValues = {
        officialId: official.id,
        type: MANDATE_TYPE,
        district: maire.communeName,
        department: maire.departmentName,
        startDate: newStartDate,
        communeCode: maire.communeCode,
      };

      // Une date de prise de fonction postérieure à celle du mandat actif
      // signale une réélection ou un remplacement : on clôt l'ancien mandat
      // et on en ouvre un nouveau. Une date antérieure est une simple
      // correction de la période en cours (RNE précise une date
      // provisoire) : on met à jour la ligne existante sans l'historiser.
      const isReelection =
        !!activeMandate && newStartDate > activeMandate.startDate;

      if (!activeMandate) {
        try {
          const [inserted] = await db
            .insert(mandates)
            .values(mandateValues)
            .returning({ id: mandates.id });
          activeMandatesByCommune.set(maire.communeCode, {
            id: inserted!.id,
            officialId: official.id,
            startDate: newStartDate,
          });
          summary.mandates++;
        } catch (error) {
          if (isUniqueViolation(error)) {
            logger.warn(
              `  Skipping mandate for ${label}: ` +
                `official already has a "${MANDATE_TYPE}" mandate starting on the same date elsewhere — likely a homonym or bad source data`,
            );
            summary.skipped++;
          } else {
            throw error;
          }
        }
      } else if (isReelection) {
        try {
          // Clôture de l'ancien mandat et ouverture du nouveau dans le même
          // batch (transaction unique côté Neon) : si l'insertion échoue
          // (contrainte unique violée), la clôture est annulée avec elle —
          // jamais de mandat clos sans remplaçant.
          const [, [inserted]] = await db.batch([
            db
              .update(mandates)
              .set({ endDate: newStartDate, updatedAt: new Date() })
              .where(eq(mandates.id, activeMandate.id)),
            db
              .insert(mandates)
              .values(mandateValues)
              .returning({ id: mandates.id }),
          ]);
          activeMandatesByCommune.set(maire.communeCode, {
            id: inserted!.id,
            officialId: official.id,
            startDate: newStartDate,
          });
          summary.reelected++;
          summary.mandates++;
        } catch (error) {
          if (isUniqueViolation(error)) {
            logger.warn(
              `  Skipping mandate for ${label}: ` +
                `official already has a "${MANDATE_TYPE}" mandate starting on the same date elsewhere — likely a homonym or bad source data`,
            );
            summary.skipped++;
          } else {
            throw error;
          }
        }
      } else {
        try {
          await db
            .update(mandates)
            .set({
              district: maire.communeName,
              department: maire.departmentName,
              startDate: newStartDate,
              endDate: null,
              updatedAt: new Date(),
            })
            .where(eq(mandates.id, activeMandate.id));
          summary.mandates++;
        } catch (error) {
          if (isUniqueViolation(error)) {
            logger.warn(
              `  Skipping mandate update for ${label}: ` +
                `official already has a "${MANDATE_TYPE}" mandate starting on the same date elsewhere — likely a homonym or bad source data`,
            );
            summary.skipped++;
          } else {
            throw error;
          }
        }
      }
    }

    saveCheckpoint(CHECKPOINT_NAME, sortKey(batch[batch.length - 1]));
    await new Promise((resolve) => setTimeout(resolve, batchPauseMs));
  }

  clearCheckpoint(CHECKPOINT_NAME);

  logger.info(
    `Mayors: ${summary.officials} officials created, ${summary.mandates} mandates upserted, ${summary.ended} mandates ended, ${summary.reelected} re-elections historized`,
  );
  return summary;
}
