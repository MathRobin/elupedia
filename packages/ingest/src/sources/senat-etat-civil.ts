/**
 * État civil des sénateurs (matricule, nom, prénom, date de naissance, état)
 * lu dans l'open data du Sénat (`ODSEN_GENERAL.json`, data.senat.fr). Sert à la
 * réparation des rattachements sur clé nom + prénom (#617, run-senat-repair-homonymes.ts).
 * Lecture seule, même fichier que l'étape `senateurs` de `ingest:senat`.
 *
 * Pièges :
 * - Dates au format « AAAA/MM/JJ 00:00:00 » : converties en « AAAA-MM-JJ ».
 * - `Etat` : « ACTIF » (en fonction) ou « ANCIEN ». Seul ACTIF compte pour la réparation.
 * - Le nom n'est pas normalisé ici : la clé nom + prénom est calculée par l'appelant
 *   (nameKeyOf, upsert/senat-mandats-2026.ts), pas par la source.
 */

export const ODSEN_GENERAL_URL =
  'https://data.senat.fr/data/senateurs/ODSEN_GENERAL.json';

export interface SenatEtatCivil {
  matricule: string;
  lastName: string;
  firstName: string;
  birthDate: string | null;
  etat: string;
}

/** `AAAA/MM/JJ 00:00:00` → `AAAA-MM-JJ` ; null si absent ou illisible. */
export function parseSenatDate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const match = /^(\d{4})\/(\d{2})\/(\d{2})/.exec(raw.trim());
  return match ? `${match[1]}-${match[2]}-${match[3]}` : null;
}

/** Lit le JSON `{ results: [...] }` ; lève une erreur si la forme n'est pas celle attendue. */
export function parseEtatCivil(json: unknown): SenatEtatCivil[] {
  const results = (json as { results?: unknown })?.results;
  if (!Array.isArray(results)) {
    throw new Error('ODSEN_GENERAL : champ « results » absent ou non tableau');
  }
  const out: SenatEtatCivil[] = [];
  for (const row of results as Record<string, unknown>[]) {
    if (typeof row.Matricule !== 'string' || typeof row.Etat !== 'string') {
      continue;
    }
    out.push({
      matricule: row.Matricule,
      lastName: typeof row.Nom_usuel === 'string' ? row.Nom_usuel : '',
      firstName: typeof row.Prenom_usuel === 'string' ? row.Prenom_usuel : '',
      birthDate: parseSenatDate(row.Date_naissance),
      etat: row.Etat,
    });
  }
  return out;
}

/** Télécharge ODSEN_GENERAL et le lit. Lève une erreur si HTTP non 2xx. */
export async function fetchSenatEtatCivil(
  fetchFn: typeof fetch = fetch,
): Promise<SenatEtatCivil[]> {
  const response = await fetchFn(ODSEN_GENERAL_URL);
  if (!response.ok) {
    throw new Error(`ODSEN_GENERAL : HTTP ${response.status}`);
  }
  return parseEtatCivil(await response.json());
}
