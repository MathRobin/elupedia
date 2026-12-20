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
 * conseiller ; les fonctions d'adjoint sont des mandats `adjoint_maire`, voir
 * plus bas).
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
 * Adjoints (#561) : pour chaque ligne dont le libellé désigne un adjoint, un
 * mandat `adjoint_maire` sur la même fiche et la même commune, `rank` = rang
 * lu dans le libellé, `start_date` = début de la fonction (à défaut, début du
 * mandat de conseiller). Le mandat de conseiller reste. Changement de rang ou
 * date postérieure : l'ancien mandat est clos à la date de la nouvelle fonction
 * et un nouveau s'ouvre (même transaction). Date antérieure : correction en
 * place. Fonction perdue (fiche et commune présentes, pas d'adjoint sur le
 * couple) : mandat clos à la date du run, avec les mêmes garde-fous que les
 * conseillers (couverture globale et par département, lignes rejetées). Les
 * fonctions sont lues sur les lignes brutes, avant dédoublonnage. Doublon de
 * couple (fiche, commune) : la fonction la plus récente l'emporte, puis le plus
 * petit rang (ordre total, indépendant de l'ordre des lignes). Retrait de la
 * fonction la plus récente du fichier : le mandat en base, plus récent, est
 * réécrit en place sur l'ancienne fonction (correction, pas de nouveau mandat).
 * Rang illisible
 * ou hors 1–99 : ni écrit ni clôturé, compté (`adjointUnknownRank`).
 *
 * Journal : les lignes détaillées (réouverture, mise à jour en place, conflit
 * d'index, adjoints) sont plafonnées par catégorie (`detail-log.ts`) ; les
 * écritures ne changent pas.
 *
 * Idempotent : mandat inchangé -> aucune écriture ; district/département ou
 * date antérieure -> mise à jour en place ; date de début plus récente
 * (réélection) -> clôture + nouveau mandat dans un batch Neon, ligne à ligne ;
 * mandat clos dont la personne réapparaît dans la même commune avec la même
 * date de début -> rouvert (end_date NULL), sinon l'index unique
 * (official_id, type, start_date) la laisserait sans mandat actif. Une
 * violation de cet index à l'insertion est absorbée (ON CONFLICT DO NOTHING)
 * et comptée en `skipped`.
 *
 * Clôture automatique, volontairement prudente : un mandat actif n'est clos
 * (end_date = date du run) que si (1) la personne figure dans le fichier, (2)
 * la commune figure dans le fichier, (3) le couple (personne, commune) n'y
 * figure plus. Une personne ou une commune absente du fichier n'est donc
 * JAMAIS clôturée (fichier partiel, ligne rejetée, homonyme mal rapproché) ;
 * contrepartie : un élu qui quitte tout conseil municipal garde son mandat
 * ouvert, à traiter à part. Garde-fous en plus : fichier global sous 50 % des
 * mandats actifs (MIN_COVERAGE_FOR_CLOSURE) ou département sous 50 % des
 * siens -> aucune clôture (globale ou dans ce département) ; ligne rejetée
 * par le parseur (`rejected`) -> pas de clôture pour la personne visée (ou
 * toute clôture suspendue si la ligne est inattribuable).
 *
 * Reprise : un checkpoint fichier (`utils/checkpoint.ts`) mémorise la
 * dernière clé de tri traitée ; un run interrompu reprend après elle (les
 * lignes sont triées en code-unit par commune/nom, avec le même comparateur
 * pour le tri et la reprise). Le checkpoint est lié à une empreinte du fichier
 * (`fingerprintRows` : effectif + contenu trié) et à la base cible
 * (`options.targetId`, empreinte de DATABASE_URL) : un fichier ou une base
 * différente repart de zéro.
 *
 * Lectures : fiches et mandats du type lus par pages keyset
 * (`utils/paged-select.ts`), une requête unique dépassant la limite Neon HTTP
 * de 64 MiB au-delà de ~500 000 lignes.
 */
import { createHash } from 'node:crypto';
import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { officials, mandates, normalizePersonName } from '@elupedia/shared';
import { and, eq, gt, inArray } from 'drizzle-orm';
import {
  ADJOINT_RANK_UNKNOWN,
  parseAdjointRank,
  type RejectedRow,
  type RneConseillerMunicipal,
} from '../sources/rne-conseillers-municipaux.js';
import { logger } from '../logger.js';
import { DetailLog } from './detail-log.js';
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

const MANDATE_TYPE = 'conseiller_municipal' as const;
// Fonction d'adjoint au maire (#561) : même fiche et même commune que le
// mandat de conseiller, `rank` = rang lu dans le libellé de fonction.
const ADJOINT_TYPE = 'adjoint_maire' as const;
// Borne de la colonne `mandates.rank` (CHECK 1–99, migration 0056).
const MAX_ADJOINT_RANK = 99;
// Lignes par lot : 1000 x 7 colonnes reste très en dessous des 65 535
// paramètres d'une requête Postgres.
const BATCH_SIZE = 1000;
export const CHECKPOINT_NAME = 'upsert-conseillers-municipaux';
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

// Clé d'identité d'une personne, faute d'identifiant RNE stable. Une fiche
// sans date de naissance (`birthDate` NULL, ex. créée par une autre source) a
// la clé « prénom|nom| » et ne correspond jamais à une ligne RNE, qui a
// toujours une date : le conseiller reçoit alors une NOUVELLE fiche. C'est
// voulu : rapprocher sur le nom seul est interdit (risque de fusionner des
// homonymes) ; ces doublons se traitent par la modération des doublons ou un
// alias `official_aliases`.
export function officialKey(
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
    compareKeys(sortKey(a), sortKey(b)),
  );
}

/**
 * Comparaison en code-unit, indépendante de la locale. Le tri ET la reprise
 * sur checkpoint passent par elle : avec `localeCompare` pour l'un et `>` pour
 * l'autre, « MARTIN|ZOE » et « MARTINEAU » n'étaient pas dans le même ordre et
 * la reprise sautait des lignes.
 */
export function compareKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Empreinte du contenu trié du fichier (effectif + clés de tri + début de
 * mandat) : identité du fichier source pour le checkpoint.
 */
export function fingerprintRows(sorted: RneConseillerMunicipal[]): string {
  const hash = createHash('sha1');
  for (const row of sorted) {
    hash.update(`${sortKey(row)}|${row.mandateStartDate}\n`);
  }
  return `${sorted.length}:${hash.digest('hex')}`;
}

/** Fonction d'adjoint lue dans une ligne RNE : rang (1–99) et début de fonction. */
export interface AdjointFunction {
  rank: number;
  startDate: string;
}

/**
 * Fonctions d'adjoint d'un fichier, par clé (personne + commune), lues sur les
 * lignes BRUTES (avant dédoublonnage, pour ne pas perdre un adjoint qui
 * partage sa clé avec un « Maire délégué »). `known` : rang lisible.
 * `unknown` : libellé d'adjoint dont le rang est illisible ou hors 1–99 ; ces
 * couples ne sont ni écrits ni clôturés. Une clé qui a un rang lisible sur une
 * ligne n'est jamais dans `unknown`. Si plusieurs lignes donnent un rang pour
 * la même clé, la fonction la plus récente l'emporte (puis le plus petit rang). Au relevé du 20/12/2026, 14 couples ont deux lignes : la plus récente est la fonction en cours.
 * La date de début est `functionStartDate` si elle est une date ISO valide, à
 * défaut `mandateStartDate`.
 */
export function collectAdjoints(rows: RneConseillerMunicipal[]): {
  known: Map<string, AdjointFunction>;
  unknown: Set<string>;
} {
  const known = new Map<string, AdjointFunction>();
  const unknown = new Set<string>();
  for (const row of rows) {
    const rank = parseAdjointRank(row.functionLabel);
    if (rank === null) continue;
    const key = rowKey(row);
    if (rank === ADJOINT_RANK_UNKNOWN || rank > MAX_ADJOINT_RANK) {
      unknown.add(key);
      continue;
    }
    const startDate = isIsoDate(row.functionStartDate)
      ? row.functionStartDate
      : row.mandateStartDate;
    const existing = known.get(key);
    if (
      !existing ||
      startDate > existing.startDate ||
      (startDate === existing.startDate && rank < existing.rank)
    ) {
      known.set(key, { rank, startDate });
    }
  }
  for (const key of known.keys()) unknown.delete(key);
  return { known, unknown };
}

/** Mandat d'adjoint actif connu pour un couple (fiche, commune) ; `id` vide si créé dans ce run. */
interface ActiveAdjoint {
  id: string;
  startDate: string;
  rank: number | null;
  district: string | null;
  department: string | null;
}

function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
}

interface ActiveMandateRow {
  id: string;
  officialId: string;
  communeCode: string | null;
  department: string | null;
}

/**
 * Mandats actifs à clôturer (voir l'en-tête : personne ET commune présentes
 * dans le fichier, couple absent), moins ceux protégés par un garde-fou
 * départemental ou par une ligne rejetée. `nameOf` donne le nom normalisé
 * (prénom, nom) d'une fiche pour confronter les lignes rejetées.
 */
export function selectMandatesToClose(params: {
  active: ActiveMandateRow[];
  filePairs: Set<string>;
  filePersons: Set<string>;
  fileCommunes: Set<string>;
  fileCountByDepartment: Map<string, number>;
  nameOf: (officialId: string) => { first: string; last: string } | undefined;
  rejected: RejectedRow[];
}): {
  ids: string[];
  keptByDepartment: number;
  keptByRejection: number;
} {
  const activeByDepartment = new Map<string, number>();
  for (const mandate of params.active) {
    if (mandate.department) {
      activeByDepartment.set(
        mandate.department,
        (activeByDepartment.get(mandate.department) ?? 0) + 1,
      );
    }
  }
  const sparseDepartments = new Set<string>();
  for (const [department, count] of activeByDepartment) {
    const inFile = params.fileCountByDepartment.get(department) ?? 0;
    if (inFile < count * MIN_COVERAGE_FOR_CLOSURE) {
      sparseDepartments.add(department);
    }
  }

  const rejected = params.rejected.map((r) => ({
    commune: r.communeCode,
    first: normalizePersonName(r.firstName),
    last: normalizePersonName(r.lastName),
  }));

  const ids: string[] = [];
  let keptByDepartment = 0;
  let keptByRejection = 0;
  for (const mandate of params.active) {
    const commune = mandate.communeCode ?? '';
    if (
      params.filePairs.has(`${mandate.officialId}|${commune}`) ||
      !params.filePersons.has(mandate.officialId) ||
      !params.fileCommunes.has(commune)
    ) {
      continue;
    }
    if (mandate.department && sparseDepartments.has(mandate.department)) {
      keptByDepartment++;
      continue;
    }
    if (rejected.length > 0) {
      const name = params.nameOf(mandate.officialId);
      // Un champ vide dans la ligne rejetée vaut joker : on préfère ne pas
      // clôturer à tort. Une ligne sans rien d'exploitable protège tout.
      const hit = rejected.some(
        (r) =>
          (!r.commune || r.commune === commune) &&
          (!r.first || r.first === name?.first) &&
          (!r.last || r.last === name?.last),
      );
      if (hit) {
        keptByRejection++;
        continue;
      }
    }
    ids.push(mandate.id);
  }
  return { ids, keptByDepartment, keptByRejection };
}

/**
 * Crée les officials manquants puis synchronise les mandats de conseiller
 * municipal avec le RNE (écriture DB par lots, checkpoint fichier). Retourne
 * les compteurs officials créés / mandates insérés ou mis à jour / ended /
 * reelected / reopened / unchanged / skipped. `options.rejected` : lignes
 * écartées par le parseur, dont les titulaires ne sont pas clôturés.
 */
export async function upsertConseillersMunicipaux(
  db: NeonHttpDatabase,
  conseillers: RneConseillerMunicipal[],
  options: {
    rejected?: RejectedRow[];
    targetId?: string;
    pageSize?: number;
  } = {},
) {
  const summary = {
    officials: 0,
    mandates: 0,
    ended: 0,
    reelected: 0,
    reopened: 0,
    unchanged: 0,
    skipped: 0,
    // Adjoints (#561) : créés en lot, historisés (nouveau rang ou nouvelle
    // date), rouverts, corrigés en place, inchangés, clos (fonction perdue).
    adjointCreated: 0,
    adjointHistorized: 0,
    adjointReopened: 0,
    adjointUpdated: 0,
    adjointUnchanged: 0,
    adjointEnded: 0,
    adjointSkipped: 0,
    adjointUnknownRank: 0,
  };

  const sorted = dedupeConseillers(conseillers);

  // Checkpoint lié au fichier ET à la base cible (`targetId`, voir
  // utils/checkpoint.ts) : un point de reprise posé sur dev n'est jamais repris
  // sur la prod, ni l'inverse.
  const source = options.targetId
    ? `${fingerprintRows(sorted)}@${options.targetId}`
    : fingerprintRows(sorted);
  const checkpoint = loadCheckpoint(CHECKPOINT_NAME, source);
  if (!checkpoint && loadCheckpoint(CHECKPOINT_NAME) !== null) {
    logger.warn(
      '  Checkpoint existant ignoré : posé pour un autre fichier ou une autre base cible, le run repart de zéro',
    );
  }
  let startIndex = 0;
  if (checkpoint) {
    startIndex = sorted.findIndex(
      (row) => compareKeys(sortKey(row), checkpoint) > 0,
    );
    if (startIndex === -1) startIndex = sorted.length;
    logger.info(
      `  Checkpoint found — resuming after "${checkpoint}" (skipping ${startIndex}/${sorted.length})`,
    );
  }

  // Lecture paginée : une requête unique sur ~530 000 fiches dépasse la limite
  // de réponse Neon HTTP (64 MiB, erreur 507).
  const allOfficials = await selectAllById(
    (afterId, limit) =>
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
    options.pageSize,
  );

  // Clé en double : la fiche d'id le plus petit gagne (lectures en ordre d'id,
  // règle `putIfAbsent` de #575, docs/INGEST.md « Lectures en une requête »).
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

  // Mandats du type déjà en base : actifs indexés par (fiche, commune), clos
  // indexés par (fiche, commune, début) pour rouvrir un mandat qui réapparaît.
  // Lecture paginée : ~509 000 mandats du type dépassent la limite de réponse
  // Neon HTTP (64 MiB) en une seule requête.
  const mandateRows = await selectAllById(
    (afterId, limit) =>
      db
        .select({
          id: mandates.id,
          officialId: mandates.officialId,
          communeCode: mandates.communeCode,
          startDate: mandates.startDate,
          endDate: mandates.endDate,
          district: mandates.district,
          department: mandates.department,
        })
        .from(mandates)
        .where(
          afterId === null
            ? eq(mandates.type, MANDATE_TYPE)
            : and(eq(mandates.type, MANDATE_TYPE), gt(mandates.id, afterId)),
        )
        .orderBy(mandates.id)
        .limit(limit),
    options.pageSize,
  );
  const activeRows = mandateRows.filter((m) => m.endDate == null);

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
  const closedByTriple = new Map<string, { id: string }>();
  for (const mandate of mandateRows) {
    if (mandate.endDate != null) {
      closedByTriple.set(
        `${mandate.officialId}|${mandate.communeCode}|${mandate.startDate}`,
        mandate,
      );
    }
  }

  // Mandats adjoint_maire (#561), même lecture paginée. Indexés comme les
  // conseillers : actifs par (fiche, commune), clos par (fiche, commune, début).
  const adjointRows = await selectAllById(
    (afterId, limit) =>
      db
        .select({
          id: mandates.id,
          officialId: mandates.officialId,
          communeCode: mandates.communeCode,
          startDate: mandates.startDate,
          endDate: mandates.endDate,
          district: mandates.district,
          department: mandates.department,
          rank: mandates.rank,
        })
        .from(mandates)
        .where(
          afterId === null
            ? eq(mandates.type, ADJOINT_TYPE)
            : and(eq(mandates.type, ADJOINT_TYPE), gt(mandates.id, afterId)),
        )
        .orderBy(mandates.id)
        .limit(limit),
    options.pageSize,
  );
  const activeAdjoints = adjointRows.filter((m) => m.endDate == null);
  const activeAdjointByPair = new Map<string, ActiveAdjoint>();
  for (const mandate of activeAdjoints) {
    activeAdjointByPair.set(`${mandate.officialId}|${mandate.communeCode}`, {
      id: mandate.id,
      startDate: mandate.startDate,
      rank: mandate.rank,
      district: mandate.district,
      department: mandate.department,
    });
  }
  const closedAdjointByTriple = new Map<string, { id: string }>();
  for (const mandate of adjointRows) {
    if (mandate.endDate != null) {
      closedAdjointByTriple.set(
        `${mandate.officialId}|${mandate.communeCode}|${mandate.startDate}`,
        { id: mandate.id },
      );
    }
  }

  // Fonctions d'adjoint du fichier, rapportées aux fiches connues. Les couples
  // « rang illisible » sont protégés : ni écrits, ni clôturés.
  const adjoints = collectAdjoints(conseillers);
  const adjointPairIds = new Set<string>();
  const protectedAdjointPairIds = new Set<string>();
  for (const row of conseillers) {
    const key = rowKey(row);
    const isKnown = adjoints.known.has(key);
    if (!isKnown && !adjoints.unknown.has(key)) continue;
    const known = officialByKey.get(
      officialKey(row.firstName, row.lastName, row.birthDate),
    );
    if (!known) continue;
    (isKnown ? adjointPairIds : protectedAdjointPairIds).add(
      `${known.id}|${row.communeCode}`,
    );
  }

  // Clôture des mandats dont le titulaire n'est plus listé pour sa commune
  // (règle complète dans l'en-tête). Exécutée à chaque run, y compris en
  // reprise sur checkpoint. Une fiche absente de la base n'a pas de mandat
  // actif : seules les fiches connues comptent.
  const today = new Date().toISOString().split('T')[0];
  const filePairs = new Set<string>();
  const filePersons = new Set<string>();
  const fileCommunes = new Set<string>();
  const fileCountByDepartment = new Map<string, number>();
  for (const row of sorted) {
    fileCommunes.add(row.communeCode);
    fileCountByDepartment.set(
      row.departmentName,
      (fileCountByDepartment.get(row.departmentName) ?? 0) + 1,
    );
    const known = officialByKey.get(
      officialKey(row.firstName, row.lastName, row.birthDate),
    );
    if (known) {
      filePersons.add(known.id);
      filePairs.add(`${known.id}|${row.communeCode}`);
    }
  }
  const rejected = options.rejected ?? [];
  const nameOf = (officialId: string) => {
    const o = officialById.get(officialId);
    return o
      ? {
          first: normalizePersonName(o.firstName),
          last: normalizePersonName(o.lastName),
        }
      : undefined;
  };

  if (
    activeRows.length > 0 &&
    sorted.length < activeRows.length * MIN_COVERAGE_FOR_CLOSURE
  ) {
    logger.warn(
      `  RNE file looks truncated (${sorted.length} rows for ${activeRows.length} active mandates): no mandate closed`,
    );
  } else {
    const { ids, keptByDepartment, keptByRejection } = selectMandatesToClose({
      active: activeRows,
      filePairs,
      filePersons,
      fileCommunes,
      fileCountByDepartment,
      nameOf,
      rejected,
    });
    if (keptByDepartment > 0 || keptByRejection > 0) {
      logger.warn(
        `  Closure held back: ${keptByDepartment} mandate(s) in departments under ${MIN_COVERAGE_FOR_CLOSURE * 100}% coverage, ${keptByRejection} tied to rejected file lines`,
      );
    }
    for (let i = 0; i < ids.length; i += CLOSE_CHUNK_SIZE) {
      await db
        .update(mandates)
        .set({ endDate: today, updatedAt: new Date() })
        .where(inArray(mandates.id, ids.slice(i, i + CLOSE_CHUNK_SIZE)));
    }
    summary.ended = ids.length;
    const closed = new Set(ids);
    for (const mandate of activeRows) {
      if (closed.has(mandate.id)) {
        activeByPair.delete(`${mandate.officialId}|${mandate.communeCode}`);
      }
    }
  }

  // Fonction d'adjoint perdue (#561) : même règle de clôture que les conseillers.
  // Le couple (fiche, commune) est « tenu » s'il porte une fonction d'adjoint
  // dans le fichier ou un rang illisible ; tout autre mandat actif d'adjoint
  // dont la fiche et la commune figurent dans le fichier est clos.
  // Garde propre aux adjoints : on compte les lignes d'adjoint du fichier (rang
  // reconnu), pas les lignes de conseillers. Sinon un libellé de fonction qui
  // changerait de format ferait clore des milliers de fonctions sans garde.
  // Même seuil global et départemental que les conseillers (50 %).
  const fileAdjointCountByDepartment = new Map<string, number>();
  const countedAdjointKeys = new Set<string>();
  for (const row of conseillers) {
    const key = rowKey(row);
    if (!adjoints.known.has(key) || countedAdjointKeys.has(key)) continue;
    countedAdjointKeys.add(key);
    fileAdjointCountByDepartment.set(
      row.departmentName,
      (fileAdjointCountByDepartment.get(row.departmentName) ?? 0) + 1,
    );
  }
  const fileAdjointCount = adjoints.known.size;
  if (
    activeAdjoints.length > 0 &&
    (fileAdjointCount === 0 ||
      fileAdjointCount < activeAdjoints.length * MIN_COVERAGE_FOR_CLOSURE)
  ) {
    logger.warn(
      fileAdjointCount === 0
        ? `  RNE file has no readable adjoint line (0 for ${activeAdjoints.length} active adjoint mandates): no adjoint closed`
        : `  RNE file looks truncated for adjoints (${fileAdjointCount} adjoint lines for ${activeAdjoints.length} active adjoint mandates): no adjoint closed`,
    );
  } else {
    const { ids, keptByDepartment, keptByRejection } = selectMandatesToClose({
      active: activeAdjoints,
      filePairs: new Set([...adjointPairIds, ...protectedAdjointPairIds]),
      filePersons,
      fileCommunes,
      fileCountByDepartment: fileAdjointCountByDepartment,
      nameOf,
      rejected,
    });
    if (keptByDepartment > 0 || keptByRejection > 0) {
      logger.warn(
        `  Adjoint closure held back: ${keptByDepartment} mandate(s) in departments under ${MIN_COVERAGE_FOR_CLOSURE * 100}% coverage, ${keptByRejection} tied to rejected file lines`,
      );
    }
    for (let i = 0; i < ids.length; i += CLOSE_CHUNK_SIZE) {
      await db
        .update(mandates)
        .set({ endDate: today, updatedAt: new Date() })
        .where(inArray(mandates.id, ids.slice(i, i + CLOSE_CHUNK_SIZE)));
    }
    summary.adjointEnded = ids.length;
    const closed = new Set(ids);
    for (const mandate of activeAdjoints) {
      if (closed.has(mandate.id)) {
        activeAdjointByPair.delete(
          `${mandate.officialId}|${mandate.communeCode}`,
        );
      }
    }
  }

  const totalBatches = Math.ceil((sorted.length - startIndex) / BATCH_SIZE);
  // Journal détaillé plafonné par catégorie (detail-log.ts) : les écritures
  // ne changent pas, seules les lignes par fiche/mandat sont limitées.
  const detailLog = new DetailLog();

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

      const label = `${row.firstName} ${row.lastName} (${row.communeName}, ${row.communeCode})`;

      if (!active) {
        // Mandat clos, même début, même commune : la personne revient. L'index
        // unique interdirait un nouvel INSERT, on rouvre le mandat existant.
        const tripleKey = `${pair}|${row.mandateStartDate}`;
        const closedMandate = closedByTriple.get(tripleKey);
        if (closedMandate) {
          await db
            .update(mandates)
            .set({
              district: row.communeName,
              department: row.departmentName,
              endDate: null,
              updatedAt: new Date(),
            })
            .where(eq(mandates.id, closedMandate.id));
          closedByTriple.delete(tripleKey);
          activeByPair.set(pair, {
            id: '',
            startDate: row.mandateStartDate,
            district: row.communeName,
            department: row.departmentName,
          });
          summary.reopened++;
          summary.mandates++;
          detailLog.add(
            'réouverture de mandat',
            'info',
            `  Reopened closed mandate for ${label}`,
          );
          continue;
        }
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
            detailLog.add(
              'réélection ignorée (contrainte unique)',
              'warn',
              `  Skipping mandate for ${label}: unique violation`,
            );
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
        // Journal : ids de la fiche et du mandat, ancienne → nouvelle valeur de
        // chaque champ modifié. Ni date de naissance ni nom complet.
        const changes = [
          row.mandateStartDate !== active.startDate
            ? `début de mandat : ${active.startDate} → ${row.mandateStartDate}`
            : '',
          row.communeName !== active.district
            ? `libellé de commune : ${JSON.stringify(active.district)} → ${JSON.stringify(row.communeName)}`
            : '',
          row.departmentName !== active.department
            ? `libellé de département : ${JSON.stringify(active.department)} → ${JSON.stringify(row.departmentName)}`
            : '',
        ].filter(Boolean);
        detailLog.add(
          'mise à jour en place',
          'info',
          `  Mise à jour en place (fiche ${official.id}, mandat ${active.id}) : ${changes.join(' ; ')}`,
        );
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
            detailLog.add(
              'mise à jour ignorée (contrainte unique)',
              'warn',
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

    // 3. Fonctions d'adjoint du lot (#561). Même logique que les conseillers :
    // création en lot, changements un par un, sans écriture si rien ne change.
    const adjointInserts: Array<{
      officialId: string;
      type: typeof ADJOINT_TYPE;
      district: string;
      department: string;
      startDate: string;
      communeCode: string;
      rank: number;
    }> = [];

    for (const row of batch) {
      const key = rowKey(row);
      const fn = adjoints.known.get(key);
      if (!fn) {
        if (adjoints.unknown.has(key)) summary.adjointUnknownRank++;
        continue;
      }
      const official = officialByKey.get(
        officialKey(row.firstName, row.lastName, row.birthDate),
      )!;
      const pair = `${official.id}|${row.communeCode}`;
      const active = activeAdjointByPair.get(pair);
      const values = {
        officialId: official.id,
        type: ADJOINT_TYPE,
        district: row.communeName,
        department: row.departmentName,
        startDate: fn.startDate,
        communeCode: row.communeCode,
        rank: fn.rank,
      };

      if (!active) {
        const tripleKey = `${pair}|${fn.startDate}`;
        const closedAdjoint = closedAdjointByTriple.get(tripleKey);
        if (closedAdjoint) {
          // Même fonction, même début, même commune : on rouvre (index unique).
          await db
            .update(mandates)
            .set({
              rank: fn.rank,
              district: row.communeName,
              department: row.departmentName,
              endDate: null,
              updatedAt: new Date(),
            })
            .where(eq(mandates.id, closedAdjoint.id));
          closedAdjointByTriple.delete(tripleKey);
          activeAdjointByPair.set(pair, {
            id: closedAdjoint.id,
            startDate: fn.startDate,
            rank: fn.rank,
            district: row.communeName,
            department: row.departmentName,
          });
          summary.adjointReopened++;
          detailLog.add(
            'adjoint : réouverture',
            'info',
            `  Adjoint rouvert (fiche ${official.id}, mandat ${closedAdjoint.id}, rang ${fn.rank})`,
          );
          continue;
        }
        adjointInserts.push(values);
        // Réserve la paire pour le reste du run (voir le même traitement des conseillers).
        activeAdjointByPair.set(pair, {
          id: '',
          startDate: fn.startDate,
          rank: fn.rank,
          district: row.communeName,
          department: row.departmentName,
        });
        continue;
      }

      const same =
        active.rank === fn.rank &&
        active.startDate === fn.startDate &&
        active.district === row.communeName &&
        active.department === row.departmentName;
      if (same) {
        summary.adjointUnchanged++;
        continue;
      }
      if (!active.id) {
        // Paire déjà traitée dans ce run (deux clés pour une même fiche via un
        // alias) : on ne touche pas à un mandat qui n'a pas encore d'identifiant.
        summary.adjointSkipped++;
        detailLog.add(
          'adjoint : paire déjà traitée',
          'warn',
          `  Adjoint ignoré (fiche ${official.id}, commune ${row.communeCode}) : paire déjà traitée dans ce run`,
        );
        continue;
      }

      if (fn.startDate > active.startDate) {
        // Nouveau rang ou nouvelle date de fonction : clôture de l'ancien
        // mandat (au début de la nouvelle fonction) et ouverture du nouveau,
        // dans une même transaction pour ne jamais clore sans remplaçant.
        try {
          await db.batch([
            db
              .update(mandates)
              .set({ endDate: fn.startDate, updatedAt: new Date() })
              .where(eq(mandates.id, active.id)),
            db.insert(mandates).values(values),
          ]);
          summary.adjointHistorized++;
          activeAdjointByPair.set(pair, {
            id: '',
            startDate: fn.startDate,
            rank: fn.rank,
            district: row.communeName,
            department: row.departmentName,
          });
          detailLog.add(
            'adjoint : changement de rang ou de date',
            'info',
            `  Adjoint historisé (fiche ${official.id}, mandat ${active.id}) : rang ${active.rank} → ${fn.rank}, début ${active.startDate} → ${fn.startDate}`,
          );
        } catch (error) {
          if (isUniqueViolation(error)) {
            summary.adjointSkipped++;
            detailLog.add(
              'adjoint : historisation ignorée (contrainte unique)',
              'warn',
              `  Adjoint ignoré (fiche ${official.id}, mandat ${active.id}) : contrainte unique`,
            );
          } else {
            throw error;
          }
        }
        continue;
      }

      // Rang corrigé à date égale ou antérieure, ou libellé de commune modifié :
      // mise à jour en place, sans historisation.
      const changes = [
        active.rank !== fn.rank ? `rang : ${active.rank} → ${fn.rank}` : '',
        active.startDate !== fn.startDate
          ? `début : ${active.startDate} → ${fn.startDate}`
          : '',
        active.district !== row.communeName
          ? `libellé de commune : ${JSON.stringify(active.district)} → ${JSON.stringify(row.communeName)}`
          : '',
        active.department !== row.departmentName
          ? `libellé de département : ${JSON.stringify(active.department)} → ${JSON.stringify(row.departmentName)}`
          : '',
      ].filter(Boolean);
      try {
        await db
          .update(mandates)
          .set({
            rank: fn.rank,
            district: row.communeName,
            department: row.departmentName,
            startDate: fn.startDate,
            endDate: null,
            updatedAt: new Date(),
          })
          .where(eq(mandates.id, active.id));
        summary.adjointUpdated++;
        activeAdjointByPair.set(pair, {
          id: active.id,
          startDate: fn.startDate,
          rank: fn.rank,
          district: row.communeName,
          department: row.departmentName,
        });
        detailLog.add(
          'adjoint : mise à jour en place',
          'info',
          `  Adjoint mis à jour en place (fiche ${official.id}, mandat ${active.id}) : ${changes.join(' ; ')}`,
        );
      } catch (error) {
        if (isUniqueViolation(error)) {
          summary.adjointSkipped++;
          detailLog.add(
            'adjoint : mise à jour ignorée (contrainte unique)',
            'warn',
            `  Adjoint ignoré (fiche ${official.id}, mandat ${active.id}) : contrainte unique`,
          );
        } else {
          throw error;
        }
      }
    }

    if (adjointInserts.length > 0) {
      const inserted = await db
        .insert(mandates)
        .values(adjointInserts)
        .onConflictDoNothing()
        .returning({ id: mandates.id });
      summary.adjointCreated += inserted.length;
      const conflicts = adjointInserts.length - inserted.length;
      if (conflicts > 0) {
        logger.warn(
          `  ${conflicts} adjoint mandate(s) skipped: unique (official, type, start_date) already taken`,
        );
        summary.adjointSkipped += conflicts;
      }
    }

    saveCheckpoint(CHECKPOINT_NAME, sortKey(batch[batch.length - 1]), source);
    await new Promise((resolve) => setTimeout(resolve, BATCH_PAUSE_MS));
  }

  detailLog.flush();
  clearCheckpoint(CHECKPOINT_NAME);

  logger.info(
    `Conseillers municipaux: ${summary.officials} officials created, ${summary.mandates} mandates upserted, ${summary.unchanged} unchanged, ${summary.ended} mandates ended, ${summary.reelected} re-elections historized, ${summary.reopened} reopened, ${summary.skipped} skipped`,
  );
  logger.info(
    `Adjoints (adjoint_maire): ${summary.adjointCreated} created, ${summary.adjointHistorized} historized, ${summary.adjointReopened} reopened, ${summary.adjointUpdated} updated in place, ${summary.adjointUnchanged} unchanged, ${summary.adjointEnded} ended, ${summary.adjointSkipped} skipped, ${summary.adjointUnknownRank} rang illisible`,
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
