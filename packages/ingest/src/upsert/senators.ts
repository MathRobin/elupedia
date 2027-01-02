/**
 * Upsert des sénateurs et de leurs mandats sénatoriaux à partir de l'open
 * data du Sénat (`sources/senat.ts`), appelé par `run-senat.ts`
 * (`ingest:senat`). Pendant Sénat de `upsert/officials.ts`.
 *
 * Tables écrites : `officials` et `mandates` (type `senateur`), et
 * `data_provenance` (JSON brut du Sénat, `source_table` = `senateurs`, clé =
 * matricule).
 *
 * Clés de rapprochement :
 * - official : `senat_id` (matricule) ; sinon nom + prénom + date de naissance
 *   parmi les officials sans `senat_id` (fiche AN d'un ex-député) ; en dernier
 *   recours l'official portant exactement le slug calculé (voir
 *   `isSlugUniqueViolation`), seulement si son matricule est absent ou identique
 *   et si sa naissance concorde avec la source (#762, règles de
 *   `upsert/senat-rattachement.ts`). Sinon le sénateur n'est ni rattaché ni
 *   créé : compté dans `refused` et signalé au journal. Dans les autres cas la
 *   fiche est rattachée (`merged`), pas dupliquée ;
 * - mandat : mandat actif du même type si la source ne donne pas de fin,
 *   sinon official + type + date de début.
 *
 * Garde-fous (#759) : intervalle vide ignoré ; un mandat clos déjà publié par
 * l'AN (même fin, début à quelques jours près) est réutilisé, et sa date de
 * début prend celle du Sénat (plus précise). Voir mandate-match.ts.
 *
 * Idempotent. Jamais écrasés : le `slug` existant et la `photo_url` AN quand
 * le Sénat n'en a pas. Attention : nom, prénom et date de naissance d'une
 * fiche déjà rattachée par matricule SONT réécrits par le Sénat.
 *
 * `officials.full` n'est écrit par le Sénat QUE pour une fiche sans `an_id`.
 * Une fiche AN+Sénat garde le JSON AN dans `full` (lu par la fiche élu et
 * /gouvernement) : le JSON Sénat ne sert qu'à `data_provenance`. Avant #486,
 * `full` était remplacé à chaque run. Les fiches déjà écrasées se réparent
 * avec `ingest:senat:restore-an-full` (`upsert/an-full-restore.ts`).
 * Résilience : retry court par sénateur, puis arrêt propre (sans throw)
 * après MAX_CONSECUTIVE_FAILURES échecs.
 *
 * Attribution du slug à la création : `upsert/slug-pool.ts` (#608), qui tient compte de
 * `official_slug_redirects`.
 *
 * Risques connus (choix retenu : nouvelle fiche avec suffixe libre pour un
 * ancien slug redirigé ; pas de rattachement via la fiche cible) :
 * - (a) Si la personne est déjà une fiche AN sans `senat_id` et que
 *   l'appariement échoue (date de naissance absente ou différente dans la
 *   source), la fiche suffixée créée est un doublon de cette fiche AN.
 * - (b) Levé par #762 : le repli `bySlug` (violation de la contrainte unique
 *   sur `slug`) ne rattache qu'une fiche de même naissance, sans autre
 *   matricule. Une fiche sans naissance, ou de naissance différente, n'est pas
 *   rattachée (`refused`).
 * Détail et suivi : docs/KNOWN-ISSUES.md, « Slugs élus mal translittérés (#504) ».
 */
import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { officials, mandates, photoCreditResetFor } from '@elupedia/shared';
import { eq, and, isNull } from 'drizzle-orm';
import type { Senateur } from '../sources/senat.js';
import { logger } from '../logger.js';
import { withRetry, describeError } from '../utils/retry.js';
import { writeProvenance } from './provenance.js';
import { slugFallbackRefusal } from './senat-rattachement.js';
import { loadRedirectSlugs, uniqueSlugInDb } from './slug-pool.js';
import { isEmptyRange, isSenateTermTwin } from './mandate-match.js';

/** Table logique de provenance du JSON Sénat (clé : matricule). */
const PROVENANCE_TABLE = 'senateurs';
const SOURCE_NAME = 'Sénat - Open Data';
const LEGAL_BASIS =
  'Données publiques de mandat parlementaire (art. L311-1 CRPA)';
const SOURCE_URL = 'https://data.senat.fr/data/senateurs/ODSEN_GENERAL.json';

