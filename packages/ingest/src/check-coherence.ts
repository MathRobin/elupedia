import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { sql } from 'drizzle-orm';
import { logger } from './logger.js';

/**
 * Contrôles de cohérence « métier » sur des données déjà en base, au-delà de
 * ce que les contraintes SQL peuvent vérifier (chevauchements de dates,
 * rapprochements incohérents entre tables ingérées séparément, etc.).
 *
 * Purement diagnostique : aucune requête ici n'écrit en base. Chaque contrôle
 * est une requête ensembliste unique plutôt qu'une boucle ligne à ligne, les
 * tables concernées comptant des dizaines de milliers de lignes.
 *
 * Les plages de dates utilisent la borne '[)' (début inclus, fin exclue) :
 * end_date est la date à laquelle le mandat suivant commence, pas le
 * dernier jour du mandat courant. Deux mandats consécutifs qui se touchent
 * exactement à cette date (fin de l'un = début de l'autre) ne doivent donc
 * pas remonter comme un chevauchement.
 *
 * Règle « fiche sans mandat » : une fiche `officials` sans aucune ligne dans
 * `mandates` est servie en 404 par le site (aucune ligne de mandat = 404 ; un
 * mandat échu ou entièrement erroné compte comme une ligne). Le comptage est
 * exact (requête `count(*)` séparée) ; la liste est limitée à SAMPLE_LIMIT.
 *
 * Lancé par main-check-coherence.ts (`yarn --cwd packages/ingest
 * check:coherence`). Pour ajouter un contrôle : une interface de ligne, une
 * entrée dans `checks` (clé stable, description, requête limitée à
 * SAMPLE_LIMIT, formateur d'exemple).
 */

// Nombre maximal de lignes remontées par contrôle ; au-delà, `truncated`.
const SAMPLE_LIMIT = 200;
// Nombre d'exemples imprimés par contrôle dans printCoherenceReport.
const PRINTED_SAMPLES = 10;

/**
 * Résultat d'un contrôle : nombre de cas et exemples formatés (≤ SAMPLE_LIMIT).
 * `exact` : `count` est le total réel ; faux quand il s'agit d'une borne
 * basse (liste limitée, comptage par `rows.length`). `truncated` : la liste
 * `samples` est plus courte que le nombre de cas. `durationMs` : durée de la requête.
 */
export interface CoherenceCheckResult {
  key: string;
  description: string;
  count: number;
  exact: boolean;
  truncated: boolean;
  samples: string[];
  durationMs: number;
}

/** Résultat de tous les contrôles ; `totalIssues` = somme des `count`. */
export interface CoherenceReport {
  results: CoherenceCheckResult[];
  totalIssues: number;
}

interface CheckDefinition<Row> {
  key: string;
  description: string;
  query: ReturnType<typeof sql>;
  /** Comptage exact à part (ligne `{ count }`) ; sans lui, le compte est `rows.length`. */
  countQuery?: ReturnType<typeof sql>;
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

  let count = rows.length;
  let exact = rows.length < SAMPLE_LIMIT;
  if (def.countQuery) {
    const { rows: countRows } = (await db.execute(
      def.countQuery,
    )) as unknown as {
      rows: { count: number | string }[];
    };
    count = Number(countRows[0]?.count ?? 0);
    exact = true;
  }

