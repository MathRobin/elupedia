import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

describe('Audit accessibilité de base (#74)', () => {
  const layoutPath = resolve(
    root,
    'packages/site/src/layouts/BaseLayout.astro',
  );
  const globalCssPath = resolve(root, 'packages/site/src/styles/global.css');
  const indexPath = resolve(root, 'packages/site/src/pages/index.astro');
  const deputyPath = resolve(
    root,
    'packages/site/src/pages/elus/[slug]/index.astro',
  );
  const ballotPath = resolve(
    root,
    'packages/site/src/pages/scrutins/[id].astro',
  );

  it('has lang="fr" on html element', () => {
    const content = readFileSync(layoutPath, 'utf-8');
    expect(content).toContain('lang="fr"');
  });

  it('has skip-to-content link', () => {
    const content = readFileSync(layoutPath, 'utf-8');
    expect(content).toContain('#main-content');
    expect(content).toContain('Aller au contenu principal');
  });

  it('main has id for skip link target', () => {
    const content = readFileSync(layoutPath, 'utf-8');
    expect(content).toContain('id="main-content"');
  });

  it('nav has aria-label', () => {
    const content = readFileSync(layoutPath, 'utf-8');
    expect(content).toContain('aria-label="Navigation principale"');
  });

  it('has global focus-visible styles', () => {
    const content = readFileSync(globalCssPath, 'utf-8');
    expect(content).toContain('focus-visible');
    expect(content).toContain('outline');
  });

  it('header contains navigation links', () => {
    const content = readFileSync(layoutPath, 'utf-8');
    expect(content).toContain('/a-propos');
    expect(content).toContain('/donnees-personnelles');
  });

  it('index page does not use text-gray-400 for informative text', () => {
    const content = readFileSync(indexPath, 'utf-8');
    const lines = content.split('\n');
    for (const line of lines) {
      if (line.includes('text-gray-400') && !line.includes('rounded-full')) {
        throw new Error(
          `Found text-gray-400 on informative text: ${line.trim()}`,
        );
      }
    }
  });

  it('deputy page section counts use accessible contrast', () => {
    const content = readFileSync(deputyPath, 'utf-8');
    expect(content).not.toMatch(/text-sm font-normal text-gray-400/);
  });

  it('ballot page uses accessible contrast for counts', () => {
    const content = readFileSync(ballotPath, 'utf-8');
    expect(content).not.toMatch(/text-sm font-normal text-gray-400/);
  });

  // Contraste slate (#693) : text-slate-400 vaut 2,6:1 sur fond clair ;
  // dark:text-slate-500 vaut 3,7:1 sur slate-900. Toutes les sources du site
  // sont contrôlées, les exceptions sont listées occurrence par occurrence.
  const src = resolve(root, 'packages/site/src');
  const read = (file) => readFileSync(resolve(src, file), 'utf-8');
  const sources = readdirSync(src, { recursive: true }).filter(
    (file) => /\.(astro|tsx|ts)$/.test(file) && !/\.test\.tsx?$/.test(file),
  );

  // Fonds sombres dans les deux thèmes : text-slate-400 y est lisible.
  const darkRegions = {
    'layouts/BaseLayout.astro': /<footer[\s\S]*?<\/footer>/g,
    'pages/index.astro':
      /<section class="[^"]*\bbg-slate-900\b[\s\S]*?<\/section>/g,
  };

  // [fichier, extrait de la ligne, nombre d'occurrences]. Une occurrence de
  // plus ou de moins que prévu fait échouer le test.
  const closeButton =
    'rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600';
  const closeButtonAlt =
    'rounded-lg p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100';
  const paginationClose =
    'rounded-lg p-1 text-slate-400 hover:text-slate-600 transition-colors';
  const searchIcon = 'fa-solid fa-magnifying-glass';
  const avatar =
    'rounded-full bg-slate-100 text-slate-400 dark:bg-slate-700 dark:text-slate-500';
  const exceptions = [
    // Boutons à pictogramme seul (fermeture, thème).
    ['components/BallotsList.tsx', paginationClose, 1],
    ['components/OfficialsList.tsx', paginationClose, 1],
    ['components/InterestDetailDrawer.tsx', closeButton, 1],
    ['components/MadadaRequestsDrawer.tsx', closeButton, 1],
    ['components/QuestionDetailDrawer.tsx', closeButton, 1],
    ['components/MunicipalElectionDrawer.tsx', closeButtonAlt, 1],
    ['components/TimelineDrawer.tsx', closeButtonAlt, 1],
    [
      'components/QrCodeModal.tsx',
      'absolute right-3 top-3 rounded-lg p-1 text-slate-400',
      1,
    ],
    // text-slate-400 et dark:text-slate-500 sur le même bouton.
    ['components/ThemeToggle.tsx', closeButtonAlt, 2],
    // Icônes décoratives.
    ['components/ElectionPanorama.tsx', searchIcon, 1],
    ['components/ElectionsList.tsx', searchIcon, 1],
    ['components/GlossaryList.tsx', searchIcon, 1],
    ['components/HeroSearch.tsx', searchIcon, 1],
    [
      'components/QuestionDetailDrawer.tsx',
      'fa-solid fa-landmark text-sm shrink-0 text-slate-400',
      1,
    ],
    ['components/ShareButton.tsx', 'shrink-0 text-slate-400 text-sm', 3],
    // Pastilles qui ne contiennent qu'une icône (deux classes par ligne).
    ['components/ElectionPanorama.tsx', avatar, 2],
    ['pages/elections/presidentielle-2027.astro', `text-2xl text-slate-400`, 2],
    // Bouton désactivé, exempté par WCAG.
    [
      'components/QuestionDetailDrawer.tsx',
      'cursor-not-allowed items-center justify-center gap-2 rounded-lg bg-slate-100',
      1,
    ],
  ];

  it('no text uses a slate shade below WCAG AA, outside listed exceptions', () => {
    const offenders = [];
    const used = exceptions.map(() => 0);
    for (const file of sources) {
      const content = read(file);
      const regions = [...content.matchAll(darkRegions[file] ?? /(?!)/g)].map(
        (m) => [m.index, m.index + m[0].length],
      );
      // Variantes comprises (placeholder:, md:, dark:placeholder:…).
      for (const match of content.matchAll(
        /(?<![\w:-])((?:[\w-]+:)*)text-slate-(400|500)(?![\w/])/g,
      )) {
        const [token, variants, shade] = match;
        const dark = variants.split(':').includes('dark');
        if (dark ? shade !== '500' : shade !== '400') continue;
        const at = match.index;
        if (!dark && regions.some(([a, b]) => at >= a && at < b)) continue;
        const start = content.lastIndexOf('\n', at) + 1;
        const end = content.indexOf('\n', at);
        const line = content.slice(start, end === -1 ? undefined : end);
        const i = exceptions.findIndex(
          ([f, fragment]) => f === file && line.includes(fragment),
        );
        if (i === -1) offenders.push(`${file}: ${token} : ${line.trim()}`);
        else used[i] += 1;
      }
    }
    expect(offenders).toEqual([]);
    // Liste à jour : aucune exception périmée ou élargie.
    expect(
      exceptions.map(([file, fragment], i) => [file, fragment, used[i]]),
    ).toEqual(exceptions);
  });

  it('dark regions exempted from the slate check still exist', () => {
    for (const [file, region] of Object.entries(darkRegions)) {
      expect(read(file).match(region), file).not.toBeNull();
    }
  });

  it('footer text is readable on its dark background', () => {
    const footer = read('layouts/BaseLayout.astro').split('<footer')[1];
    expect(footer).not.toMatch(/text-slate-500/);
  });

  // Taille minimale (#692) : sous 11 px, un texte utile n'est pas lisible.
  // Tailles arbitraires en px, rem ou em (1 rem = 1 em = 16 px).
  const arbitrarySizes = (text) =>
    [...text.matchAll(/text-\[(\d*\.?\d+)(px|rem|em)\]/g)].map(
      ([, value, unit]) => Number(value) * (unit === 'px' ? 1 : 16),
    );

  it('no source uses a text size below 11px', () => {
    const offenders = sources.filter((file) =>
      arbitrarySizes(read(file)).some((px) => px < 11),
    );
    expect(offenders).toEqual([]);
  });

  it('map and photo credit is dark text on a light pill', () => {
    const tag = read('pages/elus/[slug]/index.astro')
      .split('fallbackImg?.credit}')[0]
      .split('<span')
      .at(-1);
    const classes = tag.match(/class="([^"]*)"/)[1];
    // Classes Tailwind nommées (12 px et plus) ou taille arbitraire d'au moins 11 px.
    const named = /(?<![\w:-])text-(xs|sm|base|lg|xl)(?![\w-])/.test(classes);
    const sizes = arbitrarySizes(classes);
    expect(named || sizes.length > 0).toBe(true);
    expect(sizes.every((px) => px >= 11)).toBe(true);
    expect(classes).toMatch(/(?<![\w:-])text-slate-(600|700|800|900)(?![\w/])/);
    expect(classes).toMatch(/(?<![\w:-])bg-white(\/(80|90|95))?(?![\w/-])/);
  });
});
