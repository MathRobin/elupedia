/**
 * Fusion des fiches `officials` en doublon entre l'open data Sénat et l'AN.
 *
 * Exception `ONE_ROW_PER_OFFICIAL` (#511) : `senate_seats` a une seule ligne par
 * fiche (clé primaire official_id), donc elle ne passe pas par NATURAL_KEYS. Si
 * la fiche conservée a une place, la ligne du doublon est supprimée ; sinon elle
 * lui est réaffectée. Le dry-run (planTableMerge) suit la même règle.
 *
 * Contexte : le jeu AMO30 de l'AN décrit aussi les sénateurs ; avant que le
 * rapprochement nom + prénom + date de naissance existe dans
 * upsert/officials.ts et upsert/senators.ts, une même personne a pu recevoir
 * deux fiches : l'une créée par le Sénat (`senat_id`), l'autre par l'AN
 * (`an_id`). Ce rapprochement n'est tenté qu'à la création d'une fiche, les
 * doublons anciens ne se résorbent donc jamais. Constaté en octobre 2026 :
 * 48 paires, surtout des sénateurs des Français établis hors de France et
 * d'outre-mer.
 *
 * Le même mécanisme sert aux doublons d'autres origines : une fiche
 * d'eurodéputé (`europarl_id`) en face d'une fiche AN, par exemple, ou deux
 * écritures RNE du même élu local.
 *
 * Règle de fusion : la fiche la plus « sourcée » est conservée (matricule
 * Sénat, sinon identifiant AN ; voir findDuplicateOfficialPairs) ; l'autre
 * lui cède ses identifiants source (`an_id`, `europarl_id`), ses champs encore
 * vides sur la fiche conservée, et toutes ses lignes dépendantes. Une ligne
 * dépendante déjà présente sur la fiche
 * conservée (même clé naturelle, voir NATURAL_KEYS) est supprimée plutôt que
 * déplacée : les deux sources ont souvent ingéré le même mandat ou le même
 * article — à une exception près, la date de fin d'un mandat, reprise quand
 * la fiche conservée l'a laissée vide (voir fillKeptMandateEndDates), et le lien
 * du décret JORF repris de même (#538, fillKeptMandateDecreeUrls). La
 * fiche AN est ensuite supprimée ; son slug (URL publique) cesse
 * d'exister, sauf s'il est la forme canonique du slug conservé
 * (`marie-pierre-mouton` vs `marie-pierre-mouton-1`) : la fiche conservée le
 * reprend alors, et c'est l'URL suffixée qui disparaît.
 * Les anciens permaliens (`official_slug_redirects`, #504) de la fiche AN
 * sont réaffectés à la fiche conservée (clé `old_slug`, voir NATURAL_KEYS) :
 * sans cela, leur clé étrangère cascade les supprimerait.
 *
 * Une paire est ignorée (non fusionnée) quand une proposition `mandate_proposals`
 * pointe sur un mandat de la fiche AN qui serait supprimé : la clé étrangère
 * sans cascade bloquerait la suppression, et la décision appartient à la personne
 * qui valide les propositions.
 *
 * Option `pairs` : paires choisies par l'appelant (réparation #617,
 * run-senat-repair-homonymes.ts) au lieu de la détection AN / Sénat. Avec
 * `pairs`, une interruption après une fusion n'est pas reprise automatiquement
 * (la paire déjà fusionnée n'est plus détectable) : marche à suivre
 * `--restore` depuis la sauvegarde, puis `--apply`. Sans `pairs`, la
 * relance reste l'usage existant.
 *
 * Lancé par main-merge-duplicate-officials.ts (`yarn --cwd packages/ingest
 * merge:duplicate-officials [--apply]`). Sans `--apply`, rien n'est écrit :
 * le script affiche, paire par paire, ce qui serait déplacé et supprimé.
 * Non transactionnel (driver HTTP Neon) mais relançable : chaque étape est
 * idempotente et l'ordre (suppression des doublons, puis réaffectation, puis
 * suppression de la fiche) garantit qu'une interruption laisse une base
 * cohérente, à terminer par une nouvelle exécution.
 */
