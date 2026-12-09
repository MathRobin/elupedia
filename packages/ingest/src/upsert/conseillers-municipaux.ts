/**
 * Upsert des conseillers municipaux à partir du Répertoire national des élus
 * (`sources/rne-conseillers-municipaux.ts`). Appelé par
 * `run-conseillers-municipaux.ts`.
 *
 * Périmètre : TOUS les conseillers municipaux de France (~510 000 lignes),
 * quel que soit leur cumul de mandats (décision de Mathieu, ticket #290).
 * Les maires y figurent aussi : ils reçoivent un mandat `conseiller_municipal`
 * en plus de leur mandat `maire` (types distincts, pas de conflit).
 *
 * Tables écrites : `officials` (création uniquement, jamais de mise à jour
 * d'une fiche existante) et `mandates` (type 'conseiller_municipal',
 * `commune_code` = code INSEE de la commune, `district` = nom de commune,
 * `department` = nom de département, `start_date` = début du mandat de
 * conseiller ; la fonction d'adjoint/maire n'est pas stockée).
 * Clé de rapprochement official : (prénom, nom, date de naissance) normalisés
 * — le RNE ne fournit aucun identifiant stable. Mandat : (official_id, type,
 * commune_code) actif (end_date NULL). Une personne présente deux fois dans
 * la même commune (maire + maire délégué d'une commune nouvelle) est
 * dédoublonnée par `dedupeConseillers`.
 *
 * Volume : contrairement aux autres upserts RNE (une à trois requêtes par
 * ligne), tout est écrit par lots multi-lignes (BATCH_SIZE) : une requête de
 * création de fiches et une d'insertion de mandats par lot, au lieu de
 * ~1,5 million d'allers-retours Neon HTTP. Les index (fiches par clé, mandats
 * actifs par (official, commune)) sont chargés en mémoire une seule fois.
 *
 * Idempotent : mandat inchangé -> aucune écriture ; district/département ou
 * date antérieure -> mise à jour en place ; date de début plus récente
 * (réélection) -> clôture + nouveau mandat dans un batch Neon, ligne à ligne ;
 * mandat actif dont le titulaire a disparu du RNE pour sa commune -> clôturé à
 * la date du run (sauf si le fichier est anormalement petit, voir
 * MIN_COVERAGE_FOR_CLOSURE). Une violation de l'index unique
 * (official_id, type, start_date) est absorbée (ON CONFLICT DO NOTHING) et
 * comptée en `skipped`.
 * Reprise : un checkpoint fichier (`utils/checkpoint.ts`) mémorise la
 * dernière clé de tri traitée ; un run interrompu reprend après elle (les
 * lignes sont triées par commune/nom pour rendre ce curseur stable).
 */
import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { officials, mandates, normalizePersonName } from '@elupedia/shared';
import { eq, and, isNull, inArray } from 'drizzle-orm';
import type { RneConseillerMunicipal } from '../sources/rne-conseillers-municipaux.js';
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

const MANDATE_TYPE = 'conseiller_municipal' as const;
// Lignes par lot : 1000 x 7 colonnes reste très en dessous des 65 535
// paramètres d'une requête Postgres.
const BATCH_SIZE = 1000;
const CHECKPOINT_NAME = 'upsert-conseillers-municipaux';
// Pause entre deux lots pour limiter le débit vers Neon.
const BATCH_PAUSE_MS = 300;
// Taille des paquets d'identifiants pour la clôture en masse (inArray).
const CLOSE_CHUNK_SIZE = 5000;
// Garde-fou : si le fichier couvre moins de cette part des mandats actifs
// déjà en base, on le suppose tronqué et on ne clôture rien.
const MIN_COVERAGE_FOR_CLOSURE = 0.5;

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

