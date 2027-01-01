/**
 * Lecture du Code officiel géographique (COG) de l'Insee, millésime annuel
 * (#642). Aucune écriture en base.
 *
 * Source : fichiers CSV de la page « Code officiel géographique » de l'Insee
 * (article 8740222 pour le millésime 2026), licence Ouverte 2.0 (voir
 * docs/DATA-LICENSES.md). Fichiers lus :
 * - `v_commune_<m>.csv` : communes métropole et DOM, communes déléguées (COMD),
 *   associées (COMA), arrondissements municipaux (ARM). Clé : COM. Parent :
 *   COMPARENT (commune mère). Encodé en UTF-8 selon l'Insee.
 * - `v_commune_comer_<m>.csv` : communes des collectivités d'outre-mer
 *   (absentes du fichier précédent). Clé : COM_COMER.
 * - `v_departement_<m>.csv` et `v_region_<m>.csv` : libellés des niveaux
 *   supérieurs, joints par code.
 *
 * Contrat : les en-têtes doivent être exactement ceux attendus, sinon
 * `parseCogFiles` lève une erreur (pas d'écriture sur un format inconnu). Les
 * codes sont gardés en chaînes (« 01001 », « 2A004 »). Un fichier tronqué
 * est refusé par un seuil minimal de communes.
 *
 * Appelants : run-communes.ts (via fetchCogFiles puis parseCogFiles).
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  COG_TYPECOM_TO_COMMUNE_TYPE,
  isCommuneCode,
  type CommuneType,
} from '@elupedia/shared';

export const COG_SOURCE_NAME = 'Insee - Code officiel géographique';
export const COG_LICENCE = 'Licence Ouverte 2.0 (Etalab)';
/** Millésime par défaut de la commande. */
export const COG_DEFAULT_MILLESIME = 2026;
/**
 * Identifiant de l'article Insee par millésime. Un millésime absent d'ici
 * exige `--dir` (fichiers déjà téléchargés) : pas d'URL devinée.
 */
export const COG_ARTICLE_IDS: Readonly<Record<number, string>> = {
  2026: '8740222',
};
/** Seuil de sanité : en dessous, le fichier communes est jugé tronqué. */
export const COG_MIN_COMMUNES = 30_000;

export const COMMUNE_HEADER = [
  'TYPECOM',
  'COM',
  'REG',
  'DEP',
  'CTCD',
  'ARR',
  'TNCC',
  'NCC',
  'NCCENR',
  'LIBELLE',
  'CAN',
  'COMPARENT',
];
export const COMER_HEADER = [
  'COM_COMER',
  'TNCC',
  'NCC',
  'NCCENR',
  'LIBELLE',
  'NATURE_ZONAGE',
  'COMER',
  'LIBELLE_COMER',
];
export const DEPARTEMENT_HEADER = [
  'DEP',
  'REG',
  'CHEFLIEU',
  'TNCC',
  'NCC',
  'NCCENR',
  'LIBELLE',
];
export const REGION_HEADER = [
  'REG',
  'CHEFLIEU',
  'TNCC',
  'NCC',
  'NCCENR',
  'LIBELLE',
];

/** Noms de fichiers du millésime `m`, par clé logique. */
export function cogFileName(key: CogFileKey, millesime: number): string {
  return `${COG_FILE_PREFIX[key]}_${millesime}.csv`;
}

export type CogFileKey = 'commune' | 'comer' | 'departement' | 'region';

const COG_FILE_PREFIX: Record<CogFileKey, string> = {
  commune: 'v_commune',
  comer: 'v_commune_comer',
  departement: 'v_departement',
  region: 'v_region',
};

/** URL de téléchargement d'un fichier du COG, ou erreur si le millésime est inconnu. */
export function cogFileUrl(key: CogFileKey, millesime: number): string {
  const articleId = COG_ARTICLE_IDS[millesime];
  if (!articleId) {
    throw new Error(
      `Millésime ${millesime} sans article Insee connu : fournir --dir avec les fichiers COG`,
    );
  }
  return `https://www.insee.fr/fr/statistiques/fichier/${articleId}/${cogFileName(key, millesime)}`;
}

