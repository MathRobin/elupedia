/**
 * Tests de la lecture du COG (#642). Fichiers fictifs en mémoire : noms et
 * codes inventés (hors 2A/2B, 97x, 98x, qui testent la forme des codes).
 */
import { describe, it, expect } from 'vitest';
import {
  buildCogReferential,
  cogFileName,
  cogFileUrl,
  COMER_HEADER,
  COMMUNE_HEADER,
  DEPARTEMENT_HEADER,
  parseComerCsv,
  parseCommuneCsv,
  parseCogFiles,
  parseCsv,
  parseDepartementCsv,
  parseRegionCsv,
  REGION_HEADER,
  fetchCogFiles,
} from './insee-cog.js';

const communeHeader = COMMUNE_HEADER.map((h) => `"${h}"`).join(',');
const comerHeader = COMER_HEADER.map((h) => `"${h}"`).join(',');
const depHeader = DEPARTEMENT_HEADER.map((h) => `"${h}"`).join(',');
const regHeader = REGION_HEADER.map((h) => `"${h}"`).join(',');

const communeLines = [
  '"COM","01001","84","01","01D","012","5","EXEMPLE UN","Exemple-Un","L\'Exemple-Un","0108",""',
  '"COM","2A004","94","2A","20R","000","1","AJACCIO FICTIF","Ajaccio-Fictif","Ajaccio-Fictif","2A01",""',
  '"COM","01004","84","01","01D","011","1","EXEMPLE DEUX","Exemple-Deux","Exemple-Deux","0101",""',
  '"COMD","01005","84","01","01D","011","1","EXEMPLE TROIS","Exemple-Trois","Exemple-Trois","0101","01004"',
  '"ARM","75101","11","75","75C","751","0","PARIS 1ER ARRONDISSEMENT","Paris-1er-Arrondissement","Paris 1er Arrondissement","7501","75056"',
];
const communeCsv = [communeHeader, ...communeLines].join('\n');
// Le fichier principal ne porte pas de commune mère 75056 : on l'ajoute pour le test ARM.
const communeCsvWithParis = [
  communeHeader,
  ...communeLines.slice(0, 4),
  '"COM","75056","11","75","75C","751","0","PARIS","Paris","Paris","7501",""',
  communeLines[4],
].join('\n');

const comerCsv = [
  comerHeader,
  '"97501","0","MIQUELON FICTIF","Miquelon-Fictif","Miquelon-Fictif","COM","975","Collectivite Fictive"',
].join('\n');
const depCsv = [
  depHeader,
  '"01","84","01053","5","AIN","Ain","Ain"',
  '"2A","94","2A004","5","CORSE-DU-SUD","Corse-du-Sud","Corse-du-Sud"',
  '"75","11","75056","5","PARIS","Paris","Paris"',
].join('\n');
const regCsv = [
  regHeader,
  '"84","84000","3","AUVERGNE","Auvergne","Auvergne"',
  '"94","20000","3","CORSE","Corse","Corse"',
  '"11","75000","3","ILE-DE-FRANCE","Ile-de-France","Île-de-France"',
].join('\n');

describe('parseCsv', () => {
  it('gère guillemets, virgules internes et guillemets doublés', () => {
    expect(parseCsv('"a","b,c","d ""e"""\r\n1,2,3\r\n')).toEqual([
      ['a', 'b,c', 'd "e"'],
      ['1', '2', '3'],
    ]);
  });

  it('retire le BOM et les lignes vides', () => {
    expect(parseCsv('\uFEFFx,y\n\n1,2\n')).toEqual([
      ['x', 'y'],
      ['1', '2'],
    ]);
  });

  it('lève sur un guillemet non fermé', () => {
    expect(() => parseCsv('"abc,def\n')).toThrow(/guillemet non fermé/);
  });
});