import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { sql } from 'drizzle-orm';
import { logger } from './logger.js';

/**
 * Pour chaque table portant `official_id` : les colonnes qui identifient une
 * ligne pour une personne donnée. Deux lignes de même clé sur les deux fiches
 * sont le même fait vu par deux sources ; celle de la fiche AN est supprimée.
 * `mandates` reprend l'index unique (official_id, type, start_date) ; les
 * autres clés sont celles des upserts correspondants (voir upsert/*.ts).
 */
export const NATURAL_KEYS: Record<string, readonly string[]> = {
  mandates: ['type', 'start_date'],
  votes: ['ballot_id'],
  press_mentions: ['source_url'],
  interests: ['type', 'entity_name', 'declared_date'],
  addresses: ['type'],
  external_links: ['platform', 'url'],
  committees: ['name', 'type', 'start_date'],
  affiliations: ['party_or_group', 'kind', 'start_date'],
  staffers: ['first_name', 'last_name', 'start_date'],
  declaration_snapshots: ['declaration_date', 'declaration_type'],
  fact_checks: ['review_url'],
  parliamentary_activity: ['type', 'title', 'date'],
  electoral_results: ['election_type', 'election_date', 'round'],
  campaign_accounts: ['cnccfp_id'],
  sponsorships: ['type', 'election_year', 'candidate_name'],
  decorations: ['arko_ref', 'order_name'],
  official_aliases: ['alias_key'],
  // Anciens permaliens (#504) : old_slug est la clé primaire, donc unique.
  official_slug_redirects: ['old_slug'],
  europarl_attendance: ['sitting_date'],
  // Candidats : `official_id` est un rattachement facultatif posé par
  // reconcile (sans FK, sauf `candidates` qui en porte une) ; une personne
  // n'est candidate qu'une fois par scrutin.
  municipal_candidates: ['election_id'],
  legislative_candidates: ['election_id'],
  senatorial_candidates: ['election_id'],
  candidates: ['election_id'],
  // Propositions gouvernementales (#475) : une par mandat visé. Une proposition
  // qui vise un mandat supprimé comme doublon bloquerait cette suppression (clé
  // étrangère sans cascade) : la paire est alors ignorée (blockingProposalCount).
  mandate_proposals: ['kind', 'mandate_id'],
  // Place dans l'hémicycle du Sénat (#511). Utilisée uniquement par le test de
  // couverture (tables référençant officials). Aucune requête ne lit cette clé : la
  // règle réelle est ONE_ROW_PER_OFFICIAL, plus bas.
  senate_seats: ['seat_number'],
};

/**
 * Tables à au plus une ligne par fiche (clé primaire official_id). Une
 * réaffectation simple ferait collision sur la clé primaire quand les deux
 * fiches ont chacune une ligne. Règle : la fiche conservée garde sa ligne si
 * elle en a une (la ligne du doublon est supprimée), sinon la ligne du doublon
 * lui est réaffectée. L'ingestion Sénat recalcule la place de toute façon.
 */
const ONE_ROW_PER_OFFICIAL = new Set(['senate_seats']);

/** Une paire à fusionner : `kept` = fiche Sénat conservée, `dup` = fiche AN. */
export interface DuplicatePair {
  name: string;
  birthDate: string;
  keptId: string;
  keptSlug: string | null;
  keptAnId: string | null;
  keptEuroparlId: string | null;
  dupId: string;
  dupSlug: string | null;
  dupAnId: string | null;
  dupEuroparlId: string | null;
}

/** Ce qui arrive aux lignes d'une table pour une paire. */
export interface TablePlan {
  table: string;
  /** Lignes de la fiche AN supprimées (même clé naturelle déjà sur la fiche conservée). */
  dropped: number;
  /** Lignes de la fiche AN réaffectées à la fiche conservée. */
  moved: number;
}