// Même famille d'incident que upsert/senat-parliamentary-activity.ts
// (driver Neon HTTP sans connexion persistante, un blip réseau isolé sur un
// sénateur faisait auparavant échouer tout le run et le rejouer depuis le
// début via runStep — constaté en conditions réelles le 01/10/2026).
const MAX_CONSECUTIVE_FAILURES = 5;

function slugify(firstName: string, lastName: string): string {
  return `${firstName}-${lastName}`
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Code SQLSTATE Postgres d'une violation de contrainte d'unicité. */
const PG_UNIQUE_VIOLATION = '23505';
/** Nom de la contrainte unique sur `officials.slug` (cf. migrations). */
const SLUG_UNIQUE_CONSTRAINT = 'officials_slug_unique';

// Constaté en conditions réelles le 04/10/2026 : l'insertion d'un nouveau
// sénateur peut heurter la contrainte unique sur `officials.slug` quand le
// rapprochement AN ci-dessus (nom + prénom + date de naissance exacts) ne
// trouve pas la personne alors qu'un official du même nom existe déjà (ex.
// ancien·ne député·e devenu·e sénateur·rice, avec une date de naissance
// enregistrée différemment selon la source). Plutôt que d'abandonner ce
// sénateur à chaque run (le conflit est déterministe, pas un blip réseau :
// le retry ci-dessous ne le résorbe jamais), on se rabat sur l'official
// existant portant exactement ce slug et on le rattache comme pour un
// rapprochement AN classique.
function isSlugUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const err = error as {
    code?: unknown;
    constraint?: unknown;
    message?: unknown;
    cause?: unknown;
  };
  if (err.code === PG_UNIQUE_VIOLATION) {
    if (err.constraint === SLUG_UNIQUE_CONSTRAINT) return true;
    // Selon la couche qui enveloppe l'erreur, le nom de la contrainte n'est
    // parfois présent que dans le message.
    if (
      typeof err.message === 'string' &&
      err.message.includes(SLUG_UNIQUE_CONSTRAINT)
    )
      return true;
  }
  if ('cause' in err) return isSlugUniqueViolation(err.cause);
  return false;
}

/**
 * Upsert d'un sénateur : fiche `officials` (par matricule, rapprochement AN,
 * repli sur slug, sinon création) puis chacun de ses mandats.
 */
