'use client';

/**
 * Page /gouvernement (#484), réservée au rôle admin (RequireRole ; chaque
 * action serveur revérifie le rôle). Trois onglets :
 * - Propositions : fermetures et réouvertures en attente (`mandate_proposals`,
 *   #475). Valider ou refuser, avec confirmation.
 * - Mandats gouvernementaux (en cours, terminés ou tous, #538 lot 3) : un
 *   bouton « Information fausse » par ligne en cours (#514, modale partagée
 *   InformationFausseModal.tsx) ; le mandat disparaît de la liste après
 *   confirmation. Colonne « Décret JORF » (#538) : saisie et enregistrement par
 *   ligne, y compris pour un mandat terminé ; filtre « Sans décret », compteur
 *   « n sur N renseignés » (./DecreeUrlField.tsx). Portée et pages :
 *   ./government-scope.ts, 50 lignes par page.
 * - Mandats en mission (`mandate_corrections`, #487) : décisions « Mission
 *   validée », « Fin sourcée », « Information fausse », filtres, pagination,
 *   action groupée « Information fausse ». Le lien source http(s) est
 *   obligatoire pour « Information fausse », partout (#513).
 *   « Mission validée » accepte un objet de la mission (texte, 500 caractères
 *   au plus, #546) et un lien vers le décret, facultatifs. La décision déjà
 *   prise se modifie (objet et lien) sans changer le mandat : la modification
 *   est tracée dans la note (date et auteur). Affichage en texte seul.
 *   Filtres (#590) : année de début du mandat (choix tirés des lignes
 *   listées) et « Sans lien » (mandats sans lien vers le décret, décidés ou
 *   non), qui se combinent avec la décision, la recherche et la pagination.
 *   Chaque ligne a un bouton « Recherche Google » : il ouvre un nouvel onglet
 *   sur la requête Legifrance du mandat (`googleMissionSearchUrl`), au clic
 *   seulement ; rien n'est envoyé avant.
 *
 * Aucun état n'est porté par la couleur seule : chaque état est écrit en
 * clair (libellé de Badge, texte de décision, intitulé du bouton).
 * Logique de données : ./actions.ts ; règles pures : ./missions.ts.
 */
