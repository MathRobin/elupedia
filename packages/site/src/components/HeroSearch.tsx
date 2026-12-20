/**
 * Champ de recherche d'élu de la page d'accueil (#571) : interroge
 * `/api/recherche-elus` à la demande. Aucune liste d'élus n'est chargée ni
 * embarquée dans la page.
 *
 * Comportement :
 * - saisie progressive : requête après 250 ms sans frappe (debounce) ; une
 *   requête périmée est annulée (AbortController) et sa réponse ignorée ;
 * - combobox ARIA : flèches haut/bas, Entrée ouvre la fiche surlignée, Échap
 *   ferme la liste ; `aria-activedescendant` suit la sélection ;
 * - tout le contenu est du texte (mandat, groupe, département, année de
 *   naissance) : aucune information n'est codée par la couleur seule ;
 * - homonymes : mandat principal, département et année de naissance seule.
 *
 * Rendu sur `pages/index.astro` avec `client:load`. Logique de messages :
 * lib/search-status.ts. Endpoint : pages/api/recherche-elus.ts.
 */
import { useState, useRef, useEffect, useCallback } from 'react';
import {
  hitDetailLines,
  searchStatusMessage,
  type SearchResponse,
} from '../lib/search-status.js';
import type { SearchHit } from '../lib/search-elus.js';
import { SEARCH_MIN_LENGTH } from '../lib/search-constants.js';

/** Délai après la dernière frappe avant d'interroger l'endpoint. */
const DEBOUNCE_MS = 250;
const LISTBOX_ID = 'hero-search-listbox';
/** Longueur minimale, alignée sur l'endpoint (lib/search-elus.ts). */
const MIN_LENGTH = SEARCH_MIN_LENGTH;

export default function HeroSearch() {
  const [query, setQuery] = useState('');
  const [listOpen, setListOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [response, setResponse] = useState<SearchResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Requête à la demande : debounce, annulation de la requête précédente.
  useEffect(() => {
    const trimmed = query.trim();
    setActiveIndex(-1);
    setFailed(false);
    if (trimmed.length === 0) {
      setResponse(null);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/recherche-elus?q=${encodeURIComponent(trimmed)}`,
          {
            signal: controller.signal,
            headers: { Accept: 'application/json' },
          },
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setResponse((await res.json()) as SearchResponse);
      } catch (error) {
        if ((error as Error).name === 'AbortError') return;
        setResponse(null);
        setFailed(true);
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
    response?.status === 'ok' ? (response.results ?? []) : [];
  const statusText = searchStatusMessage(query, response, failed, MIN_LENGTH);
  const showList = listOpen && results.length > 0;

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
            window.location.href = `/elus/${results[activeIndex].slug}`;
          }
          break;
        case 'Escape':
          setListOpen(false);
          break;
      }
    },
    [showList, results, activeIndex],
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
          {results.map((hit, index) => (
            <li
              key={hit.slug}
              id={`hero-search-option-${index}`}
              role="option"
              aria-selected={index === activeIndex}
            >
              <a
                href={`/elus/${hit.slug}`}
                className={`block px-4 py-2.5 text-sm no-underline transition-colors ${
                  index === activeIndex
                    ? 'bg-indigo-50 dark:bg-indigo-900/30'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-700/50'
                }`}
                tabIndex={-1}
              >
                <span className="block font-medium text-slate-900 dark:text-white">
                  {hit.firstName} {hit.lastName}
                </span>
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  {hitDetailLines(hit).join(' · ')}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}

      <p
        id="hero-search-status"
        aria-live="polite"
        className="mt-2 text-center text-sm text-slate-500 dark:text-slate-400"
      >
        {statusText}
      </p>
    </div>
  );
}
