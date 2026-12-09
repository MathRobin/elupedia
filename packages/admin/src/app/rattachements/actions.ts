'use server';

/**
 * Rattachement manuel des enregistrements que l'ingestion n'a pas su relier
 * à une fiche élu : parrainages présidentiels et signatures RIP
 * (`sponsorships.official_id` nul), candidats aux sénatoriales
 * (`senatorial_candidates.official_id` nul). On cherche une fiche par nom,
 * on confirme, et `official_id` est renseigné (avec `matched = true` pour les
 * parrainages). Ouvert aux modérateurs.
 *
 * La file ne montre que ce qu'un humain peut trancher : les lignes que
 * `reconcile` (packages/ingest) a marquées `resolution = 'ambiguous'`, ou
 * jamais examinées (`null`). Les `no_match` (aucune fiche de ce nom, ex.
 * maires de 2017 absents du RNE) en sont exclues, et seuls les candidats
 * sénatoriaux élus y figurent : un candidat battu n'a pas vocation à avoir
 * une fiche.
 *
 * Deux sorties, donc, pour une ligne de la file : la rattacher
 * (`attachToOfficial`), ou constater qu'aucune fiche n'existe
 * (`markNoOfficial`, annulable par `restoreToQueue`). Sans la seconde, une
 * ligne qu'aucune fiche ne peut recevoir restait dans la file à chaque
 * passage — c'est ce qui la rendait interminable : au 09/12/2026, 57 des 73
 * lignes restantes n'avaient personne à qui être rattachées.
 */
