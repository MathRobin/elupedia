/**
 * Contrôles de cohérence « métier » sur des données déjà en base, au-delà de
 * ce que les contraintes SQL peuvent vérifier (chevauchements de dates,
 * rapprochements incohérents entre tables ingérées séparément, etc.).
 *
 * Purement diagnostique : aucune requête ici n'écrit en base. Chaque contrôle
 * est une requête ensembliste unique plutôt qu'une boucle ligne à ligne, les
 * tables concernées comptant des dizaines de milliers de lignes.
 *
 * Comptage : chaque requête porte `count(*) over ()`, total exact de ses
 * lignes avant la limite d'échantillon, en un seul passage. La liste
 * d'exemples est limitée à SAMPLE_LIMIT ; `truncated` dit si elle est plus
 * courte que le total.
 *
 * Les plages de dates utilisent la borne '[)' (début inclus, fin exclue) :
 * end_date est la date à laquelle le mandat suivant commence, pas le
 * dernier jour du mandat courant. Deux mandats consécutifs qui se touchent
 * exactement à cette date (fin de l'un = début de l'autre) ne doivent donc
 * pas remonter comme un chevauchement.
 *
 * Tolérances (seules celles-ci, chiffrées) :
 * - chevauchement de deux mandats de député de même type, au plus
 *   DEPUTY_OVERLAP_TOLERANCE_DAYS jours ;
 * - mandat clos au plus DEATH_TOLERANCE_DAYS jours après le décès ; un mandat
 *   encore ouvert après un décès remonte toujours.
 *
 * Parrainage sans mandat à la date : « historique absent » quand aucun mandat
 * de l'élu ne commence avant la date de publication (la base ne couvre pas
 * ce moment-là). Ce cas est compté à part (`counted: false`), hors total. Un
 * élu qui a un mandat commençant avant la date, mais sans mandat couvrant
 * cette date, reste une incohérence comptée.
 *
 * Règles de sièges (#761) : un siège de député est le couple (département,
 * circonscription) des mandats `depute` non erronés. Deux titulaires différents
 * en cours sur un même siège remontent (`deputy_seat_two_holders`). Un siège
 * dont aucun mandat n'est en cours remonte (`deputy_seat_without_holder`), mais
 * seulement pour les sièges de la législature en cours (un mandat commençant
 * depuis CURRENT_LEGISLATURE_START) : les sièges disparus par le découpage de
 * 2012 restent en base sans successeur et ne sont pas comptés. Il n'y a pas de
 * référentiel des 577 circonscriptions dans le dépôt : ces règles ne voient
 * que les sièges déjà présents en base, jamais les 577. Un siège jamais ingéré
 * n'est pas vu. La base ne porte aucune mention de vacance : le message dit
 * « sans titulaire en base », et ajoute seulement qu'un ancien titulaire a un
 * mandat de sénateur en cours. Le nombre de sénateurs en cours (personnes
 * distinctes, mandats `senateur` non erronés) est comparé à SENATE_SEATS_TOTAL
 * (`senate_seat_count`) ; le message dit s'il y a dépassement ou déficit.
 * Pas de comparaison par département : la base n'a pas de nombre de sièges par
 * département. « En cours » = fin absente ou postérieure à la date du jour.
 *
 * Règle « fiche sans mandat » : une fiche `officials` sans aucune ligne dans
 * `mandates` est servie en 404 par le site (aucune ligne de mandat = 404 ; un
 * mandat échu ou entièrement erroné compte comme une ligne).
 *
 * Départements : le libellé d'un parrainage et celui d'un mandat se comparent
 * après normalisation (`normalizeSearchText` de `@elupedia/shared`, article
 * « la » retiré). Les correspondances de territoire (Alsace, Corse, Métropole
 * de Lyon, Français établis hors de France) sont dans DEPARTMENT_ALIASES, en
 * sens unique, et appliquées en SQL comme en TypeScript (`departmentAgrees`).
 * Un mandat au département vide (chaîne vide) compte comme écart ; un mandat
 * au département NULL n'est pas comparé.
 *
 * Période d'un mandat : une fin antérieure au début n'a pas de plage
 * (Postgres refuserait `daterange`) ; `mandatePeriodSql` la rend NULL, donc
 * elle ne couvre ni ne chevauche rien. Ces lignes sont signalées par
 * mandate_chronology.
 *
 * Lancé par main-check-coherence.ts (`yarn --cwd packages/ingest
 * check:coherence`). Pour ajouter un contrôle : une entrée dans `checks`
 * (clé stable, description, requête avec `count(*) over ()` et LIMIT
 * SAMPLE_LIMIT, formateur d'exemple, `counted`).
 */

