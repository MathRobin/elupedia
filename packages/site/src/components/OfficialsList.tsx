/**
 * Annuaire des élus : grille de cartes paginée par curseur, avec recherche et
 * filtres (types de mandat, mandat en cours, groupe politique, département,
 * tri), panneau latéral sur desktop et tiroir sur mobile (#572).
 *
 * Rendu sur `pages/elus/index.astro` avec `client:load`. La page SSR passe la
 * première page (`initial`) et les filtres lus dans l'URL (`initialFilters`).
 * Chaque changement de filtre ou de page interroge `/api/annuaire-elus` avec la
 * même query string (lib/annuaire-filters.ts) ; le filtrage n'est plus local.
 * Sur 429 (limite de débit, #583), le message d'erreur indique le délai avant
 * une nouvelle requête ; la page affichée reste en place.
 *
 * Pagination : curseur keyset (`apres`), pas de numéro de page direct. Une
 * pile des curseurs précédents permet « Précédents » ; la pile repart de
 * zéro à chaque changement de filtre. Un changement de filtre remet la liste à
 * la première page avec un court délai (recherche tapée). Les boutons sont
 * de vrais liens `<a href="/elus?…&apres=…">` (#554) : sans JavaScript, ils
 * ouvrent la page voulue.
 *
 * Pas de pagination arrière côté serveur (choix du ticket #554 : un robot suit
 * « Suivants » de proche en proche). Sans pile (page 2 ouverte directement, ou
 * sans JavaScript), le lien arrière s'appelle « Première page » et mène à la
 * première page : son nom le dit. Avec une pile (JavaScript, page 2 ou plus
 * atteinte par « Suivants »), il s'appelle « Précédents ».
 *
 * Les compteurs « N élus », « Mandat en cours » et les cases portent un texte ;
 * la couleur ne sert qu'à renforcer (daltonisme, voir docs/ARCHITECTURE.md).
 *
 * Sans photo : silhouette neutre décorative (`PortraitSilhouette`, #542).
 *
 * `tests/site-index.test.js` (racine) vérifie des chaînes exactes de ce
 * fichier (`d.photoUrl`, `m.politicalGroup`, `d.id`, `loading="lazy"`…) :
 * les variables `d` (élu) et `m` (mandat) des cartes doivent garder ces noms.
 */
import {
  useState,
  useEffect,
  useRef,
  useCallback,
  type MouseEvent,
} from 'react';
import { DEPARTMENT_CODES } from '../lib/department-codes.js';
import { useFocusTrap } from '../lib/use-focus-trap.js';
import {
  mandateBadgeClass,
  mandateBadgeLabel,
} from '../lib/officials-directory.js';
import {
  DEFAULT_FILTERS,
  PAGE_SIZE,
  countActiveFilters,
  filtersToParams,
  parseAnnuaireParams,
  type AnnuairePayload,
  type Filters,
} from '../lib/annuaire-filters.js';
import PortraitSilhouette from './PortraitSilhouette.js';
import { SEARCH_MIN_LENGTH } from '../lib/search-constants.js';
import { parseRetryAfter, rateLimitMessage } from '../lib/rate-limit.js';
import { effectiveSearch, isShortSearch } from '../lib/annuaire-filters.js';

/** Délai avant d'interroger l'API après une saisie (ms). */
const SEARCH_DEBOUNCE_MS = 250;

/**
 * Fabrique la query string de l'API (filtres + curseur). Une recherche de moins
 * de SEARCH_MIN_LENGTH lettres n'est pas envoyée : `q` disparaît de la requête,
 * donc aussi de sa clé de cache (#582, réserve).
 */
function apiQuery(filters: Filters, cursor: string | null): string {
  const params = filtersToParams({
    ...filters,
    search: effectiveSearch(filters.search),
  });
  if (cursor) params.set('apres', cursor);
  return params.toString();
}

/**
 * URL d'une page de l'annuaire (chemin + query), pour les liens de pagination.
 * Garde la recherche et les filtres ; `cursor` null désigne la première page.
 */
