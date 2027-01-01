/**
 * Ouverture des mandats des sénateurs élus en septembre 2026 et clôture des
 * mandats sortants, à partir des résultats publiés sur
 * senatoriales2026.senat.fr (`sources/senat-resultats-2026.ts`). Appelé par
 * `run-senat-resultats.ts` (`ingest:senat:resultats`), après
 * `upsert/senat-resultats-2026.ts`.
 *
 * Tables écrites : `officials` (création des nouveaux élus, sans date de
 * naissance ni matricule : l'open data Sénat les complétera ensuite via
 * `upsert/senators.ts`) et `mandates` (type `senateur`, plus clôture du
 * mandat `depute` actif d'un député élu sénateur : les deux mandats sont
 * incompatibles, art. LO 137 du code électoral, l'AN publiera ensuite la
 * date de fin officielle qui remplacera MANDATE_START via upsert/officials.ts).
 *
 * Clés de rapprochement :
 * - official : nom + prénom normalisés. La source ne publie ni date de
 *   naissance ni matricule : aucun appariement sur la date n'est possible à
 *   cette étape. Règle projet (#609) : une clé ambiguë n'est jamais
 *   départagée. Elle est ambiguë si elle désigne plusieurs élus dans la source,
 *   ou plusieurs fiches en base sans sortant unique (`ambiguous`, signalé au
 *   journal, ni rattaché ni créé) ;
 * - #762 : une clé unique en base sans sortant au matricule n'est pas
 *   rattachée d'office, faute de date de naissance dans la source
 *   (`unverified`, signalé au journal). Le rattachement d'un sortant réélu se
 *   fait par son matricule Sénat et son mandat actif dans le département
 *   (`resolveSenatElu`, upsert/senat-rattachement.ts), même si son nom est
 *   partagé, et seulement si la page le marque « (sortant) » : la source ne
 *   publie ni matricule ni date de naissance. Seul ce rattachement sûr ferme
 *   le mandat de député de la fiche ;
 * - sortants : un mandat sénateur actif du département n'est clos comme
 *   sortant que si son titulaire ne correspond à aucun élu non rattaché du
 *   département (`outgoingHeld`) ;
 * - mandat : le mandat sénateur actif de l'official (un seul par personne).
 *
 * Idempotent : un rejeu ne rouvre rien (mandat déjà à MANDATE_START). Un
 * sortant réélu voit son ancien mandat clos et un nouveau ouvert (historique
 * conservé) ; un sortant absent des élus de son département est clos.
 *
 * Attribution du slug à la création : `upsert/slug-pool.ts` (#608), qui tient compte de
 * `official_slug_redirects`.
 *
 * Audit de #609 (journal du ticket) : le nombre de rattachements exposés au
 * risque (clé unique sans date) se mesure avec `ingest:senat:audit-homonymes`.
 * #762 : ce risque est couvert ici par `unverified` (non rattaché d'office).
 */
import { loadTakenSlugs, uniqueSlug } from './slug-pool.js';
import { resolveSenatElu } from './senat-rattachement.js';
import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { officials, mandates, slugifyText } from '@elupedia/shared';
import { eq, and, isNull } from 'drizzle-orm';
import type { SenatorialResultDepartement } from '../sources/senat-resultats-2026.js';
import { logger } from '../logger.js';

// Date de prise de fonction des sénateurs de la série 1 renouvelée le
// 27 septembre 2026, par analogie avec le fallback '2023-10-01' utilisé
// pour la série précédente (voir sources/senat.ts::fetchSenateurs) : le
// mandat sénatorial commence le 1er octobre suivant le scrutin. Utilisée
// aussi comme date de clôture des mandats sortants (même convention que
// upsert/mayors.ts : la date de début du nouveau mandat clôt l'ancien).
const MANDATE_START = '2026-10-01';

/** Minuscules, sans accents, séparateurs uniformisés : clé de rapprochement. */
function normalize(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[-\s]+/g, ' ')
    .trim();
}