import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { sql, type SQL } from 'drizzle-orm';
import {
  normalizeSearchText,
  normalizedNameSql,
  SENATE_SEATS_TOTAL,
} from '@elupedia/shared';
import { logger } from './logger.js';

// Nombre maximal de lignes remontées par contrôle ; au-delà, `truncated`.
const SAMPLE_LIMIT = 200;
// Nombre d'exemples imprimés par contrôle dans printCoherenceReport.
const PRINTED_SAMPLES = 10;
// Chevauchement toléré entre deux mandats de député successifs, en jours.
const DEPUTY_OVERLAP_TOLERANCE_DAYS = 3;
// Délai toléré entre un décès et la fin d'un mandat clos, en jours.
const DEATH_TOLERANCE_DAYS = 2;
// Borne basse des dates de début des mandats de la 17e législature, en base.
// Pas la date d'ouverture officielle (18/07/2024, voir CURRENT_LEGISLATURE_START
// de packages/shorts) : des mandats de la 17e commencent entre le 10 juin et le
// 17 juillet 2024, et la borne 18/07 ferait disparaître 12 sièges sans titulaire.
// Un siège dont aucun mandat ne commence après cette date n'est pas compté : la
// carte des circonscriptions a changé en 2012 (ex. 4e d'Allier disparue), et ces
// anciens sièges restent en base sans successeur.
// À remettre à jour à chaque législature (voir docs/INGEST.md).
const CURRENT_LEGISLATURE_START = '2024-06-10';

/**
 * Résultat d'un contrôle : nombre de cas (total exact) et exemples formatés
 * (≤ SAMPLE_LIMIT). `counted` : faux pour un cas hors total (historique
 * absent), affiché mais pas compté dans `totalIssues`. `truncated` : la liste
 * `samples` est plus courte que le nombre de cas. `durationMs` : durée de la
 * requête.
 */
export interface CoherenceCheckResult {
  key: string;
  description: string;
  count: number;
  counted: boolean;
  truncated: boolean;
  samples: string[];
  durationMs: number;
}

/** Résultat de tous les contrôles ; `totalIssues` = somme des `count` comptés. */
export interface CoherenceReport {
  results: CoherenceCheckResult[];
  totalIssues: number;
}

interface CheckDefinition<Row> {
  key: string;
  description: string;
  /** Requête complète : `count(*) over ()` as total, LIMIT SAMPLE_LIMIT. */
  query: SQL;
  /** false : cas hors total (historique absent), exclu de totalIssues. */
  counted: boolean;
  format: (row: Row) => string;
}

async function runCheck(
  db: NeonHttpDatabase,
  // Chaque définition est cohérente en interne (query/format sur le même
  // Row) ; ce paramètre n'a besoin d'être générique que pour ce couplage
  // local, pas pour l'itération ci-dessous sur des types hétérogènes.
  def: CheckDefinition<never>,
): Promise<CoherenceCheckResult> {
  const started = Date.now();
  const { rows } = (await db.execute(def.query)) as unknown as {
    rows: never[];
  };
  const first = rows[0] as unknown as { total: number | string } | undefined;
  const count = first ? Number(first.total) : 0;

  return {
    key: def.key,
    description: def.description,
    count,
    counted: def.counted,
    truncated: rows.length < count,
    samples: rows.map(def.format),
    durationMs: Date.now() - started,
  };
}

interface OverlappingMandateRow {
  official_id: string;
  first_name: string;
  last_name: string;
  type: string;
  start_a: string;
  end_a: string | null;
  start_b: string;
  end_b: string | null;
}

