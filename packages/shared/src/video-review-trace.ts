/**
 * Trace de la revue d'un short dans `video_shorts.notes`, partagée entre
 * packages/shorts (écriture par `review auto` et `review reopen`) et
 * packages/admin (lecture : libellés et filtre « À revoir à la main »).
 *
 * Pas de colonne dédiée : un bloc daté par décision automatique, à la suite
 * des notes existantes. Le dernier bloc fait foi. Un ajout humain (`review
 * approve` ou `reject`) remplace les notes, donc la trace disparaît avec la
 * décision humaine. Format figé : ne pas le modifier sans mettre à jour ce
 * module et ses tests.
 *
 *   [revue auto AAAA-MM-JJ] Approuvé automatiquement. Empreinte 0123456789ab.
 *     - faits figés : ok
 *     - validation mécanique : doute, Durée totale 30 s, minimum 35 s
 *
 * Piège : le motif d'un contrôle tient sur une ligne (les retours à la ligne
 * sont remplacés par des espaces à l'écriture).
 */

export const AUTO_REVIEW_APPROVED = 'Approuvé automatiquement';
export const AUTO_REVIEW_DRAFT = 'Laissé en brouillon';
export const REOPEN_LABEL = 'Remis en brouillon à la main';

export interface AutoReviewCheck {
  label: string;
  ok: boolean;
  /** Motif d'un doute ; sur un contrôle ok, une précision facultative (« chiffres seuls »). */
  motif: string | null;
}

export interface AutoReviewBlock {
  date: string;
  approved: boolean;
  fingerprint: string;
  checks: AutoReviewCheck[];
}

export interface AutoReviewTrace {
  /** Dernier bloc « revue auto » du short, ou null. */
  block: AutoReviewBlock | null;
  /** Vrai si un retour au brouillon à la main a été noté après ce bloc. */
  reopened: boolean;
}

const HEAD =
  /^\[revue auto (\d{4}-\d{2}-\d{2})\] (Approuvé automatiquement|Laissé en brouillon)\. Empreinte ([0-9a-f]{12})\.$/u;
const CHECK =
  /^ {2}- (.+?) : (?:(?<ok>ok)(?:, (?<okNote>.*))?|doute(?:, (?<doute>.*))?)$/u;
const REOPEN = /^\[revue \d{4}-\d{2}-\d{2}\] Remis en brouillon à la main/u;

function oneLine(text: string): string {
  return text.replace(/\s+/gu, ' ').trim();
}

export function formatAutoReviewBlock(block: AutoReviewBlock): string {
  const verdict = block.approved ? AUTO_REVIEW_APPROVED : AUTO_REVIEW_DRAFT;
  const head = `[revue auto ${block.date}] ${verdict}. Empreinte ${block.fingerprint}.`;
  const checks = block.checks.map((c) =>
    c.ok
      ? `  - ${c.label} : ok${c.motif ? `, ${oneLine(c.motif)}` : ''}`
      : `  - ${c.label} : doute, ${oneLine(c.motif ?? 'sans motif')}`,
  );
  return [head, ...checks].join('\n');
}

/** Ligne ajoutée aux notes quand un humain remet un short approuvé en brouillon. */
export function formatReopenLine(date: string, note?: string): string {
  const extra = note?.trim() ? ` : ${oneLine(note)}` : '';
  return `[revue ${date}] ${REOPEN_LABEL}${extra}`;
}

export function parseAutoReview(
  notes: string | null | undefined,
): AutoReviewTrace {
  if (!notes) return { block: null, reopened: false };
  const lines = notes.split('\n');
  let block: AutoReviewBlock | null = null;
  let blockIndex = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const head = HEAD.exec(line);
    if (head) {
      block = {
        date: head[1]!,
        approved: head[2] === AUTO_REVIEW_APPROVED,
        fingerprint: head[3]!,
        checks: [],
      };
      blockIndex = i;
      continue;
    }
    const check = CHECK.exec(line);
    if (block && check) {
      const groups = check.groups ?? {};
      const ok = groups.ok !== undefined;
      block.checks.push({
        label: check[1]!,
        ok,
        motif: ok ? groups.okNote || null : (groups.doute ?? null),
      });
    }
  }
  // Sans bloc auto (approbation humaine puis retour), tout retour compte.
  const reopened = lines.slice(blockIndex + 1).some((l) => REOPEN.test(l));
  return { block, reopened };
}