function pageHref(filters: Filters, cursor: string | null): string {
  const query = apiQuery(filters, cursor);
  return query ? `/elus?${query}` : '/elus';
}

/**
 * Pagination : précédent / suivant (pas de numéros, le curseur ne donne pas de rang).
 * Ce sont de vrais liens (`<a href="?…&apres=…">`, #554) : un robot ou un
 * navigateur sans JavaScript suit la page suivante. Avec JavaScript, un clic
 * simple charge la page sans recharger ; un clic avec touche modificatrice ou
 * bouton du milieu garde le comportement du navigateur (nouvel onglet).
 */
function Pagination({
  hasPrevious,
  hasNext,
  previousHref,
  previousLabel,
  nextHref,
  onPrevious,
  onNext,
}: {
  hasPrevious: boolean;
  hasNext: boolean;
  /** Lien de la page précédente (sans pile : première page). */
  previousHref: string;
  /** Nom du lien arrière : « Précédents » avec une pile, « Première page » sans. */
  previousLabel: string;
  /** Lien de la page suivante, avec la même recherche et les mêmes filtres. */
  nextHref: string;
  onPrevious: () => void;
  onNext: () => void;
}) {
  const linkBase =
    'inline-flex items-center justify-center gap-2 h-9 rounded-lg px-3 text-sm font-medium no-underline transition-colors';
  const enabled =
    'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700';
  const disabled = 'text-slate-300 dark:text-slate-600';

  // Clic simple : chargement par l'API ; sinon le lien natif suit son chemin.
  const intercept =
    (action: () => void) => (e: MouseEvent<HTMLAnchorElement>) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
        return;
      e.preventDefault();
      action();
    };

  return (
    <nav
      className="mt-8 flex items-center justify-center gap-3"
      aria-label="Pagination"
    >
      {hasPrevious ? (
        <a
          href={previousHref}
          onClick={intercept(onPrevious)}
          className={`${linkBase} ${enabled}`}
        >
          <i className="fa-solid fa-chevron-left text-sm" aria-hidden="true" />
          {previousLabel}
        </a>
      ) : (
        <span aria-disabled="true" className={`${linkBase} ${disabled}`}>
          <i className="fa-solid fa-chevron-left text-sm" aria-hidden="true" />
          {previousLabel}
        </span>
      )}
      {hasNext ? (
        <a
          href={nextHref}
          onClick={intercept(onNext)}
          className={`${linkBase} ${enabled}`}
        >
          Suivants
          <i className="fa-solid fa-chevron-right text-sm" aria-hidden="true" />
        </a>
      ) : (
        <span aria-disabled="true" className={`${linkBase} ${disabled}`}>
          Suivants
          <i className="fa-solid fa-chevron-right text-sm" aria-hidden="true" />
        </span>
      )}
    </nav>
  );
}

