'use client';

/**
 * Page /moderation (rendu client) : tableau des liens externes en attente
 * avec boutons Approuver / Rejeter / Supprimer, rechargé après chaque
 * décision. Un clic sur une ligne ouvre un tiroir qui charge la fiche
 * publique de l'élu concerné dans une iframe, les trois mêmes actions
 * répétées en haut. Actions serveur : listPendingLinks, moderateLink
 * (./actions.ts, rôles admin et moderator).
 *
 * Pièges :
 * - la fiche affichée dans l'iframe est la page publique en production, donc
 *   le lien en attente n'y figure pas encore (`status = 'pending'`) : elle
 *   sert à identifier l'élu, pas à prévisualiser le résultat ;
 * - l'URL modérée n'est pas cadrable (Instagram, TikTok, X et Facebook
 *   renvoient X-Frame-Options: DENY), d'où un lien qui l'ouvre dans un
 *   onglet plutôt qu'une seconde iframe ;
 * - la fiche est résolue par `officials.slug`, avec repli sur l'UUID que le
 *   site accepte aussi (voir `packages/site/src/pages/elus/[slug]/index.astro`) :
 *   ne pas revenir à une URL reconstruite depuis prénom-nom, fausse pour les
 *   noms accentués ou composés.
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
  Drawer,
  Anchor,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { listPendingLinks, moderateLink } from './actions';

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
}

const platformLabels: Record<string, string> = {
  instagram: 'Instagram',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  twitter: 'X (Twitter)',
  facebook: 'Facebook',
  linkedin: 'LinkedIn',
};

const SITE_URL = 'https://www.elupedia.fr';

/**
 * Fiche publique de l'élu. Le slug est le permalink officiel ; l'UUID sert de
 * repli pour les fiches qui n'en ont pas encore, le site acceptant les deux.
 */
function publicProfileUrl(link: PendingLink) {
  return `${SITE_URL}/elus/${link.officialSlug ?? link.officialId}`;
}

function officialName(link: PendingLink) {
  return `${link.officialFirstName} ${link.officialLastName}`;
}

export default function ModerationPage() {
  const [links, setLinks] = useState<PendingLink[]>([]);
  const [selected, setSelected] = useState<PendingLink | null>(null);
  const [busy, setBusy] = useState(false);
  const [opened, { open, close }] = useDisclosure(false);

  async function loadLinks() {
    const data = await listPendingLinks();
    setLinks(data as PendingLink[]);
  }

  useEffect(() => {
    loadLinks();
  }, []);

  function openDrawer(link: PendingLink) {
    setSelected(link);
    open();
  }

  async function handleAction(
    linkId: string,
    action: 'published' | 'rejected' | 'deleted',
  ) {
    setBusy(true);
    try {
      await moderateLink(linkId, action);
      // Le lien décidé quitte la file : laisser le tiroir ouvert sur une
      // fiche qui n'a plus de demande en attente n'aurait pas de sens.
      if (selected?.id === linkId) {
        close();
        setSelected(null);
      }
      await loadLinks();
    } finally {
      setBusy(false);
    }
  }

  /** Les trois décisions, identiques dans la ligne et en haut du tiroir. */
  function ActionButtons({
    link,
    size,
  }: {
    link: PendingLink;
    size: 'xs' | 'sm';
  }) {
    return (
      <Group gap="xs">
        <Button
          size={size}
          color="green"
          disabled={busy}
          onClick={() => handleAction(link.id, 'published')}
        >
          Approuver
        </Button>
        <Button
          size={size}
          color="orange"
          variant="outline"
          disabled={busy}
          onClick={() => handleAction(link.id, 'rejected')}
        >
          Rejeter
        </Button>
        <Button
          size={size}
          color="red"
          variant="outline"
          disabled={busy}
          onClick={() => handleAction(link.id, 'deleted')}
        >
          Supprimer
        </Button>
      </Group>
    );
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

      {links.length === 0 ? (
        <Text c="dimmed">Aucun lien en attente de modération.</Text>
      ) : (
        <Table highlightOnHover>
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
            {links.map((link) => (
              // La ligne entière ouvre le tiroir. tabIndex et onKeyDown la
              // rendent utilisable au clavier, ce qu'un onClick seul sur un
              // <tr> ne permet pas.
              <Table.Tr
                key={link.id}
                style={{ cursor: 'pointer' }}
                tabIndex={0}
                aria-label={`Ouvrir la fiche de ${officialName(link)}`}
                onClick={() => openDrawer(link)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    openDrawer(link);
                  }
                }}
              >
                <Table.Td>
                  <Anchor
                    href={publicProfileUrl(link)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(event) => event.stopPropagation()}
                  >
                    {officialName(link)}
                  </Anchor>
                </Table.Td>
                <Table.Td>
                  <Badge variant="light">
                    {platformLabels[link.platform] ?? link.platform}
                  </Badge>
                </Table.Td>
                <Table.Td>
                  <Anchor
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(event) => event.stopPropagation()}
                  >
                    {link.url.length > 50
                      ? `${link.url.slice(0, 50)}…`
                      : link.url}
                  </Anchor>
                </Table.Td>
                <Table.Td>{link.source}</Table.Td>
                <Table.Td>{link.capturedAt ?? '—'}</Table.Td>
                {/* Les boutons décident sans ouvrir le tiroir. */}
                <Table.Td onClick={(event) => event.stopPropagation()}>
                  <ActionButtons link={link} size="xs" />
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}

      <Drawer
        opened={opened}
        onClose={close}
        position="right"
        size="90%"
        title={selected ? officialName(selected) : ''}
      >
        {selected && (
          <Stack gap="sm">
            <ActionButtons link={selected} size="sm" />

            <Group gap="xs" align="center">
              <Badge variant="light">
                {platformLabels[selected.platform] ?? selected.platform}
              </Badge>
              <Text size="sm" c="dimmed">
                {selected.source}
              </Text>
              <Text size="sm" c="dimmed">
                Détecté le {selected.capturedAt ?? '—'}
              </Text>
            </Group>

            {/* Le réseau social refuse l'affichage en iframe : lien sortant. */}
            <Anchor
              href={selected.url}
              target="_blank"
              rel="noopener noreferrer"
              size="sm"
            >
              {selected.url}
            </Anchor>

            <Text size="xs" c="dimmed">
              Fiche publique de l&apos;élu. Le lien en attente n&apos;y figure
              pas encore : il n&apos;apparaîtra qu&apos;une fois approuvé.
            </Text>

            <iframe
              src={publicProfileUrl(selected)}
              title={`Fiche publique de ${officialName(selected)}`}
              style={{
                width: '100%',
                height: '75vh',
                border: '1px solid var(--mantine-color-gray-3)',
                borderRadius: 'var(--mantine-radius-sm)',
              }}
            />
          </Stack>
        )}
      </Drawer>
    </Stack>
  );
}
