/**
 * Analyse des arguments de `ingest:official-slugs` (#504 lot 2, #553).
 *
 * Fonction pure : renvoie le mode demandé ou lève une erreur au message
 * explicite. Les combinaisons invalides ne sont jamais silencieuses.
 *
 * Modes :
 * - `lot2` : `--dry-run` ou `--apply` (écarts de translittération, official-slug-repair.ts) ;
 * - `suffix` : `--suffixes` + `--dry-run`, ou `--suffixes --apply --journal --expect --expect-hash` ;
 * - `restore` : `--restore <journal>` (dry-run par défaut), `--restore <journal> --apply` écrit.
 *
 * Appelant : main-official-slug-repair.ts.
 */
export type OfficialSlugMode =
  | { kind: 'lot2'; apply: boolean }
  | {
      kind: 'suffix';
      apply: boolean;
      listFile: string | null;
      journalFile: string | null;
      expect: number | null;
      expectHash: string | null;
    }
  | { kind: 'restore'; apply: boolean; restoreFile: string };

const BOOLEAN_FLAGS = ['--dry-run', '--apply', '--suffixes'] as const;
const VALUE_FLAGS = [
  '--list',
  '--journal',
  '--expect',
  '--expect-hash',
  '--restore',
] as const;

export function parseOfficialSlugArgs(
  args: readonly string[],
): OfficialSlugMode {
  const flags = new Set<string>();
  const values = new Map<string, string>();

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if ((BOOLEAN_FLAGS as readonly string[]).includes(arg)) {
      if (flags.has(arg)) throw new Error(`${arg} répété`);
      flags.add(arg);
    } else if ((VALUE_FLAGS as readonly string[]).includes(arg)) {
      const value = args[i + 1];
      if (value === undefined || value.startsWith('--')) {
        throw new Error(`${arg} exige une valeur`);
      }
      if (values.has(arg)) throw new Error(`${arg} répété`);
      values.set(arg, value);
      i++;
    } else {
      throw new Error(`argument inconnu : ${arg}`);
    }
  }

  const dryRun = flags.has('--dry-run');
  const apply = flags.has('--apply');
  const suffixes = flags.has('--suffixes');
  const list = values.get('--list') ?? null;
  const journal = values.get('--journal') ?? null;
  const expectRaw = values.get('--expect');
  const expectHash = values.get('--expect-hash') ?? null;
  const restoreFile = values.get('--restore') ?? null;

  if (restoreFile !== null) {
    if (suffixes || list || journal || expectRaw !== undefined || expectHash) {
      throw new Error(
        "--restore ne s'utilise qu'avec --apply (écriture) ou seul (dry-run)",
      );
    }
    if (dryRun) {
      throw new Error(
        "--dry-run est inutile avec --restore : sans --apply, c'est déjà un dry-run",
      );
    }
    return { kind: 'restore', apply, restoreFile };
  }

  if (dryRun === apply) {
    throw new Error(
      'Exactement un des deux flags est requis : --dry-run ou --apply',
    );
  }

  if (!suffixes) {
    if (list || journal || expectRaw !== undefined || expectHash) {
      throw new Error(
        "--list, --journal, --expect et --expect-hash ne s'utilisent qu'avec --suffixes",
      );
    }
    return { kind: 'lot2', apply };
  }

  if (journal && !apply) {
    throw new Error("--journal ne s'utilise qu'avec --suffixes --apply");
  }
  if (!apply && (expectRaw !== undefined || expectHash)) {
    throw new Error(
      "--expect et --expect-hash ne s'utilisent qu'avec --suffixes --apply",
    );
  }

  let expect: number | null = null;
  if (expectRaw !== undefined) {
    if (!/^\d+$/.test(expectRaw)) {
      throw new Error(`--expect attend un entier positif, reçu : ${expectRaw}`);
    }
    expect = Number(expectRaw);
  }
  if (expectHash !== null && !/^[0-9a-f]{64}$/.test(expectHash)) {
    throw new Error(
      '--expect-hash attend une empreinte sha256 hexadécimale (64 caractères)',
    );
  }

  if (apply) {
    if (!journal)
      throw new Error('--apply --suffixes exige --journal <fichier>');
    if (expect === null) {
      throw new Error(
        '--apply --suffixes exige --expect <n> (nombre de corrections relu dans le dry-run)',
      );
    }
    if (expectHash === null) {
      throw new Error(
        '--apply --suffixes exige --expect-hash <sha256> (empreinte affichée par le dry-run)',
      );
    }
  }

  return {
    kind: 'suffix',
    apply,
    listFile: list,
    journalFile: journal,
    expect,
    expectHash,
  };
}
