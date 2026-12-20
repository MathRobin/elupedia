/**
 * Points de reprise pour les étapes longues : la dernière clé traitée est
 * persistée dans ~/.elupedia/checkpoints/<nom>.json, et l'étape reprend après
 * cette clé si elle est relancée après une interruption. À l'étape de
 * supprimer son checkpoint une fois terminée, sinon le run suivant
 * repartirait du milieu.
 *
 * Appelants : upsert/mayors.ts (maires RNE), upsert/mayor-addresses.ts
 * (adresses DILA), upsert/conseillers-epci.ts (conseillers communautaires),
 * upsert/conseillers-municipaux.ts (conseillers municipaux).
 *
 * `source` (optionnel) lie le checkpoint à l'identité du fichier source
 * (empreinte, date ou taille, au choix de l'appelant) : si elle diffère à la
 * relecture, le checkpoint est ignoré, car les clés d'un nouveau fichier ne se
 * placent plus au même endroit que celles de l'ancien et une reprise sauterait
 * des lignes. Un checkpoint écrit sans `source` n'est jamais repris quand
 * l'appelant en exige une.
 *
 * Stockage dans le HOME de l'utilisateur (pas dans le dépôt) : survit à un
 * `git clean`, mais pas à un changement de machine.
 *
 * Base cible : `targetFingerprint` (ci-dessous) hache hôte et nom de base de
 * DATABASE_URL, sans identifiants. Les appelants qui écrivent en base (dont
 * upsert/conseillers-municipaux.ts) l'ajoutent à la `source` : un checkpoint
 * posé sur une autre base est ignoré, et le run repart de zéro.
 */
import { readFileSync, writeFileSync, mkdirSync, unlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { homedir } from 'node:os';

/**
 * Empreinte de la base cible d'une URL Postgres : hôte et nom de base, sans
 * utilisateur, mot de passe ni paramètres, puis hachée (16 hex). Un checkpoint
 * posé sur la branche dev ne doit jamais être repris sur la prod : l'appelant
 * l'ajoute à la `source` du checkpoint. L'empreinte ne contient ni l'hôte ni
 * un secret en clair.
 */
export function targetFingerprint(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  return createHash('sha256')
    .update(`${url.hostname}${url.pathname}`)
    .digest('hex')
    .slice(0, 16);
}

const CHECKPOINT_DIR = join(homedir(), '.elupedia', 'checkpoints');

function filePath(name: string): string {
  return join(CHECKPOINT_DIR, `${name}.json`);
}

/**
 * Dernière clé sauvegardée pour `name`, ou `null` (absent, illisible, ou
 * enregistré pour une autre `source` que celle demandée).
 */
export function loadCheckpoint(name: string, source?: string): string | null {
  try {
    const raw = readFileSync(filePath(name), 'utf-8');
    const data = JSON.parse(raw) as { lastKey?: string; source?: string };
    if (source !== undefined && data.source !== source) return null;
    return data.lastKey ?? null;
  } catch {
    return null;
  }
}

/** Enregistre la dernière clé traitée (écrase la précédente). */
export function saveCheckpoint(
  name: string,
  lastKey: string,
  source?: string,
): void {
  mkdirSync(CHECKPOINT_DIR, { recursive: true });
  writeFileSync(filePath(name), JSON.stringify({ lastKey, source }));
}

/** Supprime le checkpoint ; sans erreur s'il n'existe pas. */
export function clearCheckpoint(name: string): void {
  try {
    unlinkSync(filePath(name));
  } catch {
    // déjà absent
  }
}