/** Page d'information Insee du millésime (provenance). */
export function cogArticleUrl(millesime: number): string | null {
  const articleId = COG_ARTICLE_IDS[millesime];
  return articleId ? `https://www.insee.fr/fr/information/${articleId}` : null;
}

/** Texte brut des quatre fichiers, avec leur empreinte pour la provenance. */
export interface CogRawFile {
  key: CogFileKey;
  fileName: string;
  text: string;
}

/** Une commune prête à écrire (avant comparaison avec la base). */
export interface CogCommune {
  codeInsee: string;
  type: CommuneType;
  /** Libellé officiel (LIBELLE), avec article. */
  name: string;
  /** Nom servant au slug (NCCENR, sans article). */
  slugName: string;
  departmentCode: string;
  departmentName: string;
  regionCode: string | null;
  regionName: string | null;
  parentCode: string | null;
}

export interface CogReferential {
  millesime: number;
  communes: CogCommune[];
  /** Nombre de communes par type, pour le journal. */
  countsByType: Record<CommuneType, number>;
  /** Lignes de v_commune_comer hors commune (CIR, DIS, CDM, CPT), par nature. */
  excludedComerByNature: Record<string, number>;
}

/**
 * Lit un CSV (séparateur virgule, guillemets doubles, « "" » échappé, BOM
 * et CRLF tolérés). Les lignes vides sont ignorées. Lève si un guillemet
 * reste ouvert.
 */
export function parseCsv(text: string): string[][] {
  const src = text.startsWith('\uFEFF') ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\r') {
      // ignoré : le saut de ligne suit
    } else if (c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += c;
    }
  }
  if (inQuotes) {
    throw new Error('CSV COG : guillemet non fermé');
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => !(r.length === 1 && r[0] === ''));
}

function assertHeader(
  actual: readonly string[] | undefined,
  expected: readonly string[],
  label: string,
): void {
  if (!actual || actual.length !== expected.length) {
    throw new Error(
      `${label} : en-tête inattendu (${actual?.length ?? 0} colonnes, ${expected.length} attendues)`,
    );
  }
  expected.forEach((name, i) => {
    if (actual[i] !== name) {
      throw new Error(
        `${label} : colonne ${i + 1} « ${actual[i]} » au lieu de « ${name} »`,
      );
    }
  });
}

function requireField(
  value: string | undefined,
  label: string,
  line: number,
): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed) {
    throw new Error(`${label} ligne ${line} : champ vide`);
  }
  return trimmed;
}

/** Table département : code (DEP) vers libellé. */
export function parseDepartementCsv(text: string): Map<string, string> {
  const rows = parseCsv(text);
  assertHeader(rows[0], DEPARTEMENT_HEADER, 'v_departement');
  const names = new Map<string, string>();
  rows.slice(1).forEach((r, i) => {
    const line = i + 2;
    if (r.length !== DEPARTEMENT_HEADER.length) {
      throw new Error(`v_departement ligne ${line} : ${r.length} colonnes`);
    }
    const code = requireField(r[0], 'v_departement DEP', line);
    if (!/^(?:\d{2,3}|2[AB])$/.test(code)) {
      throw new Error(
        `v_departement ligne ${line} : code « ${code} » inattendu`,
      );
    }
    if (names.has(code)) {
      throw new Error(`v_departement : code ${code} en double`);
    }
    names.set(code, requireField(r[6], 'v_departement LIBELLE', line));
  });
  return names;
}