// Suffixe numérique en cas de collision de slug (homonymes). `usedSlugs` est
// mis à jour pour que deux créations du même run ne se percutent pas.
function uniqueSlug(usedSlugs: Set<string>, base: string): string {
  if (!usedSlugs.has(base)) {
    usedSlugs.add(base);
    return base;
  }
  let suffix = 1;
  while (usedSlugs.has(`${base}-${suffix}`)) suffix++;
  const candidate = `${base}-${suffix}`;
  usedSlugs.add(candidate);
  return candidate;
}

function rowKey(row: RneConseillerMunicipal): string {
  return `${officialKey(row.firstName, row.lastName, row.birthDate)}|${row.communeCode}`;
}

// Ordre de traitement stable, également utilisé comme valeur de checkpoint.
// La date de naissance départage les homonymes d'une même commune.
export function sortKey(row: RneConseillerMunicipal): string {
  return `${row.communeCode}|${row.lastName}|${row.firstName}|${row.birthDate}`;
}

/**
 * Retire les doublons (même personne, même commune) : maire + maire délégué
 * d'une commune nouvelle, notamment. Garde la première occurrence ; si une
 * occurrence a un début de mandat plus ancien, c'est elle qui est retenue.
 * Retourne les lignes triées par `sortKey`.
 */
export function dedupeConseillers(
  rows: RneConseillerMunicipal[],
): RneConseillerMunicipal[] {
  const byKey = new Map<string, RneConseillerMunicipal>();
  for (const row of rows) {
    const key = rowKey(row);
    const existing = byKey.get(key);
    if (!existing || row.mandateStartDate < existing.mandateStartDate) {
      byKey.set(key, row);
    }
  }
  return [...byKey.values()].sort((a, b) =>
    sortKey(a).localeCompare(sortKey(b)),
  );
}

/**
 * Crée les officials manquants puis synchronise les mandats de conseiller
 * municipal avec le RNE (écriture DB par lots, checkpoint fichier). Retourne
 * les compteurs officials créés / mandates insérés ou mis à jour / ended /
 * reelected / unchanged / skipped.
 */