interface MandateChronologyRow {
  official_id: string;
  first_name: string;
  last_name: string;
  type: string;
  start_date: string;
  end_date: string;
}

interface ActiveMandateAfterDeathRow {
  official_id: string;
  first_name: string;
  last_name: string;
  death_date: string;
  type: string;
  end_date: string | null;
}

interface CommuneConflictRow {
  commune_code: string;
  first_a: string;
  last_a: string;
  first_b: string;
  last_b: string;
}

interface SponsorshipWithoutMandateRow {
  official_id: string;
  first_name: string;
  last_name: string;
  type: string;
  election_year: number;
  publication_date: string;
}

interface SponsorshipDepartmentMismatchRow {
  official_id: string;
  first_name: string;
  last_name: string;
  raw_department: string;
  mandate_department: string;
  publication_date: string;
}

interface OfficialWithoutMandateRow {
  id: string;
  slug: string | null;
  updated_at: string;
  an_id: string | null;
  senat_id: string | null;
  europarl_id: string | null;
}

interface DeputySeatTwoHoldersRow {
  department: string;
  district: string;
  holders: number;
  total: number;
}

interface DeputySeatWithoutHolderRow {
  department: string;
  district: string;
  last_end: string;
  former_senator: boolean;
  total: number;
}

/** Prédicat « en cours » : mandat non erroné, fin absente ou après aujourd'hui. */
function currentMandateSql(alias: 'm' | 'sn'): SQL {
  const a = sql.raw(alias);
  return sql`${a}.erroneous = false and (${a}.end_date is null or ${a}.end_date > current_date)`;
}

/**
 * Sièges de député (département, circonscription) avec au moins deux titulaires
 * différents en cours. Compte des official_id distincts : deux lignes de mandat
 * pour une même personne ne font pas deux titulaires.
 */
function deputySeatTwoHoldersQuery(): SQL {
  return sql`
    select s.department, s.district, s.holders, (count(*) over ())::int as total
    from (
      select m.department, m.district, count(distinct m.official_id)::int as holders
      from mandates m
      where m.type = 'depute'
        and m.department is not null
        and m.district is not null
        and ${currentMandateSql('m')}
      group by m.department, m.district
      having count(distinct m.official_id) > 1
    ) s
    order by s.department, s.district
    limit ${SAMPLE_LIMIT}
  `;
}

/**
 * Sièges de député de la législature en cours (au moins un mandat `depute` non
 * erroné commençant depuis CURRENT_LEGISLATURE_START) sans aucun mandat en
 * cours. `former_senator` : un ancien titulaire du siège a un mandat de sénateur
 * en cours. Un siège absent de la base n'est pas vu.
 */
function deputySeatWithoutHolderQuery(): SQL {
  return sql`
    select s.department, s.district, s.last_end::text as last_end, s.former_senator,
      (count(*) over ())::int as total
    from (
      select m.department, m.district,
        max(m.end_date) as last_end,
        exists (
          select 1
          from mandates d
          join mandates sn on sn.official_id = d.official_id
          where d.type = 'depute'
            and d.erroneous = false
            and d.department = m.department
            and d.district = m.district
            and sn.type = 'senateur'
            and ${currentMandateSql('sn')}
        ) as former_senator
      from mandates m
      where m.type = 'depute'
        and m.erroneous = false
        and m.department is not null
        and m.district is not null
      group by m.department, m.district
      having count(*) filter (where ${currentMandateSql('m')}) = 0
        and max(m.start_date) >= ${CURRENT_LEGISLATURE_START}::date
    ) s
    order by s.department, s.district
    limit ${SAMPLE_LIMIT}
  `;
}

/** Nombre de sénateurs en cours (personnes distinctes) : une seule ligne. */
function senateCurrentCountQuery(): SQL {
  return sql`
    select count(distinct m.official_id)::int as current
    from mandates m
    where m.type = 'senateur' and ${currentMandateSql('m')}
  `;
}

