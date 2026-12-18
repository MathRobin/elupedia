/**
 * Silhouette neutre (tête et épaules, sans genre) affichée à la place d'un
 * portrait quand un élu n'a pas de photo : membres du Gouvernement sans portrait
 * AN ou Sénat (#542), et embed sans photo.
 *
 * Décorative (`aria-hidden`) : le nom écrit à côté porte l'information, donc
 * pas de texte alternatif trompeur. La couleur vient de `currentColor` ou de
 * `className` (jamais de couleur seule pour porter une information).
 *
 * Appelants : `pages/gouvernement.astro`, `pages/elus/[slug]/index.astro`,
 * `components/OfficialsList.tsx`. Rendu serveur (sans directive client) : pas
 * de JavaScript côté navigateur. L'image OG (satori) ne l'utilise pas : elle a
 * son propre nœud SVG dans `pages/api/og/official/[slug].png.ts`.
 *
 * Pièges : ne pas utiliser pour une photo chargée. Une photo cassée doit
 * réafficher cette silhouette via le repli `onerror` de la fiche, pas via un
 * `<img>` vide.
 */

/** Props : classes Tailwind (taille, couleur) appliquées au SVG. */
export interface PortraitSilhouetteProps {
  className?: string;
}

export default function PortraitSilhouette({
  className,
}: PortraitSilhouetteProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="8.25" r="4.25" />
      <path d="M3.5 21.5c0-4.7 3.8-8.5 8.5-8.5s8.5 3.8 8.5 8.5z" />
    </svg>
  );
}
