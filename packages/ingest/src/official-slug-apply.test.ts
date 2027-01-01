/**
 * Tests de official-slug-apply.ts (#504 lot 2, #553) : empreinte, garde-fous,
 * contenu du journal, boucle d'écriture et arrêt en cours. Données fictives ;
 * `applySlugFix` est remplacé par un espion.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const calls: string[] = [];

vi.mock('./logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('./official-slug-repair.js', async (importOriginal) => {
  const mod =
    await importOriginal<typeof import('./official-slug-repair.js')>();
  return {
    ...mod,
    applySlugFix: vi.fn(async (_db: unknown, fix: { newSlug: string }) => {
      calls.push(`apply:${fix.newSlug}`);
    }),
  };
});

const {
  applyFixes,
  buildJournalContent,
  checkApplyGuards,
  planHash,
  SlugApplyError,
} = await import('./official-slug-apply.js');
const { applySlugFix } = await import('./official-slug-repair.js');

const FIXES = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    oldSlug: 'alba-premier-1',
    newSlug: 'alba-premier',
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    oldSlug: 'brune-second-1',
    newSlug: 'brune-second',
  },
];
const HASH = planHash(FIXES);

beforeEach(() => {
  calls.length = 0;
  vi.mocked(applySlugFix).mockClear();
  vi.mocked(applySlugFix).mockImplementation(
    async (_db: unknown, fix: { newSlug: string }) => {
      calls.push(`apply:${fix.newSlug}`);
    },
  );
});

describe('planHash', () => {
  it("ne dépend pas de l'ordre et change avec le contenu", () => {
    const a = [
      { oldSlug: 'b-1', newSlug: 'b' },
      { oldSlug: 'a-1', newSlug: 'a' },
    ];
    const b = [...a].reverse();
    expect(planHash(a)).toBe(planHash(b));
    expect(planHash(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(planHash([{ oldSlug: 'a-1', newSlug: 'a' }])).not.toBe(planHash(a));
  });
});

describe('planHash — empreinte figée', () => {
  it('vaut la valeur calculée hors du code (sha256 de « ancien TAB nouveau » trié par points de code)', () => {
    expect(
      planHash([
        { oldSlug: 'alba-premier-1', newSlug: 'alba-premier' },
        { oldSlug: 'a-1', newSlug: 'a' },
      ]),
    ).toBe('10b337dce19d0bb4a03167b8497f5a154ca4d9795c0264618c90211afa42fbf6');
  });
});

describe('checkApplyGuards', () => {
  it('accepte un plan égal à --expect et --expect-hash', () => {
    expect(() =>
      checkApplyGuards(FIXES, { expect: 2, expectHash: HASH }),
    ).not.toThrow();
  });

  it('refuse un nombre de corrections différent', () => {
    expect(() =>
      checkApplyGuards(FIXES, { expect: 3, expectHash: HASH }),
    ).toThrow(/compte 2 corrections, --expect vaut 3/);
  });

  it('refuse une empreinte différente (plan modifié depuis le dry-run)', () => {
    expect(() =>
      checkApplyGuards(FIXES, { expect: 2, expectHash: 'b'.repeat(64) }),
    ).toThrow(/différente de --expect-hash/);
  });
});

describe('buildJournalContent', () => {
  it('écrit un JSON relisible : hôte, périmètre, date, empreinte et corrections', () => {
    const content = buildJournalContent('db.example.test', 'lot2', {
      fixes: FIXES,
      hash: HASH,
    });
    const parsed = JSON.parse(content) as Record<string, unknown>;
    expect(parsed.host).toBe('db.example.test');
    expect(parsed.scope).toBe('lot2');
    expect(parsed.hash).toBe(HASH);
    expect(parsed.fixes).toEqual(FIXES);
    expect(new Date(parsed.createdAt as string).toISOString()).toBe(
      parsed.createdAt,
    );
    expect(content.endsWith('\n')).toBe(true);
  });
});

describe('applyFixes', () => {
  it('écrit les corrections dans l ordre du plan et compte les validées', async () => {
    const onFix = vi.fn();
    const applied = await applyFixes({} as never, FIXES, onFix);
    expect(applied).toBe(2);
    expect(calls).toEqual(['apply:alba-premier', 'apply:brune-second']);
    expect(onFix).toHaveBeenCalledTimes(2);
  });

  it('arrêt au deuxième lot : erreur avec le compte, pas de troisième', async () => {
    vi.mocked(applySlugFix)
      .mockImplementationOnce(async () => {
        calls.push('apply:alba-premier');
      })
      .mockImplementationOnce(async () => {
        throw new Error('connexion perdue');
      });
    const error = await applyFixes({} as never, [
      ...FIXES,
      {
        id: '00000000-0000-4000-8000-000000000003',
        oldSlug: 'c-1',
        newSlug: 'c',
      },
    ]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SlugApplyError);
    expect((error as InstanceType<typeof SlugApplyError>).applied).toBe(1);
    expect((error as Error).message).toMatch(
      /fiche 00000000-0000-4000-8000-000000000002 : connexion perdue/,
    );
    expect(calls).toEqual(['apply:alba-premier']);
  });
});