/**
 * Source de provenance d'une fiche, déduite de ses identifiants open data
 * (`officials.an_id`, `senat_id`, `europarl_id`). `data_provenance` n'est
 * pas utilisée : ses `source_record_id` ne sont pas l'id de la fiche (clé
 * AN = an_id, Parlement européen = `europarl:<id>`). Aucune colonne
 * `created_at` sur `officials` : la date affichée est `updated_at`.
 */
export function officialProvenanceLabel(row: {
  an_id: string | null;
  senat_id: string | null;
  europarl_id: string | null;
}): string {
  const sources = [
    row.an_id ? 'AN' : null,
    row.senat_id ? 'Sénat' : null,
    row.europarl_id ? 'Parlement européen' : null,
  ].filter((label): label is string => label !== null);
  return sources.length > 0 ? sources.join(' + ') : 'aucune (RNE ou saisie)';
}

/**
 * Ligne d'exemple pour la règle « fiche sans mandat » (pas de nom : slug et id).
 * La date est affichée au jour : `updated_at` change à chaque ré-ingestion.
 */
export function formatOfficialWithoutMandate(
  row: OfficialWithoutMandateRow,
): string {
  const day = String(row.updated_at).slice(0, 10);
  return `${row.slug ?? '(sans slug)'} (id ${row.id}) : mis à jour le ${day}, source : ${officialProvenanceLabel(row)}`;
}

/**
 * Miroir en mémoire du prédicat SQL de la règle official_without_mandate :
 * une fiche est signalée quand aucune ligne de `mandates` ne la référence.
 * Ne regarde ni les dates ni un drapeau d'erreur : un mandat échu ou
 * entièrement erroné est une ligne. La requête SQL elle-même n'est pas
 * exécutée par la suite de tests (pas de pilote Postgres dans l'ingest) ;
 * check-coherence.test.ts vérifie la sous-requête rendue en entier.
 */
export function officialsWithoutMandate<T extends { id: string }>(
  officials: readonly T[],
  mandates: readonly { officialId: string }[],
): T[] {
  const withMandate = new Set(mandates.map((m) => m.officialId));
  return officials.filter((official) => !withMandate.has(official.id));
}

/**
 * Clé de comparaison d'un libellé de département : normalisation de
 * `@elupedia/shared` (casse, accents, tirets et apostrophes en espaces),
 * article « la » en tête retiré. Miroir exact de `departmentKeySql`.
 */
export function departmentKey(label: string): string {
  return normalizeSearchText(label).trim().replace(/^la /, '');
}

/**
 * Correspondances de territoire entre le libellé d'un mandat (clé) et les
 * libellés de parrainage acceptés pour ce mandat (valeurs). Sens unique :
 * un mandat « Bas-Rhin » n'accepte pas un parrainage « Haut-Rhin ». Ne couvre
 * que les collectivités qui recouvrent des départements et les libellés
 * différents d'un même territoire ; une forme d'écriture (casse, tirets,
 * « la ») est déjà gérée par `departmentKey`.
 */
const DEPARTMENT_ALIASES: Record<string, readonly string[]> = {
  [departmentKey('Français établis hors de France')]: [
    departmentKey("Français de l'étranger"),
  ],
  [departmentKey("Collectivité Européenne d'Alsace")]: [
    departmentKey('Bas-Rhin'),
    departmentKey('Haut-Rhin'),
  ],
  [departmentKey('Corse')]: [
    departmentKey('Haute-Corse'),
    departmentKey('Corse-du-Sud'),
  ],
  [departmentKey('Métropole de Lyon')]: [departmentKey('Rhône')],
  [departmentKey('Rhône hors métropole de Lyon')]: [departmentKey('Rhône')],
};

/**
 * Vrai quand le département d'un parrainage et celui d'un mandat désignent
 * le même territoire : même clé, ou correspondance de DEPARTMENT_ALIASES.
 * Miroir TypeScript du prédicat SQL de la règle sponsorship_department_mismatch.
 */
