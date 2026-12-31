'use server';

/**
 * Actions serveur de /elus/doublons : détection et fusion des fiches élus en
 * double (même prénom, nom et département sur au moins un mandat). Réservé
 * au rôle admin (`requireAdmin`, vérifié à chaque appel).
 * `mergeOfficials(keepId, removeId)` écrit en base : réaffecte `official_id`
 * de toutes les tables filles (CHILD_TABLES) vers la fiche conservée, lui
 * copie les champs manquants (an_id, senat_id, dates, photo, slug ; le crédit
 * photo suit la photo gardée, #727), supprime
 * la fiche doublon, puis enregistre son identité dans `official_aliases`
 * (source `admin_merge`) pour que l'ingestion ne la recrée pas. Le SQL est
 * assemblé à la main (sql.raw) : les deux ids sont validés comme UUID avant.
 */
import { eq, sql, getTableName } from 'drizzle-orm';
import {
  createDb,
  officials,
  mandates,
  votes,
  staffers,
  affiliations,
  interests,
  addresses,
  externalLinks,
  pressMentions,
  parliamentaryActivity,
  committees,
  electoralResults,
  campaignAccounts,
  declarationSnapshots,
  sponsorships,
  officialAliases,
  officialAliasKey,
  mergedPhotoCredit,
} from '@elupedia/shared';
import { auth } from '@/lib/auth';

const db = createDb();

async function requireAdmin() {
  const session = await auth();
  const role = (session?.user as { role?: string } | undefined)?.role;
  if (role !== 'admin') {
    throw new Error('Forbidden');
  }
}

export interface DuplicateGroup {
  firstName: string;
  lastName: string;
  department: string;
  ids: string[];
}

export async function countDuplicates(): Promise<number> {
  await requireAdmin();

  const rows = await db.execute<{ count: number }>(sql`
    SELECT COUNT(*)::int AS count FROM (
      SELECT 1
      FROM (
        SELECT DISTINCT o.id, o.first_name, o.last_name, m.department
        FROM officials o
        INNER JOIN mandates m ON m.official_id = o.id
        WHERE m.department IS NOT NULL
      ) sub
      GROUP BY first_name, last_name, department
      HAVING COUNT(*) > 1
    ) groups
  `);

  return rows.rows[0]?.count ?? 0;
}

export async function listDuplicates(): Promise<DuplicateGroup[]> {
  await requireAdmin();

  const rows = await db.execute<{
    first_name: string;
    last_name: string;
    department: string;
    ids: string[];
  }>(sql`
    SELECT first_name, last_name, department, array_agg(id ORDER BY updated_at ASC) AS ids
    FROM (
      SELECT DISTINCT o.id, o.first_name, o.last_name, m.department, o.updated_at
      FROM officials o
      INNER JOIN mandates m ON m.official_id = o.id
      WHERE m.department IS NOT NULL
    ) sub
    GROUP BY first_name, last_name, department
    HAVING COUNT(*) > 1
    ORDER BY last_name, first_name
  `);

  return rows.rows.map((r) => ({
    firstName: r.first_name,
    lastName: r.last_name,
    department: r.department,
    ids: r.ids,
  }));
}

const CHILD_TABLES = [
  officialAliases,
  mandates,
  votes,
  staffers,
  affiliations,
  interests,
  addresses,
  externalLinks,
  pressMentions,
  parliamentaryActivity,
  committees,
  electoralResults,
  campaignAccounts,
  declarationSnapshots,
  sponsorships,
] as const;

interface OfficialDetail {
  id: string;
  firstName: string;
  lastName: string;
  anId: string | null;
  senatId: string | null;
  birthDate: string | null;
  photoUrl: string | null;
  deathDate: string | null;
  slug: string | null;
  updatedAt: Date;
  counts: Record<string, number>;
}

