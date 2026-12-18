/**
 * Tests de l'orchestration de la requalification #535 (`run-mission-validee-decrees.ts`).
 *
 * Aucune base : la lecture d'état, les écritures, la sauvegarde et le contrôle
 * global sont injectés (`deps`). Les tests de sauvegarde utilisent le vrai
 * `writeBackupNew` sur un répertoire temporaire.
 */
import { describe, it, expect } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  parseDecreeMode,
  runMissionValideeDecrees,
  writeBackupNew,
  type DecreeRunDeps,
} from './run-mission-validee-decrees.js';
import {
  decreeUrl,
  MISSION_VALIDEE_DECREES,
  type DecreeEntry,
  type DecreeState,
} from './upsert/mission-validee-decrees.js';

const now = new Date('2026-12-18T10:00:00.000Z');

/** État avant requalification (information_fausse, sans lien). */
function pendingState(e: DecreeEntry): DecreeState {
  return {
    correctionId: e.correctionId,
    mandateId: `mandat-${e.anId}`,
    decision: 'information_fausse',
    previousType: 'ministre',
    sourceUrl: null,
    note: null,
    mandateType: 'ministre',
    mandateStartDate: e.startDate,
    mandateErroneous: true,
    anId: e.anId,
    collision: false,
  };
}

/** État après requalification (mission_validee, lien du décret). */
function doneState(e: DecreeEntry): DecreeState {
  return {
    ...pendingState(e),
    decision: 'mission_validee',
    sourceUrl: decreeUrl(e.jorfId),
    mandateType: 'charge_de_mission',
    mandateErroneous: false,
  };
}

/** Faux dépôt : enregistre l'ordre des appels, renvoie des états donnés. */
function fakeDeps(states: DecreeState[]) {
  const calls: string[] = [];
  const written: DecreeState[][] = [];
  const deps: DecreeRunDeps = {
    loadStates: async () => states,
    writeBackup: async (_path, s) => {
      calls.push('backup');
      written.push(s);
    },
    applyDecree: async (e) => {
      calls.push(`apply:${e.anId}`);
    },
    restoreDecree: async (e) => {
      calls.push(`restore:${e.anId}`);
    },
    readBackup: async () => states,
    countUnsourced: async () => 0,
  };
  return { deps, calls, written };
}

const ALL = MISSION_VALIDEE_DECREES;

describe('parseDecreeMode', () => {
  it('défaut : dry-run', () => {
    expect(parseDecreeMode({})).toBe('dry-run');
  });

  it('--apply et --restore donnent leur mode', () => {
    expect(parseDecreeMode({ apply: true })).toBe('apply');
    expect(parseDecreeMode({ restore: 'f.json' })).toBe('restore');
  });

  it('refuse --restore avec --dry-run (la restauration écrit)', () => {
    expect(() =>
      parseDecreeMode({ restore: 'f.json', 'dry-run': true }),
    ).toThrow(/--restore et --dry-run/);
  });

  it('refuse --apply avec --dry-run et --apply avec --restore', () => {
    expect(() => parseDecreeMode({ apply: true, 'dry-run': true })).toThrow(
      /--apply et --dry-run/,
    );
    expect(() => parseDecreeMode({ apply: true, restore: 'f.json' })).toThrow(
      /--apply et --restore/,
    );
  });
});

describe('runMissionValideeDecrees, dry-run', () => {
  it('n’écrit rien et liste les 10 à requalifier', async () => {
    const { deps, calls } = fakeDeps(ALL.map(pendingState));
    const report = await runMissionValideeDecrees(
      null,
      { mode: 'dry-run', now },
      deps,
    );
    expect(calls).toEqual([]);
    expect(
      report.plan.filter((p) => p.classification.verdict === 'pending'),
    ).toHaveLength(10);
    expect(report.applied).toBe(0);
  });

  it('cible absente : une correction introuvable fait refuser le run', async () => {
    const { deps, calls } = fakeDeps(ALL.slice(1).map(pendingState));
    await expect(
      runMissionValideeDecrees(null, { mode: 'dry-run', now }, deps),
    ).rejects.toThrow(/introuvable/);
    expect(calls).toEqual([]);
  });
});