async function processSenateurRecord(
  db: NeonHttpDatabase,
  senateur: Senateur,
  summary: {
    officials: number;
    mandates: number;
    merged: number;
    refused: number;
  },
  redirectSlugs: ReadonlySet<string>,
): Promise<'ok' | 'refused'> {
  const existing = await db
    .select({
      id: officials.id,
      slug: officials.slug,
      anId: officials.anId,
    })
    .from(officials)
    .where(eq(officials.senatId, senateur.matricule))
    .limit(1);

  let officialId: string;

  const slug = slugify(senateur.prenom, senateur.nom);
  // #608 : un ancien slug redirigé n'est jamais attribué à une nouvelle fiche.
  // Sans fiche qui le porte, le repli sur slug ci-dessous ne le rattraperait pas.
  const newSlug = async () =>
    redirectSlugs.has(slug) ? uniqueSlugInDb(db, slug) : slug;

  if (existing.length > 0) {
    officialId = existing[0].id;
    await db
      .update(officials)
      .set({
        firstName: senateur.prenom,
        lastName: senateur.nom,
        birthDate: senateur.date_naissance,
        photoUrl: senateur.photo_url,
        ...photoCreditResetFor(senateur.photo_url),
        slug: existing[0].slug ?? (await newSlug()),
        // Fiche AN+Sénat : `full` reste le JSON AN (#486).
        ...(existing[0].anId ? {} : { full: senateur.full }),
        updatedAt: new Date(),
      })
      .where(eq(officials.id, officialId));
  } else {
    // Fiche déjà créée par l'ingestion AN (sans senat_id) pour la même
    // personne : on la rattache au lieu d'en créer une deuxième.
    const anMatch = senateur.date_naissance
      ? await db
          .select({
            id: officials.id,
            photoUrl: officials.photoUrl,
            anId: officials.anId,
          })
          .from(officials)
          .where(
            and(
              eq(officials.lastName, senateur.nom),
              eq(officials.firstName, senateur.prenom),
              eq(officials.birthDate, senateur.date_naissance),
              isNull(officials.senatId),
            ),
          )
          .limit(1)
      : [];

    if (anMatch.length > 0) {
      officialId = anMatch[0].id;
      await db
        .update(officials)
        .set({
          senatId: senateur.matricule,
          photoUrl: senateur.photo_url ?? anMatch[0].photoUrl,
          ...photoCreditResetFor(senateur.photo_url ?? anMatch[0].photoUrl),
          ...(anMatch[0].anId ? {} : { full: senateur.full }),
          updatedAt: new Date(),
        })
        .where(eq(officials.id, officialId));
      summary.merged++;
    } else {
      try {
        const [inserted] = await db
          .insert(officials)
          .values({
            firstName: senateur.prenom,
            lastName: senateur.nom,
            senatId: senateur.matricule,
            birthDate: senateur.date_naissance,
            photoUrl: senateur.photo_url,
            slug: await newSlug(),
            full: senateur.full,
          })
          .returning();
        officialId = inserted!.id;
        summary.officials++;
      } catch (error) {
        if (!isSlugUniqueViolation(error)) throw error;

        // Repli décrit au-dessus de isSlugUniqueViolation : l'official qui
        // porte déjà ce slug est très probablement la même personne.
        const bySlug = await db
          .select({
            id: officials.id,
            photoUrl: officials.photoUrl,
            anId: officials.anId,
            senatId: officials.senatId,
            birthDate: officials.birthDate,
          })
          .from(officials)
          .where(eq(officials.slug, slug))
          .limit(1);
        if (bySlug.length === 0) throw error;

        // #762 : le repli ne rattache que si le matricule et la naissance le
        // permettent. Sinon le sénateur n'est ni rattaché ni créé : signalé.
        const refusal = slugFallbackRefusal(
          bySlug[0],
          senateur.matricule,
          senateur.date_naissance,
        );
        if (refusal) {
          logger.warn(
            `  Sénateur ${senateur.matricule} non rattaché (${refusal}) : rattachement manuel`,
          );
          summary.refused++;
          return 'refused';
        }

        officialId = bySlug[0].id;
        await db
          .update(officials)
          .set({
            senatId: senateur.matricule,
            photoUrl: senateur.photo_url ?? bySlug[0].photoUrl,
            ...photoCreditResetFor(senateur.photo_url ?? bySlug[0].photoUrl),
            ...(bySlug[0].anId ? {} : { full: senateur.full }),
            updatedAt: new Date(),
          })
          .where(eq(officials.id, officialId));
        summary.merged++;
      }
    }
  }

  for (const mandat of senateur.mandats) {
    // Intervalle vide dans la source (fin ≤ début) : jamais écrit (#759).
    if (isEmptyRange(mandat.start_date, mandat.end_date)) {
      logger.warn(
        `  Mandat sénateur ignoré (fin ${mandat.end_date} ≤ début ${mandat.start_date}), matricule ${senateur.matricule}`,
      );
      continue;
    }
    const mandateColumns = { id: mandates.id, endDate: mandates.endDate };

    // 1) Même mandat identifié par sa date de début exacte. Toujours tenté
    // en premier : l'index unique (official_id, type, start_date) interdit de
    // déplacer la date de début du mandat actif sur une date déjà occupée.
    // Cas réel après les sénatoriales 2026 : senat-mandats-2026 a clos le
    // mandat 2020 → 2026 et ouvert le nouveau, alors qu'ODSEN_ELUSEN publie
    // encore le mandat 2020 sans date de fin.
    let existingMandat = await db
      .select(mandateColumns)
      .from(mandates)
      .where(
        and(
          eq(mandates.officialId, officialId),
          eq(mandates.type, 'senateur'),
          eq(mandates.startDate, mandat.start_date),
        ),
      )
      .limit(1);

    // 2) Sinon, un mandat en cours (end_date absente) est identifié par son
    // statut actif : la date de début de la source peut n'être que
    // provisoire (mandat synthétique de fetchSenateurs) ou différer de celle
    // posée par une autre source (AN, senat-mandats-2026), et on ne veut pas
    // dupliquer le mandat quand la vraie date arrive ensuite.
    // 1 bis (#759) : mandat clos déjà publié par l'AN, même fin, début à
    // quelques jours près : c'est le même mandat. Le Sénat, plus précis,
    // réécrit la date de début (pas de seconde ligne qui chevauche).
    if (existingMandat.length === 0 && mandat.end_date !== null) {
      const closed = await db
        .select({
          id: mandates.id,
          startDate: mandates.startDate,
          endDate: mandates.endDate,
        })
        .from(mandates)
        .where(
          and(
            eq(mandates.officialId, officialId),
            eq(mandates.type, 'senateur'),
            eq(mandates.endDate, mandat.end_date),
          ),
        );
      const twin = closed.find((row) =>
        isSenateTermTwin(row, mandat.start_date, mandat.end_date),
      );
      if (twin) existingMandat = [{ id: twin.id, endDate: twin.endDate }];
    }

    if (existingMandat.length === 0 && mandat.end_date === null) {
      existingMandat = await db
        .select(mandateColumns)
        .from(mandates)
        .where(
          and(
            eq(mandates.officialId, officialId),
            eq(mandates.type, 'senateur'),
            isNull(mandates.endDate),
          ),
        )
        .limit(1);
    }

    if (existingMandat.length === 0) {
      await db.insert(mandates).values({
        officialId,
        type: 'senateur',
        department: mandat.department,
        startDate: mandat.start_date,
        endDate: mandat.end_date,
      });
      summary.mandates++;
    } else {
      await db
        .update(mandates)
        .set({
          department: mandat.department,
          // Une date provisoire (mandat synthétique) n'écrase jamais une date
          // de début déjà en base, qui vient d'une source plus précise
          // (senat-mandats-2026 : 1er octobre suivant le scrutin). Cas réel :
          // les élus de 2026 se retrouvaient datés du renouvellement de 2023.
          ...(mandat.synthetic ? {} : { startDate: mandat.start_date }),
          // Une date de fin déjà connue (posée par une source plus à jour,
          // ex. résultats des sénatoriales) n'est pas effacée par une absence
          // d'info côté ELUSEN : sinon on rouvrirait un mandat clos et la
          // personne aurait deux mandats sénateur actifs.
          endDate: mandat.end_date ?? existingMandat[0].endDate ?? null,
          updatedAt: new Date(),
        })
        .where(eq(mandates.id, existingMandat[0].id));
    }
  }

  // JSON Sénat archivé à part (#486) : c'est la trace de la source Sénat
  // quand `officials.full` garde le JSON AN.
  await writeProvenance(db, {
    sourceTable: PROVENANCE_TABLE,
    sourceRecordId: senateur.matricule,
    sourceName: SOURCE_NAME,
    sourceUrl: SOURCE_URL,
    legalBasis: LEGAL_BASIS,
    rawData: senateur.full,
  });
  return 'ok';
}