describe('parseCommuneCsv', () => {
  it('garde les codes en chaînes et le type COG', () => {
    const rows = parseCommuneCsv(communeCsvWithParis);
    const byCode = new Map(rows.map((r) => [r.codeInsee, r]));
    expect(byCode.get('01001')).toMatchObject({
      type: 'commune',
      departmentCode: '01',
      regionCode: '84',
      parentCode: null,
    });
    expect(byCode.get('2A004')?.departmentCode).toBe('2A');
    expect(byCode.get('01004')?.type).toBe('commune');
    expect(byCode.get('75101')).toMatchObject({
      type: 'arrondissement_municipal',
      parentCode: '75056',
    });
    expect(byCode.get('01005')).toMatchObject({
      type: 'commune_deleguee',
      parentCode: '01004',
    });
  });

  it('refuse un en-tête modifié', () => {
    const bad = communeCsv.replace('"TYPECOM"', '"TYPE"');
    expect(() => parseCommuneCsv(bad)).toThrow(/en-tête inattendu|colonne 1/);
  });

  it('refuse un TYPECOM inconnu', () => {
    const bad = [
      communeHeader,
      '"XXX","01001","84","01","01D","012","5","A","A","A","0108",""',
    ].join('\n');
    expect(() => parseCommuneCsv(bad)).toThrow(/TYPECOM « XXX » inconnu/);
  });

  it('refuse un code invalide', () => {
    const bad = [
      communeHeader,
      '"COM","1001","84","01","01D","012","5","A","A","A","0108",""',
    ].join('\n');
    expect(() => parseCommuneCsv(bad)).toThrow(/code « 1001 » invalide/);
  });

  it('refuse une commune déléguée sans commune mère', () => {
    const bad = [
      communeHeader,
      '"COM","01001","84","01","01D","012","5","A","A","A","0108",""',
      '"COMD","01002","84","01","01D","012","5","B","B","B","0108",""',
    ].join('\n');
    expect(() => parseCommuneCsv(bad)).toThrow(/sans commune mère valide/);
  });

  it('refuse une commune mère absente du fichier', () => {
    const bad = [
      communeHeader,
      '"COMD","01002","84","01","01D","012","5","B","B","B","0108","09999"',
    ].join('\n');
    expect(() => parseCommuneCsv(bad)).toThrow(/commune mère 09999 absente/);
  });

  it('accepte une commune et une déléguée qui partagent le même code', () => {
    const shared = [
      communeHeader,
      '"COM","01015","84","01","01D","011","1","ARBOYS","Arboys","Arboys","0104",""',
      '"COMD","01015","84","01","01D","011","1","ARBIGNIEU","Arbignieu","Arbignieu","","01015"',
    ].join('\n');
    const rows = parseCommuneCsv(shared);
    expect(rows.map((r) => r.type)).toEqual(['commune', 'commune_deleguee']);
  });

  it('refuse un code en double', () => {
    const bad = [
      communeHeader,
      ...communeLines.slice(0, 1),
      communeLines[0],
    ].join('\n');
    expect(() => parseCommuneCsv(bad)).toThrow(/en double/);
  });
});

describe('parseComerCsv, parseDepartementCsv, parseRegionCsv', () => {
  it("lit la collectivité d'outre-mer avec son libellé", () => {
    const [row] = parseComerCsv(comerCsv).communes;
    expect(row).toMatchObject({
      codeInsee: '97501',
      type: 'commune',
      departmentCode: '975',
      departmentName: 'Collectivite Fictive',
      parentCode: null,
    });
  });

  it('refuse une nature de zonage inconnue', () => {
    const bad = comerCsv.replace('"COM"', '"PAYS"');
    expect(() => parseComerCsv(bad)).toThrow(/nature « PAYS » inconnue/);
  });

  it('exclut les natures connues autres que COM et les compte', () => {
    const withDis = [
      comerHeader,
      comerCsv.split('\n')[1],
      '"98412","5","ARCHIPEL FICTIF","Archipel-Fictif","Archipel-Fictif","DIS","984","Terres"',
    ].join('\n');
    const parsed = parseComerCsv(withDis);
    expect(parsed.communes.map((c) => c.codeInsee)).toEqual(['97501']);
    expect(parsed.excludedByNature).toEqual({ DIS: 1 });
  });

  it('lit les libellés de département (2A compris) et de région', () => {
    expect(parseDepartementCsv(depCsv).get('2A')).toBe('Corse-du-Sud');
    expect(parseRegionCsv(regCsv).get('11')).toBe('Île-de-France');
  });

  it('refuse une table région au mauvais format', () => {
    expect(() => parseRegionCsv(depCsv)).toThrow(/en-tête inattendu/);
  });
});

