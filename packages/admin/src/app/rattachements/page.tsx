'use client';

/**
 * Rattachement manuel des parrainages et candidats sans fiche élu.
 *
 * La file est paginée côté serveur (`listUnresolved` rend une page et le
 * total) : elle compte plus de 500 lignes pour les parrainages de 2017, et
 * l'ancien plafond de 50 lignes rendait le reste inatteignable autrement
 * qu'en devinant un nom dans le filtre.
 *
 * Le numéro de page revient à 1 dès que la sélection change (type, année,
 * filtre), sinon on afficherait une page vide d'une sélection plus courte.
 */
import { useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Group,
  Loader,
  Modal,
  Pagination,
  Paper,
  SegmentedControl,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import {
  attachToOfficial,
  listUnresolved,
  searchOfficials,
  unresolvedSummary,
  type OfficialHit,
  type UnresolvedRow,
  type UnresolvedSummary,
} from './actions';

/**
 * Pré-remplissage de la recherche : le premier mot du nom, civilité retirée.
 * La source écrit le nom complet (« M. Jean-Pierre DUPONT-MARTIN ») alors
 * que la fiche élu peut l'écrire autrement : un seul mot ramène presque
 * toujours la bonne fiche, le nom entier presque jamais.
 */
function firstWordOfName(name: string): string {
  return (
    name
      .replace(/^(M\.|Mme|MM\.)\s+/i, '')
      .trim()
      .split(/\s+/)[0] ?? ''
  );
}

/** Lignes par page. Inchangé par rapport à l'ancien plafond d'affichage. */
const PAGE_SIZE = 50;

export default function RattachementsPage() {
  const [summary, setSummary] = useState<UnresolvedSummary | null>(null);
  const [kind, setKind] = useState<UnresolvedRow['kind']>('sponsorship');
  const [year, setYear] = useState<string>('');
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<UnresolvedRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  // Incrémenté après un rattachement pour relire la page courante, qui a
  // perdu une ligne et doit se recompléter depuis la suivante.
  const [reloadToken, setReloadToken] = useState(0);
  const [target, setTarget] = useState<UnresolvedRow | null>(null);
  const [search, setSearch] = useState('');
  const [hits, setHits] = useState<OfficialHit[]>([]);
  const [busy, setBusy] = useState(false);

  async function loadSummary() {
    const s = await unresolvedSummary();
    setSummary(s);
    if (!year) {
      const first =
        kind === 'sponsorship'
          ? s.sponsorships[0]?.electionYear
          : s.senatorialCandidates[0]?.electionYear;
      if (first !== undefined) setYear(String(first));
    }
  }
  useEffect(() => {
    loadSummary();
  }, []);

  useEffect(() => {
    // Aucune année : l'onglet est vide (plus aucun candidat sénatorial à
    // rattacher, par exemple). Vider le tableau, sinon il garde les lignes
    // de l'onglet précédent.
    if (!year) {
      setRows([]);
      setTotal(0);
      return;
    }
    // `cancelled` écarte la réponse d'une sélection abandonnée : en tapant
    // dans le filtre, une requête lente peut revenir après une plus récente.
    let cancelled = false;
    setRows(null);
    listUnresolved(kind, year, query, page, PAGE_SIZE).then((r) => {
      if (cancelled) return;
      // Dernière ligne d'une dernière page rattachée : la page n'existe plus.
      if (r.rows.length === 0 && page > 1) {
        setPage((p) => Math.max(1, p - 1));
        return;
      }
      setRows(r.rows);
      setTotal(r.total);
    });
    return () => {
      cancelled = true;
    };
  }, [kind, year, query, page, reloadToken]);

  async function doSearch(q: string) {
    setSearch(q);
    setHits(q.trim().length >= 2 ? await searchOfficials(q) : []);
  }

  async function attach(officialId: string) {
    if (!target) return;
    setBusy(true);
    try {
      await attachToOfficial(target.kind, target.id, officialId);
      setTarget(null);
      setReloadToken((t) => t + 1);
      loadSummary();
    } finally {
      setBusy(false);
    }
  }

  const years =
    kind === 'sponsorship'
      ? (summary?.sponsorships ?? []).map((s) => ({
          value: String(s.electionYear),
          label: `${s.electionYear} (${s.count})`,
        }))
      : (summary?.senatorialCandidates ?? []).map((s) => ({
          value: s.electionYear,
          label: `${s.electionYear} (${s.count})`,
        }));
  const uniqueYears = years.filter(
    (y, i, a) => a.findIndex((z) => z.value === y.value) === i,
  );

  // Nombre de pages de la sélection courante. Au moins 1 : une file vide
  // afficherait sinon « page 1 sur 0 ».
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  // Total de la file, tous types et toutes années confondus (les compteurs
  // par année restent dans les onglets). Recalculé après chaque rattachement.
  const pendingTotal = summary
    ? [...summary.sponsorships, ...summary.senatorialCandidates].reduce(
        (total, group) => total + group.count,
        0,
      )
    : null;

  return (
    <Stack gap="lg">
      <Group gap="sm" align="center">
        <Title order={2}>Rattachements à une fiche élu</Title>
        {pendingTotal !== null ? (
          <Badge
            size="lg"
            variant="filled"
            aria-label={`${pendingTotal} à rattacher`}
          >
            {pendingTotal}
          </Badge>
        ) : null}
      </Group>
      <Text size="sm" c="dimmed">
        Enregistrements que l&apos;ingestion n&apos;a pas su relier à une fiche
        (nom non retrouvé). Chercher la bonne fiche, vérifier ses mandats,
        confirmer. Irréversible depuis cette page.
      </Text>
      <Group>
        <SegmentedControl
          value={kind}
          onChange={(v) => {
            setKind(v as UnresolvedRow['kind']);
            setYear('');
            setPage(1);
            setTimeout(loadSummary, 0);
          }}
          data={[
            { value: 'sponsorship', label: 'Parrainages et RIP' },
            { value: 'senatorial_candidate', label: 'Candidats sénatoriales' },
          ]}
        />
        {uniqueYears.length > 0 ? (
          <SegmentedControl
            value={year}
            onChange={(v) => {
              setYear(v);
              setPage(1);
            }}
            data={uniqueYears}
          />
        ) : null}
        <TextInput
          placeholder="Filtrer par nom"
          value={query}
          onChange={(e) => {
            setQuery(e.currentTarget.value);
            setPage(1);
          }}
        />
      </Group>

      <Paper withBorder p="md">
        {rows === null ? (
          <Loader />
        ) : rows.length === 0 ? (
          <Text c="dimmed">Rien à rattacher pour cette sélection.</Text>
        ) : (
          <Table highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Nom (source)</Table.Th>
                <Table.Th>Détail</Table.Th>
                <Table.Th>Contexte</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rows.map((r) => (
                <Table.Tr key={r.id}>
                  <Table.Td>
                    <Text fw={500}>{r.name}</Text>
                  </Table.Td>
                  <Table.Td>{r.detail}</Table.Td>
                  <Table.Td>{r.context}</Table.Td>
                  <Table.Td>
                    <Button
                      size="xs"
                      onClick={() => {
                        setTarget(r);
                        doSearch(firstWordOfName(r.name));
                      }}
                    >
                      Rattacher…
                    </Button>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        )}
        {rows && rows.length > 0 ? (
          <Group justify="space-between" align="center" mt="md" wrap="wrap">
            {/* Page courante écrite en clair : sur le composant Mantine, le
                bouton actif ne se signale que par sa couleur de fond (il
                porte bien aria-current, invisible à l'œil). */}
            <Text size="sm" c="dimmed">
              {total} ligne{total > 1 ? 's' : ''} · page {page} sur {pageCount}
            </Text>
            {pageCount > 1 ? (
              <Pagination
                value={page}
                onChange={setPage}
                total={pageCount}
                withEdges
                size="sm"
              />
            ) : null}
          </Group>
        ) : null}
      </Paper>

      <Modal
        opened={target !== null}
        onClose={() => setTarget(null)}
        title={target ? `Rattacher « ${target.name} »` : ''}
        size="lg"
      >
        <Stack>
          <TextInput
            label="Chercher une fiche"
            value={search}
            onChange={(e) => doSearch(e.currentTarget.value)}
          />
          {hits.length === 0 ? (
            <Text size="sm" c="dimmed">
              Aucune fiche pour cette recherche.
            </Text>
          ) : (
            hits.map((h) => (
              <Group
                key={h.id}
                justify="space-between"
                wrap="nowrap"
                align="flex-start"
              >
                <Stack gap={0}>
                  <Text fw={500}>
                    {h.firstName} {h.lastName}{' '}
                    {h.birthDate ? (
                      <Text span size="xs" c="dimmed">
                        né·e le {h.birthDate}
                      </Text>
                    ) : null}
                  </Text>
                  {h.mandates.map((m) => (
                    <Badge
                      key={m}
                      size="xs"
                      variant="light"
                      style={{ textTransform: 'none' }}
                    >
                      {m}
                    </Badge>
                  ))}
                </Stack>
                <Button size="xs" loading={busy} onClick={() => attach(h.id)}>
                  C&apos;est cette personne
                </Button>
              </Group>
            ))
          )}
        </Stack>
      </Modal>
    </Stack>
  );
}
