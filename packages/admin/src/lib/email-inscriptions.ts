/**
 * Lecture des inscriptions e-mail pour la page admin `/inscriptions` (#664,
 * M32T10) : compteurs des inscriptions confirmées et non désinscrites (par
 * type, par semaine, par formule envisagée), liste des inscrits à la liste
 * d'attente, export CSV. Tables lues : `email_subscriptions`, `email_addresses`.
 * Aucune écriture ici ; la suppression passe par `deleteEmailAddress`
 * (packages/shared/src/email-subscriptions.ts), appelée par les actions de la page.
 *
 * Appelants : src/app/inscriptions/actions.ts (page et suppression),
 * src/app/api/inscriptions/liste-attente/route.ts (export CSV).
 *
 * Pièges :
 * - Les compteurs n'incluent que les inscriptions confirmées et non désinscrites.
 *   La table ne stocke pas le type d'organisation : aucun décompte par ce critère.
 * - Semaines : début de semaine ISO (lundi), calculé à Paris.
 * - Table absente (production avant la migration 0064) : `estTableAbsente`
 *   reconnaît l'erreur PostgreSQL 42P01 ; la page affiche un message, sans erreur.
 * - CSV : les cellules qui commencent par `=`, `+`, `-`, `@`, tabulation ou retour
 *   chariot sont préfixées d'une apostrophe (injection de formules tableur).
 *   Les adresses peuvent commencer par `-` ou `+` : le préfixe s'applique.
 * - Ces fonctions lisent des adresses : ne jamais les écrire dans un journal ni
 *   dans une URL. Aucun `console` ici.
 */
