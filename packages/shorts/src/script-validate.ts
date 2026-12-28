import {
  PRONOUNCEABLE_ACRONYMS,
  groupAcronym,
  type ShortFacts,
} from './script-facts.js';
import type { ShortScript } from './script-schema.js';
import { termPattern } from './pronunciation.js';
import { hashtagKey } from './hashtags.js';

/**
 * Garde-fous mécaniques sur le script généré. Le modèle n'est pas cru sur
 * parole : tout chiffre doit exister dans les faits, le ton doit rester
 * descriptif, la durée doit tenir dans un short.
 * Contrôle aussi les `pronunciations` (version phonétique).
 * Scrutin ancien (repli hors fenêtre, `ShortFacts.archive`) : aucune formule de
 * récence dans les textes publiés (voix, écran, titre, description, hashtags),
 * sauf citée à l'identique dans l'intitulé ; l'année du vote dans l'accroche ou
 * le titre. C'est la garantie mécanique : la revue auto appelle cette fonction.
 */

export const MIN_TOTAL_SEC = 35;
/**
 * Plafond des durées prévues par le script. Un short vise environ une minute,
 * et peut aller vers 1 min 30 quand le scrutin le demande (décision du
 * 11/11/2026 : mieux vaut un short un peu long qu'un résultat tronqué). La
 * voix synthétisée lit 1 à 3 s de plus que prévu par scène : 80 s prévues
 * donnent une vidéo d'environ 1 min 30, sous MAX_VIDEO_SEC de render.ts.
 */
export const MAX_TOTAL_SEC = 80;
/**
 * Débit de lecture maximal (mots/seconde) : celui de la voix réelle (débit
 * 0.95, environ 2,6 mots/s), sans quoi la voix déborde la durée prévue et la
 * vidéo s'allonge au-delà de ce que le script annonce.
 */
export const MAX_WORDS_PER_SEC = 2.6;
export const MAX_TITLE_LENGTH = 70;

/**
 * Référence chiffrée dans le titre : numéro d'amendement, d'article ou de
 * scrutin. Mesuré le 04/12/2026 : 12 des 33 titres publiés citaient une
 * référence (« l'amendement n° 347 », « l'article 7 »), qui ne dit rien à un
 * spectateur et mange un quart des 70 caractères — le seul texte lu avant le
 * clic. Le vote se nomme en mots (« un amendement du Gouvernement »,
 * « l'article premier »), et les caractères vont à l'objet du texte.
 *
 * Volontairement étroit : seules les formes « n° 12 », « numéro 12 »,
 * « article 2 », « amendement 347 » (lettres et tirets admis entre les deux,
 * pour « n° I-2246 »). Une année ou une date reste permise (« PLF 2027 »,
 * « le scrutin du 8 octobre »), « l'article premier » aussi.
 */
export const TITLE_REFERENCE =
  /\b(?:n[°º]\s*|num[ée]ro\s+|articles?\s+|amendements?\s+)[\p{L}-]*\d/iu;

/**
 * Vocabulaire évaluatif proscrit. Volontairement court et explicable : on ne
 * cherche pas l'exhaustivité, seulement à bloquer les dérapages les plus nets.
 * Comparaison sans accents ni casse, sur le mot entier.
 */
export const BANNED_WORDS = [
  'scandaleux',
  'scandaleuse',
  'scandale',
  'honteux',
  'honteuse',
  'historique',
  'courageux',
  'courageuse',
  'lache',
  'lachete',
  'victoire',
  'defaite',
  'camouflet',
  'gifle',
  'claque',
  'humiliation',
  'triomphe',
  'desastre',
  'catastrophe',
  'fiasco',
  'seisme',
  'choquant',
  'choquante',
  'inacceptable',
  'enfin',
  'helas',
  'heureusement',
  'malheureusement',
  'evidemment',
  'incroyable',
  'incroyablement',
  'dangereux',
  'dangereuse',
] as const;