export function departmentAgrees(
  sponsorshipLabel: string,
  mandateLabel: string,
): boolean {
  const sponsor = departmentKey(sponsorshipLabel);
  const mandate = departmentKey(mandateLabel);
  if (sponsor === mandate) return true;
  return (DEPARTMENT_ALIASES[mandate] ?? []).includes(sponsor);
}

/** Expression SQL de la clé de département, miroir de `departmentKey`. */
function departmentKeySql(column: SQL): SQL {
  return sql`regexp_replace(trim(${normalizedNameSql(column)}), '^la ', '')`;
}

/** Lignes `(libellé du mandat, libellé du parrainage)` de DEPARTMENT_ALIASES. */
function departmentAliasRowsSql(): SQL {
  const rows = Object.entries(DEPARTMENT_ALIASES).flatMap(
    ([mandateKey, sponsorKeys]) =>
      sponsorKeys.map((sponsorKey) => sql`(${mandateKey}, ${sponsorKey})`),
  );
  return sql.join(rows, sql`, `);
}

/**
 * Période `[début, fin)` d'un mandat (alias `m`, `m1` ou `m2`). NULL quand la
 * fin précède le début : `daterange` lèverait une erreur et ferait échouer
 * toute la commande. Une plage NULL ne couvre ni ne chevauche rien ;
 * mandate_chronology signale ces lignes.
 */
function mandatePeriodSql(alias: 'm' | 'm1' | 'm2'): SQL {
  const a = sql.raw(alias);
  return sql`(case when ${a}.end_date is null or ${a}.end_date >= ${a}.start_date
    then daterange(${a}.start_date, coalesce(${a}.end_date, 'infinity'::date), '[)') end)`;
}

/**
 * Parrainage rapproché, sans mandat couvrant la date de publication. Deux
 * variantes : avec historique (un mandat de l'élu commence avant la date, donc
 * l'écart est une vraie incohérence) ou sans (aucun mandat ne commence avant
 * la date : l'historique est absent en base).
 */
function sponsorshipWithoutMandateQuery(withHistory: boolean): SQL {
  const historyPredicate = withHistory ? sql`exists` : sql`not exists`;
  return sql`
    select s.official_id, o.first_name, o.last_name, s.type, s.election_year, s.publication_date,
      (count(*) over ())::int as total
    from sponsorships s
    join officials o on o.id = s.official_id
    where s.matched = true
      and s.official_id is not null
      and s.publication_date is not null
      and not exists (
        select 1 from mandates m
        where m.official_id = s.official_id
          and ${mandatePeriodSql('m')} @> s.publication_date
      )
      and ${historyPredicate} (
        select 1 from mandates m
        where m.official_id = s.official_id
          and m.start_date <= s.publication_date
      )
    limit ${SAMPLE_LIMIT}
  `;
}

