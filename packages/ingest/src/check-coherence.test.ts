/**
 * Tests des règles de cohérence (check-coherence.ts) sans base.
 *
 * Ce que la suite vérifie :
 * - officialsWithoutMandate, fonction pure qui est le MIROIR du prédicat SQL
 *   de la règle official_without_mandate, sur les cas du ticket #556 ;
 * - les sous-requêtes rendues (PgDialect) : une requête par règle, comptage
 *   exact par `count(*) over ()`, tolérances chiffrées (député 3 jours, décès
 *   2 jours), historique absent distingué d'une vraie incohérence, table de
 *   correspondances de départements transmise en paramètres ;
 * - la correspondance TypeScript des départements (departmentAgrees), miroir
 *   du prédicat SQL ;
 * - le total (seuls les cas comptés), la troncature et l'affichage.
 *
 * Ce que la suite NE vérifie PAS : les requêtes SQL elles-mêmes ne sont pas
 * exécutées (aucun pilote Postgres dans l'ingest). Leur résultat sur la base
 * de dev est relevé à part (voir docs/INGEST.md, « Contrôles de cohérence »).
 *
 * Données fictives uniquement.
 */
import { describe, it, expect, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { NeonHttpDatabase } from 'drizzle-orm/neon-http';

vi.mock('./logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import {
  checkCoherence,
  departmentAgrees,
  departmentKey,
  formatOfficialWithoutMandate,
  officialProvenanceLabel,
  officialsWithoutMandate,
  printCoherenceReport,
} from './check-coherence.js';

const dialect = new PgDialect();

interface Rendered {
  text: string;
  params: unknown[];
}

/** Rendu SQL d'une requête drizzle, espaces normalisés, avec ses paramètres. */
function render(query: unknown): Rendered {
  const out = dialect.sqlToQuery(query as never);
  return { text: out.sql.replace(/\s+/g, ' ').trim(), params: out.params };
}

interface Response {
  /** Fragment attendu dans le SQL rendu. */
  match: string;
  rows: Record<string, unknown>[];
}

/**
 * Faux `db` : la première réponse dont le fragment figure dans le SQL rendu
 * fournit les lignes ; sinon aucune ligne. Garde chaque requête exécutée.
 */
function fakeDb(responses: Response[]): {
  db: NeonHttpDatabase;
  calls: Rendered[];
} {
  const calls: Rendered[] = [];
  const db = {
    execute: vi.fn(async (query: unknown) => {
      const rendered = render(query);
      calls.push(rendered);
      const hit = responses.find((r) => rendered.text.includes(r.match));
      return { rows: hit ? hit.rows : [] };
    }),
  } as unknown as NeonHttpDatabase;
  return { db, calls };
}

/** Fragments qui identifient chaque règle dans le SQL rendu. */
const OFFICIAL_RULE =
  'where not exists (select 1 from mandates m where m.official_id = o.id)';
const HISTORY_ABSENT_RULE =
  'and not exists ( select 1 from mandates m where m.official_id = s.official_id and m.start_date <= s.publication_date )';
const WITH_HISTORY_RULE =
  'and exists ( select 1 from mandates m where m.official_id = s.official_id and m.start_date <= s.publication_date )';

function orphanRow(i: number, total: number): Record<string, unknown> {
  return {
    id: `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`,
    slug: `fiche-fictive-${i}`,
    updated_at: '2026-12-01T10:00:00Z',
    an_id: null,
    senat_id: null,
    europarl_id: null,
    total,
  };
}

function sponsorRow(i: number, total: number): Record<string, unknown> {
  return {
    official_id: `10000000-0000-0000-0000-${String(i).padStart(12, '0')}`,
    first_name: 'Prénom',
    last_name: 'Fictif',
    type: 'parrainage_presidentiel',
    election_year: 2017,
    publication_date: '2017-03-01',
    total,
  };
}

function ruleResult(
  report: Awaited<ReturnType<typeof checkCoherence>>,
  key: string,
) {
  return report.results.find((r) => r.key === key);
}

describe('officialsWithoutMandate (miroir du prédicat SQL)', () => {
  const FICHE_ECHUE = { id: 'a', slug: 'fiche-echue' };
  const FICHE_ERRONEE = { id: 'b', slug: 'fiche-erronee' };
  const FICHE_SANS_MANDAT = { id: 'c', slug: 'fiche-sans-mandat' };

  it('fiche avec un mandat échu : non signalée', () => {
    // Mandat clos en 2007 : une ligne suffit, la date n'entre pas en jeu.
    const mandates = [{ officialId: 'a' }];
    expect(officialsWithoutMandate([FICHE_ECHUE], mandates)).toEqual([]);
  });

  it('fiche dont tous les mandats sont erronés : non signalée', () => {
    // Fin avant début, mandats en double : des lignes existent, la fiche reste servie.
    const mandates = [{ officialId: 'b' }, { officialId: 'b' }];
    expect(officialsWithoutMandate([FICHE_ERRONEE], mandates)).toEqual([]);
  });

  it('fiche sans aucun mandat : signalée', () => {
    expect(officialsWithoutMandate([FICHE_SANS_MANDAT], [])).toEqual([
      FICHE_SANS_MANDAT,
    ]);
  });

  it('fiche à plusieurs mandats : non signalée', () => {
    const mandates = [
      { officialId: 'a' },
      { officialId: 'a' },
      { officialId: 'a' },
    ];
    expect(officialsWithoutMandate([FICHE_ECHUE], mandates)).toEqual([]);
  });

  it('fiche sans slug : signalée avec slug null', () => {
    const sansSlug = { id: 'd', slug: null };
    expect(officialsWithoutMandate([sansSlug], [{ officialId: 'a' }])).toEqual([
      sansSlug,
    ]);
  });

  it('ne signale que les fiches sans ligne parmi plusieurs', () => {
    const officials = [FICHE_ECHUE, FICHE_ERRONEE, FICHE_SANS_MANDAT];
    const mandates = [{ officialId: 'a' }, { officialId: 'b' }];
    expect(officialsWithoutMandate(officials, mandates)).toEqual([
      FICHE_SANS_MANDAT,
    ]);
  });
});

describe('une requête par règle, comptage exact en un passage', () => {
  it('chaque règle est interrogée une seule fois, sans requête de comptage séparée', async () => {
    const { db, calls } = fakeDb([]);
    await checkCoherence(db);
    expect(calls).toHaveLength(9);
    for (const call of calls) {
      expect(call.text).toContain('count(*) over ()');
    }
  });

  it("la règle d'anti-jointure reste sans autre filtre", async () => {
    const { db, calls } = fakeDb([]);
    await checkCoherence(db);
    const official = calls.find((c) => c.text.includes(OFFICIAL_RULE));
    expect(official?.text).toContain(`${OFFICIAL_RULE} order by o.id limit $1`);
  });
});

describe('totaux et troncature', () => {
  it('compte exact et liste complète quand il y a peu de cas', async () => {
    const { db } = fakeDb([
      { match: OFFICIAL_RULE, rows: [orphanRow(1, 2), orphanRow(2, 2)] },
    ]);
    const rule = ruleResult(
      await checkCoherence(db),
      'official_without_mandate',
    );
    expect(rule?.count).toBe(2);
    expect(rule?.counted).toBe(true);
    expect(rule?.truncated).toBe(false);
    expect(rule?.samples).toHaveLength(2);
  });

  it("compte à zéro sans exemple quand aucune fiche n'est sans mandat", async () => {
    const { db } = fakeDb([]);
    const rule = ruleResult(
      await checkCoherence(db),
      'official_without_mandate',
    );
    expect(rule?.count).toBe(0);
    expect(rule?.samples).toEqual([]);
    expect(rule?.truncated).toBe(false);
  });

  it('garde le total exact au-delà de la liste limitée à 200', async () => {
    const rows = Array.from({ length: 200 }, (_, i) => orphanRow(i, 1234));
    const { db } = fakeDb([{ match: OFFICIAL_RULE, rows }]);
    const report = await checkCoherence(db);
    const rule = ruleResult(report, 'official_without_mandate');
    expect(rule?.count).toBe(1234);
    expect(rule?.truncated).toBe(true);
    expect(rule?.samples).toHaveLength(200);
    expect(report.totalIssues).toBe(1234);
  });
});

describe('parrainage sans mandat : historique absent hors total', () => {
  it('un parrainage sans historique est compté à part et exclu du total', async () => {
    const { db } = fakeDb([
      { match: HISTORY_ABSENT_RULE, rows: [sponsorRow(1, 8149)] },
    ]);
    const report = await checkCoherence(db);
    const absent = ruleResult(report, 'sponsorship_without_history');
    expect(absent?.count).toBe(8149);
    expect(absent?.counted).toBe(false);
    expect(report.totalIssues).toBe(0);
  });

  it('un parrainage avec historique reste une incohérence comptée', async () => {
    const { db } = fakeDb([
      { match: WITH_HISTORY_RULE, rows: [sponsorRow(1, 236)] },
    ]);
    const report = await checkCoherence(db);
    const real = ruleResult(report, 'sponsorship_without_mandate');
    expect(real?.count).toBe(236);
    expect(real?.counted).toBe(true);
    expect(report.totalIssues).toBe(236);
  });

  it('les deux variantes sont disjointes dans le SQL', async () => {
    const { db, calls } = fakeDb([]);
    await checkCoherence(db);
    const withHistory = calls.find((c) => c.text.includes(WITH_HISTORY_RULE));
    const absent = calls.find((c) => c.text.includes(HISTORY_ABSENT_RULE));
    expect(withHistory).toBeDefined();
    expect(absent).toBeDefined();
    expect(withHistory?.text).toContain(
      'and not exists ( select 1 from mandates m where m.official_id = s.official_id and (case when m.end_date is null or m.end_date >= m.start_date then daterange',
    );
  });
});

describe('tolérances', () => {
  it('chevauchement : député de même type toléré jusqu à 3 jours, sans exclure les autres', async () => {
    const { db, calls } = fakeDb([]);
    await checkCoherence(db);
    const overlap = calls.find((c) => c.text.includes("m1.type = 'depute'"));
    expect(overlap?.text).toContain("and not ( m1.type = 'depute' and least(");
    expect(overlap?.params).toContain(3);
  });

  it('décès : mandat clos dans les 2 jours suivants toléré, mandat ouvert toujours remonté', async () => {
    const { db, calls } = fakeDb([]);
    await checkCoherence(db);
    const death = calls.find((c) => c.text.includes('o.death_date +'));
    expect(death?.text).toContain(
      'and (m.end_date is null or m.end_date > o.death_date + 2)',
    );
  });
});

describe('période invalide (fin avant début)', () => {
  it("la plage d'un mandat est NULL quand la fin précède le début : pas de daterange qui lèverait une erreur", async () => {
    const { db, calls } = fakeDb([]);
    await checkCoherence(db);
    for (const call of calls) {
      // Chaque daterange d'un mandat est protégé par le CASE : aucun appel nu
      // sur (start_date, end_date) sans garde.
      const bare = /daterange\((m1?|m2?)\.start_date/.exec(call.text);
      if (bare) {
        expect(call.text).toMatch(
          /case when \w+\.end_date is null or \w+\.end_date >= \w+\.start_date/,
        );
      }
    }
    const overlap = calls.find((c) => c.text.includes("m1.type = 'depute'"));
    expect(overlap?.text).toContain(
      'where (case when m1.end_date is null or m1.end_date >= m1.start_date',
    );
  });
});

describe('départements', () => {
  it.each([
    ["Français de l'étranger", 'Français établis hors de France', true],
    ['Bas-Rhin', "Collectivité Européenne d'Alsace", true],
    ['Haut-Rhin', "Collectivité Européenne d'Alsace", true],
    ['Haute-Corse', 'Corse', true],
    ['Corse du Sud', 'Corse-du-Sud', true],
    ['Rhône', 'Métropole de Lyon', true],
    ['Rhône', 'Rhône hors métropole de Lyon', true],
    ['La Réunion', 'Réunion', true],
    ['Nouvelle Calédonie', 'Nouvelle-Calédonie', true],
    ['Bas-Rhin', 'Haut-Rhin', false],
    ['Haute-Corse', 'Corse-du-Sud', false],
    ['Bas-Rhin', 'Corse', false],
    ['Paris', 'Essonne', false],
    ['Métropole de Lyon', 'Rhône', false],
  ])('parrainage « %s » face au mandat « %s » : %s', (sponsor, mandate, ok) => {
    expect(departmentAgrees(sponsor, mandate)).toBe(ok);
  });

  it('normalise casse, accents, tirets et article « la »', () => {
    expect(departmentKey('La Réunion')).toBe('reunion');
    expect(departmentKey("Val-D'Oise")).toBe(departmentKey("val d'oise"));
    expect(departmentKey('Hérault')).toBe('herault');
  });

  it('un département de mandat vide est signalé comme tel, sans guillemets vides', async () => {
    const { db } = fakeDb([
      {
        match: 'as alias(mandate_key, sponsor_key)',
        rows: [
          {
            official_id: '10000000-0000-0000-0000-000000000001',
            first_name: 'Prénom',
            last_name: 'Fictif',
            raw_department: 'Guyane',
            mandate_department: '',
            publication_date: '2022-03-07',
            total: 1,
          },
        ],
      },
    ]);
    const rule = ruleResult(
      await checkCoherence(db),
      'sponsorship_department_mismatch',
    );
    expect(rule?.count).toBe(1);
    expect(rule?.samples[0]).toContain('vs mandat "(département vide)"');
  });

  it('transmet la table de correspondances à la requête', async () => {
    const { db, calls } = fakeDb([]);
    await checkCoherence(db);
    const mismatch = calls.find((c) =>
      c.text.includes('as alias(mandate_key, sponsor_key)'),
    );
    expect(mismatch?.params).toContain('collectivite europeenne d alsace');
    expect(mismatch?.params).toContain('bas rhin');
    expect(mismatch?.params).toContain('haut rhin');
    expect(mismatch).toBeDefined();
  });
});

describe('officialProvenanceLabel', () => {
  it("nomme la source selon l'identifiant open data renseigné", () => {
    expect(
      officialProvenanceLabel({
        an_id: 'PA1',
        senat_id: null,
        europarl_id: null,
      }),
    ).toBe('AN');
    expect(
      officialProvenanceLabel({
        an_id: null,
        senat_id: '1234',
        europarl_id: null,
      }),
    ).toBe('Sénat');
    expect(
      officialProvenanceLabel({
        an_id: null,
        senat_id: null,
        europarl_id: '9',
      }),
    ).toBe('Parlement européen');
  });

  it('liste toutes les sources quand plusieurs identifiants sont présents', () => {
    expect(
      officialProvenanceLabel({
        an_id: 'PA1',
        senat_id: '1234',
        europarl_id: null,
      }),
    ).toBe('AN + Sénat');
  });

  it("signale l'absence de tout identifiant source (déduction, pas donnée stockée)", () => {
    expect(
      officialProvenanceLabel({
        an_id: null,
        senat_id: null,
        europarl_id: null,
      }),
    ).toBe('aucune (RNE ou saisie)');
  });
});

describe('formatOfficialWithoutMandate', () => {
  it('donne slug, id, date du jour et source, sans nom ni heure', () => {
    const line = formatOfficialWithoutMandate({
      id: 'abc',
      slug: 'fiche-fictive-1',
      updated_at: '2026-12-01 10:00:00.123+00',
      an_id: 'PA1',
      senat_id: null,
      europarl_id: null,
    });
    expect(line).toBe(
      'fiche-fictive-1 (id abc) : mis à jour le 2026-12-01, source : AN',
    );
  });

  it('tolère un slug absent', () => {
    expect(
      formatOfficialWithoutMandate({
        id: 'abc',
        slug: null,
        updated_at: '2026-12-01',
        an_id: null,
        senat_id: null,
        europarl_id: null,
      }),
    ).toContain('(sans slug)');
  });
});

describe('printCoherenceReport', () => {
  it('affiche un cas compté en avertissement, avec sa durée', async () => {
    const { db } = fakeDb([{ match: OFFICIAL_RULE, rows: [orphanRow(1, 1)] }]);
    const report = await checkCoherence(db);
    const warn = vi.fn();
    const info = vi.fn();
    printCoherenceReport(report, { info, warn });
    const line = warn.mock.calls
      .map((args) => String(args[0]))
      .find((text) => text.includes('Fiche élu sans aucune ligne de mandat'));
    expect(line).toMatch(/: 1 cas \(\d+ ms\)$/);
  });

  it('affiche un cas hors total en information, avec la mention « hors total »', async () => {
    const { db } = fakeDb([
      { match: HISTORY_ABSENT_RULE, rows: [sponsorRow(1, 8149)] },
    ]);
    const report = await checkCoherence(db);
    const warn = vi.fn();
    const info = vi.fn();
    printCoherenceReport(report, { info, warn });
    const line = info.mock.calls
      .map((args) => String(args[0]))
      .find(
        (text) =>
          text.includes('historique absent') || text.includes('hors total'),
      );
    expect(line).toContain('8149 cas, hors total');
    expect(
      warn.mock.calls.some((args) => String(args[0]).includes('8149')),
    ).toBe(false);
  });
});