/**
 * Tics de langage de modèle : formules d'explication YouTube, connecteurs
 * creux, appels à l'engagement, clichés journalistiques. Un script qui en
 * contient sonne « généré » même quand les faits sont justes. Comparaison
 * sans accents ni casse, apostrophes unifiées, sur l'expression entière
 * (bornée par des non-lettres). Liste courte et explicable, comme BANNED_WORDS.
 */
export const LLM_PHRASES = [
  // Annonces et formules d'émission
  'decryptage',
  'decryptons',
  'on decrypte',
  'decortiquons',
  'plongeons',
  'plongee',
  'zoom sur',
  'focus sur',
  'gros plan sur',
  'retour sur',
  'dans cette video',
  'on vous explique',
  'on vous dit tout',
  'tout comprendre',
  'tout savoir',
  'on fait le point',
  'faisons le point',
  'explique en',
  'expliquee en',
  'en une minute',
  'en 60 secondes',
  'bienvenue',
  "c'est parti",
  'allons-y',
  'voyons',
  'regardons',
  'passons',
  'la suite',
  'spoiler',
  'suspense',
  // Connecteurs et chevilles
  'en effet',
  'il est important de',
  'il est essentiel de',
  'il convient de',
  'force est de constater',
  'notons que',
  'a noter',
  'autrement dit',
  "en d'autres termes",
  'au final',
  'in fine',
  'concretement',
  'en clair',
  'pas moins de',
  'tout simplement',
  'ni plus ni moins',
  'purement et simplement',
  'il faut savoir que',
  'sachez que',
  "vous l'aurez compris",
  'comme vous le savez',
  'on le sait',
  // Conclusions
  "ce qu'il faut retenir",
  'resumons',
  'en resume',
  'pour resumer',
  'pour conclure',
  'en conclusion',
  'en bref',
  'affaire a suivre',
  'reste a savoir',
  'la question se pose',
  'une question se pose',
  // Appels à l'engagement
  "n'hesitez pas",
  'abonnez-vous',
  'restez connectes',
  "qu'en pensez-vous",
  'en commentaire',
  'ne manquez pas',
  // Clichés et dramatisation
  'sans surprise',
  'comme prevu',
  'un chiffre qui',
  'des chiffres qui',
  'parle de lui-meme',
  "parlent d'eux-memes",
  "ce n'est pas rien",
  "n'est pas anodin",
  "loin d'etre",
  'tout un symbole',
  'rien de moins',
  "a l'heure ou",
  'dans un contexte',
  'coup de theatre',
  'bras de fer',
  'tour de vis',
  'feu vert',
  'carton rouge',
  'un pas de plus',
  'une nouvelle etape',
  'dossier brulant',
  'sujet sensible',
  'mais pas seulement',
  "et ce n'est pas tout",
  'cerise sur le gateau',
  "le moins que l'on puisse dire",
  'autant dire',
  'sans appel',
  'sans ambiguite',
  'massivement',
] as const;

export interface ValidationIssue {
  code:
    | 'unknown_number'
    | 'banned_word'
    | 'llm_phrase'
    | 'punctuation'
    | 'spoken_ampersand'
    | 'too_short'
    | 'too_long'
    | 'too_fast'
    | 'title_too_long'
    | 'title_reference'
    | 'duplicate_scene_id'
    | 'unknown_person'
    | 'missing_result'
    | 'spoken_acronym'
    | 'bloc_not_unanimous'
    | 'unknown_chart'
    | 'missing_source'
    | 'bad_pronunciation'
    | 'recency_phrase'
    | 'missing_year';
  message: string;
}

export function normalizeWord(w: string): string {
  // Décomposition NFD puis suppression des marques combinantes (accents).
  return w.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
}

const PHRASE_PATTERNS = LLM_PHRASES.map((phrase) => ({
  phrase,
  pattern: new RegExp(
    `(?<![\\p{L}\\p{N}])${phrase.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`,
    'u',
  ),
}));