export interface MergeSummary {
  pairs: number;
  skipped: number;
  moved: number;
  dropped: number;
  dryRun: boolean;
  /** Paires ignorées, avec la raison (conflit d'identifiants, proposition bloquante). */
  skippedPairs: { keptId: string; dupId: string; reason: string }[];
  /** Mandats appariés dont les deux liens de décret diffèrent (#538, lot 3). */
  decreeConflicts: number;
}

/** Deux liens de décret différents sur un même mandat apparié (#538, lot 3). */
export interface DecreeUrlConflict {
  keptMandateId: string;
  keptUrl: string;
  dupMandateId: string;
  dupUrl: string;
}

/** Lettres accentuées courantes et leur équivalent ASCII, pour `translate`. */
const ACCENTED = 'àâäáãåéèêëíìîïóòôöõúùûüçñÀÂÄÁÃÅÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÇÑ';
const UNACCENTED = 'aaaaaaeeeeiiiiooooouuuucnAAAAAAEEEEIIIIOOOOOUUUUCN';

/**
 * Équivalent SQL de `normalizePersonName` (packages/shared) : accents
 * retirés par `translate` (l'extension unaccent n'est pas installée),
 * minuscules, toute séquence hors lettres/chiffres ramenée à un espace.
 * Les deux doivent rester alignés pour qu'une paire que l'ingestion
 * rapproche soit aussi vue comme telle ici, et inversement.
 */
function normalizedNameSql(column: ReturnType<typeof sql>) {
  return sql`trim(regexp_replace(lower(translate(${column}, ${ACCENTED}, ${UNACCENTED})), '[^a-z0-9]+', ' ', 'g'))`;
}

/**
 * Paires de fiches désignant la même personne. Même nom et prénom au sens
 * de normalizedNameSql (casse, accents, tirets et espaces ignorés : le RNE
 * écrit « Jean Yves BONY », l'AN « Jean-Yves Bony »), et :
 * - soit la même date de naissance ;
 * - soit une date de naissance absente d'un côté (fiche créée par les
 *   résultats des sénatoriales, pas encore complétée par l'open data Sénat)
 *   et, des deux côtés, un mandat sénateur actif commençant le même jour.
 * La fiche conservée est la plus « sourcée » : matricule Sénat, sinon
 * identifiant AN. Deux fiches sans aucun identifiant (deux écritures RNE
 * du même élu local) ne sont appariées que sur date de naissance identique,
 * et on garde celle qui a un mandat en cours, puis le plus de mandats, puis
 * la plus récente. Une fiche avec matricule n'est jamais supprimée.
 */
