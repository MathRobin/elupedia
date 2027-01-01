/**
 * Liens de rattachement de la fiche élu (#646) : commune (maire, adjoint,
 * conseiller municipal) et département, et le fil d'Ariane qui en découle.
 * Choix purs ici ; une seule lecture base, `loadCommunesPourFiche`.
 *
 * Règles :
 * - seul le mandat principal de la fiche (`pickPrimaryMandate`) compte : un
 *   ancien maire devant un sénateur en cours est rattaché par le sénat ;
 * - table `communes` vide ou absente : aucun rattachement, fiche identique
 *   (JSON-LD compris), y compris pour un député (lien département) ;
 * - un lien vers une commune n'existe que si la ligne `communes` existe, de
 *   type `commune` et active. Une commune déléguée partage son code avec la
 *   commune nouvelle (584 codes) : seule la ligne `commune` sert, le nom est
 *   le libellé officiel du COG ; un maire délégué est un `conseiller_municipal`
 *   de la commune nouvelle (la fonction n'est pas stockée) ;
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
import { sql } from 'drizzle-orm';
import {
  DEPARTEMENT_PAGE_NAMES,
  buildDepartementSlug,
  communeHref,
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

/** Lecture des communes de la fiche : présence de la table et lignes trouvées. */
export interface CommunesLues {
  /** Table `communes` non vide. Faux : aucun rattachement, fiche identique. */
  presente: boolean;
  communes: Map<string, CommuneFiche>;
}

/** Lignes d'un résultat `db.execute` (tableau, ou objet avec `rows`). */
function lignesDe<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  return (result as { rows: T[] }).rows;
}

/**
 * Une seule requête, pour toutes les communes de la fiche (actives, type
 * `commune`) et pour la présence de la table. `LEFT JOIN` sur une ligne :
 * la présence revient même si aucune commune ne correspond (département seul,
 * codes absents). Table absente (avant ingestion) ou erreur : rien, la fiche
 * s'affiche comme avant.
 */
export async function loadCommunesPourFiche(
  codes: readonly string[],
  db: ReturnType<typeof getDb> = getDb(),
): Promise<CommunesLues> {
  const vide: CommunesLues = { presente: false, communes: new Map() };
  const filtre =
    codes.length > 0
      ? sql`c.code_insee in (${sql.join(
          codes.map((code) => sql`${code}`),
          sql`, `,
        )})`
      : sql`false`;
  try {
    const result = await db.execute(sql`
      select
        exists (select 1 from communes) as presente,
        c.code_insee as "codeInsee",
        c.name as "name",
        c.slug as "slug",
        c.department_code as "departmentCode"
      from (select 1) as v
      left join communes c
        on c.type = 'commune' and c.is_active = true and ${filtre}
    `);
    const lignes = lignesDe<{
      presente: boolean;
      codeInsee: string | null;
      name: string;
      slug: string;
      departmentCode: string | null;
    }>(result);
    const communes = new Map<string, CommuneFiche>();
    for (const l of lignes) {
      if (l.codeInsee === null) continue;
      communes.set(l.codeInsee, {
        codeInsee: l.codeInsee,
        name: l.name,
        slug: l.slug,
        departmentCode: l.departmentCode,
      });
    }
    return { presente: lignes[0]?.presente === true, communes };
  } catch (e) {
    if (!isUndefinedTable(e))
      console.error('[fiche] lecture des communes impossible', e);
    return vide;
  }
}