describe('runMissionValideeDecrees, apply', () => {
  it('refuse le run entier si une entrée est inattendue : rien écrit, pas de sauvegarde', async () => {
    const states = ALL.map(pendingState);
    states[3] = { ...states[3]!, sourceUrl: 'https://example.org/x' };
    const { deps, calls } = fakeDeps(states);
    await expect(
      runMissionValideeDecrees(
        null,
        { mode: 'apply', backupPath: 'b.json', now },
        deps,
      ),
    ).rejects.toThrow(/état inattendu, rien n'est écrit/);
    expect(calls).toEqual([]);
  });

  it('refuse une collision (autre charge_de_mission à la même date) avant écriture', async () => {
    const states = ALL.map(pendingState);
    states[0] = { ...states[0]!, collision: true };
    const { deps, calls } = fakeDeps(states);
    await expect(
      runMissionValideeDecrees(
        null,
        { mode: 'apply', backupPath: 'b.json', now },
        deps,
      ),
    ).rejects.toThrow(/collision/);
    expect(calls).toEqual([]);
  });

  it('écrit la sauvegarde avant la première écriture, puis applique les 10', async () => {
    const { deps, calls, written } = fakeDeps(ALL.map(pendingState));
    const report = await runMissionValideeDecrees(
      null,
      { mode: 'apply', backupPath: 'b.json', now },
      deps,
    );
    expect(calls[0]).toBe('backup');
    expect(calls.slice(1)).toHaveLength(10);
    expect(calls.slice(1).every((c) => c.startsWith('apply:'))).toBe(true);
    expect(written).toHaveLength(1);
    expect(written[0]).toHaveLength(10);
    expect(written[0]!.every((s) => s.decision === 'information_fausse')).toBe(
      true,
    );
    expect(report.applied).toBe(10);
    expect(report.unsourcedInformationFausse).toBe(0);
  });

  it('ne lance aucune écriture si la sauvegarde échoue', async () => {
    const { deps, calls } = fakeDeps(ALL.map(pendingState));
    deps.writeBackup = async () => {
      throw new Error('disque plein');
    };
    await expect(
      runMissionValideeDecrees(
        null,
        { mode: 'apply', backupPath: 'b.json', now },
        deps,
      ),
    ).rejects.toThrow(/disque plein/);
    expect(calls).toEqual([]);
  });

  it('exige un fichier de sauvegarde', async () => {
    const { deps, calls } = fakeDeps(ALL.map(pendingState));
    await expect(
      runMissionValideeDecrees(null, { mode: 'apply', now }, deps),
    ).rejects.toThrow(/fichier de sauvegarde/);
    expect(calls).toEqual([]);
  });

  it('idempotence : second apply sur 10 entrées déjà faites, sans écriture ni sauvegarde', async () => {
    const { deps, calls, written } = fakeDeps(ALL.map(doneState));
    const first = await runMissionValideeDecrees(
      null,
      { mode: 'apply', backupPath: 'b.json', now },
      deps,
    );
    const second = await runMissionValideeDecrees(
      null,
      { mode: 'apply', backupPath: 'b.json', now },
      deps,
    );
    expect(calls).toEqual([]);
    expect(written).toEqual([]);
    expect(first.applied).toBe(0);
    expect(second.applied).toBe(0);
  });

  it('état partiel : n’applique que les entrées pending', async () => {
    const states = ALL.map((e, i) => (i < 4 ? doneState(e) : pendingState(e)));
    const { deps, calls, written } = fakeDeps(states);
    const report = await runMissionValideeDecrees(
      null,
      { mode: 'apply', backupPath: 'b.json', now },
      deps,
    );
    expect(written[0]).toHaveLength(6);
    expect(calls.filter((c) => c.startsWith('apply:'))).toHaveLength(6);
    expect(report.applied).toBe(6);
  });

  it('échec au 5e élément : le run s’arrête, la sauvegarde reste, les 4 premières sont écrites', async () => {
    const { deps, calls, written } = fakeDeps(ALL.map(pendingState));
    let count = 0;
    deps.applyDecree = async (e) => {
      count++;
      if (count === 5) throw new Error('verrou Neon expiré');
      calls.push(`apply:${e.anId}`);
    };
    await expect(
      runMissionValideeDecrees(
        null,
        { mode: 'apply', backupPath: 'b.json', now },
        deps,
      ),
    ).rejects.toThrow(/verrou Neon expiré/);
    expect(written).toHaveLength(1);
    expect(written[0]).toHaveLength(10);
    expect(calls.filter((c) => c.startsWith('apply:'))).toHaveLength(4);
    expect(count).toBe(5);
  });
});

describe('sauvegarde réelle (writeBackupNew) et reprise', () => {
  it('scénario de reprise : le second run ne peut pas écraser la sauvegarde du premier', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mission-validee-'));
    try {
      const path = join(dir, 'backup.json');

      // Run 1 : 10 pré-états écrits, puis échec au 7e élément.
      const run1 = fakeDeps(ALL.map(pendingState));
      run1.deps.writeBackup = writeBackupNew;
      let n = 0;
      run1.deps.applyDecree = async () => {
        n++;
        if (n === 7) throw new Error('coupure réseau');
      };
      await expect(
        runMissionValideeDecrees(
          null,
          { mode: 'apply', backupPath: path, now },
          run1.deps,
        ),
      ).rejects.toThrow(/coupure réseau/);

      // Run 2 le même jour, même chemin, 6 entrées déjà faites : refus avant écriture.
      const states2 = ALL.map((e, i) =>
        i < 6 ? doneState(e) : pendingState(e),
      );
      const run2 = fakeDeps(states2);
      run2.deps.writeBackup = writeBackupNew;
      await expect(
        runMissionValideeDecrees(
          null,
          { mode: 'apply', backupPath: path, now },
          run2.deps,
        ),
      ).rejects.toThrow(/sauvegarde déjà présente/);
      expect(run2.calls).toEqual([]);

      // Le fichier contient toujours les 10 pré-états du run 1.
      const saved = JSON.parse(await readFile(path, 'utf-8')) as DecreeState[];
      expect(saved).toHaveLength(10);
      expect(saved.every((s) => s.decision === 'information_fausse')).toBe(
        true,
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('writeBackupNew refuse un fichier existant sans le modifier', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mission-validee-'));
    try {
      const path = join(dir, 'backup.json');
      await writeFile(path, '[]', 'utf-8');
      await expect(
        writeBackupNew(path, [pendingState(ALL[0]!)]),
      ).rejects.toThrow(/n'est pas écrasée/);
      expect(await readFile(path, 'utf-8')).toBe('[]');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('runMissionValideeDecrees, restore', () => {
  it('rétablit les 10 entrées quand toutes sont requalifiées', async () => {
    const { deps, calls } = fakeDeps(ALL.map(doneState));
    const report = await runMissionValideeDecrees(
      null,
      { mode: 'restore', restorePath: 'b.json', now },
      deps,
    );
    expect(calls.filter((c) => c.startsWith('restore:'))).toHaveLength(10);
    expect(report.restored).toBe(10);
  });

  it('refuse si une entrée n’est pas done : rien n’est restauré', async () => {
    const states = ALL.map(doneState);
    states[5] = pendingState(ALL[5]!);
    const { deps, calls } = fakeDeps(states);
    await expect(
      runMissionValideeDecrees(
        null,
        { mode: 'restore', restorePath: 'b.json', now },
        deps,
      ),
    ).rejects.toThrow(/restauration refusée/);
    expect(calls).toEqual([]);
  });

  it('refuse une sauvegarde qui cite une correction inconnue', async () => {
    const { deps, calls } = fakeDeps(ALL.map(doneState));
    const unknown: DecreeState = {
      ...doneState(ALL[0]!),
      correctionId: 'inconnu',
    };
    deps.readBackup = async () => [unknown];
    await expect(
      runMissionValideeDecrees(
        null,
        { mode: 'restore', restorePath: 'b.json', now },
        deps,
      ),
    ).rejects.toThrow(/restauration refusée/);
    expect(calls).toEqual([]);
  });

  it('exige un fichier de restauration', async () => {
    const { deps } = fakeDeps(ALL.map(doneState));
    await expect(
      runMissionValideeDecrees(null, { mode: 'restore', now }, deps),
    ).rejects.toThrow(/fichier/);
  });
});