const checks: {
  overlappingMandates: CheckDefinition<OverlappingMandateRow>;
  mandateChronology: CheckDefinition<MandateChronologyRow>;
  activeMandateAfterDeath: CheckDefinition<ActiveMandateAfterDeathRow>;
  communeConflict: CheckDefinition<CommuneConflictRow>;
  sponsorshipWithoutMandate: CheckDefinition<SponsorshipWithoutMandateRow>;
  sponsorshipWithoutHistory: CheckDefinition<SponsorshipWithoutMandateRow>;
  sponsorshipDepartmentMismatch: CheckDefinition<SponsorshipDepartmentMismatchRow>;
  decorationOutsideLifetime: CheckDefinition<DecorationOutsideLifetimeRow>;
  officialWithoutMandate: CheckDefinition<OfficialWithoutMandateRow>;
  deputySeatTwoHolders: CheckDefinition<DeputySeatTwoHoldersRow>;
  deputySeatWithoutHolder: CheckDefinition<DeputySeatWithoutHolderRow>;
} = {
  overlappingMandates: {
    key: 'overlapping_mandates',
    description:
      'Deux mandats de même type pour le même élu avec des dates qui se recoupent (tolérance : 3 jours entre deux mandats de député)',
    query: sql`
      select
        m1.official_id,
        o.first_name,
        o.last_name,
        m1.type,
        m1.start_date as start_a,
        m1.end_date as end_a,
        m2.start_date as start_b,
        m2.end_date as end_b,
        (count(*) over ())::int as total
      from mandates m1
      join mandates m2
        on m2.official_id = m1.official_id
        and m2.type = m1.type
        and m2.id > m1.id
      join officials o on o.id = m1.official_id
      where ${mandatePeriodSql('m1')} && ${mandatePeriodSql('m2')}
        and not (
          m1.type = 'depute'
          and least(coalesce(m1.end_date, '9999-12-31'::date), coalesce(m2.end_date, '9999-12-31'::date))
            - greatest(m1.start_date, m2.start_date) <= ${DEPUTY_OVERLAP_TOLERANCE_DAYS}
        )
      order by m1.official_id
      limit ${SAMPLE_LIMIT}
    `,
    format: (row) =>
      `${row.first_name} ${row.last_name} (${row.type}) : ${row.start_a} → ${row.end_a ?? 'en cours'} et ${row.start_b} → ${row.end_b ?? 'en cours'}`,
    counted: true,
  },

  mandateChronology: {
    key: 'mandate_chronology',
    description: 'Mandat dont la date de fin précède ou égale la date de début',
    query: sql`
      select m.official_id, o.first_name, o.last_name, m.type, m.start_date, m.end_date,
        (count(*) over ())::int as total
      from mandates m
      join officials o on o.id = m.official_id
      where m.end_date is not null and m.end_date <= m.start_date
      limit ${SAMPLE_LIMIT}
    `,
    format: (row) =>
      `${row.first_name} ${row.last_name} (${row.type}) : fin ${row.end_date} ${row.end_date === row.start_date ? '= début (plage vide)' : 'avant début'} ${row.start_date}`,
    counted: true,
  },

  activeMandateAfterDeath: {
    key: 'active_mandate_after_death',
    description: `Mandat encore actif après la date de décès de l'élu (tolérance : mandat clos dans les ${DEATH_TOLERANCE_DAYS} jours suivant le décès)`,
    query: sql`
      select m.official_id, o.first_name, o.last_name, o.death_date, m.type, m.end_date,
        (count(*) over ())::int as total
      from mandates m
      join officials o on o.id = m.official_id
      where o.death_date is not null
        and (m.end_date is null or m.end_date > o.death_date + ${sql.raw(String(DEATH_TOLERANCE_DAYS))})
      limit ${SAMPLE_LIMIT}
    `,
    format: (row) =>
      `${row.first_name} ${row.last_name} (${row.type}) : décès le ${row.death_date}, mandat ${row.end_date ? `clos le ${row.end_date}` : 'toujours actif'}`,
    counted: true,
  },

  // m2.id > m1.id évite de remonter chaque paire deux fois.
  communeConflict: {
    key: 'commune_conflict',
    description:
      'Deux élus différents avec un mandat de maire actif sur la même commune',
    query: sql`
      select
        m1.commune_code,
        oa.first_name as first_a,
        oa.last_name as last_a,
        ob.first_name as first_b,
        ob.last_name as last_b,
        (count(*) over ())::int as total
      from mandates m1
      join mandates m2
        on m2.commune_code = m1.commune_code
        and m2.official_id <> m1.official_id
        and m2.id > m1.id
      join officials oa on oa.id = m1.official_id
      join officials ob on ob.id = m2.official_id
      where m1.type = 'maire' and m2.type = 'maire'
        and m1.erroneous = false and m2.erroneous = false
        and m1.end_date is null and m2.end_date is null
        and m1.commune_code is not null
      limit ${SAMPLE_LIMIT}
    `,
    format: (row) =>
      `Commune ${row.commune_code} : ${row.first_a} ${row.last_a} et ${row.first_b} ${row.last_b} tous deux maires actifs`,
    counted: true,
  },

  sponsorshipWithoutMandate: {
    key: 'sponsorship_without_mandate',
    description:
      "Parrainage rapproché d'un élu qui ne tenait aucun mandat à la date de publication, alors qu'un de ses mandats avait déjà commencé",
    query: sponsorshipWithoutMandateQuery(true),
    format: (row) =>
      `${row.first_name} ${row.last_name} : parrainage ${row.type} ${row.election_year} le ${row.publication_date}, aucun mandat à cette date`,
    counted: true,
  },

  sponsorshipWithoutHistory: {
    key: 'sponsorship_without_history',
    description:
      "Parrainage rapproché d'un élu sans aucun mandat commencé à la date de publication : historique absent en base (hors total)",
    query: sponsorshipWithoutMandateQuery(false),
    format: (row) =>
      `${row.first_name} ${row.last_name} : parrainage ${row.type} ${row.election_year} le ${row.publication_date}, historique absent en base`,
    counted: false,
  },

  sponsorshipDepartmentMismatch: {
    key: 'sponsorship_department_mismatch',
    description:
      "Parrainage rapproché dont le département déclaré ne correspond pas au département du mandat actif (libellés du même territoire exclus ; un département de mandat vide compte comme écart, un département NULL n'est pas comparé)",
    query: sql`
      select
        s.official_id,
        o.first_name,
        o.last_name,
        s.raw_department,
        m.department as mandate_department,
        s.publication_date,
        (count(*) over ())::int as total
      from sponsorships s
      join officials o on o.id = s.official_id
      join lateral (
        select m.department
        from mandates m
        where m.official_id = s.official_id
          and ${mandatePeriodSql('m')} @> s.publication_date
        order by m.start_date desc
        limit 1
      ) m on true
      where s.matched = true
        and s.raw_department is not null
        and m.department is not null
        and not (
          ${departmentKeySql(sql`s.raw_department`)} = ${departmentKeySql(sql`m.department`)}
          or exists (
            select 1
            from (values ${departmentAliasRowsSql()}) as alias(mandate_key, sponsor_key)
            where alias.mandate_key = ${departmentKeySql(sql`m.department`)}
              and alias.sponsor_key = ${departmentKeySql(sql`s.raw_department`)}
          )
        )
      limit ${SAMPLE_LIMIT}
    `,
    format: (row) =>
      `${row.first_name} ${row.last_name} : parrainage déclaré "${row.raw_department}" vs mandat "${row.mandate_department === '' ? '(département vide)' : row.mandate_department}" (${row.publication_date})`,
    counted: true,
  },

  decorationOutsideLifetime: {
    key: 'decoration_outside_lifetime',
    description: 'Décoration décrétée avant la naissance ou après le décès',
    query: sql`
      select
        d.official_id,
        o.first_name,
        o.last_name,
        o.birth_date,
        o.death_date,
        d.order_name,
        d.decree_date,
        (count(*) over ())::int as total
      from decorations d
      join officials o on o.id = d.official_id
      where d.decree_date is not null
        and (
          (o.birth_date is not null and d.decree_date < o.birth_date)
          or (o.death_date is not null and d.decree_date > o.death_date)
        )
      limit ${SAMPLE_LIMIT}
    `,
    format: (row) =>
      `${row.first_name} ${row.last_name} : ${row.order_name} décrétée le ${row.decree_date} (naissance ${row.birth_date ?? '?'}, décès ${row.death_date ?? '?'})`,
    counted: true,
  },

  // Anti-jointure : une ligne de mandat suffit, quelles que soient ses dates
  // (échu, erroné). Le site répond 404 à une fiche sans aucune ligne.
  officialWithoutMandate: {
    key: 'official_without_mandate',
    description:
      'Fiche élu sans aucune ligne de mandat (le site répond 404 ; mandats échus et erronés non concernés)',
    query: sql`
      select o.id, o.slug, o.updated_at, o.an_id, o.senat_id, o.europarl_id,
        (count(*) over ())::int as total
      from officials o
      where not exists (select 1 from mandates m where m.official_id = o.id)
      order by o.id
      limit ${SAMPLE_LIMIT}
    `,
    format: formatOfficialWithoutMandate,
    counted: true,
  },

  // Siège de député : couple (département, circonscription), mandats non erronés.
  deputySeatTwoHolders: {
    key: 'deputy_seat_two_holders',
    description:
      'Circonscription législative avec deux députés en cours (titulaires distincts, même département et même circonscription)',
    query: deputySeatTwoHoldersQuery(),
    format: (row) =>
      `${row.department}, ${row.district} : ${row.holders} députés en cours`,
    counted: true,
  },

  deputySeatWithoutHolder: {
    key: 'deputy_seat_without_holder',
    description:
      'Circonscription législative connue en base sans député en cours (la base ne dit pas si le siège est vacant : « sans titulaire en base »)',
    query: deputySeatWithoutHolderQuery(),
    format: (row) =>
      `${row.department}, ${row.district} : sans titulaire en base, dernier mandat clos le ${row.last_end}${row.former_senator ? ' ; un ancien titulaire a un mandat de sénateur en cours' : ''}`,
    counted: true,
  },
};