export async function findDuplicateOfficialPairs(
  db: NeonHttpDatabase,
): Promise<DuplicatePair[]> {
  const rows = await db.execute(sql`
    with ranked as (
      select
        id, first_name, last_name, birth_date, slug, an_id, senat_id,
        europarl_id,
        ${normalizedNameSql(sql`first_name`)} as first_name_key,
        ${normalizedNameSql(sql`last_name`)} as last_name_key,
        (case when senat_id is not null then 2 else 0 end)
          + (case when an_id is not null then 1 else 0 end) as score,
        exists (
          select 1 from mandates m
          where m.official_id = officials.id and m.end_date is null
        ) as has_active_mandate,
        (select count(*) from mandates m where m.official_id = officials.id)
          as mandate_count,
        updated_at
      from officials
    ),
    active_senateur as (
      select official_id, start_date
      from mandates
      where type = 'senateur' and end_date is null
    )
    select
      kept.first_name || ' ' || kept.last_name as name,
      coalesce(kept.birth_date, dup.birth_date)::text as birth_date,
      kept.id as kept_id,
      kept.slug as kept_slug,
      kept.an_id as kept_an_id,
      kept.europarl_id as kept_europarl_id,
      dup.id as dup_id,
      dup.slug as dup_slug,
      dup.an_id as dup_an_id,
      dup.europarl_id as dup_europarl_id
    from ranked kept
    join ranked dup
      on dup.last_name_key = kept.last_name_key
     and dup.first_name_key = kept.first_name_key
     and dup.id <> kept.id
    where dup.senat_id is null
      and (
        (
          kept.score > dup.score
          and (
            dup.birth_date = kept.birth_date
            or (
              (dup.birth_date is null or kept.birth_date is null)
              and exists (
                select 1
                from active_senateur a
                join active_senateur b on b.start_date = a.start_date
                where a.official_id = kept.id and b.official_id = dup.id
              )
            )
          )
        )
        or (
          -- Deux fiches sans identifiant source (ex. deux écritures RNE du
          -- même maire) : la date de naissance, obligatoire ici, départage
          -- les homonymes ; on garde la fiche la plus riche.
          kept.score = 0 and dup.score = 0
          and dup.birth_date = kept.birth_date
          and (kept.has_active_mandate, kept.mandate_count, kept.updated_at, kept.id)
            > (dup.has_active_mandate, dup.mandate_count, dup.updated_at, dup.id)
        )
      )
    order by kept.last_name, kept.first_name
  `);
  return (rows.rows as Record<string, unknown>[]).map((row) => ({
    name: row.name as string,
    birthDate: (row.birth_date as string | null) ?? '?',
    keptId: row.kept_id as string,
    keptSlug: (row.kept_slug as string | null) ?? null,
    keptAnId: (row.kept_an_id as string | null) ?? null,
    keptEuroparlId: (row.kept_europarl_id as string | null) ?? null,
    dupId: row.dup_id as string,
    dupSlug: (row.dup_slug as string | null) ?? null,
    dupAnId: (row.dup_an_id as string | null) ?? null,
    dupEuroparlId: (row.dup_europarl_id as string | null) ?? null,
  }));
}

/**
 * Condition SQL « la fiche conservée a déjà une ligne de même clé naturelle »
 * pour une ligne `d` de la fiche AN, dans la table `table`.
 *
 * Égalité stricte (`=`) et non `is not distinct from` : seule l'égalité est
 * hachable, et Postgres peut alors exécuter l'EXISTS en semi-jointure par
 * hachage (deux balayages par table). Avec `is not distinct from`, il
 * retombe sur une boucle imbriquée qui rebalaye la table à chaque ligne :
 * sur `legislative_candidates` (volumineuse, sans index sur official_id),
 * une paire prenait plus de 5 minutes et faisait expirer le driver HTTP
 * Neon. Conséquence assumée : une clé contenant un NULL n'est jamais
 * considérée comme déjà présente, la ligne est déplacée au lieu d'être
 * supprimée.
 */
function sameKeyExists(table: string, keptId: string) {
  const comparisons = NATURAL_KEYS[table].map(
    (column) => sql`k.${sql.identifier(column)} = d.${sql.identifier(column)}`,
  );
  return sql`exists (
    select 1 from ${sql.identifier(table)} k
    where k.official_id = ${keptId}
      and ${sql.join(comparisons, sql` and `)}
  )`;
}

/**
 * Nombre de propositions (`mandate_proposals`) pointant sur un mandat de la
 * fiche AN que la fusion supprimerait (même type et même date de début que la
 * fiche conservée). La clé étrangère sans cascade bloquerait cette suppression :
 * la paire est alors ignorée (lecture seule).
 */
async function blockingProposalCount(
  db: NeonHttpDatabase,
  pair: DuplicatePair,
): Promise<number> {
  const result = await db.execute(sql`
    select count(*)::int as n
    from mandate_proposals p
    join mandates d on d.id = p.mandate_id
    where d.official_id = ${pair.dupId}
      and exists (
        select 1 from mandates k
        where k.official_id = ${pair.keptId}
          and k.type = d.type
          and k.start_date = d.start_date
      )
  `);
  return (result.rows[0] as { n: number }).n;
}

