/**
 * Icônes des liens publiés d'un élu, affichées à côté de son nom dans la
 * queue de modération (page.tsx). Une icône par lien publié, y compris deux
 * liens sur le même réseau.
 *
 * Chaque icône est un lien sortant (`target="_blank"`, `rel="noopener
 * noreferrer"`) dont le libellé accessible et l'info-bulle donnent la
 * plateforme et l'URL. La plateforme est lue dans le monogramme et le libellé,
 * jamais dans la couleur seule (utilisateur daltonien).
 *
 * Données : `links` vient de `listPendingLinks` (./actions.ts), lecture
 * seule. Les liens dont l'URL n'est pas http(s) ne sont pas rendus.
 * Pas de bibliothèque d'icônes dans l'admin : le monogramme en tient lieu.
 */
import { Anchor, Badge, Group } from '@mantine/core';
import {
  isHttpUrl,
  platformLabel,
  platformMonogram,
  type PublishedLink,
} from './published-links';

export function PublishedLinkIcons({ links }: { links: PublishedLink[] }) {
  const visible = links.filter((link) => isHttpUrl(link.url));
  if (visible.length === 0) return null;

  return (
    <Group gap={4} wrap="nowrap">
      {visible.map((link) => {
        const label = `${platformLabel(link.platform)} : ${link.url}`;
        return (
          <Anchor
            key={link.id}
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={label}
            title={label}
            underline="never"
          >
            <Badge component="span" variant="outline" size="sm">
              {platformMonogram(link.platform)}
            </Badge>
          </Anchor>
        );
      })}
    </Group>
  );
}