import { and, asc, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import {
  createDb,
  officials,
  mandates,
  sponsorships,
  senatorialCandidates,
  senatorialElections,
  MANUAL_NO_OFFICIAL,
} from '@elupedia/shared';
import { auth } from '@/lib/auth';

const db = createDb();

/** Lignes qu'un humain peut encore trancher (voir en-tête). */
const sponsorshipPending = and(
  isNull(sponsorships.officialId),
  or(isNull(sponsorships.resolution), eq(sponsorships.resolution, 'ambiguous')),
);
const senatorialPending = and(
  isNull(senatorialCandidates.officialId),
  eq(senatorialCandidates.elected, true),
  or(
    isNull(senatorialCandidates.resolution),
    eq(senatorialCandidates.resolution, 'ambiguous'),
  ),
);

async function requireAuthenticatedUser() {
  const session = await auth();
  const role = (session?.user as { role?: string } | undefined)?.role;
  if (!role || (role !== 'admin' && role !== 'moderator'))
    throw new Error('Forbidden');
}

/** Écrire un `official_id` engage la fiche publique : rôle admin seul. */
async function requireAdmin() {
  const session = await auth();
  const role = (session?.user as { role?: string } | undefined)?.role;
  if (role !== 'admin') throw new Error('Forbidden');
}

export interface UnresolvedSummary {
  sponsorships: { type: string; electionYear: number; count: number }[];
  senatorialCandidates: { electionYear: string; count: number }[];
}

export async function unresolvedSummary(): Promise<UnresolvedSummary> {
  await requireAuthenticatedUser();
  const sp = await db
    .select({
      type: sponsorships.type,
      electionYear: sponsorships.electionYear,
      count: sql<number>`count(*)::int`,
    })
    .from(sponsorships)
    .where(sponsorshipPending)
    .groupBy(sponsorships.type, sponsorships.electionYear)
    .orderBy(desc(sponsorships.electionYear));
  const sc = await db
    .select({
      electionYear: senatorialElections.electionYear,
      count: sql<number>`count(*)::int`,
    })
    .from(senatorialCandidates)
    .innerJoin(
      senatorialElections,
      eq(senatorialElections.id, senatorialCandidates.electionId),
    )
    .where(senatorialPending)
    .groupBy(senatorialElections.electionYear)
    .orderBy(desc(senatorialElections.electionYear));
  return { sponsorships: sp, senatorialCandidates: sc };
}

export interface UnresolvedRow {
  kind: 'sponsorship' | 'senatorial_candidate';
  id: string;
  name: string;
  detail: string;
  context: string;
}

export interface UnresolvedPage {
  rows: UnresolvedRow[];
  /** Total de la sélection courante (type, année, filtre), pas de la table. */
  total: number;
}

/**
 * Une page de la file, et le total de la sélection pour que l'appelant sache
 * combien de pages existent. Les deux requêtes partagent le même `where`.
 *
 * Le tri se termine toujours par l'identifiant : un `OFFSET` posé sur un tri
 * qui laisse des ex æquo (deux sources écrivant le même nom, homonymes) rend
 * un ordre instable d'une page à l'autre, qui ferait sauter des lignes.
 */
export async function listUnresolved(
  kind: UnresolvedRow['kind'],
  year: string,
  query: string,
  page = 1,
  pageSize = 50,
): Promise<UnresolvedPage> {
  await requireAuthenticatedUser();
  const q = query.trim();
  const offset = (Math.max(1, page) - 1) * pageSize;
  if (kind === 'sponsorship') {
    const where = and(
      sponsorshipPending,
      eq(sponsorships.electionYear, Number(year)),
      q ? ilike(sponsorships.rawElectedName, `%${q}%`) : undefined,
    );
    const [count] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(sponsorships)
      .where(where);
    const rows = await db
      .select({
        id: sponsorships.id,
        name: sponsorships.rawElectedName,
        fn: sponsorships.rawFunction,
        circ: sponsorships.rawCircumscription,
        dep: sponsorships.rawDepartment,
        candidate: sponsorships.candidateName,
        type: sponsorships.type,
      })
      .from(sponsorships)
      .where(where)
      .orderBy(asc(sponsorships.rawElectedName), asc(sponsorships.id))
      .limit(pageSize)
      .offset(offset);
    return {
      total: count?.total ?? 0,
      rows: rows.map((r) => ({
        kind: 'sponsorship' as const,
        id: r.id,
        name: r.name,
        detail: [r.fn, r.circ, r.dep].filter(Boolean).join(' · '),
        context:
          r.type === 'rip_signature'
            ? `Signature RIP ${year}`
            : `Parrainage ${year} → ${r.candidate ?? '?'}`,
      })),
    };
  }
  const where = and(
    senatorialPending,
    eq(senatorialElections.electionYear, year),
    q
      ? or(
          ilike(senatorialCandidates.nom, `%${q}%`),
          ilike(senatorialCandidates.prenom, `%${q}%`),
        )
      : undefined,
  );
  const [count] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(senatorialCandidates)
    .innerJoin(
      senatorialElections,
      eq(senatorialElections.id, senatorialCandidates.electionId),
    )
    .where(where);
  const rows = await db
    .select({
      id: senatorialCandidates.id,
      nom: senatorialCandidates.nom,
      prenom: senatorialCandidates.prenom,
      nuance: senatorialCandidates.nuance,
      dep: senatorialElections.departementCode,
    })
    .from(senatorialCandidates)
    .innerJoin(
      senatorialElections,
      eq(senatorialElections.id, senatorialCandidates.electionId),
    )
    .where(where)
    .orderBy(
      asc(senatorialCandidates.nom),
      asc(senatorialCandidates.prenom),
      asc(senatorialCandidates.id),
    )
    .limit(pageSize)
    .offset(offset);
  return {
    total: count?.total ?? 0,
    rows: rows.map((r) => ({
      kind: 'senatorial_candidate' as const,
      id: r.id,
      name: `${r.prenom} ${r.nom}`,
      detail: [r.nuance, r.dep ? `dép. ${r.dep}` : null]
        .filter(Boolean)
        .join(' · '),
      context: `Sénatoriales ${year}`,
    })),
  };
}

export interface OfficialHit {
  id: string;
  firstName: string;
  lastName: string;
  birthDate: string | null;
  slug: string | null;
  mandates: string[];
}

/** Recherche d'une fiche par nom (et prénom), avec ses mandats pour lever les homonymies. */
export async function searchOfficials(
  query: string,
  limit = 15,
): Promise<OfficialHit[]> {
  await requireAuthenticatedUser();
  const words = query.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const conds = words.map((w) =>
    or(
      ilike(officials.lastName, `%${w}%`),
      ilike(officials.firstName, `%${w}%`),
    ),
  );
  const rows = await db
    .select({
      id: officials.id,
      firstName: officials.firstName,
      lastName: officials.lastName,
      birthDate: officials.birthDate,
      slug: officials.slug,
    })
    .from(officials)
    .where(and(...conds))
    .orderBy(asc(officials.lastName), asc(officials.firstName))
    .limit(limit);
  if (rows.length === 0) return [];
  const ms = await db
    .select({
      officialId: mandates.officialId,
      type: mandates.type,
      department: mandates.department,
      district: mandates.district,
      endDate: mandates.endDate,
    })
    .from(mandates)
    .where(sql`${mandates.officialId} in ${rows.map((r) => r.id)}`);
  return rows.map((r) => ({
    ...r,
    mandates: ms
      .filter((m) => m.officialId === r.id)
      .map(
        (m) =>
          `${m.type}${m.district ? ` ${m.district}` : ''}${m.department ? ` (${m.department})` : ''}${m.endDate ? ` jusqu'au ${m.endDate}` : ''}`,
      ),
  }));
}

export async function attachToOfficial(
  kind: UnresolvedRow['kind'],
  id: string,
  officialId: string,
): Promise<void> {
  await requireAdmin();
  if (kind === 'sponsorship') {
    await db
      .update(sponsorships)
      .set({ officialId, matched: true, resolution: null })
      .where(and(eq(sponsorships.id, id), isNull(sponsorships.officialId)));
  } else {
    await db
      .update(senatorialCandidates)
      .set({ officialId, resolution: null })
      .where(
        and(
          eq(senatorialCandidates.id, id),
          isNull(senatorialCandidates.officialId),
        ),
      );
  }
}

/**
 * Constat qu'aucune fiche ne correspond : la ligne sort de la file sans être
 * rattachée. N'écrit pas `official_id`, donc ne touche à aucune fiche
 * publique ; `reconcile` ne recalculera pas ce verdict (voir
 * MANUAL_NO_OFFICIAL dans @elupedia/shared), sinon la ligne reviendrait.
 *
 * Rôle admin comme le rattachement : la ligne disparaît de la file des
 * autres modérateurs, et seul `restoreToQueue` la ramène.
 */
export async function markNoOfficial(
  kind: UnresolvedRow['kind'],
  id: string,
): Promise<void> {
  await requireAdmin();
  if (kind === 'sponsorship') {
    await db
      .update(sponsorships)
      .set({ resolution: MANUAL_NO_OFFICIAL })
      .where(and(eq(sponsorships.id, id), isNull(sponsorships.officialId)));
  } else {
    await db
      .update(senatorialCandidates)
      .set({ resolution: MANUAL_NO_OFFICIAL })
      .where(
        and(
          eq(senatorialCandidates.id, id),
          isNull(senatorialCandidates.officialId),
        ),
      );
  }
}

/**
 * Annule un `markNoOfficial` : `resolution` repasse à `null`, donc la ligne
 * revient dans la file et le prochain `reconcile` la réexamine. Ne remet en
 * file que des lignes écartées à la main, pour qu'un clic de trop se répare
 * sans ramener les `no_match` du résolveur.
 */
export async function restoreToQueue(
  kind: UnresolvedRow['kind'],
  id: string,
): Promise<void> {
  await requireAdmin();
  if (kind === 'sponsorship') {
    await db
      .update(sponsorships)
      .set({ resolution: null })
      .where(
        and(
          eq(sponsorships.id, id),
          eq(sponsorships.resolution, MANUAL_NO_OFFICIAL),
        ),
      );
  } else {
    await db
      .update(senatorialCandidates)
      .set({ resolution: null })
      .where(
        and(
          eq(senatorialCandidates.id, id),
          eq(senatorialCandidates.resolution, MANUAL_NO_OFFICIAL),
        ),
      );
  }
}
