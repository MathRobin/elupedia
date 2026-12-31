/**
 * Couleurs, police et libellé de groupe de la composition Remotion des shorts.
 * Constantes d'affichage, aucune source de données.
 *
 * Appelants : remotion/Short.tsx et vote-icons.tsx (COLORS), components.tsx
 * (COLORS, FONT), scenes.tsx (COLORS, FONT, `shortGroupName`, qui garde le sigle
 * entre parenthèses d'un libellé de groupe, sinon le libellé entier).
 * Piège : `POSITION_LABELS` n'est importé par aucun fichier ; script-facts.ts a sa
 * propre copie.
 */
export const COLORS = {
  bgTop: '#0f172a',
  bgBottom: '#1e293b',
  text: '#f8fafc',
  muted: '#94a3b8',
  accent: '#60a5fa',
  for: '#10b981',
  against: '#ef4444',
  abstain: '#f59e0b',
  absent: '#475569',
  band: 'rgba(15, 23, 42, 0.72)',
} as const;

export const FONT = 'Inter, "Helvetica Neue", Helvetica, Arial, sans-serif';

export const POSITION_LABELS: Record<string, string> = {
  for: 'Pour',
  against: 'Contre',
  abstain: 'Abstention',
  absent: 'Absents',
  pour: 'Pour',
  contre: 'Contre',
  abstention: 'Abstention',
};

/** Sigle entre parenthèses d'un libellé de groupe, sinon le libellé. */
export function shortGroupName(name: string): string {
  const m = name.match(/\(([^)]+)\)\s*$/);
  return m ? m[1] : name;
}
