/**
 * Texte envoyé à la synthèse vocale, distinct du texte affiché : les termes mal
 * prononcés sont réécrits comme ils s'entendent (lexique fixe ci-dessous, puis
 * `pronunciations` du script, proposées par le modèle). Les sous-titres gardent
 * le texte écrit : `writtenWords` reporte sur lui l'horodatage des mots dits.
 * Appelants : generate-script.ts (consignes), script-validate.ts (contrôles),
 * voiceover.ts (`generateTakes`), main-voiceover.ts (`--dry-run`).
 * Piège : un remplacement couvre des mots entiers (« d'Attal, » reste un bloc).
 */
import { alignWords } from './audio-align.js';
import type { WordTiming } from './words.js';
import { logger } from './logger.js';

export interface Pronunciation {
  written: string;
  spoken: string;
}

/** Termes récurrents. Prioritaires sur les propositions du modèle. */
export const LEXICON: Pronunciation[] = [
  { written: 'LFI-NFP', spoken: 'èl èf i, èn èf pé' },
  { written: 'LIOT', spoken: 'Liotte' },
  { written: 'Elupedia', spoken: 'Élupédia' },
];

/** Bloc de texte : mots écrits et mots dits correspondants. */
export interface Segment {
  written: string[];
  spoken: string[];
}

const split = (text: string) => text.split(/\s+/).filter((w) => w.length > 0);

/** Occurrences de `term` en mots entiers. */
export function termPattern(term: string): RegExp {
  const escaped = term.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(
    `(?<![\\p{L}\\p{N}-])${escaped.replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}-])`,
    'gu',
  );
}

export function toSegments(
  text: string,
  pronunciations: Pronunciation[] = [],
): Segment[] {
  const source = text.trim();
  const tokens = [...source.matchAll(/\S+/g)].map((m) => ({
    start: m.index,
    end: m.index + m[0].length,
  }));
  // Lexique d'abord, puis du terme le plus long au plus court.
  const rules = [
    ...LEXICON,
    ...[...pronunciations].sort((a, b) => b.written.length - a.written.length),
  ];
  const hits: { start: number; end: number; spoken: string }[] = [];
  for (const rule of rules) {
    if (!rule.written.trim()) continue;
    for (const m of source.matchAll(termPattern(rule.written))) {
      const start = m.index;
      const end = start + m[0].length;
      if (hits.some((h) => start < h.end && end > h.start)) continue;
      hits.push({ start, end, spoken: rule.spoken });
    }
  }
  hits.sort((a, b) => a.start - b.start);

  const segments: Segment[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const from = tokens[i].start;
    let to = tokens[i].end;
    let j = i;
    // Étend le bloc tant qu'un remplacement déborde sur le mot suivant.
    while (
      hits.some((h) => h.start < to && h.end > to) &&
      j + 1 < tokens.length
    )
      to = tokens[++j].end;
    let spoken = '';
    let cursor = from;
    for (const h of hits.filter((h) => h.start >= from && h.end <= to)) {
      spoken += source.slice(cursor, h.start) + h.spoken;
      cursor = h.end;
    }
    spoken += source.slice(cursor, to);
    segments.push({
      written: split(source.slice(from, to)),
      spoken: split(spoken),
    });
    i = j;
  }
  return segments;
}

export function spokenText(segments: Segment[]): string {
  return segments.flatMap((s) => s.spoken).join(' ');
}

/** Reporte sur les mots écrits l'horodatage des mots dits. */
export function writtenWords(
  segments: Segment[],
  spoken: WordTiming[],
): WordTiming[] {
  const expected = segments.reduce((n, s) => n + s.spoken.length, 0);
  if (spoken.length === 0) return [];
  // Découpage inattendu côté fournisseur : répartition sur toute la prise.
  if (spoken.length !== expected) {
    logger.warn(
      `horodatage : ${spoken.length} mots reçus pour ${expected} envoyés, sous-titres estimés`,
    );
    return alignWords(
      segments.flatMap((s) => s.written).join(' '),
      { start: spoken[0].start, end: spoken[spoken.length - 1].end },
      [],
    );
  }
  let i = 0;
  return segments.flatMap((s) => {
    const said = spoken.slice(i, (i += s.spoken.length));
    if (said.length === 0) return [];
    if (s.written.join(' ') === s.spoken.join(' ')) return said;
    return alignWords(
      s.written.join(' '),
      { start: said[0].start, end: said[said.length - 1].end },
      [],
    );
  });
}