/** Comptages de ce que la fusion ferait sur une table (lecture seule). */
export async function planTableMerge(
  db: NeonHttpDatabase,
  pair: DuplicatePair,
  table: string,
): Promise<TablePlan> {
  if (ONE_ROW_PER_OFFICIAL.has(table)) {
    // La ligne du doublon (au plus une) : supprimée si la fiche conservée en a
    // une, réaffectée sinon.
    const rows = await db.execute(sql`
      select
        count(*) filter (where exists (select 1 from ${sql.identifier(table)} k where k.official_id = ${pair.keptId}))::int as dropped,
        count(*) filter (where not exists (select 1 from ${sql.identifier(table)} k where k.official_id = ${pair.keptId}))::int as moved
      from ${sql.identifier(table)} d
      where d.official_id = ${pair.dupId}
    `);
    const row = rows.rows[0] as { dropped: number; moved: number };
    return { table, dropped: row.dropped, moved: row.moved };
  }
  const result = await db.execute(sql`
    select
      count(*) filter (where ${sameKeyExists(table, pair.keptId)})::int as dropped,
      count(*) filter (where not ${sameKeyExists(table, pair.keptId)})::int as moved
    from ${sql.identifier(table)} d
    where d.official_id = ${pair.dupId}
  `);
  const row = result.rows[0] as { dropped: number; moved: number };
  return { table, dropped: row.dropped, moved: row.moved };
}

/**
 * Applique la fusion d'une table : supprime les lignes de la fiche AN déjà
 * connues de la fiche conservée, puis réaffecte les autres. Les deux requêtes
 * sont idempotentes.
 */
export async function applyTableMerge(
  db: NeonHttpDatabase,
  pair: DuplicatePair,
  table: string,
): Promise<void> {
  if (ONE_ROW_PER_OFFICIAL.has(table)) {
    // Ordre important : supprimer d'abord la ligne du doublon si la fiche
    // conservée en a une, pour que la réaffectation ne heurte pas la clé primaire.
    await db.execute(sql`
      delete from ${sql.identifier(table)} d
      where d.official_id = ${pair.dupId}
        and exists (select 1 from ${sql.identifier(table)} k where k.official_id = ${pair.keptId})
    `);
    await db.execute(sql`
      update ${sql.identifier(table)} set official_id = ${pair.keptId}
      where official_id = ${pair.dupId}
    `);
    return;
  }
  await db.execute(sql`
    delete from ${sql.identifier(table)} d
    where d.official_id = ${pair.dupId}
      and ${sameKeyExists(table, pair.keptId)}
  `);
  await db.execute(sql`
    update ${sql.identifier(table)}
    set official_id = ${pair.keptId}
    where official_id = ${pair.dupId}
  `);
}

/**
 * Transfère sur la fiche conservée ce qu'elle n'a pas encore (naissance, photo, décès,
 * statut HATVP, dates de vérification). `full` (JSON brut de la source) n'est
 * pas touché : la fiche conservée garde celui du Sénat. Les identifiants
 * source sont traités à part (transferSourceIds) à cause de leur contrainte
 * unique.
 */
async function fillKeptOfficialFromDup(
  db: NeonHttpDatabase,
  pair: DuplicatePair,
): Promise<void> {
  await db.execute(sql`
    update officials kept
    set
      birth_date = coalesce(kept.birth_date, dup.birth_date),
      photo_url = coalesce(kept.photo_url, dup.photo_url),
      -- Le crédit suit la photo (#727) : repris du doublon seulement si la fiche
      -- conservée n'a pas de photo. Sinon il reste celui de sa propre photo.
      photo_credit_author = case when kept.photo_url is null then dup.photo_credit_author else kept.photo_credit_author end,
      photo_credit_license = case when kept.photo_url is null then dup.photo_credit_license else kept.photo_credit_license end,
      photo_credit_license_url = case when kept.photo_url is null then dup.photo_credit_license_url else kept.photo_credit_license_url end,
      photo_credit_source_url = case when kept.photo_url is null then dup.photo_credit_source_url else kept.photo_credit_source_url end,
      s3_photo_url = coalesce(kept.s3_photo_url, dup.s3_photo_url),
      death_date = coalesce(kept.death_date, dup.death_date),
      hatvp_status = coalesce(kept.hatvp_status, dup.hatvp_status),
      press_checked_at = greatest(kept.press_checked_at, dup.press_checked_at),
      factchecks_checked_at = greatest(kept.factchecks_checked_at, dup.factchecks_checked_at),
      updated_at = now()
    from officials dup
    where kept.id = ${pair.keptId} and dup.id = ${pair.dupId}
  `);
}

