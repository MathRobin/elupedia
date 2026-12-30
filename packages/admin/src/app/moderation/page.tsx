'use client';

/**
 * Page /moderation (rendu client) : tableau des liens externes en attente
 * avec boutons Approuver / Rejeter / Supprimer, rechargé après chaque
 * décision. Actions serveur : listPendingLinks, moderateLink (./actions.ts,
 * rôles admin et moderator).
 *
 * L'ordre de la file (prénom puis nom de l'élu, collation française) est fixé
 * par listPendingLinks, côté serveur (./sort-links.ts). La page ne trie pas :
 * elle affiche la liste reçue, y compris après une décision.
 *
 * À côté du nom de l'élu, une icône par lien déjà publié (lecture seule, voir
 * ./published-link-icons.tsx). Les boutons Approuver, Rejeter et Supprimer ne
 * touchent qu'au lien en attente de la ligne : les liens publiés restent.
 *
 * Si l'élu a déjà un lien publié sur la même plateforme, « Approuver » devient
 * « Remplacer » (./same-platform-notice.tsx signale la ligne). « Remplacer »
 * publie le lien en attente et rejette ces liens publiés de même plateforme
 * (`replaceLink`, ./actions.ts) : ils ne sont jamais supprimés.
 *
 * Pas de prévisualisation de la cible dans un tiroir : la seule chose utile à
 * voir pour décider est la page du réseau social, et elle n'est pas cadrable.
 * Mesuré le 04/12/2026 sur les plateformes réellement présentes dans la file
 * (Instagram 45 %, YouTube 35 %, LinkedIn 11 %, TikTok 8 %) :
 * - Instagram renvoie `X-Frame-Options: DENY`, y compris sur `/<compte>/embed` ;
 * - YouTube renvoie `SAMEORIGIN` sur les URL `@handle`, jusqu'au bout des
 *   redirections ;
 * - LinkedIn impose `frame-ancestors 'self' *.www.linkedin.com:*` ;
 * - seul `tiktok.com/embed/@compte` s'affiche, soit 8 % de la file.
 * Un tiroir afficherait donc un cadre vide neuf fois sur dix. L'URL reste un
 * lien sortant, ouvert dans un onglet. Voir docs/KNOWN-ISSUES.md pour les deux
 * pistes qui rendraient la prévisualisation possible (jetons d'API oEmbed, ou
 * capture d'écran côté serveur).
 *
 * La fiche publique de l'élu est résolue par `officials.slug`, avec repli sur
 * l'UUID que le site accepte aussi (voir
 * `packages/site/src/pages/elus/[slug]/index.astro`) : ne pas revenir à une URL
 * reconstruite depuis prénom-nom, fausse pour les noms accentués ou composés.
 */
import { useEffect, useState } from 'react';
import {
  Table,
  Button,
  Group,
  Title,
  Stack,
  Badge,
  Text,
  Anchor,
  Alert,
} from '@mantine/core';
import { listPendingLinks, moderateLink, replaceLink } from './actions';
import { PublishedLinkIcons } from './published-link-icons';
import { SamePlatformNotice } from './same-platform-notice';
import {
  platformLabel,
  publishedOnSamePlatform,
  type PublishedLink,
} from './published-links';

interface PendingLink {
  id: string;
  officialId: string;
  officialSlug: string | null;
  platform: string;
  url: string;
  source: string;
  capturedAt: string | null;
  officialFirstName: string;
  officialLastName: string;
  publishedLinks: PublishedLink[];
}

const SITE_URL = 'https://www.elupedia.fr';

/**
 * Fiche publique de l'élu. Le slug est le permalink officiel ; l'UUID sert de
 * repli pour les fiches qui n'en ont pas encore, le site acceptant les deux.
 */
function publicProfileUrl(link: PendingLink) {
  return `${SITE_URL}/elus/${link.officialSlug ?? link.officialId}`;
}

