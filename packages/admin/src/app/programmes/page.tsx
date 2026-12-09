'use client';

/**
 * Page /programmes (rendu client) : saisie des candidatures à une élection
 * et de leurs propositions de programme (M23T3).
 *
 * Colonne gauche : candidatures de l'élection choisie, créer et modifier
 * (nom, slug d'URL, parti, déclaration, fiche élu liée par son slug).
 * Colonne droite : propositions du candidat sélectionné, créer, modifier,
 * publier, retirer, consulter l'historique. Une proposition reste en brouillon
 * tant qu'un éditeur ne la publie pas explicitement.
 *
 * Actions serveur : ./actions.ts (rôles admin et moderator). La validation des
 * champs est dans ./validation.ts et est refaite côté serveur.
 *
 * Les statuts et natures de citation sont affichés par libellé écrit, jamais
 * par couleur seule (jamais la couleur seule).
 */
import { useEffect, useState, useCallback } from 'react';
import {
  Alert,
  Badge,
  Button,
  Group,
  Modal,
  Select,
  SegmentedControl,
  Stack,
  Table,
  Text,
  Textarea,
  TextInput,
  Title,
  Anchor,
} from '@mantine/core';
import {
  listElections,
  listThemes,
  listCandidates,
  listProposals,
  listProposalRevisions,
  createCandidate,
  updateCandidate,
  createProposal,
  updateProposal,
  setProposalStatus,
} from './actions';
import { slugifyCandidateName } from './slug';

interface Election {
  id: string;
  label: string;
  year: number;
}

interface Theme {
  id: string;
  slug: string;
  label: string;
}

interface Candidate {
  id: string;
  slug: string;
  firstName: string;
  lastName: string;
  party: string | null;
  declaration: string;
  declarationNote: string | null;
  officialId: string | null;
  officialSlug: string | null;
}

interface Proposal {
  id: string;
  themeId: string;
  themeLabel: string;
  quote: string;
  quoteKind: string;
  sourceUrl: string;
  publishedAt: string | null;
  status: string;
  createdBy: string;
  updatedBy: string;
  updatedAt: Date;
}

interface Revision {
  id: string;
  action: string;
  author: string;
  changedAt: Date;
  /** jsonb : forme fixée par buildRevisionSnapshot. */
  snapshot: unknown;
}

const declarationLabels: Record<string, string> = {
  declared: 'Déclarée par la personne',
  press_reported: 'Attestée par la presse',
  withdrawn: 'Retirée',
};

const statusLabels: Record<string, string> = {
  draft: 'Brouillon',
  published: 'Publiée',
  withdrawn: 'Retirée',
};

const quoteKindLabels: Record<string, string> = {
  exact: 'Citation exacte',
  summary: 'Résumé',
};

const actionLabels: Record<string, string> = {
  create: 'Création',
  update: 'Modification',
  status: 'Changement de statut',
};

const emptyCandidate = {
  firstName: '',
  lastName: '',
  slug: '',
  party: '',
  declaration: 'declared',
  declarationNote: '',
  officialSlug: '',
};

const emptyProposal = {
  themeId: '',
  quote: '',
  quoteKind: 'exact',
  sourceUrl: '',
  publishedAt: '',
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Erreur inconnue.';
}

