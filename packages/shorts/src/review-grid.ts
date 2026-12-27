import { z } from 'zod';

/**
 * Grille de relecture du vocabulaire, appliquée par le modèle à chaque short
 * avant la revue automatique (`review-auto.ts`). Une seule source : le prompt
 * et la validation de la réponse en dérivent. Modifier une règle ici, c'est
 * modifier ce que la revue laisse passer : relire avec Mathieu avant.
 *
 * Périmètre : pas de classement ni de comparaison d'élus, pas de notation,
 * pas de commentaire citoyen (voir CLAUDE.md, « Périmètre »).
 */

export const REVIEW_CONTROLS = [
  {
    code: 'neutre',
    rule: 'ton factuel et neutre : aucun jugement, aucun qualificatif de valeur (scandaleux, honteux, courageux, brillant…) sur un élu, un groupe, un vote ou une position ; phrases qui décrivent sans orienter.',
  },
  {
    code: 'perimetre',
    rule: 'aucun classement, aucune comparaison de la valeur ou de l’activité d’élus entre eux, aucune notation : le texte présente un scrutin et ses résultats, pas des personnes classées.',
  },
  {
    code: 'termes',
    rule: 'termes politiques et juridiques exacts : nom de l’instance, type de texte (projet ou proposition de loi, amendement, motion, résolution…), nature du vote (adoption, rejet), nom des groupes tel que publié ; pas de synonyme approximatif qui change le sens.',
  },
  {
    code: 'mots',
    rule: 'aucun mot déplacé, familier, argotique, vulgaire, ni tournure de sens douteux ; aucun mot en anglais inutile ; aucun terme qui suggère une intention prêtée à un élu.',
  },
  {
    code: 'orthographe',
    rule: 'orthographe, accords, accents et ponctuation corrects dans le texte lu et dans la description.',
  },
  {
    code: 'prononciation',
    rule: 'chaque prononciation listée (written → spoken) rend à l’oral le même mot que written : jamais un autre nom, un autre mot ni un mot ajouté. Sans liste, ok.',
  },
] as const;

export type ReviewControlCode = (typeof REVIEW_CONTROLS)[number]['code'];

export const REVIEW_CONTROL_CODES: readonly ReviewControlCode[] =
  REVIEW_CONTROLS.map((c) => c.code);

export const reviewVerdictSchema = z.object({
  controls: z
    .array(
      z.object({
        code: z.enum(
          REVIEW_CONTROL_CODES as [ReviewControlCode, ...ReviewControlCode[]],
        ),
        ok: z
          .boolean()
          .describe('true si le texte respecte cette règle, sinon false'),
        motif: z
          .string()
          .describe(
            'Vide si ok ; sinon l’écart précis en une phrase, avec le passage concerné',
          ),
      }),
    )
    .describe('Un contrôle par code de la grille, chacun une seule fois'),
});

export type ReviewVerdict = z.infer<typeof reviewVerdictSchema>;

export const REVIEW_SYSTEM_PROMPT = [
  'Tu relis le texte d’une vidéo courte qui présente un scrutin du Parlement français (texte lu par la voix off, puis description YouTube).',
  'Tu ne juges ni le fond politique ni le choix du scrutin : tu vérifies seulement le vocabulaire selon la grille ci-dessous.',
  'Pour chaque code, réponds ok (true) si le texte respecte la règle, sinon false avec le motif précis. En cas de doute réel, réponds false : un humain relira.',
  '',
  'Grille :',
  ...REVIEW_CONTROLS.map((c) => `- ${c.code} : ${c.rule}`),
  '',
  'Réponds uniquement avec la structure demandée : un contrôle par code, aucun code manquant ni répété.',
].join('\n');
