'use client';

/**
 * Page /inscriptions (rendu client) : suivi des inscriptions e-mail (#664,
 * M32T10). Compteurs des inscriptions confirmées et non désinscrites (par
 * type, par semaine, par formule envisagée) : nombres seulement, aucune
 * adresse de l'alerte. Liste des inscrits à la liste d'attente, export CSV
 * (lien vers la route `/api/inscriptions/liste-attente`, sans adresse dans
 * l'URL) et suppression d'une adresse après confirmation qui la nomme.
 * Actions : chargerPageInscriptions, supprimerAdresseInscription (./actions.ts).
 * Réservée à admin : RequireRole (affichage) et contrôle dans chaque action.
 * Table absente : message, sans erreur. Aucune information n'est portée par la
 * couleur seule (daltonisme) : chaque état a un libellé écrit.
 */
import { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Group,
  Modal,
  Stack,
  Table,
  Text,
  Title,
} from '@mantine/core';
import { RequireRole } from '@/components/RequireRole';
import {
  chargerPageInscriptions,
  supprimerAdresseInscription,
} from './actions';
import type {
  ChargementInscriptions,
  InscritAttente,
} from '@/lib/email-inscriptions';

/** Date d'un instant ISO, affichée en français. */
function dateFr(iso: string): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('fr-FR');
}

/** Semaine AAAA-MM-JJ (lundi) calculée côté serveur, affichée telle quelle en JJ/MM/AAAA. */
function jourFr(aaaammjj: string): string {
  const [annee, mois, jour] = aaaammjj.split('-');
  return `${jour}/${mois}/${annee}`;
}

function InscriptionsContent() {
  const [chargement, setChargement] = useState<ChargementInscriptions | null>(
    null,
  );
  const [aSupprimer, setASupprimer] = useState<InscritAttente | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function charger() {
    setChargement(await chargerPageInscriptions());
  }

  useEffect(() => {
    charger();
  }, []);

  async function confirmerSuppression() {
    if (!aSupprimer) return;
    setEnCours(true);
    try {
      const resultat = await supprimerAdresseInscription(aSupprimer.email);
      setMessage(
        resultat.deleted
          ? `Adresse supprimée, avec ${resultat.subscriptionsDeleted} inscription(s). Son opposition éventuelle reste enregistrée.`
          : 'Adresse introuvable : rien n’a été supprimé.',
      );
      setASupprimer(null);
      await charger();
    } finally {
      setEnCours(false);
    }
  }

  if (chargement === null) {
    return <Text>Chargement…</Text>;
  }

  if (chargement.status === 'table_absente') {
    return (
      <Stack>
        <Title order={2}>Inscriptions e-mail</Title>
        <Alert color="gray" title="Table absente">
          La table des inscriptions n’existe pas sur cet environnement
          (migration 0064 non appliquée). Rien à afficher.
        </Alert>
      </Stack>
    );
  }

  const { statistiques, attente } = chargement;
  const rienEncore =
    statistiques.parType.alerte === 0 && statistiques.parType.attente === 0;

  return (
    <Stack>
      <Title order={2}>Inscriptions e-mail</Title>
      <Text size="sm" c="dimmed">
        Inscriptions confirmées et non désinscrites. Compteurs seulement pour
        l’alerte parrainages : aucune adresse n’est listée.
      </Text>

      {message && (
        <Alert
          color="blue"
          title="Suppression"
          withCloseButton
          onClose={() => setMessage(null)}
        >
          {message}
        </Alert>
      )}

      {rienEncore && (
        <Alert color="gray" title="Aucune inscription">
          Aucune inscription confirmée pour l’instant.
        </Alert>
      )}

      <Group align="flex-start" gap="xl">
        <Stack gap="xs">
          <Title order={4}>Par type</Title>
          <Table>
            <Table.Tbody>
              <Table.Tr>
                <Table.Th>Alerte parrainages</Table.Th>
                <Table.Td>{statistiques.parType.alerte} confirmée(s)</Table.Td>
              </Table.Tr>
              <Table.Tr>
                <Table.Th>Liste d’attente</Table.Th>
                <Table.Td>{statistiques.parType.attente} confirmée(s)</Table.Td>
              </Table.Tr>
            </Table.Tbody>
          </Table>
        </Stack>

        <Stack gap="xs">
          <Title order={4}>Liste d’attente par formule envisagée</Title>
          {statistiques.parFormule.length === 0 ? (
            <Text size="sm">Aucune inscription à la liste d’attente.</Text>
          ) : (
            <Table>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Formule</Table.Th>
                  <Table.Th>Nombre</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {statistiques.parFormule.map((l) => (
                  <Table.Tr key={l.formule || 'non-renseignee'}>
                    <Table.Td>{l.libelle}</Table.Td>
                    <Table.Td>{l.nombre}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          )}
        </Stack>
      </Group>

      <Stack gap="xs">
        <Title order={4}>Inscriptions confirmées par semaine</Title>
        {statistiques.parSemaine.length === 0 ? (
          <Text size="sm">Aucune inscription confirmée.</Text>
        ) : (
          <Table>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Semaine du (lundi)</Table.Th>
                <Table.Th>Alerte parrainages</Table.Th>
                <Table.Th>Liste d’attente</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {statistiques.parSemaine.map((s) => (
                <Table.Tr key={s.semaine}>
                  <Table.Td>{jourFr(s.semaine)}</Table.Td>
                  <Table.Td>{s.alerte}</Table.Td>
                  <Table.Td>{s.attente}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        )}
      </Stack>

      <Stack gap="xs">
        <Group justify="space-between">
          <Title order={4}>Liste d’attente ({attente.length})</Title>
          <Button
            component="a"
            href="/api/inscriptions/liste-attente"
            variant="light"
          >
            Exporter en CSV
          </Button>
        </Group>
        {attente.length === 0 ? (
          <Text size="sm">Aucun inscrit confirmé à la liste d’attente.</Text>
        ) : (
          <Table>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Adresse</Table.Th>
                <Table.Th>Confirmée le</Table.Th>
                <Table.Th>Formule envisagée</Table.Th>
                <Table.Th>Page d’origine</Table.Th>
                <Table.Th>Actions</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {attente.map((a) => (
                <Table.Tr key={a.email}>
                  <Table.Td>{a.email}</Table.Td>
                  <Table.Td>{dateFr(a.confirmeeLe)}</Table.Td>
                  <Table.Td>{a.libelleFormule}</Table.Td>
                  <Table.Td>{a.pageOrigine ?? '—'}</Table.Td>
                  <Table.Td>
                    <Button
                      color="red"
                      variant="subtle"
                      size="xs"
                      onClick={() => setASupprimer(a)}
                      aria-label={`Supprimer l’adresse ${a.email}`}
                    >
                      Supprimer
                    </Button>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        )}
      </Stack>

      <Modal
        opened={aSupprimer !== null}
        onClose={() => setASupprimer(null)}
        title="Supprimer définitivement cette adresse ?"
      >
        <Stack>
          <Text>
            L’adresse <strong>{aSupprimer?.email}</strong> et toutes ses
            inscriptions (alerte parrainages comprise) seront supprimées. Cette
            action est irréversible. Son opposition éventuelle reste
            enregistrée.
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setASupprimer(null)}>
              Annuler
            </Button>
            <Button
              color="red"
              loading={enCours}
              onClick={confirmerSuppression}
            >
              Supprimer définitivement
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}

export default function InscriptionsPage() {
  return (
    <RequireRole role="admin">
      <InscriptionsContent />
    </RequireRole>
  );
}
