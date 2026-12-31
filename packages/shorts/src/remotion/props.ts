/**
 * Props de la composition Remotion d'un short (`ShortProps`) et constantes de
 * cadre (FPS 30, 1080 × 1920). Contrat entre le rendu et les composants :
 * `render.ts` assemble les props et les passe au bundle, `remotion/Root.tsx`
 * fournit des valeurs par défaut pour la preview, `Short.tsx` et `scenes.tsx`
 * les lisent.
 *
 * Sources : `facts` (script-facts.ts), `script` (script-schema.ts), `voiceover`
 * (voiceover.ts). `broll` et `photos` sont des chemins relatifs au dossier public
 * du rendu, construits par render.ts.
 */
import type { ShortFacts } from '../script-facts.js';
import type { ShortScript } from '../script-schema.js';
import type { StoredVoiceover } from '../voiceover.js';

/**
 * Props de la composition, sérialisables en JSON (passées au bundle). Alias de
 * type et non interface : Remotion attend un `Record<string, unknown>`.
 */
export type ShortProps = {
  facts: ShortFacts;
  script: ShortScript;
  voiceover: StoredVoiceover | null;
  /** Images de b-roll (chemins relatifs au dossier public du rendu). */
  broll: string[];
  /** Photos disponibles localement : officialId → chemin relatif au dossier public. */
  photos: Record<string, string>;
};

export const FPS = 30;
export const WIDTH = 1080;
export const HEIGHT = 1920;