import { useEffect, useState } from 'react';
import {
  Alert,
  Anchor,
  Badge,
  Button,
  Checkbox,
  Group,
  Modal,
  Pagination,
  Select,
  SegmentedControl,
  Stack,
  Table,
  Tabs,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { RequireRole } from '@/components/RequireRole';
import {
  InformationFausseModal,
  type InformationFausseTarget,
} from './InformationFausseModal';
import {
  DecreeUrlField,
  DecreeUrlSummary,
  filterWithoutDecree,
} from './DecreeUrlField';
import {
  filterGovernmentScope,
  GOVERNMENT_PAGE_SIZE,
  GOVERNMENT_SCOPE_LABELS,
  type GovernmentScope,
  emptyScopeMessage,
  pageCount,
  pageSlice,
} from './government-scope';
import {
  decideMission,
  decideProposal,
  listGovernmentMandates,
  listMissionRows,
  listPendingProposals,
  markInformationFausse,
  setMandateDecreeUrl,
  updateMissionValidee,
  type BatchResult,
  type GovernmentMandateRow,
  type MissionDecisionInput,
  type ProposalRow,
} from './actions';
import {
  GOVERNMENT_TYPE_LABELS,
  MISSION_DECISION_LABELS,
  MAX_BATCH_SIZE,
  MISSION_FILTER_LABELS,
  checkInformationFausseSource,
  checkMissionEditFields,
  googleMissionSearchUrl,
  validateMissionInput,
  type MissionDecision,
  type MissionFilter,
  type MissionPage,
  type MissionRow,
} from './missions';
import type { ProposalDecision } from './proposals';

const PAGE_SIZES = ['25', '50'];

interface Notice {
  kind: 'success' | 'error';
  text: string;
}

function typeLabel(type: string): string {
  return GOVERNMENT_TYPE_LABELS[type] ?? type;
}

function dateFr(iso: string | null): string {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function NoticeAlert({ notice }: { notice: Notice | null }) {
  if (!notice) return null;
  return (
    <Alert
      color={notice.kind === 'success' ? 'green' : 'red'}
      title={notice.kind === 'success' ? 'Enregistré' : 'Échec'}
      withCloseButton={false}
    >
      {notice.text}
    </Alert>
  );
}

function PersonLink({
  name,
  officialId,
}: {
  name: string;
  officialId: string;
}) {
  return (
    <Anchor href={`/elus/${officialId}`} size="sm">
      {name}
    </Anchor>
  );
}

/* ------------------------------------------------------------------ */
/* Propositions                                                        */
/* ------------------------------------------------------------------ */

function ProposalsTab({ onNotice }: { onNotice: (n: Notice) => void }) {
  const [rows, setRows] = useState<ProposalRow[] | null>(null);
  const [reload, setReload] = useState(0);
  const [confirm, setConfirm] = useState<{
    row: ProposalRow;
    decision: ProposalDecision;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listPendingProposals()
      .then((r) => {
        if (cancelled) return;
        if (r.ok) {
          setRows(r.data);
          setLoadError(null);
        } else {
          setLoadError(r.message);
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setLoadError(errText(e));
      });
    return () => {
      cancelled = true;
    };
  }, [reload, onNotice]);

  async function submit() {
    if (!confirm) return;
    setBusy(true);
    try {
      const result = await decideProposal(confirm.row.id, confirm.decision);
      onNotice({
        kind: result.ok ? 'success' : 'error',
        text: result.message,
      });
    } catch (e) {
      onNotice({ kind: 'error', text: errText(e) });
    } finally {
      setBusy(false);
      setConfirm(null);
      setReload((n) => n + 1);
    }
  }

  if (rows === null && loadError) {
    return (
      <Alert color="red" title="Chargement impossible">
        <Text size="sm">{loadError}</Text>
        <Button
          size="xs"
          mt="xs"
          variant="default"
          onClick={() => {
            setLoadError(null);
            setReload((n) => n + 1);
          }}
        >
          Réessayer
        </Button>
      </Alert>
    );
  }
  if (rows === null) return <Text size="sm">Chargement…</Text>;

  return (
    <Stack gap="md">
      {loadError ? (
        <Alert color="red" title="Actualisation impossible">
          {loadError}
        </Alert>
      ) : null}
      <Text size="sm">
        {rows.length} proposition(s) en attente. Valider une fermeture renseigne
        la date de fin du mandat ; valider une réouverture rouvre le mandat
        clos. Refuser garde la décision : l&apos;ingestion ne repropose pas la
        même chose.
      </Text>
      {rows.length === 0 ? (
        <Text size="sm" c="dimmed">
          Aucune proposition en attente.
        </Text>
      ) : (
        <Table.ScrollContainer minWidth={900}>
          <Table striped withTableBorder>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Personne</Table.Th>
                <Table.Th>Mandat concerné</Table.Th>
                <Table.Th>Proposition</Table.Th>
                <Table.Th>Raison</Table.Th>
                <Table.Th>Source et jeu de données</Table.Th>
                <Table.Th>Décision</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rows.map((r) => (
                <Table.Tr key={r.id}>
                  <Table.Td>
                    <PersonLink name={r.name} officialId={r.officialId} />
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm">{typeLabel(r.mandateType)}</Text>
                    <Text size="xs" c="dimmed">
                      {r.portfolio ?? 'Portefeuille non renseigné'} · début{' '}
                      {dateFr(r.mandateStartDate)}
                      {r.mandateEndDate
                        ? ` · fin actuelle ${dateFr(r.mandateEndDate)}`
                        : ' · en cours'}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <Badge variant="light" color="gray">
                      {r.kind === 'closure' ? 'Fermeture' : 'Réouverture'}
                    </Badge>
                    <Text size="xs" c="dimmed" mt={4}>
                      {r.kind === 'closure'
                        ? `Fin proposée : ${dateFr(r.proposedDate ?? r.snapshotDate)}`
                        : 'Mandat à rouvrir (fin retirée)'}
                    </Text>
                    <Text size="xs" c="dimmed">
                      Snapshot du {dateFr(r.snapshotDate)}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <Text size="xs">{r.reason}</Text>
                  </Table.Td>
                  <Table.Td>
                    <Text size="xs">{r.source}</Text>
                    <Text size="xs" c="dimmed">
                      {r.dataset}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <Group gap="xs" wrap="nowrap">
                      <Button
                        size="xs"
                        variant="filled"
                        onClick={() =>
                          setConfirm({ row: r, decision: 'accept' })
                        }
                      >
                        Valider
                      </Button>
                      <Button
                        size="xs"
                        variant="default"
                        onClick={() =>
                          setConfirm({ row: r, decision: 'reject' })
                        }
                      >
                        Refuser
                      </Button>
                    </Group>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      )}

      <Modal
        opened={confirm !== null}
        onClose={() => setConfirm(null)}
        title={
          confirm?.decision === 'accept'
            ? 'Valider la proposition'
            : 'Refuser la proposition'
        }
      >
        {confirm ? (
          <Stack gap="md">
            <Text size="sm">
              {confirm.decision === 'accept'
                ? confirm.row.kind === 'closure'
                  ? `Fermer le mandat de ${confirm.row.name} (${typeLabel(confirm.row.mandateType)}) au ${dateFr(confirm.row.proposedDate ?? confirm.row.snapshotDate)}.`
                  : `Rouvrir le mandat de ${confirm.row.name} (${typeLabel(confirm.row.mandateType)}) : il redevient en cours.`
                : `Refuser la proposition pour ${confirm.row.name} : le mandat ne change pas.`}
            </Text>
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setConfirm(null)}>
                Annuler
              </Button>
              <Button
                color={confirm.decision === 'accept' ? 'blue' : 'red'}
                loading={busy}
                onClick={submit}
              >
                {confirm.decision === 'accept'
                  ? 'Confirmer la validation'
                  : 'Confirmer le refus'}
              </Button>
            </Group>
          </Stack>
        ) : null}
      </Modal>
    </Stack>
  );
}

/* ------------------------------------------------------------------ */
/* Mandats gouvernementaux                                             */
/* ------------------------------------------------------------------ */

function CurrentMandatesTab({ onNotice }: { onNotice: (n: Notice) => void }) {
  const [rows, setRows] = useState<GovernmentMandateRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [fausse, setFausse] = useState<InformationFausseTarget | null>(null);
  const [onlyWithoutDecree, setOnlyWithoutDecree] = useState(false);
  const [scope, setScope] = useState<GovernmentScope>('en_cours');
  const [page, setPage] = useState(1);

  useEffect(() => {
    let cancelled = false;
    listGovernmentMandates()
      .then((r) => {
        if (cancelled) return;
        if (r.ok) setRows(r.data);
        else setError(r.message);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(errText(e));
      });
    return () => {
      cancelled = true;
    };
  }, [reload]);

  if (error) return <Alert color="red">{error}</Alert>;
  if (rows === null) return <Text size="sm">Chargement…</Text>;

  const inScope = filterGovernmentScope(rows, scope);
  const filtered = onlyWithoutDecree ? filterWithoutDecree(inScope) : inScope;
  const visible = pageSlice(filtered, page, GOVERNMENT_PAGE_SIZE);
  const lastPage = pageCount(filtered.length, GOVERNMENT_PAGE_SIZE);
  const emptyText = emptyScopeMessage(
    filtered.length,
    scope,
    onlyWithoutDecree,
  );

  return (
    <Stack gap="md">
      <Text size="sm">
        {inScope.length} mandat(s) gouvernemental(aux) affiché(s) (portée «{' '}
        {GOVERNMENT_SCOPE_LABELS[scope]} »). « Information fausse » retire un
        mandat qui n&apos;a jamais existé ; elle n&apos;est proposée que pour un
        mandat en cours.
      </Text>
      <Group gap="lg" align="flex-end">
        <Stack gap={4}>
          <Text size="xs" fw={500}>
            Portée
          </Text>
          <SegmentedControl
            size="xs"
            aria-label="Portée des mandats gouvernementaux"
            value={scope}
            onChange={(v) => {
              setScope(v as GovernmentScope);
              setPage(1);
            }}
            data={(
              Object.keys(GOVERNMENT_SCOPE_LABELS) as GovernmentScope[]
            ).map((k) => ({ value: k, label: GOVERNMENT_SCOPE_LABELS[k] }))}
          />
        </Stack>
        <DecreeUrlSummary
          rows={inScope}
          withoutDecree={onlyWithoutDecree}
          onChange={(v) => {
            setOnlyWithoutDecree(v);
            setPage(1);
          }}
        />
      </Group>
      {emptyText ? <Text size="sm">{emptyText}</Text> : null}
      <Table.ScrollContainer minWidth={1100}>
        <Table striped withTableBorder>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Personne</Table.Th>
              <Table.Th>Type</Table.Th>
              <Table.Th>Portefeuille</Table.Th>
              <Table.Th>Début</Table.Th>
              <Table.Th>Fin</Table.Th>
              <Table.Th>Source</Table.Th>
              <Table.Th>Décret JORF</Table.Th>
              <Table.Th>Actions</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {visible.map((r) => (
              <Table.Tr key={r.mandateId}>
                <Table.Td>
                  <PersonLink name={r.name} officialId={r.officialId} />
                </Table.Td>
                <Table.Td>{typeLabel(r.type)}</Table.Td>
                <Table.Td>{r.district ?? '—'}</Table.Td>
                <Table.Td>{dateFr(r.startDate)}</Table.Td>
                <Table.Td>
                  {r.endDate ? `Terminé le ${dateFr(r.endDate)}` : 'En cours'}
                </Table.Td>
                <Table.Td>{r.source ?? '—'}</Table.Td>
                <Table.Td>
                  <DecreeUrlField
                    name={r.name}
                    typeLabel={typeLabel(r.type)}
                    saved={r.decreeUrl}
                    save={(decreeUrl) =>
                      setMandateDecreeUrl({
                        mandateId: r.mandateId,
                        decreeUrl,
                      })
                    }
                    onSaved={(decreeUrl, message) => {
                      setRows(
                        (prev) =>
                          prev?.map((x) =>
                            x.mandateId === r.mandateId
                              ? { ...x, decreeUrl }
                              : x,
                          ) ?? null,
                      );
                      onNotice({
                        kind: 'success',
                        text: `${r.name} : ${message}`,
                      });
                    }}
                  />
                </Table.Td>
                <Table.Td>
                  {r.endDate === null ? (
                    <Button
                      size="compact-xs"
                      color="red"
                      variant="light"
                      aria-label={`Information fausse : ${r.name}, ${typeLabel(r.type)}`}
                      onClick={() =>
                        setFausse({
                          mandateId: r.mandateId,
                          name: r.name,
                          typeLabel: typeLabel(r.type),
                          portfolio: r.district,
                          startDate: dateFr(r.startDate),
                        })
                      }
                    >
                      Information fausse
                    </Button>
                  ) : (
                    <Text size="xs">Mandat terminé : pas d&apos;action</Text>
                  )}
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>

      {lastPage > 1 ? (
        <Pagination
          value={Math.min(page, lastPage)}
          onChange={setPage}
          total={lastPage}
        />
      ) : null}

      <InformationFausseModal
        target={fausse}
        onClose={() => setFausse(null)}
        onDone={(t, message) => {
          setFausse(null);
          onNotice({
            kind: 'success',
            text: `${t.name} : Information fausse. ${message}`,
          });
          setReload((n) => n + 1);
        }}
      />
    </Stack>
  );
}

/* ------------------------------------------------------------------ */
/* Mandats en mission                                                  */
/* ------------------------------------------------------------------ */

interface MissionForm {
  endDate: string;
  sourceUrl: string;
  note: string;
  overwriteEndDate: boolean;
  datasetName: string;
  datasetFetchedAt: string;
  /** Objet de la mission (#546), « Mission validée » seulement. */
  missionSubject: string;
}

const EMPTY_FORM: MissionForm = {
  endDate: '',
  sourceUrl: '',
  note: '',
  overwriteEndDate: false,
  datasetName: '',
  datasetFetchedAt: '',
  missionSubject: '',
};

/** Modification d'un objet et d'un lien sur une décision « Mission validée » (#546). */
interface MissionEdit {
  row: MissionRow;
  missionSubject: string;
  sourceUrl: string;
}

function decisionCell(row: MissionRow) {
  if (!row.decision) {
    return (
      <Badge variant="outline" color="gray">
        À traiter
      </Badge>
    );
  }
  const d = row.decision;
  return (
    <>
      <Badge variant="light" color="gray">
        {MISSION_DECISION_LABELS[d.decision]}
      </Badge>
      <Text size="xs" c="dimmed" mt={4}>
        Par {d.decidedBy} le {dateFr(d.decidedAt.slice(0, 10))}
      </Text>
      {d.decision === 'fin_sourcee' && d.endDate ? (
        <Text size="xs">Fin : {dateFr(d.endDate)}</Text>
      ) : null}
      {d.decision === 'mission_validee' ? (
        <>
          <Text size="xs">Objet : {d.missionSubject ?? 'non renseigné'}</Text>
          {d.sourceUrl ? (
            <Anchor
              href={d.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              size="xs"
            >
              Lien source (décret)
            </Anchor>
          ) : (
            <Text size="xs" c="dimmed">
              Pas de lien source
            </Text>
          )}
        </>
      ) : null}
    </>
  );
}

function MissionsTab({ onNotice }: { onNotice: (n: Notice) => void }) {
  const [filter, setFilter] = useState<MissionFilter>('a_traiter');
  const [search, setSearch] = useState('');
  const [year, setYear] = useState<string | null>(null);
  const [withoutLink, setWithoutLink] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [data, setData] = useState<MissionPage | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);

  const [action, setAction] = useState<{
    row: MissionRow;
    decision: MissionDecision;
  } | null>(null);
  const [form, setForm] = useState<MissionForm>(EMPTY_FORM);
  const [needDataset, setNeedDataset] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [editing, setEditing] = useState<MissionEdit | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [editFieldErrors, setEditFieldErrors] = useState<{
    subject?: string;
    url?: string;
  }>({});

  const [batchOpen, setBatchOpen] = useState(false);
  const [batchSourceUrl, setBatchSourceUrl] = useState('');
  const [batchError, setBatchError] = useState<string | null>(null);
  const [batchReport, setBatchReport] = useState<BatchResult | null>(null);

  useEffect(() => {
    let cancelled = false;
    listMissionRows({
      decision: filter,
      search,
      page,
      pageSize,
      year,
      withoutLink,
    })
      .then((r) => {
        if (cancelled) return;
        if (r.ok) {
          setData(r.data);
          // Le serveur borne la page : on suit sa valeur.
          setPage(r.data.page);
          setLoadError(null);
        } else {
          setLoadError(r.message);
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setLoadError(errText(e));
      });
    return () => {
      cancelled = true;
    };
  }, [filter, search, year, withoutLink, page, pageSize, reload]);

  function changeFilter(next: MissionFilter) {
    setFilter(next);
    setPage(1);
    setSelected([]);
  }

  function changeSearch(next: string) {
    setSearch(next);
    setPage(1);
    setSelected([]);
  }

  function changeYear(next: string | null) {
    setYear(next);
    setPage(1);
    setSelected([]);
  }

  function changeWithoutLink(next: boolean) {
    setWithoutLink(next);
    setPage(1);
    setSelected([]);
  }

  function changePage(next: number) {
    setPage(next);
    setSelected([]);
  }

  function changePageSize(next: number) {
    setPageSize(next);
    setPage(1);
    setSelected([]);
  }

  function openAction(row: MissionRow, decision: MissionDecision) {
    setAction({ row, decision });
    setForm(EMPTY_FORM);
    setNeedDataset(row.dataset === null);
    setFormError(null);
  }

  function closeAction() {
    setAction(null);
    setFormError(null);
  }

  function openEdit(row: MissionRow) {
    setEditing({
      row,
      missionSubject: row.decision?.missionSubject ?? '',
      sourceUrl: row.decision?.sourceUrl ?? '',
    });
    setEditError(null);
    setEditFieldErrors({});
  }

  function closeEdit() {
    setEditing(null);
    setEditError(null);
    setEditFieldErrors({});
  }

  async function submitEdit() {
    if (!editing) return;
    const input = {
      mandateId: editing.row.mandateId,
      missionSubject: editing.missionSubject.trim(),
      sourceUrl: editing.sourceUrl.trim(),
    };
    const original = editing.row.decision;
    if (
      input.missionSubject === (original?.missionSubject ?? '') &&
      input.sourceUrl === (original?.sourceUrl ?? '')
    ) {
      // Rien à changer : fermeture sans erreur ni notification.
      closeEdit();
      return;
    }
    const fields = checkMissionEditFields(input);
    if (fields.subject || fields.url) {
      setEditFieldErrors({
        subject: fields.subject ?? undefined,
        url: fields.url ?? undefined,
      });
      setEditError([fields.subject, fields.url].filter(Boolean).join(' ; '));
      return;
    }
    setBusy(true);
    let result;
    try {
      result = await updateMissionValidee(input);
    } catch (e) {
      result = { ok: false as const, message: errText(e) };
    } finally {
      setBusy(false);
    }
    if (!result.ok) {
      // Erreur du serveur : pas de champ identifié, seul l'Alert la montre.
      setEditFieldErrors({});
      setEditError(result.message);
      return;
    }
    const name = editing.row.name;
    closeEdit();
    onNotice({ kind: 'success', text: `${name} : ${result.message}` });
    setReload((n) => n + 1);
  }

  async function submitAction() {
    if (!action) return;
    const input: MissionDecisionInput = {
      mandateId: action.row.mandateId,
      decision: action.decision,
      endDate: form.endDate || undefined,
      sourceUrl: form.sourceUrl.trim() || undefined,
      missionSubject:
        action.decision === 'mission_validee'
          ? form.missionSubject.trim() || undefined
          : undefined,
      note: form.note.trim() || undefined,
      overwriteEndDate: form.overwriteEndDate,
      datasetName: needDataset
        ? form.datasetName.trim() || undefined
        : undefined,
      datasetFetchedAt: needDataset
        ? form.datasetFetchedAt.trim() || undefined
        : undefined,
    };
    const errors = validateMissionInput(input);
    if (needDataset && (!input.datasetName || !input.datasetFetchedAt)) {
      errors.push(
        'fiche AN absente : renseigner le nom du jeu de données et sa date de récupération',
      );
    }
    if (errors.length > 0) {
      setFormError(errors.join(' ; '));
      return;
    }
    setBusy(true);
    let result;
    try {
      result = await decideMission(input);
    } catch (e) {
      result = { ok: false as const, message: errText(e), needsDataset: false };
    } finally {
      setBusy(false);
    }
    if (!result.ok) {
      setFormError(result.message);
      if (result.needsDataset) setNeedDataset(true);
      return;
    }
    closeAction();
    onNotice({
      kind: 'success',
      text: `${action.row.name} : ${MISSION_DECISION_LABELS[action.decision]}. ${result.message}`,
    });
    setReload((n) => n + 1);
  }

  async function submitBatch() {
    const sourceError = checkInformationFausseSource(batchSourceUrl);
    if (sourceError) {
      setBatchError(sourceError);
      return;
    }
    setBatchError(null);
    setBusy(true);
    try {
      const result = await markInformationFausse(selected, batchSourceUrl);
      setBatchReport(result);
    } catch (e) {
      setBatchReport({ ok: false, message: errText(e) });
    } finally {
      setBusy(false);
      setBatchOpen(false);
      setBatchSourceUrl('');
      setSelected([]);
      setReload((n) => n + 1);
    }
  }

  const rows = data?.rows ?? [];
  const undecidedRows = rows.filter((r) => r.decision === null);
  // Années proposées : celles des lignes listées, plus l'année choisie si elle n'y figure plus.
  const startYears = data?.startYears ?? [];
  const yearOptions =
    year !== null && !startYears.includes(year)
      ? [year, ...startYears]
      : startYears;
  const allVisibleSelected =
    undecidedRows.length > 0 &&
    undecidedRows.every((r) => selected.includes(r.mandateId));

  function toggleVisible(checked: boolean) {
    if (checked) {
      setSelected((prev) => [
        ...prev,
        ...undecidedRows
          .map((r) => r.mandateId)
          .filter((id) => !prev.includes(id)),
      ]);
    } else {
      const visible = new Set(undecidedRows.map((r) => r.mandateId));
      setSelected((prev) => prev.filter((id) => !visible.has(id)));
    }
  }

  function toggleOne(id: string, checked: boolean) {
    setSelected((prev) =>
      checked
        ? [...prev.filter((x) => x !== id), id]
        : prev.filter((x) => x !== id),
    );
  }

  return (
    <Stack gap="md">
      <Text size="sm">
        Mandats gouvernementaux que la source AN publie comme « en mission »
        (chargé de mission sous un ministère). Une décision n&apos;est écrite
        qu&apos;une fois, avec son auteur et sa date.
      </Text>

      {loadError ? (
        <Alert color="red" title="Chargement impossible">
          <Text size="sm">{loadError}</Text>
          <Button
            size="xs"
            mt="xs"
            variant="default"
            onClick={() => setReload((n) => n + 1)}
          >
            Réessayer
          </Button>
        </Alert>
      ) : null}

      <Group align="flex-end" gap="md">
        <Select
          label="Décision"
          allowDeselect={false}
          value={filter}
          onChange={(v) => v && changeFilter(v as MissionFilter)}
          data={(Object.keys(MISSION_FILTER_LABELS) as MissionFilter[]).map(
            (k) => ({ value: k, label: MISSION_FILTER_LABELS[k] }),
          )}
          w={220}
        />
        <TextInput
          label="Personne"
          placeholder="Nom ou prénom"
          value={search}
          onChange={(e) => changeSearch(e.currentTarget.value)}
          w={260}
        />
        <Select
          label="Année de début du mandat"
          placeholder="Toutes les années"
          clearable
          value={year}
          onChange={changeYear}
          data={yearOptions}
          w={200}
        />
        <Checkbox
          label="Sans lien"
          description="Mandats sans lien vers le décret, décidés ou non"
          checked={withoutLink}
          onChange={(e) => changeWithoutLink(e.currentTarget.checked)}
          mb={6}
        />
        <SegmentedControl
          aria-label="Lignes par page"
          value={String(pageSize)}
          onChange={(v) => changePageSize(Number(v))}
          data={PAGE_SIZES.map((s) => ({ value: s, label: `${s} par page` }))}
        />
      </Group>

      <Group justify="space-between">
        <Text size="sm">
          {data?.total ?? 0} mandat(s) pour cette sélection. La sélection porte
          sur la page affichée (25 ou 50 lignes) et se vide au changement de
          page ; maximum 100 lignes par action groupée.
          {selected.length > 0 ? ` · ${selected.length} sélectionné(s)` : ''}
        </Text>
        <Button
          color="red"
          variant="light"
          disabled={selected.length === 0 || selected.length > MAX_BATCH_SIZE}
          onClick={() => {
            setBatchError(null);
            setBatchOpen(true);
          }}
        >
          Marquer comme information fausse ({selected.length})
        </Button>
      </Group>
      {selected.length > MAX_BATCH_SIZE ? (
        <Alert color="orange" title="Sélection trop grande">
          {selected.length} lignes sélectionnées : maximum {MAX_BATCH_SIZE} par
          action groupée. Réduire la sélection pour marquer ces mandats en
          information fausse.
        </Alert>
      ) : null}

      {batchReport ? (
        <Alert
          color={batchReport.ok ? 'green' : 'orange'}
          title={
            batchReport.ok
              ? 'Action groupée terminée'
              : 'Action groupée : certaines lignes ont échoué'
          }
          withCloseButton
          onClose={() => setBatchReport(null)}
        >
          <Text size="sm">{batchReport.message}</Text>
          {batchReport.report && batchReport.report.failures.length > 0 ? (
            <Stack gap={2} mt="xs">
              {batchReport.report.failures.map((f) => (
                <Text key={f.mandateId} size="xs">
                  Mandat {f.mandateId} : {f.message}
                </Text>
              ))}
            </Stack>
          ) : null}
        </Alert>
      ) : null}

      {data === null ? (
        loadError ? null : (
          <Text size="sm">Chargement…</Text>
        )
      ) : rows.length === 0 ? (
        <Text size="sm" c="dimmed">
          Aucun mandat pour cette sélection.
        </Text>
      ) : (
        <Table.ScrollContainer minWidth={1000}>
          <Table striped withTableBorder>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>
                  <Checkbox
                    aria-label="Sélectionner toutes les lignes à traiter de cette page"
                    checked={allVisibleSelected}
                    indeterminate={
                      !allVisibleSelected &&
                      undecidedRows.some((r) => selected.includes(r.mandateId))
                    }
                    disabled={undecidedRows.length === 0}
                    onChange={(e) => toggleVisible(e.currentTarget.checked)}
                  />
                </Table.Th>
                <Table.Th>Personne</Table.Th>
                <Table.Th>Mandat</Table.Th>
                <Table.Th>Jeu de données</Table.Th>
                <Table.Th>Décision</Table.Th>
                <Table.Th>Actions</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rows.map((r) => (
                <Table.Tr key={r.mandateId}>
                  <Table.Td>
                    {r.decision === null ? (
                      <Checkbox
                        aria-label={`Sélectionner ${r.name}`}
                        checked={selected.includes(r.mandateId)}
                        onChange={(e) =>
                          toggleOne(r.mandateId, e.currentTarget.checked)
                        }
                      />
                    ) : null}
                  </Table.Td>
                  <Table.Td>
                    <PersonLink name={r.name} officialId={r.officialId} />
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm">{typeLabel(r.mandateType)}</Text>
                    <Text size="xs" c="dimmed">
                      {r.district ?? 'Portefeuille non renseigné'} · début{' '}
                      {dateFr(r.startDate)}
                      {r.endDate
                        ? ` · fin ${dateFr(r.endDate)}`
                        : ' · sans fin'}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    {r.dataset ? (
                      <>
                        <Text size="xs">{r.dataset.name}</Text>
                        <Text size="xs" c="dimmed">
                          Récupéré le {dateFr(r.dataset.fetchedAt)}
                        </Text>
                      </>
                    ) : (
                      <Text size="xs" c="dimmed">
                        Fiche AN absente
                      </Text>
                    )}
                  </Table.Td>
                  <Table.Td>{decisionCell(r)}</Table.Td>
                  <Table.Td>
                    <Stack gap={4}>
                      {r.decision?.decision === 'mission_validee' ? (
                        <Button
                          size="compact-xs"
                          variant="default"
                          onClick={() => openEdit(r)}
                          aria-label={`Modifier l'objet et le lien de ${r.name}`}
                        >
                          Modifier l&apos;objet et le lien
                        </Button>
                      ) : r.decision === null ? (
                        <>
                          <Button
                            size="compact-xs"
                            variant="default"
                            onClick={() => openAction(r, 'mission_validee')}
                          >
                            Mission validée
                          </Button>
                          <Button
                            size="compact-xs"
                            variant="default"
                            onClick={() => openAction(r, 'fin_sourcee')}
                          >
                            Fin sourcée
                          </Button>
                          <Button
                            size="compact-xs"
                            color="red"
                            variant="light"
                            onClick={() => openAction(r, 'information_fausse')}
                          >
                            Information fausse
                          </Button>
                        </>
                      ) : (
                        <Text size="xs" c="dimmed">
                          Lecture seule
                        </Text>
                      )}
                      <Button
                        size="compact-xs"
                        variant="default"
                        component="a"
                        href={googleMissionSearchUrl({
                          lastName: r.lastName,
                          startDate: r.startDate,
                        })}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Recherche Google (nouvel onglet) du décret de ${r.name}`}
                      >
                        Recherche Google (nouvel onglet)
                      </Button>
                    </Stack>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      )}

      {data && data.pageCount > 1 ? (
        <Pagination
          value={data.page}
          onChange={changePage}
          total={data.pageCount}
        />
      ) : null}

      <Modal
        opened={action !== null}
        onClose={closeAction}
        title={
          action
            ? `${MISSION_DECISION_LABELS[action.decision]} : ${action.row.name}`
            : ''
        }
        size="lg"
      >
        {action ? (
          <Stack gap="md">
            {action.decision === 'mission_validee' ? (
              <Text size="sm">
                Le mandat devient « Chargé de mission » et sort de la liste des
                mandats gouvernementaux.
              </Text>
            ) : null}
            {action.decision === 'information_fausse' ? (
              <>
                <Alert color="red" title="Confirmer : information fausse">
                  La ligne reste en base, marquée erronée, et sort des
                  affichages publics. Cette page n&apos;offre pas
                  d&apos;annulation.
                </Alert>
                <TextInput
                  label="Lien vers la source (http ou https)"
                  description="Obligatoire : une page publique qui permet de constater l'erreur, par exemple la liste officielle du Gouvernement."
                  required
                  placeholder="https://"
                  value={form.sourceUrl}
                  onChange={(e) =>
                    setForm({ ...form, sourceUrl: e.currentTarget.value })
                  }
                />
              </>
            ) : null}
            {action.decision === 'fin_sourcee' ? (
              <>
                <Text size="sm">
                  Date de fin et lien http(s) vers la source sont obligatoires.
                </Text>
                <TextInput
                  type="date"
                  label="Date de fin"
                  required
                  value={form.endDate}
                  onChange={(e) =>
                    setForm({ ...form, endDate: e.currentTarget.value })
                  }
                />
                <TextInput
                  label="Lien vers la source (http ou https)"
                  required
                  placeholder="https://"
                  value={form.sourceUrl}
                  onChange={(e) =>
                    setForm({ ...form, sourceUrl: e.currentTarget.value })
                  }
                />
                {action.row.endDate ? (
                  <Checkbox
                    label={`Remplacer la fin actuelle (${dateFr(action.row.endDate)}) par la date saisie`}
                    checked={form.overwriteEndDate}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        overwriteEndDate: e.currentTarget.checked,
                      })
                    }
                  />
                ) : null}
              </>
            ) : null}

            {action.decision === 'mission_validee' ? (
              <>
                <TextInput
                  label="Objet de la mission (facultatif)"
                  description="Recopier tel quel l'objet indiqué dans le décret JORF. Texte seul, 500 caractères au plus."
                  maxLength={500}
                  value={form.missionSubject}
                  onChange={(e) =>
                    setForm({ ...form, missionSubject: e.currentTarget.value })
                  }
                />
                <TextInput
                  label="Lien vers le décret (facultatif, http ou https)"
                  description="Affiché sur la fiche de l'élu comme « Décret de mission »."
                  placeholder="https://"
                  value={form.sourceUrl}
                  onChange={(e) =>
                    setForm({ ...form, sourceUrl: e.currentTarget.value })
                  }
                />
              </>
            ) : null}

            {needDataset ? (
              <Alert color="yellow" title="Fiche AN absente">
                <Text size="sm">
                  L&apos;élu n&apos;a pas de fiche AN enregistrée : renseigner
                  le jeu de données lu et sa date de récupération.
                </Text>
                <TextInput
                  label="Nom du jeu de données"
                  required
                  value={form.datasetName}
                  onChange={(e) =>
                    setForm({ ...form, datasetName: e.currentTarget.value })
                  }
                />
                <TextInput
                  type="date"
                  label="Date de récupération"
                  required
                  value={form.datasetFetchedAt}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      datasetFetchedAt: e.currentTarget.value,
                    })
                  }
                />
              </Alert>
            ) : null}

            <Textarea
              label="Note (optionnelle)"
              autosize
              minRows={2}
              value={form.note}
              onChange={(e) =>
                setForm({ ...form, note: e.currentTarget.value })
              }
            />

            {formError ? (
              <Alert color="red" title="Décision refusée">
                {formError}
              </Alert>
            ) : null}

            <Group justify="flex-end">
              <Button variant="default" onClick={closeAction}>
                Annuler
              </Button>
              <Button
                color={
                  action.decision === 'information_fausse' ? 'red' : 'blue'
                }
                loading={busy}
                onClick={submitAction}
              >
                {action.decision === 'information_fausse'
                  ? 'Confirmer : information fausse'
                  : `Enregistrer : ${MISSION_DECISION_LABELS[action.decision]}`}
              </Button>
            </Group>
          </Stack>
        ) : null}
      </Modal>

      <Modal
        opened={editing !== null}
        onClose={closeEdit}
        title={editing ? `Modifier la mission : ${editing.row.name}` : ''}
        size="lg"
      >
        {editing ? (
          <Stack gap="md">
            <Text size="sm">
              La décision et le mandat ne changent pas. La modification est
              tracée dans la note de la décision (date et auteur).
            </Text>
            <TextInput
              label="Objet de la mission (facultatif)"
              description="Recopier tel quel l'objet indiqué dans le décret JORF. Texte seul, 500 caractères au plus. Vide = retirer l'objet."
              maxLength={500}
              error={editFieldErrors.subject}
              value={editing.missionSubject}
              onChange={(e) =>
                setEditing({
                  ...editing,
                  missionSubject: e.currentTarget.value,
                })
              }
            />
            <TextInput
              label="Lien vers le décret (facultatif, http ou https)"
              description="Vide = retirer le lien."
              placeholder="https://"
              error={editFieldErrors.url}
              value={editing.sourceUrl}
              onChange={(e) =>
                setEditing({ ...editing, sourceUrl: e.currentTarget.value })
              }
            />
            {editError ? (
              <Alert color="red" title="Modification refusée">
                {editError}
              </Alert>
            ) : null}
            <Group justify="flex-end">
              <Button variant="default" onClick={closeEdit}>
                Annuler
              </Button>
              <Button loading={busy} onClick={submitEdit}>
                Enregistrer la modification
              </Button>
            </Group>
          </Stack>
        ) : null}
      </Modal>

      <Modal
        opened={batchOpen}
        onClose={() => setBatchOpen(false)}
        title="Marquer comme information fausse"
      >
        <Stack gap="md">
          <Text size="sm">
            Marquer {selected.length} mandat(s) comme information fausse ?
            Chaque ligne reste en base, marquée erronée, et sort des affichages
            publics. Cette action n&apos;a pas d&apos;annulation dans cette
            page.
          </Text>
          <TextInput
            label="Lien vers la source (http ou https)"
            description="Obligatoire, un seul lien pour toute la sélection : une page publique qui permet de constater l'erreur, par exemple la liste officielle du Gouvernement."
            required
            placeholder="https://"
            value={batchSourceUrl}
            onChange={(e) => setBatchSourceUrl(e.currentTarget.value)}
          />
          {batchError ? (
            <Alert color="red" title="Action refusée">
              {batchError}
            </Alert>
          ) : null}
          <Group justify="flex-end">
            <Button
              variant="default"
              onClick={() => {
                setBatchSourceUrl('');
                setBatchOpen(false);
              }}
            >
              Annuler
            </Button>
            <Button color="red" loading={busy} onClick={submitBatch}>
              Confirmer : {selected.length} mandat(s) en information fausse
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}

function errText(e: unknown): string {
  return e instanceof Error ? e.message : 'Erreur inconnue';
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

function GouvernementContent() {
  const [tab, setTab] = useState<string | null>('propositions');
  const [notice, setNotice] = useState<Notice | null>(null);

  return (
    <Stack gap="lg">
      <Title order={2}>Mandats gouvernementaux</Title>
      <Text size="sm" c="dimmed">
        Propositions de la source AN (fermetures, réouvertures) et mandats « en
        mission » à qualifier. Réservé à l&apos;administration.
      </Text>
      <NoticeAlert notice={notice} />
      <Tabs value={tab} onChange={setTab}>
        <Tabs.List>
          <Tabs.Tab value="propositions">Propositions</Tabs.Tab>
          <Tabs.Tab value="en-cours">Mandats gouvernementaux</Tabs.Tab>
          <Tabs.Tab value="en-mission">Mandats en mission</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="propositions" pt="md">
          <ProposalsTab onNotice={setNotice} />
        </Tabs.Panel>
        <Tabs.Panel value="en-cours" pt="md">
          <CurrentMandatesTab onNotice={setNotice} />
        </Tabs.Panel>
        <Tabs.Panel value="en-mission" pt="md">
          <MissionsTab onNotice={setNotice} />
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );
}

export default function GouvernementPage() {
  return (
    <RequireRole role="admin">
      <GouvernementContent />
    </RequireRole>
  );
}