/** Expressions de LLM_PHRASES présentes dans un texte (forme d'origine de la liste). */
export function findLlmPhrases(text: string): string[] {
  const normalized = normalizeWord(text).replace(/[’‘]/g, "'");
  return PHRASE_PATTERNS.filter((p) => p.pattern.test(normalized)).map(
    (p) => p.phrase,
  );
}

/**
 * Ponctuation qui trahit un texte écrit pour l'écran et non pour être lu :
 * question (toujours rhétorique dans un récit factuel), exclamation, points de
 * suspension, tiret cadratin.
 */
export const SPOKEN_PUNCTUATION_BANNED = /[?!…—]|\.\.\./u;

/**
 * « & » est interdit dans un texte lu : ElevenLabs le prononce « and », en
 * anglais, au milieu d'une phrase française. Il s'écrit « et » dans la voix
 * (les noms de groupes le font déjà, voir `spokenGroupName`). Le signe reste
 * permis à l'écran, dans le titre et dans la description, qui ne sont pas lus.
 */
export const SPOKEN_AMPERSAND = /&/u;

function extractNumbers(text: string): number[] {
  // Les URL (page Elupedia du scrutin) contiennent des identifiants, pas des
  // chiffres à vérifier.
  const withoutUrls = text.replace(/https?:\/\/\S+/g, ' ');
  // "1 234" (espace ou espace insécable comme séparateur de milliers) → 1234
  // `\s` couvre les espaces Unicode (insécable U+00A0, fine U+202F).
  const normalized = withoutUrls.replace(/(\d)\s(?=\d{3}\b)/g, '$1');
  return (normalized.match(/\d+/g) ?? []).map((n) => Number.parseInt(n, 10));
}

/** Tous les entiers qu'un script a le droit de citer. */
export function allowedNumbers(facts: ShortFacts): Set<number> {
  const allowed = new Set<number>();
  for (const b of facts.ballots) {
    for (const n of extractNumbers(b.title)) allowed.add(n);
    for (const n of extractNumbers(b.dateLabel)) allowed.add(n);
    for (const n of Object.values(b.counts)) allowed.add(n);
    for (const n of Object.values(b.percentOfExpressed)) allowed.add(n);
    allowed.add(b.participationPercent);
    for (const g of b.groups) {
      if (g.memberCount !== null) allowed.add(g.memberCount);
      allowed.add(g.for);
      allowed.add(g.against);
      allowed.add(g.abstain);
      allowed.add(g.absent);
    }
    if (b.mostDividedGroup) {
      allowed.add(Math.round(b.mostDividedGroup.minorityShare * 100));
    }
  }
  if (facts.topic) {
    const t = facts.topic;
    for (const n of extractNumbers(t.title)) allowed.add(n);
    for (const n of extractNumbers(t.dateLabel)) allowed.add(n);
    for (const n of Object.values(t.numbers)) addDecimal(allowed, n);
    for (const c of t.charts) {
      for (const n of extractNumbers(c.title)) allowed.add(n);
      for (const b of c.bars) {
        for (const n of extractNumbers(b.label)) allowed.add(n);
        addDecimal(allowed, b.value, Math.max(1, c.decimals));
        if (b.count !== null) allowed.add(b.count);
      }
    }
  }
  return allowed;
}

/**
 * Un nombre décimal se dit « 3,6 » : le texte contient alors 3 et 6, qu'il
 * faut autoriser tels quels, en plus de l'entier arrondi.
 */
function addDecimal(allowed: Set<number>, value: number, decimals = 2): void {
  allowed.add(Math.round(value));
  allowed.add(Math.floor(value));
  for (let d = 1; d <= Math.max(1, decimals); d++) {
    for (const n of extractNumbers(value.toFixed(d).replace('.', ',')))
      allowed.add(n);
  }
}

/**
 * Formulations de récence, interdites pour un scrutin ancien (repli hors
 * fenêtre, `ShortFacts.archive`) : elles laisseraient croire que le vote est
 * d'hier. Forme normalisée (minuscules, sans accent, apostrophe droite).
 */
