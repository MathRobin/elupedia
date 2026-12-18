/**
 * Silhouette neutre (tête et épaules, sans genre) affichée à la place d'un
 * portrait quand un élu n'a ni `photo_url` ni `s3_photo_url` (#542). Périmètre :
 * tout élu sans photo, plus seulement les membres du gouvernement.
 *
 * Décorative (`aria-hidden`) : le nom écrit à côté porte l'information, donc
 * pas de texte alternatif trompeur. La couleur vient de `currentColor` ou de
 * `className` (jamais de couleur seule pour porter une information).
 *
 * Appelants (rendu serveur, sans directive client) :
 * - `pages/elus/[slug]/index.astro` (fiche) ;
 * - `components/OfficialsList.tsx` (annuaire `/elus`) ;
 * - `pages/gouvernement.astro` ;
 * - `pages/commissions/[slug].astro` (membres) ;
 * - `pages/scrutins/[id].astro` (électeurs) ;
 * - `pages/elus/[slug]/embed.astro`.
 * L'image OG (`pages/api/og/official/[slug].png.ts`) et l'image Postiz
 * (`scripts/generate-social-image.ts`) ne l'importent pas : satori ne rend pas
 * les composants React, elles ont leur propre nœud SVG de même forme.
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
