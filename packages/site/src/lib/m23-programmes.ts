/**
 * Logique de la section « propositions / votes » de la milestone M23 :
 * drapeau de publication et mise en colonnes par thème (M23T5, M23T6).
 *
 * - `isM23PublicEnabled()` : la section n'est servie que si la variable
 *   d'environnement `M23_PUBLIC` vaut `true`. Tant que la revue éditoriale et
 *   juridique (M23T7) n'est pas close, elle reste à `false` : aucune page M23
 *   n'est rendue publiquement et aucun lien n'est affiché.
 * - `buildThemeColumns()` : pour un candidat, range propositions de programme
 *   et votes à l'Assemblée par thème, dans l'ordre du référentiel. Un thème
 *   n'apparaît que s'il a au moins une proposition ou un vote, et chaque
 *   colonne suit le même gabarit (même libellé d'état vide, même ordre).
 *
 * Neutralité (charte M23) : juxtaposition brute. Aucune donnée n'est comparée,
 * scorée ni classée ; les libellés de position sont neutres. Pur, sans accès
 * base : testé par `m23-programmes.test.ts`.
 */

/** Positions de vote affichées, en libellés neutres. */
export const VOTE_POSITION_LABELS: Readonly<Record<string, string>> = {
  for: 'Pour',
  against: 'Contre',
  abstain: 'Abstention',
  absent: 'Absent au scrutin',
};

/** Nombre maximal de votes affichés par thème (les plus récents d'abord). */
export const MAX_VOTES_PER_THEME = 30;

export function isM23PublicEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.M23_PUBLIC === 'true';
}

export interface ThemeRef {
  slug: string;
  label: string;
  sortOrder: number;
}

export interface ProposalInput {
  id: string;
  themeSlug: string;
  quote: string;
  quoteKind: 'exact' | 'summary';
  sourceUrl: string;
  /** Date de publication par le candidat (ISO), si connue. */
  publishedAt: string | null;
}

export interface VoteInput {
  ballotId: string;
  title: string;
  /** Date du scrutin (ISO). */
  date: string;
  position: string;
  themeSlug: string;
}

export type ProposalView = ProposalInput;

export interface VoteView extends VoteInput {
  positionLabel: string;
}

export interface ThemeColumn {
  slug: string;
  label: string;
  proposals: ProposalView[];
  votes: VoteView[];
  /** Vrai quand des votes existent au-delà de MAX_VOTES_PER_THEME. */
  votesTruncated: boolean;
  /** Nombre total de votes classés sur ce thème, avant troncature. */
  votesTotal: number;
}

/**
 * Met en colonnes les propositions et les votes d'un candidat par thème.
 * Les propositions sont triées par date de publication décroissante (sans
 * date en dernier), les votes par date de scrutin décroissante.
 */
export function buildThemeColumns(
  themes: readonly ThemeRef[],
  proposals: readonly ProposalInput[],
  votes: readonly VoteInput[],
  maxVotesPerTheme: number = MAX_VOTES_PER_THEME,
): ThemeColumn[] {
  const ordered = [...themes].sort((a, b) => a.sortOrder - b.sortOrder);
  const columns: ThemeColumn[] = [];

  for (const theme of ordered) {
    const themeProposals = proposals
      .filter((p) => p.themeSlug === theme.slug)
      .sort((a, b) => compareDatesDesc(a.publishedAt, b.publishedAt));
    const themeVotes = votes
      .filter((v) => v.themeSlug === theme.slug)
      .sort((a, b) => compareDatesDesc(a.date, b.date));

    if (themeProposals.length === 0 && themeVotes.length === 0) continue;

    columns.push({
      slug: theme.slug,
      label: theme.label,
      proposals: themeProposals,
      votes: themeVotes.slice(0, maxVotesPerTheme).map((v) => ({
        ...v,
        positionLabel: VOTE_POSITION_LABELS[v.position] ?? v.position,
      })),
      votesTruncated: themeVotes.length > maxVotesPerTheme,
      votesTotal: themeVotes.length,
    });
  }

  return columns;
}

/** Tri décroissant sur des dates ISO ; `null` passe après toute date. */
function compareDatesDesc(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b ? 1 : -1;
}
