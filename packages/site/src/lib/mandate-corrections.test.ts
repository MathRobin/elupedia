/**
 * Tests de lib/mandate-corrections.ts (notes correctives, #488) et garde-fous
 * de source sur les pages qui les affichent (fiche élu, /gouvernement). La base
 * n'est pas disponible : les requêtes réelles ne sont vérifiées que par lecture
 * du source.
 * Couvre aussi le lien « Décret de mission » (#536) et l'objet de la mission
 * (#546, lot 3).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  buildGovernmentNotes,
  buildMissionDecreeLinks,
  buildMissionSubjects,
  missionSubjectText,
  decisionLabel,
  missionDecreeUrl,
  OFFICIAL_QUERY_DECISIONS,
  type GovernmentCorrectionDetailRow,
  buildOfficialNotes,
  officialNoteText,
  safeHttpUrl,
  type GovernmentCorrectionRow,
  type MissionDecreeRow,
  type OfficialCorrectionRow,
} from './mandate-corrections.js';

const SRC = join(__dirname, '..');
const read = (file: string) => readFileSync(join(SRC, file), 'utf8');

const fausse: OfficialCorrectionRow = {
  decision: 'information_fausse',
  previousType: 'ministre',
  mandateStartDate: '2024-09-21',
  endDate: null,
  sourceUrl: null,
  datasetName: 'AMO30',
  datasetFetchedAt: '2026-12-14',
};

const fin: OfficialCorrectionRow = {
  decision: 'fin_sourcee',
  previousType: 'secretaire_etat',
  mandateStartDate: '2023-01-05',
  endDate: '2024-09-20',
  sourceUrl: 'https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000000000001',
  datasetName: 'AMO30',
  datasetFetchedAt: '2026-12-14',
};

describe('safeHttpUrl', () => {
  it('accepte http et https', () => {
    expect(safeHttpUrl('https://example.org/a')).toBe('https://example.org/a');
    expect(safeHttpUrl('http://example.org/a')).toBe('http://example.org/a');
  });
  it('refuse les autres schémas, le vide et le texte libre', () => {
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull();
    expect(safeHttpUrl('ftp://example.org')).toBeNull();
    expect(safeHttpUrl('data:text/html,x')).toBeNull();
    expect(safeHttpUrl('pas une url')).toBeNull();
    expect(safeHttpUrl('')).toBeNull();
    expect(safeHttpUrl(null)).toBeNull();
  });
});

describe('officialNoteText', () => {
  it('information_fausse : vise le jeu de données, avec son nom et sa date', () => {
    const text = officialNoteText(fausse);
    expect(text).toContain(
      'Le jeu de données « AMO30 », récupéré le 14 décembre 2026,',
    );
    expect(text).toContain('a publié une information erronée');
    expect(text).toContain('« Ministre »');
    expect(text).toContain('commençant le 21 septembre 2024');
    expect(text).toContain('corrigée à la main');
    expect(text).toContain("n'est pas affiché");
  });

  it('fin_sourcee : donne la date de fin et renvoie à la source quand elle existe', () => {
    const text = officialNoteText(fin);
    expect(text).toContain('information incomplète');
    expect(text).toContain('le 20 septembre 2024');
    expect(text).toContain('renseignée à la main');
    expect(text).toContain('source indiquée');
  });

  it('fin_sourcee sans lien valide : pas de renvoi à une source absente', () => {
    expect(
      officialNoteText({ ...fin, sourceUrl: 'javascript:alert(1)' }),
    ).not.toContain('source indiquée');
  });

  it('mandat sans date de début : pas de « commençant le »', () => {
    expect(
      officialNoteText({ ...fausse, mandateStartDate: null }),
    ).not.toContain('commençant');
  });

  it("ne porte aucun jugement : aucun mot qui vise l'élu", () => {
    for (const row of [fausse, fin]) {
      const text = officialNoteText(row).toLowerCase();
      for (const word of [
        'mensonge',
        'menti',
        'fraude',
        'faute',
        'usurp',
        'faux élu',
      ]) {
        expect(text).not.toContain(word);
      }
    }
  });
});

describe('buildOfficialNotes', () => {
  it('garde information_fausse et fin_sourcee, ignore mission_validee', () => {
    const notes = buildOfficialNotes([
      fausse,
      { ...fausse, decision: 'mission_validee', previousType: 'ministre' },
      fin,
    ]);
    expect(notes).toHaveLength(2);
    expect(notes[0].text).toContain('information erronée');
    expect(notes[1].text).toContain('information incomplète');
  });

  it('expose le lien de la source quand il est http(s), sinon null', () => {
    const notes = buildOfficialNotes([
      fausse,
      fin,
      { ...fin, sourceUrl: 'ftp://x.org' },
    ]);
    expect(notes[0].sourceUrl).toBeNull();
    expect(notes[1].sourceUrl).toBe(fin.sourceUrl);
    expect(notes[2].sourceUrl).toBeNull();
  });

  it('information_fausse avec source : la note expose le lien « voir la source » (#513)', () => {
    const [note] = buildOfficialNotes([
      { ...fausse, sourceUrl: 'https://www.info.gouv.fr/gouvernement' },
    ]);
    expect(note.sourceUrl).toBe('https://www.info.gouv.fr/gouvernement');
    expect(note.text).toContain('information erronée');
  });

  it('liste vide : aucune note', () => {
    expect(buildOfficialNotes([])).toEqual([]);
  });

  it('clés distinctes pour deux décisions', () => {
    const keys = buildOfficialNotes([fausse, fin]).map((n) => n.key);
    expect(new Set(keys).size).toBe(2);
  });
});

describe('buildGovernmentNotes', () => {
  const rows: GovernmentCorrectionRow[] = [
    {
      decision: 'information_fausse',
      previousType: 'ministre',
      sourceUrl: null,
      datasetName: 'AMO30',
      datasetFetchedAt: '2026-12-14',
    },
    {
      decision: 'mission_validee',
      previousType: 'ministre',
      sourceUrl: 'https://a.example/1',
      datasetName: 'AMO30',
      datasetFetchedAt: '2026-12-14',
    },
    {
      decision: 'fin_sourcee',
      previousType: 'ministre',
      sourceUrl: 'https://a.example/1',
      datasetName: 'AMO30',
      datasetFetchedAt: '2026-12-14',
    },
    {
      decision: 'information_fausse',
      previousType: 'ministre',
      sourceUrl: 'https://b.example/2',
      datasetName: 'AMO30',
      datasetFetchedAt: '2026-12-01',
    },
  ];

  it('regroupe par jeu de données et date de récupération', () => {
    const notes = buildGovernmentNotes(rows);
    expect(notes).toHaveLength(2);
    expect(notes[0].datasetFetchedAt).toBe('2026-12-01');
    expect(notes[0].count).toBe(1);
    // fin_sourcee + information_fausse : la mission_validee n'est pas comptée (#527).
    expect(notes[1].count).toBe(2);
  });

  it('nomme le jeu et la date, au singulier comme au pluriel', () => {
    const [one, two] = buildGovernmentNotes(rows);
    expect(one.text).toContain('« AMO30 », récupéré le 1er décembre 2026,');
    expect(one.text).toContain('un mandat gouvernemental');
    expect(one.text).toContain('Il a été corrigé à la main');
    expect(two.text).toContain('2 mandats gouvernementaux');
    expect(two.text).toContain('Ils ont été corrigés à la main');
  });

  it('dédoublonne les liens et ne garde que http(s)', () => {
    const [, two] = buildGovernmentNotes([
      ...rows,
      {
        decision: 'fin_sourcee',
        previousType: 'ministre',
        sourceUrl: 'javascript:x',
        datasetName: 'AMO30',
        datasetFetchedAt: '2026-12-14',
      },
    ]);
    expect(two.sourceUrls).toEqual(['https://a.example/1']);
  });

  it("la phrase du jeu de données ne cite aucun nom d'élu, sans liste fournie", () => {
    for (const note of buildGovernmentNotes(rows)) {
      expect(Object.keys(note).sort()).toEqual([
        'count',
        'datasetFetchedAt',
        'datasetName',
        'items',
        'key',
        'sourceUrls',
        'text',
      ]);
      expect(note.items).toEqual([]);
    }
  });

  it('aucune décision : aucune note', () => {
    expect(buildGovernmentNotes([])).toEqual([]);
  });

  it('missions validées seules : aucune note (#527)', () => {
    const missions = rows
      .filter((r) => r.decision === 'mission_validee')
      .concat({ ...rows[1], datasetFetchedAt: '2026-12-01' });
    expect(missions).toHaveLength(2);
    expect(buildGovernmentNotes(missions)).toEqual([]);
  });

  it('mélange : la note ne compte que les autres décisions, ni lien ni liste de la mission (#527)', () => {
    const [avec] = buildGovernmentNotes([
      rows[0],
      { ...rows[1], sourceUrl: 'https://mission.example/x' },
    ]);
    expect(avec.count).toBe(1);
    expect(avec.sourceUrls).toEqual([]);
  });
});

describe('buildGovernmentNotes : liste des mandats corrigés (#519)', () => {
  const base = {
    sourceUrl: null,
    datasetName: 'AMO30',
    datasetFetchedAt: '2026-12-14',
    slug: null,
    district: null,
  };
  const details: GovernmentCorrectionDetailRow[] = [
    {
      ...base,
      decision: 'fin_sourcee',
      previousType: 'secretaire_etat',
      officialId: 'id-2',
      slug: 'zoe-zola',
      firstName: 'Zoé',
      lastName: 'Zola',
      district: 'Santé',
    },
    {
      ...base,
      decision: 'information_fausse',
      previousType: 'ministre',
      officialId: 'id-1',
      slug: 'anne-albert',
      firstName: 'Anne',
      lastName: 'Albert',
      district: ' Armées ',
    },
    {
      ...base,
      decision: 'mission_validee',
      previousType: 'ministre',
      officialId: 'id-3',
      slug: '',
      firstName: 'Léo',
      lastName: 'Émile',
    },
  ];
  const rows: GovernmentCorrectionRow[] = details.map((d) => ({
    decision: d.decision,
    previousType: d.previousType,
    sourceUrl: d.sourceUrl,
    datasetName: d.datasetName,
    datasetFetchedAt: d.datasetFetchedAt,
  }));

  it('une ligne par mandat, triée par nom puis prénom (ordre français), sans les missions validées (#527)', () => {
    const [note] = buildGovernmentNotes(rows, details);
    expect(note.count).toBe(2);
    expect(note.items.map((i) => i.fullName)).toEqual([
      'Anne Albert',
      'Zoé Zola',
    ]);
  });

  it('nom avec lien vers la fiche (slug, sinon UUID), mandat publié et correction en toutes lettres', () => {
    const [note] = buildGovernmentNotes(rows, [
      ...details,
      { ...details[2], decision: 'fin_sourcee', slug: '' },
    ]);
    expect(note.items[0]).toMatchObject({
      href: '/elus/anne-albert',
      mandate: 'Ministre (Armées)',
      decisionLabel: 'information fausse',
    });
    expect(note.items[1]).toMatchObject({
      href: '/elus/id-3',
      mandate: 'Ministre',
      decisionLabel: 'fin sourcée',
    });
    expect(note.items[2]).toMatchObject({
      mandate: "Secrétaire d'État (Santé)",
      decisionLabel: 'fin sourcée',
    });
  });

  it('ne mélange pas les jeux de données et dates de récupération', () => {
    const notes = buildGovernmentNotes(
      [...rows, { ...rows[0], datasetFetchedAt: '2026-12-01' }],
      [...details, { ...details[0], datasetFetchedAt: '2026-12-01' }],
    );
    expect(notes.map((n) => n.items.length)).toEqual([1, 2]);
  });

  it('missions validées seules, comptées et listées : aucune note ; en mélange, ni décompte ni nom (#527)', () => {
    const mission = details[2];
    const missionRow = rows[2];
    expect(buildGovernmentNotes([missionRow], [mission])).toEqual([]);
    const [note] = buildGovernmentNotes(rows, details);
    expect(JSON.stringify(note)).not.toMatch(/Émile|mission validée/);
  });

  it('sans liste (lecture en échec), le texte de décompte est inchangé', () => {
    const [avec] = buildGovernmentNotes(rows, details);
    const [sans] = buildGovernmentNotes(rows);
    expect(sans.items).toEqual([]);
    expect(sans.text).toBe(avec.text);
    expect(sans.count).toBe(2);
  });

  it('le texte de la note reste neutre : le jeu de données, jamais la personne', () => {
    const [note] = buildGovernmentNotes(rows, details);
    expect(note.text).not.toMatch(/Albert|Zola|Émile/);
    for (const mot of ['mensonge', 'menti', 'fraude', 'faute', 'usurp']) {
      expect(JSON.stringify(note).toLowerCase()).not.toContain(mot);
    }
  });

  it("decisionLabel : trois décisions en toutes lettres (la fiche élu et l'admin l'utilisent aussi)", () => {
    expect(decisionLabel('information_fausse')).toBe('information fausse');
    expect(decisionLabel('mission_validee')).toBe('mission validée');
    expect(decisionLabel('fin_sourcee')).toBe('fin sourcée');
  });
});

describe('décret de mission (#536)', () => {
  const mission = (sourceUrl: string | null): MissionDecreeRow => ({
    mandateId: 'm1',
    decision: 'mission_validee',
    sourceUrl,
    missionSubject: null,
  });

  it('missionDecreeUrl : le source_url d une mission_validee, seulement http(s)', () => {
    expect(missionDecreeUrl(mission(fin.sourceUrl))).toBe(fin.sourceUrl);
    expect(missionDecreeUrl(mission(null))).toBeNull();
    expect(missionDecreeUrl(mission('javascript:alert(1)'))).toBeNull();
    expect(
      missionDecreeUrl({ ...mission(fin.sourceUrl), decision: 'fin_sourcee' }),
    ).toBeNull();
  });

  it('buildMissionDecreeLinks : un lien par mandat, sans entrée pour les mandats sans source', () => {
    const links = buildMissionDecreeLinks([
      mission(fin.sourceUrl),
      {
        mandateId: 'm2',
        decision: 'mission_validee',
        sourceUrl: null,
        missionSubject: null,
      },
      {
        mandateId: 'm3',
        decision: 'information_fausse',
        sourceUrl: fin.sourceUrl,
        missionSubject: null,
      },
    ]);
    expect([...links.keys()]).toEqual(['m1']);
    expect(links.get('m1')).toBe(fin.sourceUrl);
  });

  it('aucune note pour mission_validee, même avec une source (#488 inchangé)', () => {
    expect(
      buildOfficialNotes([{ ...fin, decision: 'mission_validee' }]),
    ).toEqual([]);
  });

  it('la requête de la fiche lit mission_validee en plus de la note', () => {
    expect(OFFICIAL_QUERY_DECISIONS).toEqual([
      'information_fausse',
      'fin_sourcee',
      'mission_validee',
    ]);
  });
});

describe('fiche élu : note corrective (#488)', () => {
  const page = read('pages/elus/[slug]/index.astro');

  it('lit mandate_corrections pour les décisions de la note et la mission, mandats erronés compris', () => {
    expect(page).toContain('.from(mandateCorrections)');
    expect(page).toContain(
      'inArray(mandateCorrections.decision, [...OFFICIAL_QUERY_DECISIONS])',
    );
    expect(page).toContain('eq(mandates.officialId, officialId)');
  });

  it('affiche la note avec un libellé et une icône (pas la couleur seule)', () => {
    expect(page).toContain('id="note-corrective"');
    expect(page).toContain('Note corrective');
    expect(page).toContain('fa-circle-info');
    expect(page).toContain('Source de la correction');
  });

  it('garde la fiche publique quand tous les mandats sont erronés (décision du 16/12/2026)', () => {
    expect(page).toContain('noPublicMandate');
    expect(page).toContain('${mandates.erroneous} = true');
    // La 404 (#551) ne vise que les élus sans mandat du tout.
    expect(page).toContain('if (!primaryMandateRow) {');
    expect(page).toContain("return Astro.rewrite('/404');");
  });

  it('la liste des mandats reste filtrée sur erroneous = false', () => {
    expect(page).toContain('eq(mandates.erroneous, false)');
  });

  it('lien de décret (#536, #538) : rendu par DecreeLink, un lien par mandat, sans couleur seule', () => {
    // Le choix du lien (decree_url, puis repli #536) est fait par lib/decree-link.ts.
    expect(page).toContain('buildDecreeLinks(');
    expect(page).toContain('decreeLinks.get(m.id)');
    expect(page).toContain('decreeUrl: mandates.decreeUrl');
    expect(page).toContain('<DecreeLink ');
    expect(page).not.toContain('Décret de mission</span>');
    // Attributs du lien : externe, sûr, souligné, nouvel onglet annoncé (#693).
    const link = read('components/DecreeLink.astro');
    expect(link).toContain('fa-arrow-up-right-from-square');
    expect(link).toContain("(s'ouvre dans un nouvel onglet)");
    expect(link).toContain('text-indigo-600 underline hover:text-indigo-800');
    expect(link).toMatch(/target="_blank"\s+rel="noopener noreferrer"/);
    expect(link).toContain('text-xs');
  });
});

describe('/gouvernement : note corrective (#488)', () => {
  const page = read('pages/gouvernement.astro');

  it('lit les décisions des types gouvernementaux et affiche la note de bas de page', () => {
    expect(page).toContain('.from(mandateCorrections)');
    expect(page).toContain(
      'inArray(mandateCorrections.previousType, [...GOVERNMENT_MANDATE_TYPES])',
    );
    expect(page).toContain(
      'buildGovernmentNotes(corrections, correctionDetails)',
    );
    expect(page).toContain('id="note-corrective"');
    expect(page).toContain('fa-circle-info');
    expect(page).toContain('Note corrective');
  });

  it('exclut mission_validee des deux lectures : information_fausse et fin_sourcee seules (#527)', () => {
    const occurrences =
      page.split(
        'inArray(mandateCorrections.decision, [...GOVERNMENT_NOTE_DECISIONS])',
      ).length - 1;
    expect(occurrences).toBe(2);
    expect(page).not.toContain("'mission_validee'");
  });

  it('une lecture des corrections en échec ne masque pas la liste', () => {
    expect(page).toContain(
      "'[gouvernement] lecture des corrections impossible'",
    );
  });

  it('liste les mandats corrigés par une lecture jointe, séparée du décompte (#519)', () => {
    // Chaîne coupée : le garde-fou de tests/mandates-erroneous-filter.test.ts
    // repère les lectures de `mandates` par motif et ne doit pas voir ce fichier.
    expect(page).toContain(
      '.innerJoin(' +
        'mandates, eq(mandates.id, mandateCorrections.mandateId))',
    );
    expect(page).toContain(
      '.innerJoin(officials, eq(officials.id, mandates.officialId))',
    );
    expect(page).toContain(
      'buildGovernmentNotes(corrections, correctionDetails)',
    );
    expect(page).toContain(
      "'[gouvernement] lecture de la liste des corrections impossible'",
    );
    expect(page).toContain('item.decisionLabel');
    expect(page).toContain('item.href');
  });

  it("l'introduction annonce l'ordre : alphabétique, Premier ministre en premier (#519)", () => {
    expect(page).toContain(
      'Les ministères sont classés par ordre alphabétique, le Premier ministre faisant exception : il figure en premier.',
    );
  });
});

describe('objet de la mission (#546, lot 3)', () => {
  const mission = (
    missionSubject: string | null,
    mandateId = 'm1',
  ): MissionDecreeRow => ({
    mandateId,
    decision: 'mission_validee',
    sourceUrl: null,
    missionSubject,
  });

  it('missionSubjectText : l objet d une mission validée, sans espaces en bord', () => {
    expect(missionSubjectText(mission("  l'application de la laïcité  "))).toBe(
      "l'application de la laïcité",
    );
  });

  it('missionSubjectText : null sans objet, objet vide ou blanc (rien d inventé)', () => {
    expect(missionSubjectText(mission(null))).toBeNull();
    expect(missionSubjectText(mission(''))).toBeNull();
    expect(missionSubjectText(mission('   '))).toBeNull();
  });

  it('missionSubjectText : null pour une autre décision, même avec un objet', () => {
    expect(
      missionSubjectText({
        decision: 'fin_sourcee',
        missionSubject: 'un objet',
      }),
    ).toBeNull();
  });

  it('missionSubjectText : caractères HTML renvoyés tels quels (l affichage les échappe)', () => {
    expect(missionSubjectText(mission('<b>Mission</b> & "suite"'))).toBe(
      '<b>Mission</b> & "suite"',
    );
  });

  it('buildMissionSubjects : un objet par mandat, sans entrée pour les mandats sans objet', () => {
    const subjects = buildMissionSubjects([
      mission('Objet A', 'm1'),
      mission(null, 'm2'),
      { ...mission('Objet C', 'm3'), decision: 'information_fausse' },
    ]);
    expect([...subjects.entries()]).toEqual([['m1', 'Objet A']]);
  });
});