/**
 * Pose sur la fiche conservée les identifiants source que porte la fiche
 * supprimée (`an_id` de l'AN, `europarl_id` du Parlement européen). Chaque
 * colonne est unique : la fiche supprimée doit la libérer d'abord. Sans ce
 * transfert, la source concernée ne retrouverait plus la personne —
 * l'ingestion PE rattache ses votes et ses signatures de présence sur le seul
 * `europarl_id` (voir upsert/europe-votes.ts).
 *
 * Les valeurs viennent de `pair` (lue avant toute écriture), si bien qu'une
 * interruption entre les deux requêtes se rattrape en relançant le script :
 * la paire est retrouvée tant que la fiche supprimée existe, et l'identifiant
 * est reposé depuis `pair`… qui, lui, serait alors null. D'où le
 * `is null` final : au pire la fiche conservée reste sans identifiant et
 * l'ingestion la rattachera (nom + prénom + naissance).
 *
 * `senat_id` n'est pas concerné : findDuplicateOfficialPairs ne supprime
 * jamais une fiche qui en porte un.
 */
async function transferSourceIds(
  db: NeonHttpDatabase,
  pair: DuplicatePair,
): Promise<void> {
  const columns: { column: string; kept: string | null; dup: string | null }[] =
    [
      { column: 'an_id', kept: pair.keptAnId, dup: pair.dupAnId },
      {
        column: 'europarl_id',
        kept: pair.keptEuroparlId,
        dup: pair.dupEuroparlId,
      },
    ];
  for (const { column, kept, dup } of columns) {
    if (!dup || kept) continue;
    const name = sql.identifier(column);
    await db.execute(sql`
      update officials set ${name} = null where id = ${pair.dupId}
    `);
    await db.execute(sql`
      update officials set ${name} = ${dup}, updated_at = now()
      where id = ${pair.keptId} and ${name} is null
    `);
  }
}

/**
 * Avant la suppression des mandats en doublon : la fiche conservée reprend la
 * date de fin que son doublon porte et qu'elle a laissée vide. Sans cela, un
 * mandat clos d'un côté et resté ouvert de l'autre (deux ingestions RNE
 * passées à des dates différentes sur les deux fiches) ressortirait « en
 * cours » après la fusion. L'inverse n'est pas vrai : une date de fin absente
 * ne dit pas que le mandat se poursuit, seule l'information présente est
 * reprise. Idempotent.
 */
async function fillKeptMandateEndDates(
  db: NeonHttpDatabase,
  pair: DuplicatePair,
): Promise<void> {
  await db.execute(sql`
    update mandates kept
    set end_date = dup.end_date, updated_at = now()
    from mandates dup
    where kept.official_id = ${pair.keptId}
      and dup.official_id = ${pair.dupId}
      and dup.type = kept.type
      and dup.start_date = kept.start_date
      and kept.end_date is null
      and dup.end_date is not null
  `);
}

/**
 * Avant la suppression des mandats en doublon (#538, lot 3) : la fiche conservée
 * reprend le lien du décret JORF (`mandates.decree_url`) de son doublon quand
 * elle n'en a pas. Sans cela, un lien saisi sur le mandat supprimé serait perdu.
 * Si les deux fiches ont chacune un lien différent, celui de la fiche conservée
 * reste ; l'écart n'est pas tranché ici. Idempotent.
 */
async function fillKeptMandateDecreeUrls(
  db: NeonHttpDatabase,
  pair: DuplicatePair,
): Promise<void> {
  await db.execute(sql`
    update mandates kept
    set decree_url = dup.decree_url, updated_at = now()
    from mandates dup
    where kept.official_id = ${pair.keptId}
      and dup.official_id = ${pair.dupId}
      and dup.type = kept.type
      and dup.start_date = kept.start_date
      and kept.decree_url is null
      and dup.decree_url is not null
  `);
}

