/**
 * Fichiers du lot #553 : écriture exclusive (journal et liste) et lecture d'un
 * journal pour la restauration.
 *
 * Écriture avec le flag `wx` : refus si le fichier existe. Un journal déjà
 * présent contient le plan d'un run précédent, il ne doit jamais être écrasé.
 *
 * Appelants : main-official-slug-repair.ts (CLI), run-official-slug-suffix.ts.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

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

/** Lit un journal écrit par `--apply --suffixes` (champ `fixes`). */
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
  const fixes = (parsed as { fixes?: unknown }).fixes;
  if (!Array.isArray(fixes) || fixes.length === 0) {
    throw new Error(`journal sans corrections : ${path}`);
  }
  return fixes.map((entry, index) => {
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