interface DecorationOutsideLifetimeRow {
  official_id: string;
  first_name: string;
  last_name: string;
  birth_date: string | null;
  death_date: string | null;
  order_name: string;
  decree_date: string;
}

/**
 * Sénateurs en cours comparés aux sièges. `count` vaut l'écart absolu (pas un
 * nombre de lignes) ; une seule ligne est lue, donc jamais tronquée.
 */
async function senateSeatCountResult(
  db: NeonHttpDatabase,
): Promise<CoherenceCheckResult> {
  const started = Date.now();
  const { rows } = (await db.execute(senateCurrentCountQuery())) as unknown as {
    rows: { current: number | string }[];
  };
  const current = rows[0] ? Number(rows[0].current) : 0;
  const gap = Math.abs(current - SENATE_SEATS_TOTAL);

  return {
    key: 'senate_seat_count',
    description: `Nombre de sénateurs en cours différent des ${SENATE_SEATS_TOTAL} sièges du Sénat`,
    count: gap,
    counted: true,
    truncated: false,
    samples:
      gap === 0
        ? []
        : [
            `${current} sénateurs en cours en base, ${SENATE_SEATS_TOTAL} sièges : ${current > SENATE_SEATS_TOTAL ? 'dépassement' : 'déficit'} de ${gap}`,
          ],
    durationMs: Date.now() - started,
  };
}