/** Table région : code (REG) vers libellé. */
export function parseRegionCsv(text: string): Map<string, string> {
  const rows = parseCsv(text);
  assertHeader(rows[0], REGION_HEADER, 'v_region');
  const names = new Map<string, string>();
  rows.slice(1).forEach((r, i) => {
    const line = i + 2;
    if (r.length !== REGION_HEADER.length) {
      throw new Error(`v_region ligne ${line} : ${r.length} colonnes`);
    }
    const code = requireField(r[0], 'v_region REG', line);
    if (!/^\d{2}$/.test(code)) {
      throw new Error(`v_region ligne ${line} : code « ${code} » inattendu`);
    }
    if (names.has(code)) {
      throw new Error(`v_region : code ${code} en double`);
    }
    names.set(code, requireField(r[5], 'v_region LIBELLE', line));
  });
  return names;
}

interface RawCommune {
  codeInsee: string;
  type: CommuneType;
  name: string;
  slugName: string;
  departmentCode: string;
  /** Renseigné pour les communes d'outre-mer (LIBELLE_COMER), sinon lu dans v_departement. */
  departmentName: string | null;
  regionCode: string;
  parentCode: string | null;
}

/** Fichier `v_commune` : communes de métropole et DOM, et leurs démembrements. */
export function parseCommuneCsv(text: string): RawCommune[] {
  const rows = parseCsv(text);
  assertHeader(rows[0], COMMUNE_HEADER, 'v_commune');
  const out: RawCommune[] = [];
  const seen = new Set<string>();
  rows.slice(1).forEach((r, i) => {
    const line = i + 2;
    if (r.length !== COMMUNE_HEADER.length) {
      throw new Error(`v_commune ligne ${line} : ${r.length} colonnes`);
    }
    const typecom = requireField(r[0], 'v_commune TYPECOM', line);
    const type = COG_TYPECOM_TO_COMMUNE_TYPE[typecom];
    if (!type) {
      throw new Error(
        `v_commune ligne ${line} : TYPECOM « ${typecom} » inconnu`,
      );
    }
    const codeInsee = requireField(r[1], 'v_commune COM', line);
    if (!isCommuneCode(codeInsee)) {
      throw new Error(
        `v_commune ligne ${line} : code « ${codeInsee} » invalide`,
      );
    }
    // Un même code peut être une commune et une déléguée (584 cas) : la clé est (TYPECOM, COM).
    if (seen.has(`${typecom}|${codeInsee}`)) {
      throw new Error(`v_commune : ${typecom} ${codeInsee} en double`);
    }
    seen.add(`${typecom}|${codeInsee}`);
    const parentRaw = (r[11] ?? '').trim();
    if (type === 'commune') {
      if (parentRaw !== '') {
        throw new Error(
          `v_commune ligne ${line} : commune avec COMPARENT renseigné`,
        );
      }
    } else if (!isCommuneCode(parentRaw)) {
      throw new Error(
        `v_commune ligne ${line} : ${type} sans commune mère valide`,
      );
    }
    out.push({
      codeInsee,
      type,
      name: requireField(r[9], 'v_commune LIBELLE', line),
      slugName: requireField(r[8], 'v_commune NCCENR', line),
      // COMD et COMA : DEP et REG vides dans le COG, lus sur la commune mère (voir buildCogReferential).
      departmentCode:
        type === 'commune' || type === 'arrondissement_municipal'
          ? requireField(r[3], 'v_commune DEP', line)
          : (r[3] ?? '').trim(),
      departmentName: null,
      regionCode:
        type === 'commune' || type === 'arrondissement_municipal'
          ? requireField(r[2], 'v_commune REG', line)
          : (r[2] ?? '').trim(),
      parentCode: type === 'commune' ? null : parentRaw,
    });
  });
  // La commune mère doit être une commune du même fichier.
  const communeCodes = new Set(
    out.filter((c) => c.type === 'commune').map((c) => c.codeInsee),
  );
  for (const c of out) {
    if (c.parentCode && !communeCodes.has(c.parentCode)) {
      throw new Error(
        `v_commune : commune mère ${c.parentCode} absente (code ${c.codeInsee})`,
      );
    }
  }
  return out;
}