import { and, asc, count, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import {
  createDb,
  emailAddresses,
  emailSubscriptions,
  EMAIL_PLANNED_FORMULAS,
  type EmailPlannedFormula,
} from '@elupedia/shared';

type Db = ReturnType<typeof createDb>;

/** Libellés français des formules envisagées (liste d'attente). */
export const LIBELLES_FORMULE: Record<EmailPlannedFormula, string> = {
  essentiel: 'Essentiel',
  suivi: 'Suivi',
  ne_sait_pas: 'Ne sait pas',
};

const FORMULE_NON_RENSEIGNEE = 'Non renseignée';

export type StatistiquesInscriptions = {
  /** Nombre d'inscriptions confirmées et non désinscrites, par type. */
  parType: { alerte: number; attente: number };
  /** Par semaine (lundi, AAAA-MM-JJ, croissant). */
  parSemaine: { semaine: string; alerte: number; attente: number }[];
  /** Liste d'attente seulement : par formule envisagée. */
  parFormule: { formule: string; libelle: string; nombre: number }[];
};

export type InscritAttente = {
  email: string;
  /** Instant de confirmation, ISO 8601. */
  confirmeeLe: string;
  formule: EmailPlannedFormula | null;
  /** Libellé de la formule, « Non renseignée » si absente. */
  libelleFormule: string;
  pageOrigine: string | null;
};

export type ChargementInscriptions =
  | {
      status: 'ok';
      statistiques: StatistiquesInscriptions;
      attente: InscritAttente[];
    }
  | { status: 'table_absente' };

/** Vrai si l'erreur (ou sa cause, le driver enveloppe les erreurs) est une table absente. */
export function estTableAbsente(err: unknown, profondeur = 0): boolean {
  if (!err || typeof err !== 'object' || profondeur > 3) return false;
  const e = err as { code?: unknown; cause?: unknown };
  if (e.code === '42P01') return true;
  return estTableAbsente(e.cause, profondeur + 1);
}

/** Cellule CSV protégée contre l'injection de formules, puis citée si besoin. */
export function celluleCsv(valeur: string | null | undefined): string {
  let texte = valeur ?? '';
  if (/^[=+\-@\t\r]/.test(texte)) texte = `'${texte}`;
  if (/[";\r\n]/.test(texte)) texte = `"${texte.replace(/"/g, '""')}"`;
  return texte;
}

const ENTETE_CSV = [
  'adresse',
  'confirmee_le',
  'formule_envisagee',
  'page_origine',
];

/**
 * Export CSV de la liste d'attente : séparateur `;` (tableurs français),
 * fins de ligne CRLF, BOM UTF-8 pour qu'Excel lise les accents.
 */
export function construireCsvAttente(inscrits: InscritAttente[]): string {
  const lignes = [ENTETE_CSV.join(';')];
  for (const inscrit of inscrits) {
    const formule = inscrit.formule
      ? LIBELLES_FORMULE[inscrit.formule]
      : FORMULE_NON_RENSEIGNEE;
    lignes.push(
      [
        celluleCsv(inscrit.email),
        celluleCsv(inscrit.confirmeeLe),
        celluleCsv(formule),
        celluleCsv(inscrit.pageOrigine),
      ].join(';'),
    );
  }
  return `\uFEFF${lignes.join('\r\n')}\r\n`;
}

/** Lignes brutes des requêtes de compteurs, assemblées par `assemblerStatistiques`. */
export type LigneParType = { kind: string; nombre: number };
export type LigneParSemaine = { semaine: string; kind: string; nombre: number };
export type LigneParFormule = {
  formule: string | null;
  nombre: number;
};

/**
 * Assemble les compteurs : fonction pure, testée. Un type inconnu est ignoré.
 * Les formules sont présentées dans l'ordre de `EMAIL_PLANNED_FORMULAS`, puis
 * « Non renseignée » si au moins une inscription n'en a pas.
 */
export function assemblerStatistiques(entrees: {
  parType: LigneParType[];
  parSemaine: LigneParSemaine[];
  parFormule: LigneParFormule[];
}): StatistiquesInscriptions {
  const parType = { alerte: 0, attente: 0 };
  for (const ligne of entrees.parType) {
    if (ligne.kind === 'alerte_parrainages') parType.alerte += ligne.nombre;
    if (ligne.kind === 'liste_attente') parType.attente += ligne.nombre;
  }

  const semaines = new Map<string, { alerte: number; attente: number }>();
  for (const ligne of entrees.parSemaine) {
    const cumul = semaines.get(ligne.semaine) ?? { alerte: 0, attente: 0 };
    if (ligne.kind === 'alerte_parrainages') cumul.alerte += ligne.nombre;
    if (ligne.kind === 'liste_attente') cumul.attente += ligne.nombre;
    semaines.set(ligne.semaine, cumul);
  }
  const parSemaine = [...semaines.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([semaine, cumul]) => ({ semaine, ...cumul }));

  const formules = new Map<string, number>();
  for (const ligne of entrees.parFormule) {
    const cle = ligne.formule ?? '';
    formules.set(cle, (formules.get(cle) ?? 0) + ligne.nombre);
  }
  const parFormule: StatistiquesInscriptions['parFormule'] = [];
  for (const formule of EMAIL_PLANNED_FORMULAS) {
    const nombre = formules.get(formule) ?? 0;
    if (nombre > 0) {
      parFormule.push({
        formule,
        libelle: LIBELLES_FORMULE[formule],
        nombre,
      });
    }
  }
  const nonRenseignees = formules.get('') ?? 0;
  if (nonRenseignees > 0) {
    parFormule.push({
      formule: '',
      libelle: FORMULE_NON_RENSEIGNEE,
      nombre: nonRenseignees,
    });
  }

  return { parType, parSemaine, parFormule };
}

function formuleDe(valeur: string | null): EmailPlannedFormula | null {
  return (EMAIL_PLANNED_FORMULAS as readonly string[]).includes(valeur ?? '')
    ? (valeur as EmailPlannedFormula)
    : null;
}

/** Inscriptions confirmées et non désinscrites. */
function confirmeesActives() {
  return and(
    isNotNull(emailSubscriptions.confirmedAt),
    isNull(emailSubscriptions.unsubscribedAt),
  );
}

/**
 * Charge les compteurs et la liste d'attente. Trois requêtes de compteurs et
 * une de liste ; la première qui échoue sur une table absente fait répondre
 * `table_absente`. Les autres erreurs remontent.
 */
export async function chargerInscriptions(
  db: Db,
): Promise<ChargementInscriptions> {
  try {
    const semaine = sql<string>`to_char(date_trunc('week', ${emailSubscriptions.confirmedAt} at time zone 'Europe/Paris'), 'YYYY-MM-DD')`;

    const parType = await db
      .select({ kind: emailSubscriptions.kind, nombre: count() })
      .from(emailSubscriptions)
      .where(confirmeesActives())
      .groupBy(emailSubscriptions.kind);

    const parSemaine = await db
      .select({
        semaine,
        kind: emailSubscriptions.kind,
        nombre: count(),
      })
      .from(emailSubscriptions)
      .where(confirmeesActives())
      .groupBy(semaine, emailSubscriptions.kind);

    const parFormule = await db
      .select({
        formule: emailSubscriptions.plannedFormula,
        nombre: count(),
      })
      .from(emailSubscriptions)
      .where(
        and(confirmeesActives(), eq(emailSubscriptions.kind, 'liste_attente')),
      )
      .groupBy(emailSubscriptions.plannedFormula);

    const attenteRows = await db
      .select({
        email: emailAddresses.email,
        confirmedAt: emailSubscriptions.confirmedAt,
        plannedFormula: emailSubscriptions.plannedFormula,
        sourcePath: emailSubscriptions.sourcePath,
      })
      .from(emailSubscriptions)
      .innerJoin(
        emailAddresses,
        eq(emailAddresses.id, emailSubscriptions.addressId),
      )
      .where(
        and(eq(emailSubscriptions.kind, 'liste_attente'), confirmeesActives()),
      )
      .orderBy(asc(emailSubscriptions.confirmedAt), asc(emailAddresses.email));

    return {
      status: 'ok',
      statistiques: assemblerStatistiques({
        parType,
        parSemaine,
        parFormule: parFormule.map((l) => ({
          formule: l.formule,
          nombre: l.nombre,
        })),
      }),
      attente: attenteRows.map((r) => {
        const formule = formuleDe(r.plannedFormula);
        return {
          email: r.email,
          confirmeeLe: r.confirmedAt ? r.confirmedAt.toISOString() : '',
          formule,
          libelleFormule: formule
            ? LIBELLES_FORMULE[formule]
            : FORMULE_NON_RENSEIGNEE,
          pageOrigine: r.sourcePath ?? null,
        };
      }),
    };
  } catch (err) {
    if (estTableAbsente(err)) return { status: 'table_absente' };
    throw err;
  }
}