export default function ProgrammesPage() {
  const [elections, setElections] = useState<Election[]>([]);
  const [themes, setThemes] = useState<Theme[]>([]);
  const [electionId, setElectionId] = useState<string | null>(null);
  const [candidatesList, setCandidatesList] = useState<Candidate[]>([]);
  const [selected, setSelected] = useState<Candidate | null>(null);
  const [proposalsList, setProposalsList] = useState<Proposal[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [candidateModal, setCandidateModal] = useState<
    { mode: 'create' } | { mode: 'edit'; candidate: Candidate } | null
  >(null);
  const [candidateForm, setCandidateForm] = useState(emptyCandidate);

  const [proposalModal, setProposalModal] = useState<
    { mode: 'create' } | { mode: 'edit'; proposal: Proposal } | null
  >(null);
  const [proposalForm, setProposalForm] = useState(emptyProposal);

  const [historyOf, setHistoryOf] = useState<Proposal | null>(null);
  const [revisions, setRevisions] = useState<Revision[]>([]);

  const loadCandidates = useCallback(async (id: string) => {
    setCandidatesList(await listCandidates(id));
  }, []);

  const loadProposals = useCallback(async (candidateId: string) => {
    setProposalsList(await listProposals(candidateId));
  }, []);

  useEffect(() => {
    Promise.all([listElections(), listThemes()])
      .then(([e, t]) => {
        setElections(e);
        setThemes(t);
        if (e.length > 0) setElectionId(e[0].id);
      })
      .catch((err) => setError(errorMessage(err)));
  }, []);

  useEffect(() => {
    if (!electionId) return;
    setSelected(null);
    setProposalsList([]);
    loadCandidates(electionId).catch((err) => setError(errorMessage(err)));
  }, [electionId, loadCandidates]);

  useEffect(() => {
    if (!selected) return;
    loadProposals(selected.id).catch((err) => setError(errorMessage(err)));
  }, [selected, loadProposals]);

  async function run(action: () => Promise<void>) {
    setError(null);
    try {
      await action();
      if (electionId) await loadCandidates(electionId);
      if (selected) await loadProposals(selected.id);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  function openCandidateCreate() {
    setCandidateForm(emptyCandidate);
    setCandidateModal({ mode: 'create' });
  }

  function openCandidateEdit(candidate: Candidate) {
    setCandidateForm({
      firstName: candidate.firstName,
      lastName: candidate.lastName,
      slug: candidate.slug,
      party: candidate.party ?? '',
      declaration: candidate.declaration,
      declarationNote: candidate.declarationNote ?? '',
      officialSlug: candidate.officialSlug ?? '',
    });
    setCandidateModal({ mode: 'edit', candidate });
  }

  async function saveCandidate() {
    if (!electionId || !candidateModal) return;
    const payload = { ...candidateForm, electionId };
    await run(async () => {
      if (candidateModal.mode === 'create') {
        await createCandidate(payload);
      } else {
        await updateCandidate(candidateModal.candidate.id, payload);
      }
      setCandidateModal(null);
    });
  }

  function openProposalCreate() {
    setProposalForm(emptyProposal);
    setProposalModal({ mode: 'create' });
  }

  function openProposalEdit(proposal: Proposal) {
    setProposalForm({
      themeId: proposal.themeId,
      quote: proposal.quote,
      quoteKind: proposal.quoteKind,
      sourceUrl: proposal.sourceUrl,
      publishedAt: proposal.publishedAt ?? '',
    });
    setProposalModal({ mode: 'edit', proposal });
  }

  async function saveProposal() {
    if (!selected || !proposalModal) return;
    const payload = { ...proposalForm, candidateId: selected.id };
    await run(async () => {
      if (proposalModal.mode === 'create') {
        await createProposal(payload);
      } else {
        await updateProposal(proposalModal.proposal.id, payload);
      }
      setProposalModal(null);
    });
  }

  async function openHistory(proposal: Proposal) {
    setHistoryOf(proposal);
    try {
      setRevisions(await listProposalRevisions(proposal.id));
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const themeOptions = themes.map((t) => ({ value: t.id, label: t.label }));

  return (
    <Stack gap="lg">
      <Title order={2}>Candidatures et propositions de programme</Title>
      <Text size="sm" c="dimmed">
        Saisie humaine uniquement : chaque proposition reste en « Brouillon »
        jusqu’à sa publication explicite. Une citation exacte doit être
        distinguée d’un résumé.
      </Text>

      {error && (
        <Alert
          color="red"
          title="Erreur"
          withCloseButton
          onClose={() => setError(null)}
        >
          {error}
        </Alert>
      )}

      <Select
        label="Élection"
        value={electionId}
        onChange={setElectionId}
        data={elections.map((e) => ({ value: e.id, label: e.label }))}
        allowDeselect={false}
        maw={420}
      />

      <Group
        align="flex-start"
        grow
        wrap="nowrap"
        style={{ alignItems: 'flex-start' }}
      >
        <Stack gap="sm" style={{ flex: 1 }}>
          <Group justify="space-between">
            <Title order={4}>Candidatures</Title>
            <Button
              size="xs"
              onClick={openCandidateCreate}
              disabled={!electionId}
            >
              Nouvelle candidature
            </Button>
          </Group>
          {candidatesList.length === 0 ? (
            <Text size="sm" c="dimmed">
              Aucune candidature saisie pour cette élection.
            </Text>
          ) : (
            <Table striped withTableBorder>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Nom</Table.Th>
                  <Table.Th>Déclaration</Table.Th>
                  <Table.Th>Fiche élu</Table.Th>
                  <Table.Th />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {candidatesList.map((c) => (
                  <Table.Tr
                    key={c.id}
                    onClick={() => setSelected(c)}
                    style={{ cursor: 'pointer' }}
                    bg={
                      selected?.id === c.id
                        ? 'var(--mantine-color-blue-light)'
                        : undefined
                    }
                  >
                    <Table.Td>
                      {c.firstName} {c.lastName}
                      {c.party && (
                        <Text size="xs" c="dimmed">
                          {c.party}
                        </Text>
                      )}
                    </Table.Td>
                    <Table.Td>
                      {declarationLabels[c.declaration] ?? c.declaration}
                    </Table.Td>
                    <Table.Td>{c.officialSlug ? 'Liée' : 'Autonome'}</Table.Td>
                    <Table.Td>
                      <Button
                        size="xs"
                        variant="subtle"
                        onClick={(e) => {
                          e.stopPropagation();
                          openCandidateEdit(c);
                        }}
                      >
                        Modifier
                      </Button>
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          )}
        </Stack>

        <Stack gap="sm" style={{ flex: 1.4 }}>
          <Group justify="space-between">
            <Title order={4}>
              {selected
                ? `Propositions de ${selected.firstName} ${selected.lastName}`
                : 'Propositions'}
            </Title>
            <Button size="xs" onClick={openProposalCreate} disabled={!selected}>
              Nouvelle proposition
            </Button>
          </Group>
          {!selected ? (
            <Text size="sm" c="dimmed">
              Sélectionnez une candidature.
            </Text>
          ) : proposalsList.length === 0 ? (
            <Text size="sm" c="dimmed">
              Aucune proposition saisie pour ce candidat à ce jour.
            </Text>
          ) : (
            <Table withTableBorder>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Thème</Table.Th>
                  <Table.Th>Texte</Table.Th>
                  <Table.Th>Statut</Table.Th>
                  <Table.Th />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {proposalsList.map((p) => (
                  <Table.Tr key={p.id}>
                    <Table.Td>{p.themeLabel}</Table.Td>
                    <Table.Td>
                      <Text size="sm" lineClamp={3}>
                        {p.quote}
                      </Text>
                      <Text size="xs" c="dimmed">
                        {quoteKindLabels[p.quoteKind] ?? p.quoteKind}
                        {p.publishedAt && ` · publié le ${p.publishedAt}`}
                      </Text>
                      <Anchor
                        href={p.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        size="xs"
                      >
                        Source
                      </Anchor>
                    </Table.Td>
                    <Table.Td>
                      <Badge variant="light">
                        {statusLabels[p.status] ?? p.status}
                      </Badge>
                    </Table.Td>
                    <Table.Td>
                      <Stack gap={4}>
                        <Button
                          size="xs"
                          variant="subtle"
                          onClick={() => openProposalEdit(p)}
                        >
                          Modifier
                        </Button>
                        {p.status !== 'published' && (
                          <Button
                            size="xs"
                            variant="subtle"
                            onClick={() =>
                              run(() => setProposalStatus(p.id, 'published'))
                            }
                          >
                            Publier
                          </Button>
                        )}
                        {p.status !== 'withdrawn' && (
                          <Button
                            size="xs"
                            variant="subtle"
                            color="red"
                            onClick={() =>
                              run(() => setProposalStatus(p.id, 'withdrawn'))
                            }
                          >
                            Retirer
                          </Button>
                        )}
                        {p.status === 'withdrawn' && (
                          <Button
                            size="xs"
                            variant="subtle"
                            onClick={() =>
                              run(() => setProposalStatus(p.id, 'draft'))
                            }
                          >
                            Remettre en brouillon
                          </Button>
                        )}
                        <Button
                          size="xs"
                          variant="subtle"
                          onClick={() => openHistory(p)}
                        >
                          Historique
                        </Button>
                      </Stack>
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          )}
        </Stack>
      </Group>

      <Modal
        opened={candidateModal !== null}
        onClose={() => setCandidateModal(null)}
        title={
          candidateModal?.mode === 'edit'
            ? 'Modifier la candidature'
            : 'Nouvelle candidature'
        }
      >
        <Stack>
          <TextInput
            label="Prénom"
            required
            value={candidateForm.firstName}
            onChange={(e) =>
              setCandidateForm({
                ...candidateForm,
                firstName: e.currentTarget.value,
              })
            }
          />
          <TextInput
            label="Nom"
            required
            value={candidateForm.lastName}
            onChange={(e) =>
              setCandidateForm({
                ...candidateForm,
                lastName: e.currentTarget.value,
              })
            }
          />
          <TextInput
            label="Identifiant d’URL"
            description="Minuscules, chiffres et tirets. Généré depuis le nom si vide."
            required
            value={candidateForm.slug}
            onChange={(e) =>
              setCandidateForm({
                ...candidateForm,
                slug: e.currentTarget.value,
              })
            }
            onFocus={() => {
              if (
                !candidateForm.slug &&
                candidateForm.firstName &&
                candidateForm.lastName
              ) {
                setCandidateForm((f) => ({
                  ...f,
                  slug: slugifyCandidateName(f.firstName, f.lastName),
                }));
              }
            }}
          />
          <TextInput
            label="Parti ou mouvement"
            value={candidateForm.party}
            onChange={(e) =>
              setCandidateForm({
                ...candidateForm,
                party: e.currentTarget.value,
              })
            }
          />
          <Select
            label="Déclaration"
            allowDeselect={false}
            value={candidateForm.declaration}
            onChange={(v) =>
              setCandidateForm({
                ...candidateForm,
                declaration: v ?? 'declared',
              })
            }
            data={Object.entries(declarationLabels).map(([value, label]) => ({
              value,
              label,
            }))}
          />
          <TextInput
            label="Note de déclaration"
            description="Date et source, ex. « 22/05/2026 (presse) »."
            value={candidateForm.declarationNote}
            onChange={(e) =>
              setCandidateForm({
                ...candidateForm,
                declarationNote: e.currentTarget.value,
              })
            }
          />
          <TextInput
            label="Fiche élu liée (slug, facultatif)"
            description="Laisser vide si la personne n’a pas de mandat en base."
            value={candidateForm.officialSlug}
            onChange={(e) =>
              setCandidateForm({
                ...candidateForm,
                officialSlug: e.currentTarget.value,
              })
            }
          />
          <Group justify="flex-end">
            <Button onClick={() => run(saveCandidate)}>Enregistrer</Button>
          </Group>
        </Stack>
      </Modal>

      <Modal
        opened={proposalModal !== null}
        onClose={() => setProposalModal(null)}
        title={
          proposalModal?.mode === 'edit'
            ? 'Modifier la proposition'
            : 'Nouvelle proposition'
        }
        size="lg"
      >
        <Stack>
          <Select
            label="Thème"
            required
            searchable
            data={themeOptions}
            value={proposalForm.themeId || null}
            onChange={(v) =>
              setProposalForm({ ...proposalForm, themeId: v ?? '' })
            }
          />
          <Stack gap={4}>
            <Text size="sm" fw={500}>
              Nature du texte
            </Text>
            <SegmentedControl
              value={proposalForm.quoteKind}
              onChange={(v) =>
                setProposalForm({ ...proposalForm, quoteKind: v })
              }
              data={[
                { value: 'exact', label: quoteKindLabels.exact },
                { value: 'summary', label: quoteKindLabels.summary },
              ]}
            />
          </Stack>
          <Textarea
            label="Texte de la proposition"
            required
            autosize
            minRows={3}
            value={proposalForm.quote}
            onChange={(e) =>
              setProposalForm({ ...proposalForm, quote: e.currentTarget.value })
            }
          />
          <TextInput
            label="Source (URL de la page du candidat ou du parti)"
            required
            type="url"
            value={proposalForm.sourceUrl}
            onChange={(e) =>
              setProposalForm({
                ...proposalForm,
                sourceUrl: e.currentTarget.value,
              })
            }
          />
          <TextInput
            label="Date de publication par le candidat (facultatif)"
            type="date"
            value={proposalForm.publishedAt}
            onChange={(e) =>
              setProposalForm({
                ...proposalForm,
                publishedAt: e.currentTarget.value,
              })
            }
          />
          <Group justify="flex-end">
            <Button onClick={() => run(saveProposal)}>Enregistrer</Button>
          </Group>
        </Stack>
      </Modal>

      <Modal
        opened={historyOf !== null}
        onClose={() => setHistoryOf(null)}
        title="Historique de la proposition"
        size="lg"
      >
        {revisions.length === 0 ? (
          <Text size="sm" c="dimmed">
            Aucune entrée.
          </Text>
        ) : (
          <Table>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Date</Table.Th>
                <Table.Th>Action</Table.Th>
                <Table.Th>Auteur</Table.Th>
                <Table.Th>Statut après</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {revisions.map((r) => (
                <Table.Tr key={r.id}>
                  <Table.Td>
                    {new Date(r.changedAt).toLocaleString('fr-FR')}
                  </Table.Td>
                  <Table.Td>{actionLabels[r.action] ?? r.action}</Table.Td>
                  <Table.Td>{r.author}</Table.Td>
                  <Table.Td>
                    {(() => {
                      const status = String(
                        (r.snapshot as { status?: string }).status,
                      );
                      return statusLabels[status] ?? status;
                    })()}
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        )}
      </Modal>
    </Stack>
  );
}