/**
 * Natures de zonage connues dans v_commune_comer. Seule `COM` est une commune
 * (importée) ; les autres sont des circonscriptions (CIR), districts des TAAF
 * (DIS), un condominium (CDM) et Clipperton (CPT) : exclues, comptées au journal.
 */
export const COMER_NATURES_KNOWN = ['COM', 'CIR', 'CPT', 'DIS', 'CDM'] as const;

export interface ComerParseResult {
  communes: RawCommune[];
  excludedByNature: Record<string, number>;
}

/** Fichier `v_commune_comer` : communes des collectivités d'outre-mer. */
export function parseComerCsv(text: string): ComerParseResult {
  const rows = parseCsv(text);
  assertHeader(rows[0], COMER_HEADER, 'v_commune_comer');
  const out: RawCommune[] = [];
  const excludedByNature: Record<string, number> = {};
  const seen = new Set<string>();
  rows.slice(1).forEach((r, i) => {
    const line = i + 2;
    if (r.length !== COMER_HEADER.length) {
      throw new Error(`v_commune_comer ligne ${line} : ${r.length} colonnes`);
    }
    const nature = requireField(r[5], 'v_commune_comer NATURE_ZONAGE', line);
    if (!(COMER_NATURES_KNOWN as readonly string[]).includes(nature)) {
      throw new Error(
        `v_commune_comer ligne ${line} : nature « ${nature} » inconnue`,
      );
    }
    if (nature !== 'COM') {
      excludedByNature[nature] = (excludedByNature[nature] ?? 0) + 1;
      return;
    }
    const codeInsee = requireField(r[0], 'v_commune_comer COM_COMER', line);
    if (!isCommuneCode(codeInsee)) {
      throw new Error(
        `v_commune_comer ligne ${line} : code « ${codeInsee} » invalide`,
      );
    }
    if (seen.has(codeInsee)) {
      throw new Error(`v_commune_comer : code ${codeInsee} en double`);
    }
    seen.add(codeInsee);
    const comer = requireField(r[6], 'v_commune_comer COMER', line);
    if (!/^[0-9]{3}$/.test(comer)) {
      throw new Error(
        `v_commune_comer ligne ${line} : COMER « ${comer} » inattendu`,
      );
    }
    out.push({
      codeInsee,
      type: 'commune',
      name: requireField(r[4], 'v_commune_comer LIBELLE', line),
      slugName: requireField(r[3], 'v_commune_comer NCCENR', line),
      departmentCode: comer,
      departmentName: requireField(r[7], 'v_commune_comer LIBELLE_COMER', line),
      regionCode: '',
      parentCode: null,
    });
  });
  return { communes: out, excludedByNature };
}

/**
 * Assemble le référentiel à partir des quatre fichiers. Vérifie la jointure
 * (chaque département et région d'une commune doit figurer dans sa table),
 * qu'une commune d'outre-mer n'apparaît pas aussi dans le fichier principal,
 * et le seuil minimal de communes. Lève une erreur sinon.
 */
