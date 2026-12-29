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

  // Contraste slate (#693) : text-slate-400 vaut 2,6:1 sur fond clair, et
  // slate-500 3,7:1 sur fond sombre.
  const src = resolve(root, 'packages/site/src');
  const read = (file) => readFileSync(resolve(src, file), 'utf-8');
  const lightSlate400 = /(?<![\w:-])text-slate-400(?![\w/])/;
  const sources = readdirSync(src, { recursive: true }).filter((file) =>
    /\.(astro|tsx)$/.test(file),
  );

  it.each([
    'pages/elus/[slug]/index.astro',
    'pages/scrutins/[id].astro',
    'pages/commissions/[slug].astro',
    'components/OfficialsList.tsx',
    'components/CampaignAccountCard.astro',
    'components/GlossaryExampleCard.astro',
  ])('%s does not use text-slate-400 on light background', (file) => {
    // Exception : boutons à pictogramme seul (fermeture).
    const text = read(file)
      .split('\n')
      .filter((line) => !/rounded-lg p-1(\.5)? /.test(line))
      .join('\n');
    expect(text).not.toMatch(lightSlate400);
  });

  it('index page only uses text-slate-400 on its dark section', () => {
    const content = read('pages/index.astro');
    const outsideDark = content.replace(
      /<section class="[^"]*\bbg-slate-900\b[\s\S]*?<\/section>/g,
      '',
    );
    expect(outsideDark).not.toBe(content);
    expect(outsideDark).not.toMatch(lightSlate400);
  });

  it('no text uses dark:text-slate-500', () => {
    // Seules exceptions : pictogrammes (pastille ronde, bouton de thème).
    const offenders = sources
      .filter((file) => file !== 'components/ThemeToggle.tsx')
      .flatMap((file) =>
        read(file)
          .split('\n')
          .filter((line) => /dark:text-slate-500/.test(line))
          .filter((line) => !line.includes('rounded-full'))
          .map((line) => `${file}: ${line.trim()}`),
      );
    expect(offenders).toEqual([]);
  });

  it('footer text is readable on its dark background', () => {
    const footer = read('layouts/BaseLayout.astro').split('<footer')[1];
    expect(footer).not.toMatch(/text-slate-500/);
  });

  it('search placeholders do not use text-slate-400 in light theme', () => {
    for (const file of sources) {
      expect(read(file), file).not.toMatch(
        /(?<![\w:-])placeholder:text-slate-400/,
      );
    }
  });
});
