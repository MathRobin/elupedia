/**
 * Lecture des options de `ingest:communes` (#642). Fonction pure, testée.
 *
 * Options : `--millesime <année>` (défaut 2026), `--dir <dossier>` (fichiers
 * COG déjà téléchargés), `--dry-run`, `--help`. Toute autre option lève une
 * erreur. Le millésime doit être une année à quatre chiffres.
 *
 * Appelant : main-communes.ts.
 */
import { COG_DEFAULT_MILLESIME } from './sources/insee-cog.js';

export interface CommunesArgs {
  help: false;
  millesime: number;
  dir?: string;
  dryRun: boolean;
}

export const COMMUNES_USAGE = `Usage : yarn --cwd packages/ingest ingest:communes [--millesime <année>] [--dir <dossier>] [--dry-run]
  --millesime  millésime du COG (défaut ${COG_DEFAULT_MILLESIME})
  --dir        dossier contenant v_commune_<m>.csv, v_commune_comer_<m>.csv, v_departement_<m>.csv, v_region_<m>.csv
  --dry-run    lit, compare et compte sans écrire
  DATABASE_URL doit être dans l'environnement (ce script ne charge pas le .env racine)`;

export function parseCommunesArgs(
  argv: string[],
): CommunesArgs | { help: true } {
  let millesime = COG_DEFAULT_MILLESIME;
  let dir: string | undefined;
  let dryRun = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--help' || arg === '-h') {
      return { help: true };
    }
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--millesime') {
      const value = argv[++i];
      if (!value || !/^\d{4}$/.test(value)) {
        throw new Error('--millesime attend une année à quatre chiffres');
      }
      millesime = Number(value);
    } else if (arg === '--dir') {
      const value = argv[++i];
      if (!value || value.startsWith('--')) {
        throw new Error('--dir attend un chemin de dossier');
      }
      dir = value;
    } else {
      throw new Error(`Option inconnue : ${arg}`);
    }
  }
  return { help: false, millesime, dir, dryRun };
}