/**
 * Upsert de chaque sénateur. Écrit dans `officials` et `mandates`. Retourne
 * le nombre d'officials créés, de mandats créés et de fiches rattachées à
 * une fiche AN. Ne lève jamais pour un échec DB : s'arrête proprement après
 * trop d'échecs consécutifs.
 */
export async function upsertSenators(
  db: NeonHttpDatabase,
  senateurs: Senateur[],
) {
  const summary = { officials: 0, mandates: 0, merged: 0, refused: 0 };
  const redirectSlugs = new Set(await loadRedirectSlugs(db));

  let consecutiveFailures = 0;
  let stoppedEarly = false;

  for (const senateur of senateurs) {
    try {
      // 2 essais absorbent un blip réseau isolé (driver Neon HTTP, pas de
      // connexion persistante) sans attendre le withRetry de runStep, qui
      // rejouerait sinon tout le run depuis le premier sénateur.
      await withRetry(
        () => processSenateurRecord(db, senateur, summary, redirectSlugs),
        {
          source: `senateurs ${senateur.matricule}`,
          maxAttempts: 2,
          baseDelayMs: 500,
        },
      );
      consecutiveFailures = 0;
    } catch (error) {
      consecutiveFailures++;
      logger.warn(
        `  Failed processing sénateur ${senateur.matricule} (${consecutiveFailures}/${MAX_CONSECUTIVE_FAILURES}) : ${describeError(error)}`,
      );
      if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
        logger.warn(
          `  ${MAX_CONSECUTIVE_FAILURES} échecs consécutifs, arrêt du run — probable panne côté base de données`,
        );
        stoppedEarly = true;
        break;
      }
    }
  }

  logger.info(
    `Senators: ${summary.officials} new officials, ${summary.mandates} new mandates, ${summary.merged} merged with AN, ${summary.refused} non rattachés (#762)` +
      (stoppedEarly ? ' — arrêt anticipé (voir logs ci-dessus)' : ''),
  );
  return summary;
}
