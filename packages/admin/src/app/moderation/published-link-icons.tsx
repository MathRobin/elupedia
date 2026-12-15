/**
 * Icônes des liens publiés d'un élu, affichées à côté de son nom dans la
 * queue de modération (page.tsx). Une icône par lien publié, y compris deux
 * liens sur le même réseau.
 *
 * Chaque icône est un lien sortant (`target="_blank"`, `rel="noopener
 * noreferrer"`) dont le libellé accessible et l'info-bulle donnent la
 * plateforme et l'URL. La plateforme est lue dans l'icône et le libellé,
 * jamais dans la couleur seule (utilisateur daltonien) : l'icône est
 * décorative (`aria-hidden`), le libellé porte l'information.
 *
 * Icônes Font Awesome 6.7.2 (brands, repli en solid), chargées une fois par la
 * racine de l'app (app/layout.tsx), comme sur le site. Pas de dépendance npm.
 *
 * Données : `links` vient de `listPendingLinks` (./actions.ts), lecture
 * seule. Les liens dont l'URL n'est pas http(s) ne sont pas rendus.
 */
import { Anchor, Badge, Group } from '@mantine/core';
import {
  isHttpUrl,
  platformLabel,
  type PublishedLink,
} from './published-links';

/** Classe Font Awesome par plateforme connue. */
const platformIconClasses: Readonly<Record<string, string>> = {
  instagram: 'fa-brands fa-instagram',
  tiktok: 'fa-brands fa-tiktok',
  youtube: 'fa-brands fa-youtube',
  twitter: 'fa-brands fa-x-twitter',
  facebook: 'fa-brands fa-facebook',
  linkedin: 'fa-brands fa-linkedin',
  wikipedia_fr: 'fa-brands fa-wikipedia-w',
};

/** Icône de repli : fiche officielle, site personnel, MaDada… */
const FALLBACK_ICON_CLASS = 'fa-solid fa-link';

/**
 * `Object.hasOwn` : une plateforme comme « constructor » ne doit pas renvoyer
 * une propriété du prototype au lieu du repli.
 */
function platformIconClass(platform: string): string {
  return Object.hasOwn(platformIconClasses, platform)
    ? platformIconClasses[platform]
    : FALLBACK_ICON_CLASS;
}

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
              <i
                className={platformIconClass(link.platform)}
                aria-hidden="true"
              />
            </Badge>
          </Anchor>
        );
      })}
    </Group>
  );
}