describe('buildCogReferential et parseCogFiles', () => {
  const build = (f: { key: string; text: string }[]) => {
    const text = (k: string) => f.find((x) => x.key === k)!.text;
    return buildCogReferential({
      millesime: 2026,
      communeText: text('commune'),
      comerText: text('comer'),
      departementText: text('departement'),
      regionText: text('region'),
      minCommunes: 1,
    });
  };
  const files = (commune = communeCsvWithParis) => [
    { key: 'commune' as const, fileName: 'v_commune_2026.csv', text: commune },
    {
      key: 'comer' as const,
      fileName: 'v_commune_comer_2026.csv',
      text: comerCsv,
    },
    {
      key: 'departement' as const,
      fileName: 'v_departement_2026.csv',
      text: depCsv,
    },
    { key: 'region' as const, fileName: 'v_region_2026.csv', text: regCsv },
  ];

  it("joint départements et régions, et ajoute les communes d'outre-mer", () => {
    const ref = build(files());
    const byCode = new Map(ref.communes.map((c) => [c.codeInsee, c]));
    expect(byCode.get('01001')).toMatchObject({
      departmentName: 'Ain',
      regionName: 'Auvergne',
    });
    expect(byCode.get('2A004')).toMatchObject({
      departmentName: 'Corse-du-Sud',
      regionName: 'Corse',
    });
    expect(byCode.get('97501')).toMatchObject({
      departmentCode: '975',
      departmentName: 'Collectivite Fictive',
      regionCode: null,
      regionName: null,
    });
    // 4 COM de métropole et DOM, 1 COM d'outre-mer, 1 déléguée, 1 arrondissement
    expect(ref.countsByType).toEqual({
      commune: 5,
      commune_deleguee: 1,
      commune_associee: 0,
      arrondissement_municipal: 1,
    });
    expect(ref.communes).toHaveLength(7);
  });

  it('refuse un département absent de v_departement', () => {
    const shortDep = [
      depHeader,
      '"01","84","01053","5","AIN","Ain","Ain"',
    ].join('\n');
    expect(() =>
      buildCogReferential({
        millesime: 2026,
        communeText: communeCsvWithParis,
        comerText: comerCsv,
        departementText: shortDep,
        regionText: regCsv,
        minCommunes: 1,
      }),
    ).toThrow(/Département 2A absent/);
  });

  it('refuse un fichier tronqué sous le seuil de communes', () => {
    expect(() => parseCogFiles(2026, files())).toThrow(
      /moins que le seuil 30000/,
    );
  });

  it('refuse un fichier manquant', () => {
    expect(() => parseCogFiles(2026, files().slice(1))).toThrow(
      /Fichier COG manquant : v_commune_2026.csv/,
    );
  });
});

describe('URLs et noms de fichiers', () => {
  it("construit le nom et l'URL du millésime connu", () => {
    expect(cogFileName('commune', 2026)).toBe('v_commune_2026.csv');
    expect(cogFileUrl('comer', 2026)).toBe(
      'https://www.insee.fr/fr/statistiques/fichier/8740222/v_commune_comer_2026.csv',
    );
  });

  it('refuse un millésime sans article connu', () => {
    expect(() => cogFileUrl('commune', 2019)).toThrow(/fournir --dir/);
  });

  it('télécharge via fetchFn injectable et refuse une réponse en erreur', async () => {
    const seen: string[] = [];
    const okFetch = (async (url: string) => {
      seen.push(String(url));
      return new Response('x', { status: 200 });
    }) as unknown as typeof fetch;
    const files = await fetchCogFiles(2026, { fetchFn: okFetch });
    expect(files).toHaveLength(4);
    expect(seen[0]).toContain('/8740222/v_commune_2026.csv');

    const koFetch = (async () =>
      new Response('', { status: 503 })) as unknown as typeof fetch;
    await expect(fetchCogFiles(2026, { fetchFn: koFetch })).rejects.toThrow(
      /HTTP 503/,
    );
  });
});