/** Clé nom + prénom normalisés (sans date de naissance : absente de la source). */
export function nameKeyOf(lastName: string, firstName: string): string {
  return `${normalize(lastName)}|${normalize(firstName)}`;
}

// Les noms de famille sont publiés en capitales par senatoriales2026.senat.fr
// (convention "Prénom NOM" des documents électoraux), contrairement au
// reste de la table officials (casse normale, ex. données AN/Sénat). Best
// effort pour éviter des fiches "VALMONT" au lieu de "Valmont" — pas
// garanti pour les particules/apostrophes complexes, à corriger
// manuellement si besoin (ou automatiquement quand data.senat.fr publiera
// ce sénateur avec sa casse officielle).
const LOWERCASE_PARTICLES = new Set([
  'de',
  'du',
  'des',
  'la',
  'le',
  'les',
  'von',
  'van',
  'der',
]);

function titleCaseLastName(raw: string): string {
  return raw
    .toLowerCase()
    .split(/(\s+|-)/)
    .map((part) => {
      if (/^\s+$/.test(part) || part === '-' || part === '') return part;
      if (LOWERCASE_PARTICLES.has(part)) return part;
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join('');
}

/** Code SQLSTATE Postgres d'une violation de contrainte d'unicité. */
const PG_UNIQUE_VIOLATION = '23505';

/**
 * Détecte une violation d'unicité Postgres, y compris quand Drizzle
 * l'enveloppe dans `error.cause`.
 */
function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  if (
    'code' in error &&
    (error as { code?: unknown }).code === PG_UNIQUE_VIOLATION
  ) {
    return true;
  }
  if ('cause' in error) {
    return isUniqueViolation((error as { cause?: unknown }).cause);
  }
  return false;
}

/**
 * Ouvre les mandats 2026 des élus et clôt ceux des sortants, département par
 * département. Écrit dans `officials` et `mandates`. Retourne des compteurs.
 */
export async function upsertSenatMandats2026(
  db: NeonHttpDatabase,
  departements: SenatorialResultDepartement[],
) {
  const summary = {
    officialsCreated: 0,
    mandatesOpened: 0,
    reelected: 0,
    mandatesClosed: 0,
    deputeMandatesClosed: 0,
    skipped: 0,
    /** Élus non rattachés et non créés : clé nom + prénom ambiguë (#609). */
    ambiguous: 0,
    /** Élus non rattachés : fiche de même clé, pas de naissance dans la source (#762). */
    unverified: 0,
    /** Mandats sortants laissés ouverts : titulaire homonyme d'un élu ambigu. */
    outgoingHeld: 0,
    ambiguousElus: [] as { nom: string; prenom: string; departement: string }[],
  };

  const allOfficials = await db
    .select({
      id: officials.id,
      firstName: officials.firstName,
      lastName: officials.lastName,
      slug: officials.slug,
      senatId: officials.senatId,
    })
    .from(officials);

  // Toutes les fiches d'une même clé, et la clé de chaque fiche. Une clé
  // portée par plusieurs fiches est ambiguë : aucune n'est choisie.
  const officialsByName = new Map<string, string[]>();
  const nameKeyById = new Map<string, string>();
  // Matricule Sénat par fiche (#762) : identifie un sortant réélu.
  const senatIdById = new Map<string, string | null>();
  for (const official of allOfficials) {
    const key = nameKeyOf(official.lastName, official.firstName);
    nameKeyById.set(official.id, key);
    senatIdById.set(official.id, official.senatId);
    officialsByName.set(key, [
      ...(officialsByName.get(key) ?? []),
      official.id,
    ]);
  }

  // Nombre d'élus par clé dans la source : deux élus homonymes (deux
  // départements) ne peuvent pas être départagés sans date de naissance.
  const electedPerKey = new Map<string, number>();
  for (const dept of departements) {
    for (const elu of dept.elus) {
      const key = nameKeyOf(elu.nom, elu.prenom);
      electedPerKey.set(key, (electedPerKey.get(key) ?? 0) + 1);
    }
  }
  // « département|clé » des élus non rattachés (ambigus ou sans naissance) :
  // leurs éventuels sortants homonymes ne sont pas clos (voir plus bas).
  const heldDeptKeys = new Set<string>();

  const takenSlugs = await loadTakenSlugs(
    db,
    allOfficials.map((o) => o.slug),
  );
  const activeSenateurMandates = await db
    .select({
      id: mandates.id,
      officialId: mandates.officialId,
      department: mandates.department,
      startDate: mandates.startDate,
    })
    .from(mandates)
    .where(and(eq(mandates.type, 'senateur'), isNull(mandates.endDate)));

  // Deux index sur les mandats actifs : par official (pour décider
  // ouverture / réélection) et par département (pour trouver les sortants).
  const activeByOfficial = new Map<
    string,
    { id: string; department: string | null; startDate: string }
  >();
  const activeByDept = new Map<string, { id: string; officialId: string }[]>();
  for (const mandate of activeSenateurMandates) {
    activeByOfficial.set(mandate.officialId, mandate);
    if (mandate.department) {
      const key = normalize(mandate.department);
      const list = activeByDept.get(key) ?? [];
      list.push({ id: mandate.id, officialId: mandate.officialId });
      activeByDept.set(key, list);
    }
  }

  for (const dept of departements) {
    const deptKey = normalize(dept.departementName);
    const reelectedOfficialIds = new Set<string>();

    for (const elu of dept.elus) {
      const nameKey = nameKeyOf(elu.nom, elu.prenom);
      const candidates = officialsByName.get(nameKey) ?? [];
      // Sortants de ce département portant cette clé : matricule Sénat et mandat
      // sénateur actif dans le département (#762).
      const sortantCandidates = (activeByDept.get(deptKey) ?? [])
        .map((mandate) => mandate.officialId)
        .filter(
          (id) =>
            nameKeyById.get(id) === nameKey && senatIdById.get(id) != null,
        );
      const resolution = resolveSenatElu({
        sourceHomonyms: electedPerKey.get(nameKey) ?? 0,
        sourceSortant: elu.sortant,
        candidates,
        sortantCandidates,
      });

      if (resolution.kind === 'ambiguous') {
        // Refus : ni rattachement, ni création (#609). Signalé au rapport.
        summary.ambiguous++;
        summary.ambiguousElus.push({
          nom: elu.nom,
          prenom: elu.prenom,
          departement: dept.departementName,
        });
        heldDeptKeys.add(`${deptKey}|${nameKey}`);
        logger.warn(
          `  Non rattaché : ${elu.prenom} ${elu.nom} (${dept.departementName}), ` +
            `clé nom + prénom partagée (fiches en base ou élus de la source) : rattachement manuel`,
        );
        continue;
      }

      if (resolution.kind === 'unverified') {
        // #762 : une fiche porte la même clé, mais la source des résultats
        // n'a pas de date de naissance : on ne rattache pas d'office.
        summary.unverified++;
        heldDeptKeys.add(`${deptKey}|${nameKey}`);
        logger.warn(
          `  Non rattaché : ${elu.prenom} ${elu.nom} (${dept.departementName}), ` +
            `fiche de même clé mais date de naissance absente de la source (résultats) : ` +
            `rattachement à faire par ingest:senat ou à la main`,
        );
        continue;
      }

      let officialId: string;
      if (resolution.kind === 'sortant') {
        officialId = resolution.officialId;
      } else {
        const slug = uniqueSlug(
          takenSlugs,
          slugifyText(`${elu.prenom} ${titleCaseLastName(elu.nom)}`),
        );
        const [inserted] = await db
          .insert(officials)
          .values({
            firstName: elu.prenom,
            lastName: titleCaseLastName(elu.nom),
            slug,
          })
          .returning({ id: officials.id });
        officialId = inserted!.id;
        officialsByName.set(nameKey, [officialId]);
        nameKeyById.set(officialId, nameKey);
        summary.officialsCreated++;
      }

      reelectedOfficialIds.add(officialId);
      const current = activeByOfficial.get(officialId);

      const mandateValues = {
        officialId,
        type: 'senateur' as const,
        department: dept.departementName,
        startDate: MANDATE_START,
      };

      try {
        if (!current) {
          const [inserted] = await db
            .insert(mandates)
            .values(mandateValues)
            .returning({ id: mandates.id });
          activeByOfficial.set(officialId, {
            id: inserted!.id,
            department: dept.departementName,
            startDate: MANDATE_START,
          });
          summary.mandatesOpened++;
        } else if (current.startDate < MANDATE_START) {
          // Sénateur sortant réélu : clôture de l'ancien mandat (série
          // précédente) et ouverture du nouveau, dans le même batch pour
          // éviter un mandat clos sans remplaçant si l'insertion échoue.
          const [, [inserted]] = await db.batch([
            db
              .update(mandates)
              .set({ endDate: MANDATE_START, updatedAt: new Date() })
              .where(eq(mandates.id, current.id)),
            db.insert(mandates).values(mandateValues).returning({
              id: mandates.id,
            }),
          ]);
          activeByOfficial.set(officialId, {
            id: inserted!.id,
            department: dept.departementName,
            startDate: MANDATE_START,
          });
          summary.reelected++;
          summary.mandatesOpened++;
        } else {
          // Déjà à jour (rejeu du script) : rien à faire.
        }
      } catch (error) {
        if (isUniqueViolation(error)) {
          logger.warn(
            `  Skipping mandate for ${elu.prenom} ${elu.nom} (${dept.departementName}): ` +
              `official already has a "senateur" mandate starting on the same date — likely a homonym or bad matching`,
          );
          summary.skipped++;
        } else {
          throw error;
        }
      }

      // Député élu sénateur : son mandat de député cesse (incompatibilité).
      // Clos à MANDATE_START faute de date officielle ; idempotent (plus de
      // mandat député actif au rejeu). Réservé au rattachement sûr (#762) :
      // un sortant rattaché par son matricule, jamais une fiche sans naissance.
      if (resolution.kind === 'sortant') {
        const closedDeputeMandates = await db
          .update(mandates)
          .set({ endDate: MANDATE_START, updatedAt: new Date() })
          .where(
            and(
              eq(mandates.officialId, officialId),
              eq(mandates.type, 'depute'),
              isNull(mandates.endDate),
            ),
          )
          .returning({ id: mandates.id });
        summary.deputeMandatesClosed += closedDeputeMandates.length;
      }
    }

    // Sortants non réélus : tout mandat actif du département dont le
    // titulaire ne figure pas parmi les élus (de ce département : un sénateur
    // réélu ailleurs serait clos ici et rouvert dans son nouveau département).
    const outgoing = (activeByDept.get(deptKey) ?? []).filter(
      (mandate) => !reelectedOfficialIds.has(mandate.officialId),
    );
    for (const mandate of outgoing) {
      // Titulaire possiblement réélu sous un nom ambigu : on ne le clôt pas.
      const key = nameKeyById.get(mandate.officialId);
      if (key && heldDeptKeys.has(`${deptKey}|${key}`)) {
        summary.outgoingHeld++;
        continue;
      }
      await db
        .update(mandates)
        .set({ endDate: MANDATE_START, updatedAt: new Date() })
        .where(eq(mandates.id, mandate.id));
      summary.mandatesClosed++;
    }
  }

  logger.info(
    `Senat mandats 2026: ${summary.officialsCreated} nouvelles fiches, ` +
      `${summary.mandatesOpened} mandats ouverts (dont ${summary.reelected} réélections), ` +
      `${summary.mandatesClosed} mandats sortants clôturés, ` +
      `${summary.deputeMandatesClosed} mandats de député clos (élus sénateurs), ${summary.skipped} ignorés, ` +
      `${summary.ambiguous} élus non rattachés (clé ambiguë, à vérifier), ${summary.unverified} non rattachés faute de date de naissance (#762), ${summary.outgoingHeld} sortants laissés ouverts (homonyme non rattaché)`,
  );
  return summary;
}