export async function upsertConseillersMunicipaux(
  db: NeonHttpDatabase,
  conseillers: RneConseillerMunicipal[],
) {
  const summary = {
    officials: 0,
    mandates: 0,
    ended: 0,
    reelected: 0,
    unchanged: 0,
    skipped: 0,
  };

  const sorted = dedupeConseillers(conseillers);

  const checkpoint = loadCheckpoint(CHECKPOINT_NAME);
  let startIndex = 0;
  if (checkpoint) {
    startIndex = sorted.findIndex((row) => sortKey(row) > checkpoint);
    if (startIndex === -1) startIndex = sorted.length;
    logger.info(
      `  Checkpoint found — resuming after "${checkpoint}" (skipping ${startIndex}/${sorted.length})`,
    );
  }

  const allOfficials = await db
    .select({
      id: officials.id,
      firstName: officials.firstName,
      lastName: officials.lastName,
      birthDate: officials.birthDate,
      slug: officials.slug,
    })
    .from(officials);

  const officialByKey = new Map<string, { id: string; slug: string | null }>();
  for (const official of allOfficials) {
    officialByKey.set(
      officialKey(official.firstName, official.lastName, official.birthDate),
      { id: official.id, slug: official.slug },
    );
  }
  // Identités alternatives (fusions de doublons, corrections) : la clé source
  // redirige vers la fiche cible au lieu de recréer une fiche.
  const officialById = new Map(allOfficials.map((o) => [o.id, o]));
  applyOfficialAliases(officialByKey, await loadOfficialAliases(db), (id) => {
    const o = officialById.get(id);
    return o ? { id: o.id, slug: o.slug } : undefined;
  });

  const usedSlugs = new Set(
    allOfficials
      .filter((official) => official.slug)
      .map((official) => official.slug!),
  );

  // Mandats actifs déjà en base, indexés par (fiche, commune).
  const activeRows = await db
    .select({
      id: mandates.id,
      officialId: mandates.officialId,
      communeCode: mandates.communeCode,
      startDate: mandates.startDate,
      district: mandates.district,
      department: mandates.department,
    })
    .from(mandates)
    .where(and(eq(mandates.type, MANDATE_TYPE), isNull(mandates.endDate)));

  const activeByPair = new Map<
    string,
    {
      id: string;
      startDate: string;
      district: string | null;
      department: string | null;
    }
  >();
  for (const mandate of activeRows) {
    activeByPair.set(`${mandate.officialId}|${mandate.communeCode}`, mandate);
  }

  // Clôture des mandats dont le titulaire n'est plus listé pour sa commune.
  // Exécuté à chaque run, y compris en reprise sur checkpoint. Une fiche
  // absente de la base n'a pas de mandat actif : seules les fiches connues
  // comptent pour construire l'ensemble « présent dans le RNE ».
  const today = new Date().toISOString().split('T')[0];
  const currentPairs = new Set<string>();
  for (const row of sorted) {
    const known = officialByKey.get(
      officialKey(row.firstName, row.lastName, row.birthDate),
    );
    if (known) currentPairs.add(`${known.id}|${row.communeCode}`);
  }
  const staleIds = activeRows
    .filter(
      (mandate) =>
        !currentPairs.has(`${mandate.officialId}|${mandate.communeCode}`),
    )
    .map((mandate) => mandate.id);

  if (
    activeRows.length > 0 &&
    sorted.length < activeRows.length * MIN_COVERAGE_FOR_CLOSURE
  ) {
    logger.warn(
      `  RNE file looks truncated (${sorted.length} rows for ${activeRows.length} active mandates): no mandate closed`,
    );
  } else {
    for (let i = 0; i < staleIds.length; i += CLOSE_CHUNK_SIZE) {
      await db
        .update(mandates)
        .set({ endDate: today, updatedAt: new Date() })
        .where(inArray(mandates.id, staleIds.slice(i, i + CLOSE_CHUNK_SIZE)));
    }
    summary.ended = staleIds.length;
    const staleSet = new Set(staleIds);
    for (const mandate of activeRows) {
      if (staleSet.has(mandate.id)) {
        activeByPair.delete(`${mandate.officialId}|${mandate.communeCode}`);
      }
    }
  }

  const totalBatches = Math.ceil((sorted.length - startIndex) / BATCH_SIZE);

  for (let start = startIndex; start < sorted.length; start += BATCH_SIZE) {
    const batch = sorted.slice(start, start + BATCH_SIZE);
    const batchNum = Math.floor((start - startIndex) / BATCH_SIZE) + 1;
    logger.info(
      `  Processing batch ${batchNum}/${totalBatches} (${batch.length} conseillers)`,
    );

    // 1. Fiches manquantes, créées en une requête. Plusieurs lignes du lot
    // peuvent viser la même nouvelle personne (conseiller de deux communes) :
    // `pending` dédoublonne par clé avant l'insertion.
    const pending = new Map<
      string,
      { firstName: string; lastName: string; birthDate: string; slug: string }
    >();
    for (const row of batch) {
      const key = officialKey(row.firstName, row.lastName, row.birthDate);
      if (officialByKey.has(key) || pending.has(key)) continue;
      pending.set(key, {
        firstName: row.firstName,
        lastName: row.lastName,
        birthDate: row.birthDate,
        slug: uniqueSlug(usedSlugs, slugify(row.firstName, row.lastName)),
      });
    }
    if (pending.size > 0) {
      const toInsert = [...pending.values()];
      const inserted = await db
        .insert(officials)
        .values(toInsert)
        .returning({ id: officials.id, slug: officials.slug });
      const idBySlug = new Map(inserted.map((o) => [o.slug, o.id]));
      for (const [key, created] of pending) {
        const id = idBySlug.get(created.slug);
        if (!id) throw new Error(`Official not returned for ${created.slug}`);
        officialByKey.set(key, { id, slug: created.slug });
      }
      summary.officials += inserted.length;
    }

    // 2. Mandats : insertion groupée des nouveaux, mises à jour au cas par cas.
    const toInsert: Array<{
      officialId: string;
      type: typeof MANDATE_TYPE;
      district: string;
      department: string;
      startDate: string;
      communeCode: string;
    }> = [];

    for (const row of batch) {
      const official = officialByKey.get(
        officialKey(row.firstName, row.lastName, row.birthDate),
      )!;
      const pair = `${official.id}|${row.communeCode}`;
      const active = activeByPair.get(pair);
      const mandateValues = {
        officialId: official.id,
        type: MANDATE_TYPE,
        district: row.communeName,
        department: row.departmentName,
        startDate: row.mandateStartDate,
        communeCode: row.communeCode,
      };

      if (!active) {
        toInsert.push(mandateValues);
        // Réserve la paire : un doublon résiduel dans le lot ne sera pas
        // inséré deux fois (l'id réel n'est pas utile ici).
        activeByPair.set(pair, {
          id: '',
          startDate: row.mandateStartDate,
          district: row.communeName,
          department: row.departmentName,
        });
        continue;
      }

      const label = `${row.firstName} ${row.lastName} (${row.communeName}, ${row.communeCode})`;

      if (row.mandateStartDate > active.startDate && active.id) {
        // Réélection : clôture de l'ancien mandat et ouverture du nouveau
        // dans le même batch (transaction Neon) pour ne jamais clore sans
        // remplaçant.
        try {
          await db.batch([
            db
              .update(mandates)
              .set({ endDate: row.mandateStartDate, updatedAt: new Date() })
              .where(eq(mandates.id, active.id)),
            db.insert(mandates).values(mandateValues),
          ]);
          summary.reelected++;
          summary.mandates++;
          activeByPair.set(pair, {
            id: '',
            startDate: row.mandateStartDate,
            district: row.communeName,
            department: row.departmentName,
          });
        } catch (error) {
          if (isUniqueViolation(error)) {
            logger.warn(`  Skipping mandate for ${label}: unique violation`);
            summary.skipped++;
          } else {
            throw error;
          }
        }
      } else if (
        active.id &&
        (row.mandateStartDate !== active.startDate ||
          row.communeName !== active.district ||
          row.departmentName !== active.department)
      ) {
        // Date antérieure (correction du RNE) ou libellé modifié : mise à
        // jour en place, sans historisation.
        try {
          await db
            .update(mandates)
            .set({
              district: row.communeName,
              department: row.departmentName,
              startDate: row.mandateStartDate,
              endDate: null,
              updatedAt: new Date(),
            })
            .where(eq(mandates.id, active.id));
          summary.mandates++;
        } catch (error) {
          if (isUniqueViolation(error)) {
            logger.warn(
              `  Skipping mandate update for ${label}: unique violation`,
            );
            summary.skipped++;
          } else {
            throw error;
          }
        }
      } else {
        summary.unchanged++;
      }
    }

    if (toInsert.length > 0) {
      const inserted = await db
        .insert(mandates)
        .values(toInsert)
        .onConflictDoNothing()
        .returning({ id: mandates.id });
      summary.mandates += inserted.length;
      const conflicts = toInsert.length - inserted.length;
      if (conflicts > 0) {
        logger.warn(
          `  ${conflicts} mandate(s) skipped: unique (official, type, start_date) already taken — likely homonyms or bad source data`,
        );
        summary.skipped += conflicts;
      }
    }

    saveCheckpoint(CHECKPOINT_NAME, sortKey(batch[batch.length - 1]));
    await new Promise((resolve) => setTimeout(resolve, BATCH_PAUSE_MS));
  }

  clearCheckpoint(CHECKPOINT_NAME);

  logger.info(
    `Conseillers municipaux: ${summary.officials} officials created, ${summary.mandates} mandates upserted, ${summary.unchanged} unchanged, ${summary.ended} mandates ended, ${summary.reelected} re-elections historized, ${summary.skipped} skipped`,
  );
  return summary;
}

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
