'use client';

/**
 * Modale « Information fausse » d'un mandat gouvernemental en cours (#514),
 * partagée par l'onglet « Mandats gouvernementaux en cours » de /gouvernement
 * et par la fiche /elus/[id]. Confirmation écrite (le mandat reste en base,
 * marqué erroné, sort de /gouvernement et de la fiche publique ; pas
 * d'annulation dans l'admin), lien source http(s) obligatoire sans exception
 * (#513), note facultative, auteur tracé côté serveur
 * (email de la session). Appelle `markMandateInformationFausse`
 * (./actions.ts) ; aucune information n'est portée par la couleur seule.
 *
 * Si la fiche AN de l'élu manque, le serveur répond « provenance absente » :
 * la modale demande alors le nom du jeu de données et sa date de récupération.
 * Pour ajouter un champ, l'ajouter à `InformationFausseInput` (actions.ts) et
 * au formulaire ci-dessous.
 */
import { useState } from 'react';
import {
  Alert,
  Button,
  Group,
  Modal,
  Stack,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import {
  markMandateInformationFausse,
  type InformationFausseInput,
} from './actions';
import { checkInformationFausseSource } from './missions';

/** Mandat visé par la modale : de quoi l'identifier à l'écran. */
export interface InformationFausseTarget {
  mandateId: string;
  /** Nom de la personne. */
  name: string;
  /** Type de mandat déjà libellé (« Ministre »). */
  typeLabel: string;
  /** Portefeuille, s'il est connu. */
  portfolio: string | null;
  /** Début du mandat, déjà formaté pour l'affichage. */
  startDate: string;
}

export function InformationFausseModal({
  target,
  onClose,
  onDone,
}: {
  target: InformationFausseTarget | null;
  onClose: () => void;
  /** Appelée après l'écriture réussie, avec le message du serveur. */
  onDone: (target: InformationFausseTarget, message: string) => void;
}) {
  const [note, setNote] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [needDataset, setNeedDataset] = useState(false);
  const [datasetName, setDatasetName] = useState('');
  const [datasetFetchedAt, setDatasetFetchedAt] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function close() {
    if (busy) return;
    setNote('');
    setSourceUrl('');
    setNeedDataset(false);
    setDatasetName('');
    setDatasetFetchedAt('');
    setError(null);
    onClose();
  }

  async function submit() {
    if (!target) return;
    const sourceError = checkInformationFausseSource(sourceUrl);
    if (sourceError) {
      setError(sourceError);
      return;
    }
    if (needDataset && (!datasetName.trim() || !datasetFetchedAt.trim())) {
      setError(
        'fiche AN absente : renseigner le nom du jeu de données et sa date de récupération',
      );
      return;
    }
    const input: InformationFausseInput = {
      mandateId: target.mandateId,
      sourceUrl: sourceUrl.trim(),
      note: note.trim() || undefined,
      datasetName: needDataset ? datasetName.trim() : undefined,
      datasetFetchedAt: needDataset ? datasetFetchedAt.trim() : undefined,
    };
    setBusy(true);
    setError(null);
    let result;
    try {
      result = await markMandateInformationFausse(input);
    } catch (e) {
      result = {
        ok: false as const,
        message: e instanceof Error ? e.message : 'Erreur inconnue',
        needsDataset: false,
      };
    } finally {
      setBusy(false);
    }
    if (!result.ok) {
      setError(result.message);
      if (result.needsDataset) setNeedDataset(true);
      return;
    }
    const done = target;
    setNote('');
    setSourceUrl('');
    setNeedDataset(false);
    setDatasetName('');
    setDatasetFetchedAt('');
    onDone(done, result.message);
  }

  return (
    <Modal
      opened={target !== null}
      onClose={close}
      title={target ? `Information fausse : ${target.name}` : ''}
      size="lg"
    >
      {target ? (
        <Stack gap="md">
          <Text size="sm">
            Marquer comme information fausse le mandat « {target.typeLabel} » de{' '}
            {target.name}
            {target.portfolio ? ` (${target.portfolio})` : ''}, début{' '}
            {target.startDate} ?
          </Text>
          <Alert color="red" title="Confirmer : information fausse">
            Le mandat reste en base, marqué erroné, et sort de /gouvernement et
            de la fiche publique. La décision est consignée avec votre email.
            Cette page n&apos;offre pas d&apos;annulation.
          </Alert>

          {needDataset ? (
            <Alert color="yellow" title="Fiche AN absente">
              <Text size="sm">
                L&apos;élu n&apos;a pas de fiche AN enregistrée : renseigner le
                jeu de données lu et sa date de récupération.
              </Text>
              <TextInput
                label="Nom du jeu de données"
                required
                value={datasetName}
                onChange={(e) => setDatasetName(e.currentTarget.value)}
              />
              <TextInput
                type="date"
                label="Date de récupération"
                required
                value={datasetFetchedAt}
                onChange={(e) => setDatasetFetchedAt(e.currentTarget.value)}
              />
            </Alert>
          ) : null}

          <TextInput
            label="Lien vers la source (http ou https)"
            description="Obligatoire : une page publique qui permet de constater l'erreur, par exemple la liste officielle du Gouvernement."
            required
            placeholder="https://"
            value={sourceUrl}
            onChange={(e) => setSourceUrl(e.currentTarget.value)}
          />

          <Textarea
            label="Note (optionnelle)"
            autosize
            minRows={2}
            value={note}
            onChange={(e) => setNote(e.currentTarget.value)}
          />

          {error ? (
            <Alert color="red" title="Décision refusée">
              {error}
            </Alert>
          ) : null}

          <Group justify="flex-end">
            <Button variant="default" onClick={close} disabled={busy}>
              Annuler
            </Button>
            <Button color="red" loading={busy} onClick={submit}>
              Confirmer : information fausse
            </Button>
          </Group>
        </Stack>
      ) : null}
    </Modal>
  );
}
