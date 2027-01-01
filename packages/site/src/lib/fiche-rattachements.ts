/**
 * Liens de rattachement de la fiche élu (#646) : commune (maire, adjoint,
 * conseiller municipal) et département (tous les élus rattachés à un département),
 * et le fil d'Ariane qui en découle. Choix purs ici ; une seule lecture base,
 * `loadCommunesPourFiche`, pour toutes les communes de la fiche.
 *
 * Règles :
 * - un lien vers une commune n'existe que si la ligne `communes` existe, de
 *   type `commune` et active ; sinon rien (la fiche reste identique) ;
 * - pas de commune pour les conseillers d'arrondissement (le code est celui de
 *   la ville), les conseillers communautaires et régionaux, les Français de
 *   l'étranger : aucun lien faux ;
 * - le département d'un élu local vient de sa commune (`department_code`) ;
 *   celui d'un parlementaire ou d'un conseiller départemental, du libellé du
 *   mandat (`departementSlugFromLabel`). Pas de lien pour un libellé sans page
 *   (Alsace « Collectivité Européenne d'Alsace », Français de l'étranger) ;
 * - le fil d'Ariane visible n'apparaît que s'il a un échelon intermédiaire
 *   (département ou commune) : sinon la fiche garde son JSON-LD d'origine.
 *
 * Appelants : pages/elus/[slug]/index.astro ; tests : fiche-rattachements.test.ts.
 */
import { and, eq, inArray } from 'drizzle-orm';
import {
  DEPARTEMENT_PAGE_NAMES,
  buildDepartementSlug,
  communeHref,
  communes,
  departementHref,
  departementSlugFromLabel,
  parseDepartementSlug,
} from '@elupedia/shared';
import { getDb } from './db.js';
import { isUndefinedTable } from './departement-data.js';

/** Rôles qui rattachent l'élu à une commune, par ordre de préférence. */
const ROLES_COMMUNE = [
  'maire',
  'adjoint_maire',
  'conseiller_municipal',
] as const;
/** Rôles rattachés à un département par le libellé du mandat. */
const ROLES_DEPARTEMENT = [
  'depute',
  'senateur',
  'conseiller_departemental',
] as const;

export interface RattachementMandat {
  type: string;
  communeCode: string | null;
  department: string | null;
  /** Date de fin (vide si en cours). */
  endDate: string | Date | null;
}

export interface CommuneFiche {
  codeInsee: string;
  name: string;
  slug: string;
  departmentCode: string | null;
}

export interface LienFiche {
  name: string;
  href: string;
}

export interface Rattachements {
  commune: LienFiche | null;
  departement: LienFiche | null;
}

function enCours(m: RattachementMandat): boolean {
  return m.endDate === null || m.endDate === undefined || m.endDate === '';
}

/** Codes INSEE des mandats communaux de la fiche (pour la requête groupée). */
export function codesCommunesFiche(
  mandats: readonly RattachementMandat[],
): string[] {
  const codes = new Set<string>();
  for (const m of mandats) {
    if (
      m.communeCode &&
      (ROLES_COMMUNE as readonly string[]).includes(m.type)
    ) {
      codes.add(m.communeCode);
    }
  }
  return [...codes];
}

/** Commune de la fiche : mandat en cours d'abord, puis rôle le plus élevé. */
export function choisirCommune(
  mandats: readonly RattachementMandat[],
  communesLues: ReadonlyMap<string, CommuneFiche>,
): CommuneFiche | null {
  const candidats = mandats
    .filter(
      (m) =>
        (ROLES_COMMUNE as readonly string[]).includes(m.type) &&
        m.communeCode !== null &&
        communesLues.has(m.communeCode),
    )
    .sort(
      (a, b) =>
        Number(enCours(b)) - Number(enCours(a)) ||
        ROLES_COMMUNE.indexOf(a.type as (typeof ROLES_COMMUNE)[number]) -
          ROLES_COMMUNE.indexOf(b.type as (typeof ROLES_COMMUNE)[number]),
    );
  const premier = candidats[0];
  return premier ? communesLues.get(premier.communeCode!)! : null;
}

/** Rattachements de la fiche : commune (si la page existe) et département. */
export function rattachementsFiche(
  mandats: readonly RattachementMandat[],
  communesLues: ReadonlyMap<string, CommuneFiche>,
): Rattachements {
  const commune = choisirCommune(mandats, communesLues);
  if (commune) {
    const nom = commune.departmentCode
      ? DEPARTEMENT_PAGE_NAMES[commune.departmentCode]
      : undefined;
    return {
      commune: { name: commune.name, href: communeHref(commune.slug) },
      departement:
        commune.departmentCode && nom
          ? {
              name: nom,
              href: departementHref(
                buildDepartementSlug(commune.departmentCode),
              ),
            }
          : null,
    };
  }

  const candidats = mandats
    .filter(
      (m) =>
        (ROLES_DEPARTEMENT as readonly string[]).includes(m.type) &&
        m.department,
    )
    .sort((a, b) => Number(enCours(b)) - Number(enCours(a)));
  for (const m of candidats) {
    const slug = departementSlugFromLabel(m.department!);
    const lu = slug ? parseDepartementSlug(slug) : null;
    if (slug && lu) {
      return {
        commune: null,
        departement: {
          name: DEPARTEMENT_PAGE_NAMES[lu.code]!,
          href: departementHref(slug),
        },
      };
    }
  }
  return { commune: null, departement: null };
}

/**
 * Une seule requête pour toutes les communes de la fiche : actives et de type
 * `commune`. Table absente (avant ingestion) ou erreur : aucune commune, la
 * fiche s'affiche comme avant.
 */
export async function loadCommunesPourFiche(
  codes: readonly string[],
  db: ReturnType<typeof getDb> = getDb(),
): Promise<Map<string, CommuneFiche>> {
  if (codes.length === 0) return new Map();
  try {
    const lignes = await db
      .select({
        codeInsee: communes.codeInsee,
        name: communes.name,
        slug: communes.slug,
        departmentCode: communes.departmentCode,
      })
      .from(communes)
      .where(
        and(
          inArray(communes.codeInsee, [...codes]),
          eq(communes.type, 'commune'),
          eq(communes.isActive, true),
        ),
      );
    return new Map(lignes.map((l) => [l.codeInsee, l]));
  } catch (e) {
    if (!isUndefinedTable(e))
      console.error('[fiche] lecture des communes impossible', e);
    return new Map();
  }
}