export function buildCogReferential(input: {
  millesime: number;
  communeText: string;
  comerText: string;
  departementText: string;
  regionText: string;
  minCommunes?: number;
}): CogReferential {
  const metropole = parseCommuneCsv(input.communeText);
  const comerParsed = parseComerCsv(input.comerText);
  const comer = comerParsed.communes;
  const departements = parseDepartementCsv(input.departementText);
  const regions = parseRegionCsv(input.regionText);

  const comerCodes = new Set(comer.map((c) => c.codeInsee));
  for (const c of metropole) {
    if (comerCodes.has(c.codeInsee)) {
      throw new Error(
        `Code ${c.codeInsee} présent dans v_commune et v_commune_comer`,
      );
    }
  }

  // Département et région d'une déléguée ou associée : ceux de sa commune mère.
  const communeByCode = new Map(
    [...metropole, ...comer]
      .filter((r) => r.type === 'commune')
      .map((r) => [r.codeInsee, r]),
  );
  const communes: CogCommune[] = [];
  for (const own of [...metropole, ...comer]) {
    const raw =
      own.departmentCode === '' && own.parentCode
        ? {
            ...own,
            departmentCode:
              communeByCode.get(own.parentCode)?.departmentCode ?? '',
            regionCode: communeByCode.get(own.parentCode)?.regionCode ?? '',
          }
        : own;
    const isComer = comerCodes.has(raw.codeInsee);
    let departmentName = raw.departmentName;
    let regionName: string | null = null;
    if (!isComer) {
      departmentName = departements.get(raw.departmentCode) ?? null;
      if (departmentName === null) {
        throw new Error(
          `Département ${raw.departmentCode} absent de v_departement (code ${raw.codeInsee})`,
        );
      }
      regionName = regions.get(raw.regionCode) ?? null;
      if (regionName === null) {
        throw new Error(
          `Région ${raw.regionCode} absente de v_region (code ${raw.codeInsee})`,
        );
      }
    }
    communes.push({
      codeInsee: raw.codeInsee,
      type: raw.type,
      name: raw.name,
      slugName: raw.slugName,
      departmentCode: raw.departmentCode,
      departmentName: departmentName!,
      regionCode: isComer ? null : raw.regionCode,
      regionName,
      parentCode: raw.parentCode,
    });
  }

  const countsByType: Record<CommuneType, number> = {
    commune: 0,
    commune_deleguee: 0,
    commune_associee: 0,
    arrondissement_municipal: 0,
  };
  for (const c of communes) countsByType[c.type] += 1;
  const minCommunes = input.minCommunes ?? COG_MIN_COMMUNES;
  if (countsByType.commune < minCommunes) {
    throw new Error(
      `v_commune : ${countsByType.commune} communes, moins que le seuil ${minCommunes} (fichier tronqué ?)`,
    );
  }
  return {
    millesime: input.millesime,
    communes,
    countsByType,
    excludedComerByNature: comerParsed.excludedByNature,
  };
}

/**
 * Lit les quatre fichiers depuis un dossier local (`--dir`) ou les télécharge
 * depuis l'Insee. Retourne le texte brut de chacun, sans interprétation.
 */
export async function fetchCogFiles(
  millesime: number,
  options: { dir?: string; fetchFn?: typeof fetch } = {},
): Promise<CogRawFile[]> {
  const keys: CogFileKey[] = ['commune', 'comer', 'departement', 'region'];
  const out: CogRawFile[] = [];
  for (const key of keys) {
    const fileName = cogFileName(key, millesime);
    if (options.dir) {
      const text = await readFile(join(options.dir, fileName), 'utf-8');
      out.push({ key, fileName, text });
      continue;
    }
    const url = cogFileUrl(key, millesime);
    const fetchFn = options.fetchFn ?? fetch;
    const response = await fetchFn(url);
    if (!response.ok) {
      throw new Error(
        `Téléchargement COG ${fileName} : HTTP ${response.status}`,
      );
    }
    out.push({ key, fileName, text: await response.text() });
  }
  return out;
}

/** Point d'entrée de lecture : fichiers bruts vers référentiel validé. */
export function parseCogFiles(
  millesime: number,
  files: CogRawFile[],
): CogReferential {
  const byKey = new Map(files.map((f) => [f.key, f.text]));
  const get = (key: CogFileKey): string => {
    const text = byKey.get(key);
    if (text === undefined) {
      throw new Error(`Fichier COG manquant : ${cogFileName(key, millesime)}`);
    }
    return text;
  };
  return buildCogReferential({
    millesime,
    communeText: get('commune'),
    comerText: get('comer'),
    departementText: get('departement'),
    regionText: get('region'),
  });
}