/**
 * Mandats appariés (même type et même date de début) dont les deux fiches
 * portent un lien de décret différent (#538, lot 3). Lecture seule. La règle
 * reste « la fiche conservée garde son lien » (fillKeptMandateDecreeUrls) ; le
 * lien écarté est écrit dans le journal de la fusion, sans nom d'élu.
 */
export async function findDecreeUrlConflicts(
  db: NeonHttpDatabase,
  pair: DuplicatePair,
): Promise<DecreeUrlConflict[]> {
  const result = await db.execute(sql`
    select
      kept.id as kept_mandate_id,
      kept.decree_url as kept_url,
      dup.id as dup_mandate_id,
      dup.decree_url as dup_url
    from mandates kept
    join mandates dup
      on dup.type = kept.type and dup.start_date = kept.start_date
    where kept.official_id = ${pair.keptId}
      and dup.official_id = ${pair.dupId}
      and kept.decree_url is not null
      and dup.decree_url is not null
      and kept.decree_url <> dup.decree_url
  `);
  return (
    result.rows as {
      kept_mandate_id: string;
      kept_url: string;
      dup_mandate_id: string;
      dup_url: string;
    }[]
  ).map((r) => ({
    keptMandateId: r.kept_mandate_id,
    keptUrl: r.kept_url,
    dupMandateId: r.dup_mandate_id,
    dupUrl: r.dup_url,
  }));
}

/**
 * Slug final de la fiche conservée : celui de la fiche AN quand le slug
 * conservé n'en est qu'une variante suffixée (`-1`, `-2`...), sinon inchangé.
 */
export function finalSlug(pair: DuplicatePair): string | null {
  if (!pair.dupSlug || !pair.keptSlug) return pair.keptSlug;
  const suffixed = new RegExp(
    `^${pair.dupSlug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-\\d+$`,
  );
  return suffixed.test(pair.keptSlug) ? pair.dupSlug : pair.keptSlug;
}

/**
 * Fusionne les paires trouvées, ou la seule qui porte `slug` d'un côté ou de
 * l'autre (`--slug`) : fusionner une paire précise sans toucher aux autres,
 * un run complet écrivant des milliers de lignes d'un coup. En dry-run,
 * affiche le plan et n'écrit rien. Retourne un bilan.
 */
