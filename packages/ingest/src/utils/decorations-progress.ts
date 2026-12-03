/**
 * Reprise de l'ingestion des décorations (main-decorations.ts). Un run
 * complet enchaîne une recherche Léonore par nom de famille distinct
 * (~46 000), à cadence volontairement lente : plusieurs heures. S'il
 * s'arrête en route — refus d'accès du service, machine coupée, DAG
 * interrompu — repartir des 46 000 noms serait long et surtout agressif
 * pour la source, qui vient peut-être justement de nous bloquer.
 *
 * Ce fichier d'état mémorise les noms déjà cherchés ; le run suivant les
 * saute, et le fichier est supprimé dès qu'un run va au bout. Un état plus
 * vieux que MAX_AGE_DAYS est ignoré : sans cela, un run abandonné une fois
 * ferait sauter ces noms indéfiniment, et les décorations récentes ne
 * seraient jamais relues.
 *
 * Le chemin est relatif au cwd du script (packages/ingest), comme
 * .rebuild-site-state.json, et ignoré par git.
 *
 * Appelé par main-decorations.ts uniquement.
 */
import { readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';

/** Fichier d'état, relatif au cwd du script (packages/ingest). */
export const PROGRESS_FILE = '.decorations-progress.json';

/** Au-delà, l'état est considéré périmé et le run repart de zéro. */
export const MAX_AGE_DAYS = 7;

export interface DecorationsProgress {
  /** Début du run interrompu, au format ISO. */
  startedAt: string;
  /** Noms de famille normalisés déjà cherchés. */
  doneLastNames: string[];
}

/**
 * Un état est exploitable s'il est bien formé et assez récent. Fonction
 * pure, testée directement.
 */
export function isProgressUsable(
  progress: DecorationsProgress | null,
  now: Date,
  maxAgeDays = MAX_AGE_DAYS,
): boolean {
  if (!progress || !Array.isArray(progress.doneLastNames)) return false;
  const startedAt = new Date(progress.startedAt);
  if (Number.isNaN(startedAt.getTime())) return false;
  const ageMs = now.getTime() - startedAt.getTime();
  if (ageMs < 0) return false;
  return ageMs <= maxAgeDays * 24 * 60 * 60 * 1000;
}

/** Lit l'état ; null s'il manque ou n'est pas du JSON exploitable. */
export function readProgressFile(
  file = PROGRESS_FILE,
): DecorationsProgress | null {
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf-8')) as DecorationsProgress;
  } catch {
    return null;
  }
}

/**
 * Noms déjà cherchés par un run précédent interrompu, à sauter. Vide si
 * aucun état exploitable.
 */
export function readDoneLastNames(
  now = new Date(),
  file = PROGRESS_FILE,
): Set<string> {
  const progress = readProgressFile(file);
  if (!progress || !isProgressUsable(progress, now)) return new Set();
  return new Set(progress.doneLastNames);
}

export function writeProgress(
  startedAt: string,
  doneLastNames: Iterable<string>,
  file = PROGRESS_FILE,
): void {
  const progress: DecorationsProgress = {
    startedAt,
    doneLastNames: [...doneLastNames],
  };
  writeFileSync(file, JSON.stringify(progress) + '\n');
}

/** Supprime l'état : le run est allé au bout, il n'y a rien à reprendre. */
export function clearProgress(file = PROGRESS_FILE): void {
  rmSync(file, { force: true });
}