export async function getDuplicateDetails(
  ids: string[],
): Promise<OfficialDetail[]> {
  await requireAdmin();

  const details: OfficialDetail[] = [];

  for (const id of ids) {
    const [row] = await db
      .select()
      .from(officials)
      .where(eq(officials.id, id))
      .limit(1);

    if (!row) continue;

    const counts: Record<string, number> = {};
    for (const table of CHILD_TABLES) {
      const [result] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(table)
        .where(eq(table.officialId, id));
      counts[getTableName(table)] = result?.count ?? 0;
    }

    details.push({
      id: row.id,
      firstName: row.firstName,
      lastName: row.lastName,
      anId: row.anId,
      senatId: row.senatId,
      birthDate: row.birthDate,
      photoUrl: row.photoUrl,
      deathDate: row.deathDate,
      slug: row.slug,
      updatedAt: row.updatedAt,
      counts,
    });
  }

  return details;
}

export async function mergeOfficials(
  keepId: string,
  removeId: string,
): Promise<void> {
  await requireAdmin();

  const [keep] = await db
    .select()
    .from(officials)
    .where(eq(officials.id, keepId))
    .limit(1);
  const [remove] = await db
    .select()
    .from(officials)
    .where(eq(officials.id, removeId))
    .limit(1);

  if (!keep || !remove) throw new Error('Official not found');

  const UUID_RE =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  if (!UUID_RE.test(keepId) || !UUID_RE.test(removeId))
    throw new Error('Invalid ID');

  const sqlVal = (v: string | null | undefined) =>
    v ? `'${v.replace(/'/g, "''")}'` : 'NULL';

  // Le crédit photo suit la photo gardée (#727).
  const merged = mergedPhotoCredit(keep, remove);

  const childUpdates = CHILD_TABLES.map(
    (t) =>
      `UPDATE "${getTableName(t)}" SET official_id = '${keepId}' WHERE official_id = '${removeId}';`,
  ).join('\n    ');

  await db.execute(
    sql.raw(`DO $$
  BEGIN
    ${childUpdates}
    UPDATE officials SET an_id = NULL, senat_id = NULL, slug = NULL
      WHERE id = '${removeId}';
    UPDATE officials SET
      an_id = ${sqlVal(keep.anId ?? remove.anId)},
      senat_id = ${sqlVal(keep.senatId ?? remove.senatId)},
      birth_date = ${sqlVal(keep.birthDate ?? remove.birthDate)},
      photo_url = ${sqlVal(merged.photoUrl)},
      photo_credit_author = ${sqlVal(merged.photoCreditAuthor)},
      photo_credit_license = ${sqlVal(merged.photoCreditLicense)},
      photo_credit_license_url = ${sqlVal(merged.photoCreditLicenseUrl)},
      photo_credit_source_url = ${sqlVal(merged.photoCreditSourceUrl)},
      death_date = ${sqlVal(keep.deathDate ?? remove.deathDate)},
      slug = ${sqlVal(keep.slug ?? remove.slug)},
      updated_at = NOW()
      WHERE id = '${keepId}';
    DELETE FROM officials WHERE id = '${removeId}';
  END $$;`),
  );

  // L'identité de la fiche supprimée devient un alias de la fiche conservée :
  // la prochaine ingestion qui l'écrit ainsi (RNE avec une autre date de
  // naissance, par exemple) la rattachera au lieu de recréer le doublon.
  const removedKey = officialAliasKey(
    remove.firstName,
    remove.lastName,
    remove.birthDate,
  );
  const keptKey = officialAliasKey(
    keep.firstName,
    keep.lastName,
    keep.birthDate ?? remove.birthDate,
  );
  if (removedKey !== keptKey) {
    await db
      .insert(officialAliases)
      .values({
        officialId: keepId,
        firstName: remove.firstName,
        lastName: remove.lastName,
        birthDate: remove.birthDate,
        aliasKey: removedKey,
        source: 'admin_merge',
        note: `Fusion de la fiche ${removeId} (${remove.slug ?? 'sans slug'})`,
      })
      .onConflictDoUpdate({
        target: officialAliases.aliasKey,
        set: { officialId: keepId },
      });
  }
}