export async function mergeDuplicateOfficials(
  db: NeonHttpDatabase,
  options: { dryRun: boolean; slug?: string; pairs?: DuplicatePair[] },
): Promise<MergeSummary> {
  // `pairs` : paires déjà choisies par l'appelant (réparation #617), fusionnées
  // telles quelles ; les contrôles de conflit et de propositions restent actifs.
  const allPairs = options.pairs ?? (await findDuplicateOfficialPairs(db));
  const pairs = options.slug
    ? allPairs.filter(
        (pair) =>
          pair.keptSlug === options.slug || pair.dupSlug === options.slug,
      )
    : allPairs;
  if (options.slug) {
    logger.info(
      `Filtre --slug ${options.slug} : ${pairs.length} paire(s) retenue(s) sur ${allPairs.length}`,
    );
  }
  const summary: MergeSummary = {
    pairs: 0,
    skipped: 0,
    moved: 0,
    dropped: 0,
    dryRun: options.dryRun,
    skippedPairs: [],
    decreeConflicts: 0,
  };
  logger.info(
    `${pairs.length} paire(s) de fiches en doublon ${options.dryRun ? '(dry-run, rien ne sera écrit)' : ''}`,
  );

  for (const pair of pairs) {
    // Deux identifiants différents pour la même source : ce ne sont
    // peut-être pas les deux fiches d'une seule personne (homonymes de même
    // date de naissance). On ne tranche pas à sa place.
    const conflict = (
      [
        ['an_id', pair.keptAnId, pair.dupAnId],
        ['europarl_id', pair.keptEuroparlId, pair.dupEuroparlId],
      ] as const
    ).find(([, kept, dup]) => kept && dup && kept !== dup);
    if (conflict) {
      const [column, kept, dup] = conflict;
      logger.warn(
        `  ${pair.name} (${pair.birthDate}) : deux ${column} différents (${kept} / ${dup}), paire ignorée — à vérifier à la main`,
      );
      summary.skipped++;
      summary.skippedPairs.push({
        keptId: pair.keptId,
        dupId: pair.dupId,
        reason: `deux ${column} différents`,
      });
      continue;
    }

    const blocking = await blockingProposalCount(db, pair);
    if (blocking > 0) {
      logger.warn(
        `  ${pair.name} (${pair.birthDate}) : ${blocking} proposition(s) gouvernementale(s) sur un mandat en doublon, paire ignorée — à traiter à la main (mandate_proposals)`,
      );
      summary.skipped++;
      summary.skippedPairs.push({
        keptId: pair.keptId,
        dupId: pair.dupId,
        reason: `${blocking} proposition(s) gouvernementale(s) sur un mandat en doublon`,
      });
      continue;
    }

    const plans: TablePlan[] = [];
    for (const table of Object.keys(NATURAL_KEYS)) {
      plans.push(await planTableMerge(db, pair, table));
    }
    const moved = plans.reduce((sum, plan) => sum + plan.moved, 0);
    const dropped = plans.reduce((sum, plan) => sum + plan.dropped, 0);
    const details = plans
      .filter((plan) => plan.moved + plan.dropped > 0)
      .map((plan) => `${plan.table} +${plan.moved}/-${plan.dropped}`)
      .join(', ');
    // Liens de décret différents : la fiche conservée garde le sien, le lien
    // écarté n'est écrit que dans ce journal (le mandat en double disparaît).
    const decreeConflicts = await findDecreeUrlConflicts(db, pair);
    for (const c of decreeConflicts) {
      summary.decreeConflicts++;
      logger.warn(
        `  lien de décret différent sur le mandat ${c.keptMandateId} (conservé) et ${c.dupMandateId} (en doublon, supprimé) : conservé ${c.keptUrl}, écarté ${c.dupUrl}`,
      );
    }
    const slug = finalSlug(pair);
    const slugNote = slug !== pair.keptSlug ? ` (reprend le slug ${slug})` : '';
    const ids =
      [
        pair.dupAnId ? `an_id ${pair.dupAnId}` : null,
        pair.dupEuroparlId ? `europarl_id ${pair.dupEuroparlId}` : null,
      ]
        .filter(Boolean)
        .join(', ') || 'aucun identifiant source';
    logger.info(
      `  ${pair.name} (${pair.birthDate}) : garde ${pair.keptSlug} ← supprime ${pair.dupSlug} (${ids})${slugNote} : ${moved} déplacées, ${dropped} supprimées [${details || 'rien à déplacer'}]`,
    );

    if (!options.dryRun) {
      // Avant toute suppression de ligne : les mandats en doublon ne seront
      // plus là pour livrer leur date de fin.
      await fillKeptMandateEndDates(db, pair);
      await fillKeptMandateDecreeUrls(db, pair);
      for (const table of Object.keys(NATURAL_KEYS)) {
        await applyTableMerge(db, pair, table);
      }
      await fillKeptOfficialFromDup(db, pair);
      await transferSourceIds(db, pair);
      await db.execute(sql`delete from officials where id = ${pair.dupId}`);
      if (slug !== pair.keptSlug) {
        await db.execute(sql`
          update officials set slug = ${slug}, updated_at = now()
          where id = ${pair.keptId}
        `);
      }
    }

    summary.pairs++;
    summary.moved += moved;
    summary.dropped += dropped;
  }

  logger.info(
    `Fusion ${options.dryRun ? 'simulée' : 'appliquée'} : ${summary.pairs} paire(s), ` +
      `${summary.moved} lignes déplacées, ${summary.dropped} supprimées, ${summary.skipped} ignorée(s)`,
  );
  return summary;
}