/** Exécute tous les contrôles en parallèle (lecture seule). */
export async function checkCoherence(
  db: NeonHttpDatabase,
): Promise<CoherenceReport> {
  const [ruleResults, senateResult] = await Promise.all([
    Promise.all(Object.values(checks).map((def) => runCheck(db, def))),
    senateSeatCountResult(db),
  ]);
  const results = [...ruleResults, senateResult];

  return {
    results,
    totalIssues: results
      .filter((r) => r.counted)
      .reduce((sum, r) => sum + r.count, 0),
  };
}

/** Affiche le rapport ; `log` est injectable pour les tests. */
export function printCoherenceReport(
  report: CoherenceReport,
  log: Pick<typeof logger, 'info' | 'warn'> = logger,
): void {
  log.info('=== Contrôle de cohérence ===\n');

  for (const result of report.results) {
    const timing = `${result.durationMs} ms`;
    if (!result.counted) {
      log.info(
        `ℹ ${result.description} : ${result.count} cas, hors total (${timing})`,
      );
      for (const sample of result.samples.slice(0, PRINTED_SAMPLES)) {
        log.info(`    - ${sample}`);
      }
      continue;
    }
    if (result.count === 0) {
      log.info(`✓ ${result.description} : aucun cas (${timing})`);
      continue;
    }

    log.warn(`✗ ${result.description} : ${result.count} cas (${timing})`);
    for (const sample of result.samples.slice(0, PRINTED_SAMPLES)) {
      log.warn(`    - ${sample}`);
    }
    const hidden =
      result.count - Math.min(result.samples.length, PRINTED_SAMPLES);
    if (hidden > 0) {
      log.warn(`    … et ${hidden} de plus`);
    }
    if (result.truncated) {
      log.warn(`    (liste limitée à ${SAMPLE_LIMIT} cas)`);
    }
  }

  log.info(`\nTotal : ${report.totalIssues} incohérence(s) détectée(s)`);
}