  return {
    key: def.key,
    description: def.description,
    count,
    exact,
    truncated: def.countQuery
      ? rows.length < count
      : rows.length === SAMPLE_LIMIT,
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

interface DecorationOutsideLifetimeRow {
  official_id: string;
  first_name: string;
  last_name: string;
  birth_date: string | null;
  death_date: string | null;
  order_name: string;
  decree_date: string;
}

const checks: {
  overlappingMandates: CheckDefinition<OverlappingMandateRow>;
  mandateChronology: CheckDefinition<MandateChronologyRow>;
  activeMandateAfterDeath: CheckDefinition<ActiveMandateAfterDeathRow>;
  communeConflict: CheckDefinition<CommuneConflictRow>;
  sponsorshipWithoutMandate: CheckDefinition<SponsorshipWithoutMandateRow>;
  sponsorshipDepartmentMismatch: CheckDefinition<SponsorshipDepartmentMismatchRow>;
  decorationOutsideLifetime: CheckDefinition<DecorationOutsideLifetimeRow>;
  officialWithoutMandate: CheckDefinition<OfficialWithoutMandateRow>;
} = {
  overlappingMandates: {
    key: 'overlapping_mandates',
    description:
      'Deux mandats de même type pour le même élu avec des dates qui se recoupent',
    query: sql`
      select
        m1.official_id,
        o.first_name,
        o.last_name,
        m1.type,
        m1.start_date as start_a,
        m1.end_date as end_a,
        m2.start_date as start_b,
        m2.end_date as end_b
      from mandates m1
      join mandates m2
        on m2.official_id = m1.official_id
        and m2.type = m1.type
        and m2.id > m1.id
      join officials o on o.id = m1.official_id
      where daterange(m1.start_date, coalesce(m1.end_date, 'infinity'::date), '[)')
         && daterange(m2.start_date, coalesce(m2.end_date, 'infinity'::date), '[)')
      order by m1.official_id
      limit ${SAMPLE_LIMIT}
    `,
    format: (row) =>
      `${row.first_name} ${row.last_name} (${row.type}) : ${row.start_a} → ${row.end_a ?? 'en cours'} et ${row.start_b} → ${row.end_b ?? 'en cours'}`,
  },

  mandateChronology: {
    key: 'mandate_chronology',
    description: 'Mandat dont la date de fin précède ou égale la date de début',
    query: sql`
      select m.official_id, o.first_name, o.last_name, m.type, m.start_date, m.end_date
      from mandates m
      join officials o on o.id = m.official_id
      where m.end_date is not null and m.end_date <= m.start_date
      limit ${SAMPLE_LIMIT}
    `,
    format: (row) =>
      `${row.first_name} ${row.last_name} (${row.type}) : fin ${row.end_date} ${row.end_date === row.start_date ? '= début (plage vide)' : 'avant début'} ${row.start_date}`,
  },

  activeMandateAfterDeath: {
    key: 'active_mandate_after_death',
    description: "Mandat encore actif après la date de décès de l'élu",
    query: sql`
      select m.official_id, o.first_name, o.last_name, o.death_date, m.type, m.end_date
      from mandates m
      join officials o on o.id = m.official_id
      where o.death_date is not null
        and (m.end_date is null or m.end_date > o.death_date)
      limit ${SAMPLE_LIMIT}
    `,
    format: (row) =>
      `${row.first_name} ${row.last_name} (${row.type}) : décès le ${row.death_date}, mandat ${row.end_date ? `clos le ${row.end_date}` : 'toujours actif'}`,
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
        ob.last_name as last_b
      from mandates m1
      join mandates m2
        on m2.commune_code = m1.commune_code
        and m2.official_id <> m1.official_id
        and m2.id > m1.id
      join officials oa on oa.id = m1.official_id
      join officials ob on ob.id = m2.official_id
      where m1.type = 'maire' and m2.type = 'maire'
        and m1.end_date is null and m2.end_date is null
        and m1.commune_code is not null
      limit ${SAMPLE_LIMIT}
    `,
    format: (row) =>
      `Commune ${row.commune_code} : ${row.first_a} ${row.last_a} et ${row.first_b} ${row.last_b} tous deux maires actifs`,
  },

  sponsorshipWithoutMandate: {
    key: 'sponsorship_without_mandate',
    description:
      "Parrainage rapproché d'un élu qui ne tenait aucun mandat à la date de publication",
    query: sql`
      select s.official_id, o.first_name, o.last_name, s.type, s.election_year, s.publication_date
      from sponsorships s
      join officials o on o.id = s.official_id
      where s.matched = true
        and s.official_id is not null
        and s.publication_date is not null
        and not exists (
          select 1 from mandates m
          where m.official_id = s.official_id
            and daterange(m.start_date, coalesce(m.end_date, 'infinity'::date), '[)') @> s.publication_date
        )
      limit ${SAMPLE_LIMIT}
    `,
    format: (row) =>
      `${row.first_name} ${row.last_name} : parrainage ${row.type} ${row.election_year} le ${row.publication_date}, aucun mandat à cette date`,
  },

  sponsorshipDepartmentMismatch: {
    key: 'sponsorship_department_mismatch',
    description:
      'Parrainage rapproché dont le département déclaré ne correspond pas au mandat actif',
    query: sql`
      select
        s.official_id,
        o.first_name,
        o.last_name,
        s.raw_department,
        m.department as mandate_department,
        s.publication_date
      from sponsorships s
      join officials o on o.id = s.official_id
      join lateral (
        select m.department
        from mandates m
        where m.official_id = s.official_id
          and daterange(m.start_date, coalesce(m.end_date, 'infinity'::date), '[)') @> s.publication_date
        order by m.start_date desc
        limit 1
      ) m on true
      where s.matched = true
        and s.raw_department is not null
        and m.department is not null
        and lower(m.department) <> lower(s.raw_department)
      limit ${SAMPLE_LIMIT}
    `,
    format: (row) =>
      `${row.first_name} ${row.last_name} : parrainage déclaré "${row.raw_department}" vs mandat "${row.mandate_department}" (${row.publication_date})`,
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
        d.decree_date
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
  },

  // Anti-jointure : une ligne de mandat suffit, quelles que soient ses dates
  // (échu, erroné). Le site répond 404 à une fiche sans aucune ligne.
  officialWithoutMandate: {
    key: 'official_without_mandate',
    description:
      'Fiche élu sans aucune ligne de mandat (le site répond 404 ; mandats échus et erronés non concernés)',
    query: sql`
      select o.id, o.slug, o.updated_at, o.an_id, o.senat_id, o.europarl_id
      from officials o
      where not exists (select 1 from mandates m where m.official_id = o.id)
      order by o.id
      limit ${SAMPLE_LIMIT}
    `,
    countQuery: sql`
      select count(*)::int as count
      from officials o
      where not exists (select 1 from mandates m where m.official_id = o.id)
    `,
    format: formatOfficialWithoutMandate,
  },
};

/** Exécute tous les contrôles en parallèle (lecture seule). */
export async function checkCoherence(
  db: NeonHttpDatabase,
): Promise<CoherenceReport> {
  const results = await Promise.all(
    Object.values(checks).map((def) => runCheck(db, def)),
  );

  return {
    results,
    totalIssues: results.reduce((sum, r) => sum + r.count, 0),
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
    if (result.count === 0) {
      log.info(`✓ ${result.description} : aucun cas (${timing})`);
      continue;
    }

    log.warn(
      `✗ ${result.description} : ${result.count}${result.exact ? '' : '+'} cas (${timing})`,
    );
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
