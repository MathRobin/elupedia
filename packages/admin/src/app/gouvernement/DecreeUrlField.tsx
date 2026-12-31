'use client';

/**
 * Saisie du décret JORF d'un mandat gouvernemental (#538), onglet « Mandats
 * gouvernementaux en cours » de /gouvernement : champ par ligne
 * (`DecreeUrlField`), compteur « n sur N renseignés » et filtre « Sans décret »
 * (`DecreeUrlSummary`). L'état est écrit en texte (« Décret saisi » /
 * « Décret absent »), jamais porté par la couleur seule. L'action serveur est
 * reçue en propriété (`save`) ; la validation `normalizeDecreeUrl` est refaite
 * côté serveur.
 */
import { useState } from 'react';
import {
  Anchor,
  Button,
  Checkbox,
  Group,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { normalizeDecreeUrl } from '@elupedia/shared/src/decree-url.js';
import type { DecreeUrlResult } from './actions';

type Save = (decreeUrl: string) => Promise<DecreeUrlResult>;

export function filterWithoutDecree<T extends { decreeUrl: string | null }>(
  rows: T[],
): T[] {
  return rows.filter((r) => !r.decreeUrl);
}

/** Valide puis enregistre : une saisie refusée n'appelle pas le serveur. */
export async function submitDecreeUrl(
  draft: string,
  save: Save,
): Promise<DecreeUrlResult> {
  const { value, error } = normalizeDecreeUrl(draft);
  if (error) return { ok: false, message: error };
  try {
    return await save(value ?? '');
  } catch {
    return {
      ok: false,
      message: 'erreur technique : lien non enregistré, réessayer',
    };
  }
}

export function DecreeUrlSummary({
  rows,
  withoutDecree,
  onChange,
}: {
  rows: { decreeUrl: string | null }[];
  withoutDecree: boolean;
  onChange: (value: boolean) => void;
}) {
  const filled = rows.length - filterWithoutDecree(rows).length;
  return (
    <Group gap="lg">
      <Text size="sm">
        Décret JORF : {filled} sur {rows.length} renseigné(s)
      </Text>
      <Checkbox
        label="Sans décret"
        checked={withoutDecree}
        onChange={(e) => onChange(e.currentTarget.checked)}
      />
    </Group>
  );
}

export function DecreeUrlField({
  name,
  typeLabel,
  saved,
  save,
  onSaved,
}: {
  name: string;
  typeLabel: string;
  saved: string | null;
  save: Save;
  onSaved: (decreeUrl: string | null, message: string) => void;
}) {
  const [draft, setDraft] = useState(saved ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    const result = await submitDecreeUrl(draft, save);
    setBusy(false);
    if (!result.ok) {
      setError(`Refusé : ${result.message}`);
      return;
    }
    setError(null);
    setDraft(result.decreeUrl ?? '');
    onSaved(result.decreeUrl ?? null, result.message);
  }

  return (
    <Stack gap={4} miw={300}>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Group gap="xs" wrap="nowrap" align="flex-start">
          <TextInput
            size="xs"
            type="url"
            flex={1}
            aria-label={`Lien du décret JORF : ${name}, ${typeLabel}`}
            placeholder="https://www.legifrance.gouv.fr/…"
            value={draft}
            error={error}
            onChange={(e) => {
              setDraft(e.currentTarget.value);
              setError(null);
            }}
          />
          <Button
            type="submit"
            size="xs"
            variant="default"
            loading={busy}
            aria-label={`Enregistrer le décret de ${name}, ${typeLabel}`}
          >
            Enregistrer
          </Button>
        </Group>
      </form>
      {saved ? (
        <Group gap="xs">
          <Text size="xs">Décret saisi</Text>
          <Anchor
            href={saved}
            target="_blank"
            rel="noopener noreferrer"
            size="xs"
          >
            Ouvrir le décret (nouvel onglet)
          </Anchor>
        </Group>
      ) : (
        <Text size="xs">Décret absent</Text>
      )}
    </Stack>
  );
}
