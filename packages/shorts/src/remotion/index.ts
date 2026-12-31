/**
 * Point d'entrée Remotion des shorts : enregistre la racine de composition
 * (`RemotionRoot`, remotion/Root.tsx) auprès de Remotion. Ne contient aucune
 * logique.
 *
 * Appelants : `render.ts` (ENTRY_POINT, passé à `bundle()` pour le rendu) et le
 * script `preview` de packages/shorts/package.json (`remotion studio`).
 */
import { registerRoot } from 'remotion';
import { RemotionRoot } from './Root.js';

registerRoot(RemotionRoot);
