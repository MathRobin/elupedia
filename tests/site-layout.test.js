import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

describe('BaseLayout (#45)', () => {
  const layoutPath = resolve(
    root,
    'packages/site/src/layouts/BaseLayout.astro',
  );

  it('BaseLayout.astro exists', () => {
    expect(existsSync(layoutPath)).toBe(true);
  });

  it('has header with site name', () => {
    const content = readFileSync(layoutPath, 'utf-8');
    expect(content).toContain('<header');
    expect(content).toContain('Elupedia');
  });

  it('has footer', () => {
    const content = readFileSync(layoutPath, 'utf-8');
    expect(content).toContain('<footer');
  });

  it('footer links to the YouTube channel after GitHub (#477)', () => {
    const content = readFileSync(layoutPath, 'utf-8');
    const link = content.match(
      /<a href="https:\/\/www\.youtube\.com\/@elupedia"[^>]*>.*?<\/a>/,
    );
    expect(link).not.toBeNull();
    const tag = link[0];
    expect(tag).toContain('target="_blank"');
    expect(tag).toContain('rel="noopener noreferrer"');
    expect(tag).toContain('<i class="fa-brands fa-youtube');
    expect(tag).toContain('aria-hidden="true"');
    // Libellé texte visible : l'icône seule ne suffit pas.
    expect(tag).toMatch(/<\/i> YouTube<\/a>/);
    // Même classes que le lien GitHub, placé juste après lui.
    const github = content.match(
      /<a href="https:\/\/github\.com\/MathRobin\/elupedia"[^>]*class="([^"]*)"/,
    );
    expect(tag).toContain(`class="${github[1]}"`);
    // Dans la colonne Projet, après GitHub.
    const projet = content.match(/<nav aria-label="Projet">[\s\S]*?<\/nav>/);
    expect(projet).not.toBeNull();
    expect(projet[0]).toContain('youtube.com/@elupedia');
    expect(projet[0].indexOf('github.com/MathRobin/elupedia')).toBeLessThan(
      projet[0].indexOf('youtube.com/@elupedia'),
    );
  });

  it('has meta description', () => {
    const content = readFileSync(layoutPath, 'utf-8');
    expect(content).toContain('meta name="description"');
  });

  it('has dynamic title prop', () => {
    const content = readFileSync(layoutPath, 'utf-8');
    expect(content).toContain('title?:');
    expect(content).toContain('{fullTitle}');
  });
});

describe('tarteaucitron.js integration (#46)', () => {
  const layoutPath = resolve(
    root,
    'packages/site/src/layouts/BaseLayout.astro',
  );

  it('loads tarteaucitron script', () => {
    const content = readFileSync(layoutPath, 'utf-8');
    expect(content).toContain('tarteaucitron.min.js');
  });

  it('initializes tarteaucitron with CNIL-compliant config', () => {
    const content = readFileSync(layoutPath, 'utf-8');
    expect(content).toContain('tarteaucitron.init');
    expect(content).toContain('DenyAllCta');
    expect(content).toContain('AcceptAllCta');
    expect(content).toContain('highPrivacy');
  });

  it('loads tarteaucitron CSS', () => {
    const content = readFileSync(layoutPath, 'utf-8');
    expect(content).toContain('tarteaucitron.css');
  });

  it('tarteaucitron files exist in public/', () => {
    expect(
      existsSync(
        resolve(
          root,
          'packages/site/public/tarteaucitron/tarteaucitron.min.js',
        ),
      ),
    ).toBe(true);
    expect(
      existsSync(
        resolve(
          root,
          'packages/site/public/tarteaucitron/css/tarteaucitron.css',
        ),
      ),
    ).toBe(true);
  });
});

describe('Vercel Web Analytics (#82)', () => {
  const layoutPath = resolve(
    root,
    'packages/site/src/layouts/BaseLayout.astro',
  );

  it("n'appelle inject() qu'à l'accord du visiteur, jamais au chargement (#540)", () => {
    const content = readFileSync(layoutPath, 'utf-8');
    expect(content).toContain("import { inject } from '@vercel/analytics'");
    expect(content).toContain(
      'window.elupediaLoadVercelAnalytics = () => inject()',
    );
    expect(content).not.toMatch(/^\s*inject\(\);/m);
  });

  it('déclare Vercel Analytics comme service tarteaucitron soumis à consentement (#540)', () => {
    const content = readFileSync(layoutPath, 'utf-8');
    expect(content).toContain('tarteaucitron.services.vercelanalytics');
    expect(content).toContain("tarteaucitron.job.push('vercelanalytics')");
    expect(content).toContain('needConsent: true');
    expect(content).toContain("serviceDefaultState: 'wait'");
    expect(content.indexOf('tarteaucitron.job.push')).toBeLessThan(
      content.indexOf('tarteaucitron.init({'),
    );
  });

  it('@vercel/analytics is a dependency of @elupedia/site', () => {
    const pkg = JSON.parse(
      readFileSync(resolve(root, 'packages/site/package.json'), 'utf-8'),
    );
    expect(pkg.dependencies['@vercel/analytics']).toBeDefined();
  });
});

describe('SEO de base (#47)', () => {
  const layoutPath = resolve(
    root,
    'packages/site/src/layouts/BaseLayout.astro',
  );
  const configPath = resolve(root, 'packages/site/astro.config.ts');

  it('astro config has site URL', () => {
    const content = readFileSync(configPath, 'utf-8');
    expect(content).toContain("site: 'https://www.elupedia.fr'");
  });

  it('has dynamic sitemap endpoints', () => {
    const pagesDir = resolve(root, 'packages/site/src/pages');
    expect(existsSync(resolve(pagesDir, 'sitemap-index.xml.ts'))).toBe(true);
    expect(existsSync(resolve(pagesDir, 'sitemap-elus.xml.ts'))).toBe(true);
    expect(existsSync(resolve(pagesDir, 'sitemap-scrutins.xml.ts'))).toBe(true);
    expect(existsSync(resolve(pagesDir, 'sitemap-static.xml.ts'))).toBe(true);
  });

  it('has Open Graph meta tags', () => {
    const content = readFileSync(layoutPath, 'utf-8');
    expect(content).toContain('og:title');
    expect(content).toContain('og:description');
    expect(content).toContain('og:image');
    expect(content).toContain('og:type');
    expect(content).toContain('og:url');
  });

  it('has og:locale set to fr_FR', () => {
    const content = readFileSync(layoutPath, 'utf-8');
    expect(content).toContain('og:locale');
    expect(content).toContain('fr_FR');
  });

  it('has canonical URL', () => {
    const content = readFileSync(layoutPath, 'utf-8');
    expect(content).toContain('rel="canonical"');
  });

  it('has og:site_name', () => {
    const content = readFileSync(layoutPath, 'utf-8');
    expect(content).toContain('og:site_name');
    expect(content).toContain('Elupedia');
  });
});
