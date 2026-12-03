/**
 * Bureaux des eurodéputés à Bruxelles et à Strasbourg, écrits dans
 * `addresses` (types `eu_brussels_office` et `eu_strasbourg_office`).
 *
 * Source : `contactPoint` du mandat en cours dans l'API du Parlement européen
 * (lu par `sources/parlement-europeen.ts`, déjà appelé par l'étape
 * `eurodeputes` de `run-europe.ts`). L'API ne donne que le numéro de bureau
 * et le téléphone : l'adresse postale du bâtiment vient de EU_BUILDING_ADDRESSES,
 * recopiée des fiches du PE (bâtiments Altiero Spinelli à Bruxelles, Louise
 * Weiss à Strasbourg).
 *
 * Clé de rapprochement : (official, type) : une seule adresse par type et par
 * élu. Idempotent : un UPDATE n'est fait que si une valeur a changé.
 * Les lignes `eu_*` d'un élu présent dans le run mais sans bureau dans l'API
 * sont supprimées ; les élus absents du run ne sont pas touchés.
 *
 * Table écrite : `addresses`. Appelé par run-europe.ts (étape `eurodeputes`).
 */
import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { addresses } from '@elupedia/shared';
import { eq, inArray } from 'drizzle-orm';
import type { EuOffice } from '../sources/parlement-europeen.js';

/** Types d'adresse écrits par ce module (jamais les autres types). */
export const EU_OFFICE_TYPES: readonly EuOffice['type'][] = [
  'eu_brussels_office',
  'eu_strasbourg_office',
];

/** Bâtiment du PE : nom, rue et code postal tels que publiés par le PE. */
const EU_BUILDINGS: Readonly<
  Record<
    EuOffice['type'],
    { name: string; streetLine: string; postalCode: string; city: string }
  >
> = {
  eu_brussels_office: {
    name: 'Altiero Spinelli',
    streetLine: '60, rue Wiertz / Wiertzstraat 60',
    postalCode: 'B-1047',
    city: 'Bruxelles',
  },
  eu_strasbourg_office: {
    name: 'Louise Weiss',
    streetLine: '1, avenue du Président Robert Schuman, CS 91024',
    postalCode: 'F-67070',
    city: 'Strasbourg Cedex',
  },
};

export interface OfficeValues {
  street: string;
  postalCode: string;
  city: string;
  phone: string | null;
}

/** Valeurs de la ligne `addresses` pour un bureau : numéro de bureau dans la rue. */
export function officeValues(office: EuOffice): OfficeValues {
  const building = EU_BUILDINGS[office.type];
  return {
    street: `Bât. ${building.name}, bureau ${office.room}, ${building.streetLine}`,
    postalCode: building.postalCode,
    city: building.city,
    phone: office.phone,
  };
}

export interface ExistingOfficeRow extends OfficeValues {
  id: string;
  officialId: string;
  type: string;
}

export interface OfficeWriteItem {
  officialId: string;
  offices: EuOffice[];
}

export interface OfficeWritePlan {
  inserts: {
    officialId: string;
    type: EuOffice['type'];
    values: OfficeValues;
  }[];
  updates: { id: string; values: OfficeValues }[];
  deletes: string[];
}

function sameValues(row: ExistingOfficeRow, values: OfficeValues): boolean {
  return (
    row.street === values.street &&
    row.postalCode === values.postalCode &&
    row.city === values.city &&
    row.phone === values.phone
  );
}

/**
 * Calcule les écritures à faire pour `items` à partir des lignes existantes.
 * Fonction pure : aucune écriture ici.
 */
export function planOfficeWrites(
  existing: ExistingOfficeRow[],
  items: OfficeWriteItem[],
): OfficeWritePlan {
  const plan: OfficeWritePlan = { inserts: [], updates: [], deletes: [] };
  const byKey = new Map(
    existing.map((row) => [`${row.officialId}|${row.type}`, row]),
  );

  for (const item of items) {
    const wantedTypes = new Set<string>();
    for (const office of item.offices) {
      wantedTypes.add(office.type);
      const values = officeValues(office);
      const row = byKey.get(`${item.officialId}|${office.type}`);
      if (!row) {
        plan.inserts.push({
          officialId: item.officialId,
          type: office.type,
          values,
        });
      } else if (!sameValues(row, values)) {
        plan.updates.push({ id: row.id, values });
      }
    }
    // Un bureau absent de l'API alors que l'élu est dans le run : supprimé.
    for (const row of existing) {
      if (
        row.officialId === item.officialId &&
        EU_OFFICE_TYPES.includes(row.type as EuOffice['type']) &&
        !wantedTypes.has(row.type)
      ) {
        plan.deletes.push(row.id);
      }
    }
  }
  return plan;
}

/**
 * Écrit les bureaux européens. Retourne le nombre de lignes créées, mises à
 * jour et supprimées.
 */
export async function upsertEuOffices(
  db: NeonHttpDatabase,
  items: OfficeWriteItem[],
): Promise<{ created: number; updated: number; deleted: number }> {
  if (items.length === 0) return { created: 0, updated: 0, deleted: 0 };

  const existing = await db
    .select({
      id: addresses.id,
      officialId: addresses.officialId,
      type: addresses.type,
      street: addresses.street,
      postalCode: addresses.postalCode,
      city: addresses.city,
      phone: addresses.phone,
    })
    .from(addresses)
    .where(inArray(addresses.type, [...EU_OFFICE_TYPES]));

  const rows: ExistingOfficeRow[] = existing.map((row) => ({
    id: row.id,
    officialId: row.officialId,
    type: row.type,
    street: row.street ?? '',
    postalCode: row.postalCode ?? '',
    city: row.city ?? '',
    phone: row.phone ?? null,
  }));
  const plan = planOfficeWrites(rows, items);

  for (const insert of plan.inserts) {
    await db.insert(addresses).values({
      officialId: insert.officialId,
      type: insert.type,
      ...insert.values,
    });
  }
  for (const update of plan.updates) {
    await db
      .update(addresses)
      .set({ ...update.values, updatedAt: new Date() })
      .where(eq(addresses.id, update.id));
  }
  if (plan.deletes.length > 0) {
    await db.delete(addresses).where(inArray(addresses.id, plan.deletes));
  }

  return {
    created: plan.inserts.length,
    updated: plan.updates.length,
    deleted: plan.deletes.length,
  };
}