export const RECENCY_PATTERNS: readonly RegExp[] = [
  /\bcette semaine\b/,
  /\bsemaine derniere\b/,
  /\bce week-?end\b/,
  /\bce mois(?:-ci)?\b/,
  /\bce matin\b/,
  /\bce soir\b/,
  /\bcet apres-?midi\b/,
  /\baujourd'?hui\b/,
  /\bhier\b/,
  /\bdemain\b/,
  /\bvien(?:t|nent) (?:juste )?d['e]/,
  /\brecemment\b/,
  /\brecent(?:e|es|s)?\b/,
  /\bdernierement\b/,
  /\bactuellement\b/,
  /\ben ce moment\b/,
  /\ba l'instant\b/,
  /\btout juste\b/,
  /\bil y a (?:un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|quelques|\d+) (?:ans?|mois|semaines?|jours?)\b/,
  /\bil y a peu\b/,
  /\bdepuis peu\b/,
  /\bd'ici peu\b/,
  /\bces derniers? (?:jours|mois)\b/,
  /\bces dernieres (?:semaines|heures)\b/,
  /\bl'an(?:nee)? dernier(?:e)?\b/,
  /\b(?:janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre|ete|semaine|mois|annee) dernier(?:e)?\b/,
  /\bcette annee\b/,
];

/**
 * Jour de la semaine : admis seulement s'il est suivi de la date complète, année
 * comprise (« mardi 8 octobre 2026 »). « depuis mardi », « dès lundi », « ce
 * jeudi » sans date complète sont refusés.
 */
const WEEKDAY_PATTERN =
  /\b(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b/g;
const FULL_DATE_AFTER_PATTERN =
  /^\s+\d{1,2}(?:er)?\s+(?:janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)\s+\d{4}\b/;

/** Vrai si la formule figure dans l'intitulé comme mot entier (« hier » ≠ « hiérarchie »). */
function isWholeWordIn(phrase: string, text: string): boolean {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<!\\p{L})${escaped}(?!\\p{L})`, 'u').test(text);
}

/**
 * Clés de hashtag interdites pour un scrutin ancien (`hashtagKey`) : les
 * hashtags sont publiés, comme le reste.
 */
const RECENCY_HASHTAG_KEYS: ReadonlySet<string> = new Set([
  'aujourdhui',
  'hier',
  'demain',
  'cettesemaine',
  'recemment',
  'recent',
  'recente',
  'recents',
  'recentes',
  'lundi',
  'mardi',
  'mercredi',
  'jeudi',
  'vendredi',
  'samedi',
  'dimanche',
]);

/**
 * Formulations de récence présentes dans un texte. Une formule citée à
 * l'identique dans l'intitulé officiel (`titles`) est admise : un intitulé
 * peut contenir « aujourd'hui » sans que le script le dise de son propre chef.
 */
export function findRecencyPhrases(text: string, titles: string): string[] {
  const normalised = normalizeWord(text).replace(/[’‘]/g, "'");
  const titlesNormalised = normalizeWord(titles).replace(/[’‘]/g, "'");
  const found: string[] = [];
  for (const pattern of RECENCY_PATTERNS) {
    const match = normalised.match(pattern);
    if (match && !isWholeWordIn(match[0], titlesNormalised))
      found.push(match[0]);
  }
  for (const match of normalised.matchAll(WEEKDAY_PATTERN)) {
    const after = normalised.slice((match.index ?? 0) + match[0].length);
    if (FULL_DATE_AFTER_PATTERN.test(after)) continue;
    if (isWholeWordIn(match[0], titlesNormalised)) continue;
    found.push(match[0]);
  }
  return found;
}

export function countWords(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0).length;
}

export function validateScript(
  script: ShortScript,
  facts: ShortFacts,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const allowed = allowedNumbers(facts);
  const banned = new Set<string>(BANNED_WORDS);

  const total = script.scenes.reduce((s, sc) => s + sc.durationSec, 0);
  if (total < MIN_TOTAL_SEC) {
    issues.push({
      code: 'too_short',
      message: `Durée totale ${total} s, minimum ${MIN_TOTAL_SEC} s`,
    });
  }
  if (total > MAX_TOTAL_SEC) {
    issues.push({
      code: 'too_long',
      message: `Durée totale ${total} s, maximum ${MAX_TOTAL_SEC} s`,
    });
  }

  if (script.title.length > MAX_TITLE_LENGTH) {
    issues.push({
      code: 'title_too_long',
      message: `Titre de ${script.title.length} caractères, maximum ${MAX_TITLE_LENGTH}`,
    });
  }

  const reference = script.title.match(TITLE_REFERENCE);
  if (reference) {
    issues.push({
      code: 'title_reference',
      message: `Titre : référence chiffrée « ${reference[0].trim()} » — nommer le vote en mots (« un amendement du Gouvernement », « l'article premier ») et garder les caractères pour l'objet du texte`,
    });
  }

  const seenIds = new Set<string>();
  for (const scene of script.scenes) {
    if (seenIds.has(scene.id)) {
      issues.push({
        code: 'duplicate_scene_id',
        message: `Identifiant de scène dupliqué : ${scene.id}`,
      });
    }
    seenIds.add(scene.id);

    const words = countWords(scene.voiceover);
    if (words > MAX_WORDS_PER_SEC * scene.durationSec) {
      issues.push({
        code: 'too_fast',
        message: `Scène ${scene.id} : ${words} mots en ${scene.durationSec} s (max ${MAX_WORDS_PER_SEC} mots/s)`,
      });
    }

    if (scene.lowerThird) {
      const known = new Set([
        ...facts.ballots.flatMap((b) => [
          ...b.proposers.map((p) => p.name),
          ...b.groups.map((g) => g.name),
        ]),
        ...(facts.topic?.charts ?? []).flatMap((c) =>
          c.bars.flatMap((b) => (b.group ? [b.group] : [])),
        ),
      ]);
      if (!known.has(scene.lowerThird.name)) {
        issues.push({
          code: 'unknown_person',
          message: `Scène ${scene.id} : le bandeau « ${scene.lowerThird.name} » ne correspond à aucun auteur ni groupe des données`,
        });
      }
    }

    for (const field of ['voiceover', 'onScreenText'] as const) {
      const text = scene[field];
      for (const n of extractNumbers(text)) {
        if (!allowed.has(n)) {
          issues.push({
            code: 'unknown_number',
            message: `Scène ${scene.id} (${field}) : le nombre ${n} n'existe pas dans les données`,
          });
        }
      }
      for (const raw of text.split(/[^\p{L}\p{N}'’-]+/u)) {
        const w = normalizeWord(raw);
        if (banned.has(w)) {
          issues.push({
            code: 'banned_word',
            message: `Scène ${scene.id} (${field}) : mot évaluatif proscrit « ${raw} »`,
          });
        }
      }
      for (const phrase of findLlmPhrases(text)) {
        issues.push({
          code: 'llm_phrase',
          message: `Scène ${scene.id} (${field}) : formule artificielle « ${phrase} », à dire simplement`,
        });
      }
    }
    if (SPOKEN_PUNCTUATION_BANNED.test(scene.voiceover)) {
      issues.push({
        code: 'punctuation',
        message: `Scène ${scene.id} (voiceover) : pas de question, d'exclamation, de points de suspension ni de tiret cadratin dans un texte lu`,
      });
    }
    if (SPOKEN_AMPERSAND.test(scene.voiceover)) {
      issues.push({
        code: 'spoken_ampersand',
        message: `Scène ${scene.id} (voiceover) : pas de « & » dans un texte lu, écrire « et » (la synthèse vocale le prononce « and »)`,
      });
    }
  }

  for (const n of extractNumbers(script.title)) {
    if (!allowed.has(n)) {
      issues.push({
        code: 'unknown_number',
        message: `Titre : le nombre ${n} n'existe pas dans les données`,
      });
    }
  }
  for (const raw of script.title.split(/[^\p{L}\p{N}'’-]+/u)) {
    if (banned.has(normalizeWord(raw))) {
      issues.push({
        code: 'banned_word',
        message: `Titre : mot évaluatif proscrit « ${raw} »`,
      });
    }
  }
  for (const phrase of findLlmPhrases(script.title)) {
    issues.push({
      code: 'llm_phrase',
      message: `Titre : formule artificielle « ${phrase} »`,
    });
  }
  // Un titre peut poser une question (usage YouTube courant) ; pas
  // d'exclamation ni de points de suspension.
  if (/[!…]|\.\.\./u.test(script.title)) {
    issues.push({
      code: 'punctuation',
      message: 'Titre : pas d’exclamation ni de points de suspension',
    });
  }

  // Le résultat officiel est toujours énoncé en toutes lettres.
  const spoken = normalizeWord(script.scenes.map((s) => s.voiceover).join(' '));
  for (const result of new Set(facts.ballots.map((b) => b.result))) {
    if (!result) continue;
    const stem = normalizeWord(result.slice(0, -1)); // adopte / rejete
    if (!new RegExp(`\\b${stem}e?s?\\b`).test(spoken)) {
      issues.push({
        code: 'missing_result',
        message: `La voix doit énoncer le résultat du scrutin (« ${result} »)`,
      });
    }
  }

  // Les sigles de groupes sont pour l'écran : à voix haute, le nom complet.
  const spokenGroups = [
    ...facts.ballots.flatMap((b) =>
      b.groups.map((g) => ({ name: g.name, spokenName: g.spokenName })),
    ),
    ...(facts.topic?.charts ?? []).flatMap((c) =>
      c.bars.flatMap((b) =>
        b.group ? [{ name: b.group, spokenName: b.spokenLabel }] : [],
      ),
    ),
  ];
  for (const scene of script.scenes) {
    {
      for (const g of spokenGroups) {
        const acronym = groupAcronym(g.name);
        if (!acronym || PRONOUNCEABLE_ACRONYMS.includes(acronym)) continue;
        const escaped = acronym.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(
          `(?<![\\p{L}\\p{N}-])${escaped}(?![\\p{L}\\p{N}-])`,
          'u',
        );
        if (re.test(scene.voiceover)) {
          issues.push({
            code: 'spoken_acronym',
            message: `Scène ${scene.id} : le sigle « ${acronym} » est prononcé, dire « ${g.spokenName} »`,
          });
        }
      }
    }
  }

  // « La gauche » / « La droite » : seulement si tous les groupes de ce côté
  // ont voté pareil (faits.blocs). Pas de généralisation au cas par cas.
  for (const scene of script.scenes) {
    const text = normalizeWord(scene.voiceover);
    for (const [side, word] of [
      ['left', 'gauche'],
      ['right', 'droite'],
    ] as const) {
      // « La Droite Républicaine » est un groupe, pas le bloc.
      const re = new RegExp(`\\bla ${word}\\b(?! republicaine)`);
      if (!re.test(text)) continue;
      // Sans scrutin (short « thème »), « la gauche » ne décrit pas un vote.
      if (facts.ballots.length === 0) continue;
      const ok = facts.ballots.every(
        (b) => b.blocs[side]?.unanimousPosition != null,
      );
      if (!ok) {
        issues.push({
          code: 'bloc_not_unanimous',
          message: `Scène ${scene.id} : « la ${word} » n'est employé que si tous les groupes de ce côté ont voté pareil, ce n'est pas le cas dans les données`,
        });
      }
    }
  }

  // La description est publiée telle quelle : mêmes règles que la voix.
  for (const n of extractNumbers(script.description)) {
    if (!allowed.has(n)) {
      issues.push({
        code: 'unknown_number',
        message: `Description : le nombre ${n} n'existe pas dans les données`,
      });
    }
  }
  for (const raw of script.description.split(/[^\p{L}\p{N}'’-]+/u)) {
    if (banned.has(normalizeWord(raw))) {
      issues.push({
        code: 'banned_word',
        message: `Description : mot évaluatif proscrit « ${raw} »`,
      });
    }
  }
  for (const phrase of findLlmPhrases(script.description)) {
    issues.push({
      code: 'llm_phrase',
      message: `Description : formule artificielle « ${phrase} »`,
    });
  }

  for (const scene of script.scenes) {
    if (scene.visual !== 'chart') continue;
    const ids = (facts.topic?.charts ?? []).map((c) => c.id);
    if (!scene.chart || !ids.includes(scene.chart)) {
      issues.push({
        code: 'unknown_chart',
        message: `Scène ${scene.id} : visuel « chart » sans graphique connu (${scene.chart ?? 'null'})`,
      });
    }
  }

  const hasSourceScene = script.scenes.some((s) => s.visual === 'source');
  if (!hasSourceScene) {
    issues.push({
      code: 'missing_source',
      message: 'Le script doit se terminer par une scène « source »',
    });
  }

  // La version phonétique n'est pas relue à l'écran : elle ne doit toucher ni
  // aux chiffres ni au résultat.
  const voice = script.scenes.map((s) => s.voiceover).join('\n');
  for (const p of script.pronunciations ?? []) {
    const found = p.written.trim() !== '' && termPattern(p.written).test(voice);
    const protectedWord =
      /\d|(?<!\p{L})(adopt|rejet|abstention|pour(?!\p{L})|contre(?!\p{L}))/iu;
    if (
      !found ||
      !p.spoken.trim() ||
      protectedWord.test(p.written) ||
      protectedWord.test(p.spoken) ||
      /[\d[\]&]/u.test(p.spoken) ||
      SPOKEN_PUNCTUATION_BANNED.test(p.spoken)
    ) {
      issues.push({
        code: 'bad_pronunciation',
        message: `Prononciation « ${p.written} » → « ${p.spoken} » refusée : terme présent dans la voix en mots entiers, sans chiffre ni résultat du vote ; spoken sans chiffre, résultat du vote, crochet ni « & »`,
      });
    }
  }

  // Scrutin ancien (repli hors fenêtre) : rien de récent dans le texte publié,
  // et l'année du vote dite ou affichée dès l'accroche ou le titre. Vérifié ici,
  // donc aussi par la revue automatique, qui appelle cette fonction.
  if (facts.archive) {
    const titles = facts.ballots.map((b) => b.title).join(' ');
    const published: [string, string][] = [];
    for (const scene of script.scenes) {
      published.push([`Scène ${scene.id} (voiceover)`, scene.voiceover]);
      if (scene.onScreenText) {
        published.push([
          `Scène ${scene.id} (onScreenText)`,
          scene.onScreenText,
        ]);
      }
    }
    published.push(
      ['Titre', script.title],
      ['Description', script.description],
    );
    for (const [where, text] of published) {
      for (const phrase of findRecencyPhrases(text, titles)) {
        issues.push({
          code: 'recency_phrase',
          message: `${where} : formule de récence « ${phrase} » interdite pour un scrutin ancien, donner la date complète et parler au passé`,
        });
      }
    }
    for (const tag of script.hashtags) {
      if (RECENCY_HASHTAG_KEYS.has(hashtagKey(tag))) {
        issues.push({
          code: 'recency_phrase',
          message: `Hashtag « ${tag} » : formule de récence interdite pour un scrutin ancien`,
        });
      }
    }
    const hook = script.scenes[0];
    const opening = [
      hook?.voiceover ?? '',
      hook?.onScreenText ?? '',
      script.title,
    ].join(' ');
    for (const year of new Set(facts.ballots.map((b) => b.date.slice(0, 4)))) {
      if (!new RegExp(`(?<!\\d)${year}(?!\\d)`).test(opening)) {
        issues.push({
          code: 'missing_year',
          message: `L'année du vote (${year}) doit être dite ou affichée dès l'accroche ou dans le titre`,
        });
      }
    }
  }

  return issues;
}