/** Panneau de filtres, partagé entre la barre latérale et le tiroir mobile. */
function FilterPanel({
  filters,
  onChange,
  onReset,
  counts,
  groups,
  departments,
  idPrefix,
}: {
  filters: Filters;
  onChange: (filters: Filters) => void;
  onReset: () => void;
  /** Effectif de chaque type de mandat, affiché à côté de la case. */
  counts: {
    depute: number;
    senateur: number;
    maire: number;
    eurodepute: number;
    conseillerDepartemental: number;
    conseillerRegional: number;
    conseillerArrondissement: number;
    membreAssembleeStatutParticulier: number;
    conseillerFrancaisEtranger: number;
    membreAfe: number;
    conseillerCommunautaire: number;
    adjointMaire: number;
    conseillerMunicipal: number;
    gouvernement: number;
  };
  groups: string[];
  departments: string[];
  /** Préfixe des ids du panneau : la barre latérale et le tiroir sont montés ensemble. */
  idPrefix: string;
}) {
  const activeCount = countActiveFilters(filters);
  const searchId = `${idPrefix}-search`;
  const searchHintId = `${idPrefix}-search-hint`;

  return (
    <div className="space-y-6">
      <fieldset>
        <legend className="text-sm font-semibold text-slate-700 dark:text-slate-300">
          Recherche
        </legend>
        <label htmlFor={searchId} className="sr-only">
          Rechercher un élu par nom ou prénom (début du nom)
        </label>
        <input
          id={searchId}
          type="search"
          value={filters.search}
          onChange={(e) => onChange({ ...filters, search: e.target.value })}
          placeholder="Nom ou prénom…"
          aria-describedby={
            isShortSearch(filters.search) ? searchHintId : undefined
          }
          className="placeholder:text-slate-500 dark:placeholder:text-slate-400 mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 shadow-sm focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
        />
        {isShortSearch(filters.search) && (
          <p
            id={searchHintId}
            className="mt-1 text-xs text-slate-500 dark:text-slate-400"
          >
            Saisissez au moins {SEARCH_MIN_LENGTH} caractères pour filtrer par
            nom.
          </p>
        )}
      </fieldset>

      <fieldset>
        <legend className="text-sm font-semibold text-slate-700 dark:text-slate-300">
          Type de mandat
        </legend>
        <div className="mt-3 space-y-2">
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={filters.depute}
              onChange={(e) =>
                onChange({ ...filters, depute: e.target.checked })
              }
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span className="text-sm text-slate-700 dark:text-slate-300">
              Députés·es{' '}
              <span className="text-slate-500 dark:text-slate-400">
                ({counts.depute})
              </span>
            </span>
          </label>
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={filters.senateur}
              onChange={(e) =>
                onChange({ ...filters, senateur: e.target.checked })
              }
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span className="text-sm text-slate-700 dark:text-slate-300">
              Sénateurs·rices{' '}
              <span className="text-slate-500 dark:text-slate-400">
                ({counts.senateur})
              </span>
            </span>
          </label>
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={filters.maire}
              onChange={(e) =>
                onChange({ ...filters, maire: e.target.checked })
              }
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span className="text-sm text-slate-700 dark:text-slate-300">
              Maires{' '}
              <span className="text-slate-500 dark:text-slate-400">
                ({counts.maire})
              </span>
            </span>
          </label>
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={filters.eurodepute}
              onChange={(e) =>
                onChange({ ...filters, eurodepute: e.target.checked })
              }
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span className="text-sm text-slate-700 dark:text-slate-300">
              Eurodéputé·es{' '}
              <span className="text-slate-500 dark:text-slate-400">
                ({counts.eurodepute})
              </span>
            </span>
          </label>
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={filters.conseillerDepartemental}
              onChange={(e) =>
                onChange({
                  ...filters,
                  conseillerDepartemental: e.target.checked,
                })
              }
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span className="text-sm text-slate-700 dark:text-slate-300">
              Conseillers·ères départementaux·ales{' '}
              <span className="text-slate-500 dark:text-slate-400">
                ({counts.conseillerDepartemental})
              </span>
            </span>
          </label>
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={filters.conseillerRegional}
              onChange={(e) =>
                onChange({
                  ...filters,
                  conseillerRegional: e.target.checked,
                })
              }
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span className="text-sm text-slate-700 dark:text-slate-300">
              Conseillers·ères régionaux·ales{' '}
              <span className="text-slate-500 dark:text-slate-400">
                ({counts.conseillerRegional})
              </span>
            </span>
          </label>
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={filters.conseillerArrondissement}
              onChange={(e) =>
                onChange({
                  ...filters,
                  conseillerArrondissement: e.target.checked,
                })
              }
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span className="text-sm text-slate-700 dark:text-slate-300">
              Conseillers·ères d'arrondissement{' '}
              <span className="text-slate-500 dark:text-slate-400">
                ({counts.conseillerArrondissement})
              </span>
            </span>
          </label>
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={filters.membreAssembleeStatutParticulier}
              onChange={(e) =>
                onChange({
                  ...filters,
                  membreAssembleeStatutParticulier: e.target.checked,
                })
              }
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span className="text-sm text-slate-700 dark:text-slate-300">
              Membres d'assemblée territoriale{' '}
              <span className="text-slate-500 dark:text-slate-400">
                ({counts.membreAssembleeStatutParticulier})
              </span>
            </span>
          </label>
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={filters.conseillerFrancaisEtranger}
              onChange={(e) =>
                onChange({
                  ...filters,
                  conseillerFrancaisEtranger: e.target.checked,
                })
              }
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span className="text-sm text-slate-700 dark:text-slate-300">
              Conseillers·ères des Français·es de l'étranger{' '}
              <span className="text-slate-500 dark:text-slate-400">
                ({counts.conseillerFrancaisEtranger})
              </span>
            </span>
          </label>
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={filters.membreAfe}
              onChange={(e) =>
                onChange({ ...filters, membreAfe: e.target.checked })
              }
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span className="text-sm text-slate-700 dark:text-slate-300">
              Membres de l'AFE{' '}
              <span className="text-slate-500 dark:text-slate-400">
                ({counts.membreAfe})
              </span>
            </span>
          </label>
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={filters.conseillerCommunautaire}
              onChange={(e) =>
                onChange({
                  ...filters,
                  conseillerCommunautaire: e.target.checked,
                })
              }
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span className="text-sm text-slate-700 dark:text-slate-300">
              Conseillers·ères communautaires{' '}
              <span className="text-slate-500 dark:text-slate-400">
                ({counts.conseillerCommunautaire})
              </span>
            </span>
          </label>
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={filters.adjointMaire}
              onChange={(e) =>
                onChange({ ...filters, adjointMaire: e.target.checked })
              }
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span className="text-sm text-slate-700 dark:text-slate-300">
              Adjoints·es au maire{' '}
              <span className="text-slate-500 dark:text-slate-400">
                ({counts.adjointMaire})
              </span>
            </span>
          </label>
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={filters.conseillerMunicipal}
              onChange={(e) =>
                onChange({ ...filters, conseillerMunicipal: e.target.checked })
              }
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span className="text-sm text-slate-700 dark:text-slate-300">
              Conseillers·ères municipaux·ales{' '}
              <span className="text-slate-500 dark:text-slate-400">
                ({counts.conseillerMunicipal})
              </span>
            </span>
          </label>
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={filters.gouvernement}
              onChange={(e) =>
                onChange({ ...filters, gouvernement: e.target.checked })
              }
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span className="text-sm text-slate-700 dark:text-slate-300">
              Membres du gouvernement{' '}
              <span className="text-slate-500 dark:text-slate-400">
                ({counts.gouvernement})
              </span>
            </span>
          </label>
        </div>
      </fieldset>

      <fieldset>
        <legend className="text-sm font-semibold text-slate-700 dark:text-slate-300">
          Statut
        </legend>
        <label className="mt-3 flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={filters.mandatActif}
            onChange={(e) =>
              onChange({ ...filters, mandatActif: e.target.checked })
            }
            className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
          />
          <span className="text-sm text-slate-700 dark:text-slate-300">
            Mandat en cours uniquement
          </span>
        </label>
      </fieldset>

      {/* Filtre photo retiré de l'UI mais conservé (encore pilotable via ?photo=). */}
      <div className="space-y-2" hidden>
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={filters.photoFilter === 'with'}
            onChange={(e) =>
              onChange({
                ...filters,
                photoFilter: e.target.checked ? 'with' : '',
              })
            }
            className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
          />
          <span className="text-sm text-slate-700 dark:text-slate-300">
            Avec photo
          </span>
        </label>
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={filters.photoFilter === 'without'}
            onChange={(e) =>
              onChange({
                ...filters,
                photoFilter: e.target.checked ? 'without' : '',
              })
            }
            className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
          />
          <span className="text-sm text-slate-700 dark:text-slate-300">
            Sans photo
          </span>
        </label>
      </div>

      <fieldset>
        <legend className="text-sm font-semibold text-slate-700 dark:text-slate-300">
          Groupe politique
        </legend>
        <select
          value={filters.group}
          onChange={(e) => onChange({ ...filters, group: e.target.value })}
          className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 shadow-sm focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
        >
          <option value="">Tous les groupes</option>
          {groups.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
      </fieldset>

      <fieldset>
        <legend className="text-sm font-semibold text-slate-700 dark:text-slate-300">
          Département
        </legend>
        <select
          value={filters.department}
          onChange={(e) => onChange({ ...filters, department: e.target.value })}
          className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 shadow-sm focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
        >
          <option value="">Tous les départements</option>
          {departments.map((d) => (
            <option key={d} value={d}>
              {d}
              {DEPARTMENT_CODES[d] ? ` (${DEPARTMENT_CODES[d]})` : ''}
            </option>
          ))}
        </select>
      </fieldset>

      {activeCount > 0 && (
        <button
          onClick={onReset}
          className="w-full rounded-lg border border-slate-300 bg-white py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 transition-colors dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
        >
          Réinitialiser les filtres
        </button>
      )}
    </div>
  );
}

/** Props injectées par la page Astro. */
type Props = {
  /** Première page, rendue côté serveur pour les filtres de l'URL. */
  initial: AnnuairePayload;
  /** Filtres lus dans l'URL par le serveur : même état au premier rendu. */
  initialFilters: Filters;
  /** Curseur de la première page (`apres` de l'URL), `null` pour la première page. */
  initialCursor: string | null;
};

export default function OfficialsList({
  initial,
  initialFilters,
  initialCursor,
}: Props) {
  const [filters, setFilters] = useState<Filters>(initialFilters);
  const [payload, setPayload] = useState<AnnuairePayload>(initial);
  // Curseur de la page affichée, et pile des curseurs des pages précédentes.
  const [cursor, setCursor] = useState<string | null>(initialCursor);
  const [previous, setPrevious] = useState<(string | null)[]>([]);
  // Position connue seulement depuis le premier élu : un lien direct `?apres=`
  // ouvre une page dont le rang est inconnu, jusqu'au retour à la première page.
  const [rangeKnown, setRangeKnown] = useState(initialCursor === null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const filterTrapRef = useFocusTrap(drawerOpen);
  // Ignore les réponses d'une requête remplacée par une plus récente.
  const requestId = useRef(0);
  // Le premier rendu vient du serveur : pas de requête au montage.
  const mounted = useRef(false);

  // Charge une page. Renvoie `true` si elle est affichée (échec : l'ancienne reste).
  const load = useCallback(
    async (
      nextFilters: Filters,
      nextCursor: string | null,
    ): Promise<boolean> => {
      const id = ++requestId.current;
      setLoading(true);
      setError(null);
      const query = apiQuery(nextFilters, nextCursor);
      let shown = false;
      try {
        const res = await fetch(`/api/annuaire-elus?${query}`, {
          headers: { Accept: 'application/json' },
        });
        if (res.status === 429) {
          if (id === requestId.current)
            setError(
              rateLimitMessage(parseRetryAfter(res.headers.get('Retry-After'))),
            );
          return false;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as AnnuairePayload;
        if (id !== requestId.current) return false;
        setPayload(data);
        setCursor(nextCursor);
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${query ? `?${query}` : ''}`,
        );
        shown = true;
      } catch {
        if (id === requestId.current)
          setError(
            'Impossible de charger les élus. Réessayez dans un instant.',
          );
      } finally {
        if (id === requestId.current) setLoading(false);
      }
      return shown;
    },
    [],
  );

  // Filtres changés : retour à la première page, après un court délai.
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    const timer = window.setTimeout(() => {
      setPrevious([]);
      setRangeKnown(true);
      void load(filters, null);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [filters, load]);

  // Navigation arrière/avant : les filtres de l'URL reviennent (première page).
  useEffect(() => {
    const onPopState = () => {
      setFilters({
        ...DEFAULT_FILTERS,
        ...parseAnnuaireParams(new URLSearchParams(window.location.search)),
      });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!drawerOpen) return;
    function closeOnEscape(e: KeyboardEvent) {
      if (e.key === 'Escape') setDrawerOpen(false);
    }
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [drawerOpen]);

  const updateFilters = (nextFilters: Filters) => setFilters(nextFilters);

  const resetFilters = () => setFilters(DEFAULT_FILTERS);

  // La pile n'avance qu'après un chargement réussi : un échec ne saute pas de page.
  const goNext = async () => {
    if (!payload.nextCursor) return;
    const from = cursor;
    const shown = await load(filters, payload.nextCursor);
    if (shown) {
      setPrevious((stack) => [...stack, from]);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const canPrevious = previous.length > 0 || cursor !== null;

  const goPrevious = async () => {
    if (!canPrevious) return;
    const target =
      previous.length > 0 ? (previous[previous.length - 1] ?? null) : null;
    const shown = await load(filters, target);
    if (shown) {
      setPrevious((stack) => stack.slice(0, -1));
      if (target === null) setRangeKnown(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const total = payload.total;
  const pageStart = rangeKnown ? previous.length * PAGE_SIZE + 1 : null;
  const pageEnd =
    pageStart === null ? null : pageStart + payload.officials.length - 1;
  const activeCount = countActiveFilters(filters);
  const hasResults = payload.officials.length > 0;

  return (
    <div className="flex gap-8">
      {/* Sidebar desktop */}
      <aside className="hidden lg:block w-72 shrink-0">
        <div className="sticky top-24">
          <FilterPanel
            filters={filters}
            onChange={updateFilters}
            onReset={resetFilters}
            counts={payload.counts}
            groups={payload.groups}
            departments={payload.departments}
            idPrefix="officials-desktop"
          />
        </div>
      </aside>

      {/* Résultats */}
      <div className="flex-1 min-w-0">
        {/* Barre mobile */}
        <div className="lg:hidden mb-4 flex items-center gap-3">
          <label htmlFor="officials-mobile-search" className="sr-only">
            Rechercher un élu
          </label>
          <input
            id="officials-mobile-search"
            type="search"
            value={filters.search}
            onChange={(e) =>
              updateFilters({ ...filters, search: e.target.value })
            }
            placeholder="Rechercher un élu…"
            className="placeholder:text-slate-500 dark:placeholder:text-slate-400 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 shadow-sm focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
          />
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 transition-colors dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
          >
            <i className="fa-solid fa-sliders text-sm" aria-hidden="true" />
            Filtres{activeCount > 0 && ` (${activeCount})`}
          </button>
        </div>

        {/* En-tête résultats */}
        <div className="flex items-center justify-between mb-4">
          <p
            className="text-sm text-slate-500 dark:text-slate-400"
            role="status"
            aria-live="polite"
          >
            {total > PAGE_SIZE && hasResults && pageStart !== null
              ? `${pageStart}–${pageEnd} sur ${total.toLocaleString('fr-FR')} élus`
              : `${total.toLocaleString('fr-FR')} élu${total !== 1 ? 's' : ''} trouvé${total !== 1 ? 's' : ''}`}
            {total > PAGE_SIZE &&
              pageStart === null &&
              ' · rang de cette page inconnu (lien direct)'}
            {loading && ' · chargement…'}
          </p>
          <label htmlFor="officials-sort" className="sr-only">
            Trier par
          </label>
          <select
            id="officials-sort"
            value={filters.sort}
            onChange={(e) =>
              updateFilters({
                ...filters,
                sort: e.target.value as 'name' | 'department',
              })
            }
            className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm text-slate-600 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300"
          >
            <option value="name">Nom A-Z</option>
            <option value="department">Département</option>
          </select>
        </div>

        {error && (
          <p
            className="mb-4 text-sm text-red-600 dark:text-red-400"
            role="alert"
          >
            {error}
          </p>
        )}

        <div aria-busy={loading}>
          {!hasResults && !loading ? (
            <div className="text-center py-12">
              <p className="text-slate-500 dark:text-slate-400">
                Aucun résultat trouvé.
              </p>
              <button
                type="button"
                onClick={resetFilters}
                className="mt-3 text-sm font-medium text-indigo-600 hover:text-indigo-800 dark:text-indigo-400"
              >
                Réinitialiser les filtres
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {/* `d` : nom vérifié par tests/site-index.test.js, ne pas renommer. */}
                {payload.officials.map((d) => (
                  <a
                    key={d.id}
                    href={`/elus/${d.slug ?? d.id}`}
                    className="group flex items-start gap-4 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5 hover:shadow-md hover:ring-indigo-400/40 transition-all no-underline dark:bg-slate-800 dark:ring-slate-700 dark:hover:ring-indigo-500/40"
                  >
                    <div className="shrink-0">
                      {d.photoUrl ? (
                        <img
                          src={d.photoUrl}
                          alt={`${d.firstName} ${d.lastName}`}
                          className="h-14 w-14 rounded-full object-cover ring-2 ring-slate-100 dark:ring-slate-700"
                          loading="lazy"
                        />
                      ) : (
                        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                          <PortraitSilhouette className="h-9 w-9" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-slate-900 group-hover:text-indigo-600 transition-colors dark:text-white dark:group-hover:text-indigo-400">
                        {d.firstName} {d.lastName}
                      </p>
                      {/* Un mandat par ligne : badge texte (la couleur ne fait que renforcer), territoire, groupe. */}
                      <ul className="mt-1.5 space-y-2">
                        {d.mandates.map((m, i) => (
                          <li key={`${m.mandateType}-${i}`}>
                            <span
                              className={`inline-block max-w-full break-words text-[10px] font-medium uppercase px-1.5 py-0.5 leading-tight rounded-full ${mandateBadgeClass(m.mandateType)}`}
                            >
                              {mandateBadgeLabel(m.mandateType, d.isFemale)}
                              {!m.active && ' (terminé)'}
                            </span>
                            {m.district && (
                              <p className="mt-0.5 text-sm text-slate-500 truncate dark:text-slate-400">
                                {m.district}
                              </p>
                            )}
                            {m.politicalGroup && (
                              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                                {m.politicalGroup}
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </a>
                ))}
              </div>

              {(canPrevious || payload.nextCursor !== null) && (
                <Pagination
                  hasPrevious={canPrevious}
                  hasNext={payload.nextCursor !== null}
                  previousHref={pageHref(
                    filters,
                    previous.length > 0
                      ? (previous[previous.length - 1] ?? null)
                      : null,
                  )}
                  previousLabel={
                    previous.length > 0 ? 'Précédents' : 'Première page'
                  }
                  nextHref={pageHref(filters, payload.nextCursor)}
                  onPrevious={() => void goPrevious()}
                  onNext={() => void goNext()}
                />
              )}
            </>
          )}
        </div>
      </div>

      {/* Drawer mobile */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end lg:hidden">
          <div
            className="absolute inset-0 bg-black/30"
            onClick={() => setDrawerOpen(false)}
          />
          <div
            ref={filterTrapRef}
            role="dialog"
            aria-modal="true"
            aria-label="Filtres"
            className="relative w-full max-w-sm bg-white shadow-xl flex flex-col dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-700">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                Filtres
              </h2>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:text-slate-600 transition-colors"
                aria-label="Fermer"
              >
                <i className="fa-solid fa-xmark text-lg" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-6 py-5">
              <FilterPanel
                filters={filters}
                onChange={updateFilters}
                onReset={resetFilters}
                counts={payload.counts}
                groups={payload.groups}
                departments={payload.departments}
                idPrefix="officials-drawer"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