export default function ModerationPage() {
  const [links, setLinks] = useState<PendingLink[]>([]);
  const [busy, setBusy] = useState(false);
  // Erreur de la dernière action (ex. « Lien déjà traité »), affichée à l'écran.
  const [error, setError] = useState<string | null>(null);

  async function loadLinks() {
    const data = await listPendingLinks();
    setLinks(data as PendingLink[]);
  }

  useEffect(() => {
    loadLinks();
  }, []);

  /** Lance une action serveur, recharge la file et affiche l'erreur éventuelle. */
  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await loadLinks();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action impossible.');
      await loadLinks();
    } finally {
      setBusy(false);
    }
  }

  function handleAction(
    linkId: string,
    action: 'published' | 'rejected' | 'deleted',
  ) {
    return run(() => moderateLink(linkId, action));
  }

  function handleReplace(linkId: string) {
    return run(() => replaceLink(linkId));
  }

  return (
    <Stack>
      <Group gap="sm" align="center">
        <Title order={2}>Queue de modération</Title>
        {/* Nombre de liens en attente, mis à jour après chaque action. */}
        <Badge
          size="lg"
          variant="filled"
          aria-label={`${links.length} en attente`}
        >
          {links.length}
        </Badge>
      </Group>

      {error && (
        <Alert color="red" variant="light" role="alert" title="Action refusée">
          {error}
        </Alert>
      )}

      {links.length === 0 ? (
        <Text c="dimmed">Aucun lien en attente de modération.</Text>
      ) : (
        <Table>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Élu</Table.Th>
              <Table.Th>Plateforme</Table.Th>
              <Table.Th>URL</Table.Th>
              <Table.Th>Source</Table.Th>
              <Table.Th>Détecté le</Table.Th>
              <Table.Th>Actions</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {links.map((link) => {
              const replaced = publishedOnSamePlatform(
                link.platform,
                link.publishedLinks,
              );
              return (
                <Table.Tr key={link.id}>
                  <Table.Td>
                    <Group gap="xs" wrap="nowrap">
                      <Anchor
                        href={publicProfileUrl(link)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {link.officialFirstName} {link.officialLastName}
                      </Anchor>
                      <PublishedLinkIcons links={link.publishedLinks} />
                    </Group>
                  </Table.Td>
                  <Table.Td>
                    <Stack gap={4} align="flex-start">
                      <Badge variant="light">
                        {platformLabel(link.platform)}
                      </Badge>
                      <SamePlatformNotice
                        platform={link.platform}
                        replaced={replaced}
                      />
                    </Stack>
                  </Table.Td>
                  <Table.Td>
                    <Anchor
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {link.url.length > 50
                        ? `${link.url.slice(0, 50)}…`
                        : link.url}
                    </Anchor>
                  </Table.Td>
                  <Table.Td>{link.source}</Table.Td>
                  <Table.Td>{link.capturedAt ?? '—'}</Table.Td>
                  <Table.Td>
                    <Group gap="xs">
                      {replaced.length > 0 ? (
                        <Button
                          size="xs"
                          color="green"
                          disabled={busy}
                          onClick={() => handleReplace(link.id)}
                        >
                          Remplacer
                        </Button>
                      ) : (
                        <Button
                          size="xs"
                          color="green"
                          disabled={busy}
                          onClick={() => handleAction(link.id, 'published')}
                        >
                          Approuver
                        </Button>
                      )}
                      <Button
                        size="xs"
                        color="orange"
                        variant="outline"
                        disabled={busy}
                        onClick={() => handleAction(link.id, 'rejected')}
                      >
                        Rejeter
                      </Button>
                      <Button
                        size="xs"
                        color="red"
                        variant="outline"
                        disabled={busy}
                        onClick={() => handleAction(link.id, 'deleted')}
                      >
                        Supprimer
                      </Button>
                    </Group>
                  </Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      )}
    </Stack>
  );
}
