/**
 * Champ de recherche d'élu de la page d'accueil (#571) : interroge
 * `/api/recherche-elus` à la demande. Aucune liste d'élus n'est chargée ni
 * embarquée dans la page.
 *
 * Comportement :
 * - sous le seuil de saisie (`SEARCH_MIN_LENGTH`), aucune requête : la requête
 *   en cours est annulée et les résultats effacés (lib/search-status.ts) ;
 * - saisie progressive : requête après 250 ms sans frappe (debounce) ; une
 *   requête périmée est annulée (AbortController) et sa réponse ignorée ;
 *   pendant le délai, les résultats précédents sont masqués et un texte
 *   « Recherche en cours… » est affiché ;
 * - combobox ARIA : flèches haut/bas, Entrée ouvre la fiche surlignée, Échap
 *   ferme la liste, clic sur une option ouvre la fiche. Les options ne
 *   contiennent pas de lien (un `<a>` dans `role=option` n'est pas valide) ;
 * - option active : marquée par une barre latérale épaisse, un soulignement du
 *   nom et un chevron (forme et texte), et `aria-selected` ;
 * - tout le contenu est du texte (mandat, groupe, département, année de
 *   naissance) : aucune information n'est codée par la couleur seule ;
 * - homonymes : mandat principal, département et année de naissance seule.
 * - pas de repli sans JavaScript (documenté dans docs/KNOWN-ISSUES.md).
 * - limite de débit (#583) : sur 429, le texte indique le délai avant une
 *   nouvelle recherche (lib/rate-limit.ts) ; la liste reste vide.
 *
 * Rendu sur `pages/index.astro` avec `client:load`. Logique de messages :
 * lib/search-status.ts. Endpoint : pages/api/recherche-elus.ts.
 */
import { useState, useRef, useEffect, useCallback } from 'react';
import {
  hitDetailLines,
  searchStatusMessage,
  shouldQuery,
  type SearchResponse,
} from '../lib/search-status.js';
import { parseRetryAfter, rateLimitMessage } from '../lib/rate-limit.js';
import type { SearchHit } from '../lib/search-elus.js';
import { SEARCH_MIN_LENGTH } from '../lib/search-constants.js';

/** Délai après la dernière frappe avant d'interroger l'endpoint. */
const DEBOUNCE_MS = 250;
const LISTBOX_ID = 'hero-search-listbox';

export default function HeroSearch() {
  const [query, setQuery] = useState('');
  const [listOpen, setListOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [response, setResponse] = useState<SearchResponse | null>(null);
  const [failed, setFailed] = useState(false);
  // Délai (secondes) imposé par la limite de débit (#583), sinon null.
  const [rateWait, setRateWait] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Requête à la demande : sous le seuil, rien n'est envoyé ; sinon debounce
  // et annulation de la requête précédente.
  useEffect(() => {
    setActiveIndex(-1);
    setFailed(false);
    setRateWait(null);
    setResponse(null);
    if (!shouldQuery(query, SEARCH_MIN_LENGTH)) {
      setPending(false);
      return;
    }
    const trimmed = query.trim();
    const controller = new AbortController();
    setPending(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/recherche-elus?q=${encodeURIComponent(trimmed)}`,
          {
            signal: controller.signal,
            headers: { Accept: 'application/json' },
          },
        );
        if (res.status === 429) {
          if (!controller.signal.aborted)
            setRateWait(parseRetryAfter(res.headers.get('Retry-After')));
          return;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = (await res.json()) as SearchResponse;
        if (!controller.signal.aborted) setResponse(body);
      } catch (error) {
        if ((error as Error).name === 'AbortError') return;
        setFailed(true);
      } finally {
        if (!controller.signal.aborted) setPending(false);
      }
    }, DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  // Ferme la liste sur clic en dehors du champ.
  useEffect(() => {
    function closeOnOutsideClick(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setListOpen(false);
      }
    }
    document.addEventListener('mousedown', closeOnOutsideClick);
    return () => document.removeEventListener('mousedown', closeOnOutsideClick);
  }, []);

  const results: SearchHit[] =
    response?.status === 'ok' && !pending ? (response.results ?? []) : [];
  const statusText =
    rateWait !== null && !pending
      ? rateLimitMessage(rateWait)
      : searchStatusMessage(
          query,
          pending ? null : response,
          failed,
          SEARCH_MIN_LENGTH,
        );
  const showList = listOpen && results.length > 0;

  const openHit = useCallback((slug: string) => {
    window.location.href = `/elus/${slug}`;
  }, []);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (!showList) return;
      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault();
          setActiveIndex((i) => (i < results.length - 1 ? i + 1 : 0));
          break;
        case 'ArrowUp':
          e.preventDefault();
          setActiveIndex((i) => (i > 0 ? i - 1 : results.length - 1));
          break;
        case 'Enter':
          e.preventDefault();
          if (activeIndex >= 0 && results[activeIndex]) {
            openHit(results[activeIndex].slug);
          }
          break;
        case 'Escape':
          setListOpen(false);
          break;
      }
    },
    [showList, results, activeIndex, openHit],
  );

  return (
    <div ref={containerRef} className="relative w-full max-w-xl mx-auto">
      <label htmlFor="hero-search" className="sr-only">
        Rechercher un élu
      </label>
      <div className="relative">
        <i
          className="fa-solid fa-magnifying-glass absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
          aria-hidden="true"
        />
        <input
          id="hero-search"
          type="search"
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={LISTBOX_ID}
          aria-activedescendant={
            activeIndex >= 0 ? `hero-search-option-${activeIndex}` : undefined
          }
          aria-describedby="hero-search-status"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setListOpen(true);
          }}
          onFocus={() => setListOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder="Rechercher un élu…"
          className="w-full rounded-xl border border-slate-200 bg-white py-3.5 pl-12 pr-4 text-base text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-500"
        />
      </div>

      {showList && (
        <ul
          id={LISTBOX_ID}
          role="listbox"
          aria-label="Résultats de recherche"
          className="absolute z-50 mt-2 w-full rounded-xl border border-slate-200 bg-white py-2 shadow-lg dark:border-slate-700 dark:bg-slate-800"
        >
          {results.map((hit, index) => {
            const active = index === activeIndex;
            return (
              <li
                key={hit.slug}
                id={`hero-search-option-${index}`}
                role="option"
                aria-selected={active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  openHit(hit.slug);
                }}
                onMouseEnter={() => setActiveIndex(index)}
                className={`flex cursor-pointer items-start gap-2 border-l-4 px-3 py-2.5 text-sm transition-colors ${
                  active
                    ? 'border-indigo-600 bg-indigo-50 dark:border-indigo-400 dark:bg-indigo-900/30'
                    : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-700/50'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`mt-0.5 w-3 shrink-0 text-indigo-700 dark:text-indigo-300 ${active ? '' : 'invisible'}`}
                >
                  <i className="fa-solid fa-chevron-right text-xs" />
                </span>
                <span className="min-w-0">
                  <span
                    className={`block font-medium text-slate-900 dark:text-white ${active ? 'underline underline-offset-4 decoration-2' : ''}`}
                  >
                    {hit.firstName} {hit.lastName}
                  </span>
                  <span className="block text-xs text-slate-500 dark:text-slate-400">
                    {hitDetailLines(hit).join(' · ')}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}

      <p
        id="hero-search-status"
        aria-live="polite"
        className="mt-2 min-h-[1.25rem] text-center text-sm text-slate-500 dark:text-slate-400"
      >
        {statusText}
      </p>
    </div>
  );
}
