/**
 * Fichiers du lot #553 : écriture exclusive (journal et liste) et lecture d'un
 * journal pour la restauration.
 *
 * Écriture avec le flag `wx` : refus si le fichier existe. Un journal déjà
 * présent contient le plan d'un run précédent, il ne doit jamais être écrasé.
 *
 * Le journal est refusé s'il est abîmé : JSON invalide, entrée incomplète, id
 * en double, ou empreinte absente ou différente de celle de ses corrections.
 *
 * Fichiers de sortie hors dépôt : `assertOutsideRepo` refuse un chemin situé
 * dans un dépôt git (un journal ou une liste versionnés fuiteraient des slugs).
 *
 * Appelants : main-official-slug-repair.ts (CLI), run-official-slug-suffix.ts.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { planHash } from './official-slug-apply.js';

/**
 * Refuse un chemin de sortie situé dans un dépôt git : un ancêtre du fichier
 * (dossier existant ou non) porte un `.git` (dossier, ou fichier pour un
 * worktree). Lève une erreur au message explicite.
 */
export function assertOutsideRepo(path: string): void {
  let dir = dirname(resolve(path));
  for (;;) {
    if (existsSync(resolve(dir, '.git'))) {
      throw new Error(
        `${path} est dans le dépôt git ${dir} : journal et liste doivent être hors dépôt (ils contiennent des slugs d'élus).`,
      );
    }
    const parent = dirname(dir);
    if (parent === dir) return;
    dir = parent;
  }
}

export function writeNewFile(path: string, content: string): void {
  try {
    writeFileSync(path, content, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new Error(
        `fichier déjà présent : ${path}. Il n'est pas écrasé (il peut contenir le journal ou la liste d'un run précédent). Choisir un autre chemin, ou le supprimer après vérification.`,
        { cause: error },
      );
    }
    throw error;
  }
}

export interface JournalEntry {
  id: string;
  oldSlug: string;
  newSlug: string;
}

/**
 * Hôte noté dans le journal (champ `host`, écrit par `buildJournalContent`).
 * `null` si le fichier est illisible ou n'en porte pas.
 */
export function readJournalHost(path: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
  const host = (parsed as { host?: unknown }).host;
  return typeof host === 'string' ? host : null;
}

/**
 * Lit un journal écrit par `--apply` (lot 2 ou `--suffixes`, champ `fixes`).
 * Refuse un journal abîmé : le champ `hash` doit exister et égaler l'empreinte
 * recalculée à partir de `fixes`, et un id ne peut figurer qu'une fois.
 */
export function readJournal(path: string): JournalEntry[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(
      `journal illisible : ${path} (${error instanceof Error ? error.message : String(error)})`,
      { cause: error },
    );
  }
  const { fixes, hash } = parsed as { fixes?: unknown; hash?: unknown };
  if (!Array.isArray(fixes) || fixes.length === 0) {
    throw new Error(`journal sans corrections : ${path}`);
  }
  const entries = fixes.map((entry, index) => {
    const e = entry as Partial<JournalEntry>;
    if (
      typeof e.id !== 'string' ||
      typeof e.oldSlug !== 'string' ||
      typeof e.newSlug !== 'string'
    ) {
      throw new Error(`journal invalide à l'entrée ${index} : ${path}`);
    }
    return { id: e.id, oldSlug: e.oldSlug, newSlug: e.newSlug };
  });
  if (typeof hash !== 'string' || hash !== planHash(entries)) {
    throw new Error(
      `journal abîmé : empreinte absente ou différente de ses corrections : ${path}`,
    );
  }
  if (new Set(entries.map((e) => e.id)).size !== entries.length) {
    throw new Error(`journal abîmé : une fiche figure deux fois : ${path}`);
  }
  return entries;
}

/** Contenu TSV de la liste des corrections (en-tête + une ligne par fiche). */
export function formatList(
  fixes: readonly {
    oldSlug: string;
    newSlug: string;
    principalType?: string | null;
  }[],
): string {
  const lines = ['ancien_slug\tnouveau_slug\ttype_mandat_principal'];
  for (const fix of fixes) {
    lines.push(`${fix.oldSlug}\t${fix.newSlug}\t${fix.principalType ?? ''}`);
  }
  return `${lines.join('\n')}\n`;
}

/**
 * Écrit le journal puis la liste. Les deux chemins sont vérifiés absents AVANT
 * la moindre écriture : si la liste existe déjà, le journal n'est pas créé.
 */
export function writeOutputFiles(outputs: {
  journalPath: string;
  journalContent: string;
  listPath: string | null;
  listFixes: readonly {
    oldSlug: string;
    newSlug: string;
    principalType?: string | null;
  }[];
}): void {
  assertAbsent(outputs.journalPath);
  if (outputs.listPath) assertAbsent(outputs.listPath);
  writeNewFile(outputs.journalPath, outputs.journalContent);
  if (outputs.listPath) {
    writeNewFile(outputs.listPath, formatList(outputs.listFixes));
  }
}

/** Lève une erreur claire si le fichier existe déjà. */
export function assertAbsent(path: string): void {
  if (existsSync(path)) {
    throw new Error(
      `fichier déjà présent : ${path}. Il n'est pas écrasé (il peut contenir le journal ou la liste d'un run précédent). Choisir un autre chemin, ou le supprimer après vérification.`,
    );
  }
}
