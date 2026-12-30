/**
 * Signalétique d'une ligne de la queue de modération (page.tsx) quand l'élu a
 * déjà un lien publié sur la même plateforme que le lien en attente : « Remplacer »
 * rejettera ce lien publié. Affiche une icône d'avertissement et un libellé texte
 * avec la plateforme. Rien n'est rendu sans lien à remplacer.
 *
 * Pas de couleur seule pour coder l'information (utilisateur daltonien) : l'icône
 * est décorative (`aria-hidden`), le libellé porte le sens.
 *
 * Données : `replaced` vient de `publishedOnSamePlatform` (./published-links.ts),
 * calculé côté client à partir de `publishedLinks` reçus de `listPendingLinks`.
 */
import { Badge } from '@mantine/core';
import { platformLabel, type PublishedLink } from './published-links';

export function SamePlatformNotice({
  platform,
  replaced,
}: {
  platform: string;
  replaced: PublishedLink[];
}) {
  if (replaced.length === 0) return null;

  return (
    <Badge
      color="orange"
      variant="light"
      leftSection={
        <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
      }
    >
      Remplace le lien publié : {platformLabel(platform)}
    </Badge>
  );
}
