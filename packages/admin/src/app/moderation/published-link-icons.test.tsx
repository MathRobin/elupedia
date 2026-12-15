/**
 * Tests de PublishedLinkIcons (published-link-icons.tsx) : rendu HTML statique
 * (pas de navigateur ni de jsdom). Vérifie une icône par lien publié, la classe
 * Font Awesome par plateforme et son repli, l'absence de texte dans l'icône,
 * le libellé accessible et l'info-bulle (plateforme et URL), l'ouverture dans
 * un nouvel onglet avec rel sécurisé, et le rejet des URL qui ne sont pas http(s).
 */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MantineProvider } from '@mantine/core';
import { PublishedLinkIcons } from './published-link-icons';

type Links = Parameters<typeof PublishedLinkIcons>[0]['links'];

function render(links: Links) {
  return renderToStaticMarkup(
    <MantineProvider>
      <PublishedLinkIcons links={links} />
    </MantineProvider>,
  );
}

/** Extrait les balises <a> du rendu, avec leurs attributs. */
function anchors(html: string) {
  return [...html.matchAll(/<a\b([^>]*)>/g)].map((m) => attributes(m[1]));
}

/** Extrait les balises <i> (icônes Font Awesome) du rendu, avec leurs attributs. */
function icons(html: string) {
  return [...html.matchAll(/<i\b([^>]*)>/g)].map((m) => attributes(m[1]));
}

function attributes(raw: string) {
  const attrs: Record<string, string> = {};
  for (const a of raw.matchAll(/([\w-]+)="([^"]*)"/g)) attrs[a[1]] = a[2];
  return attrs;
}

/** Classe Font Awesome rendue pour une plateforme donnée. */
function iconClassFor(platform: string): string | undefined {
  const [icon] = icons(
    render([{ id: 'l-1', platform, url: 'https://x.test/' }]),
  );
  return icon?.class;
}

describe('PublishedLinkIcons', () => {
  it('ne rend rien sans lien publié', () => {
    // Sans lien, le composant ne rend rien, y compris sans fournisseur Mantine.
    expect(renderToStaticMarkup(<PublishedLinkIcons links={[]} />)).toBe('');
  });

  it('rend une icône par lien, même deux liens sur le même réseau', () => {
    const html = render([
      { id: 'l-1', platform: 'instagram', url: 'https://instagram.test/a' },
      { id: 'l-2', platform: 'instagram', url: 'https://instagram.test/b' },
      { id: 'l-3', platform: 'youtube', url: 'https://youtube.test/c' },
    ]);

    const links = anchors(html);
    expect(links).toHaveLength(3);
    expect(icons(html)).toHaveLength(3);
    expect(links.map((a) => a['aria-label'])).toEqual([
      'Instagram : https://instagram.test/a',
      'Instagram : https://instagram.test/b',
      'YouTube : https://youtube.test/c',
    ]);
  });

  it('affiche la classe Font Awesome brands de chaque plateforme connue', () => {
    expect(iconClassFor('instagram')).toBe('fa-brands fa-instagram');
    expect(iconClassFor('tiktok')).toBe('fa-brands fa-tiktok');
    expect(iconClassFor('youtube')).toBe('fa-brands fa-youtube');
    expect(iconClassFor('twitter')).toBe('fa-brands fa-x-twitter');
    expect(iconClassFor('facebook')).toBe('fa-brands fa-facebook');
    expect(iconClassFor('linkedin')).toBe('fa-brands fa-linkedin');
    expect(iconClassFor('wikipedia_fr')).toBe('fa-brands fa-wikipedia-w');
  });

  it('prend l’icône de lien générique pour les autres plateformes', () => {
    for (const platform of [
      'official_page',
      'personal_website',
      'madada',
      'plateforme-inconnue',
    ]) {
      expect(iconClassFor(platform)).toBe('fa-solid fa-link');
    }
  });

  it('ne prend pas une propriété du prototype pour une plateforme (constructor, toString)', () => {
    expect(iconClassFor('constructor')).toBe('fa-solid fa-link');
    expect(iconClassFor('toString')).toBe('fa-solid fa-link');
  });

  it('cache l’icône aux lecteurs d’écran : le libellé du lien porte l’information', () => {
    const html = render([
      { id: 'l-1', platform: 'linkedin', url: 'https://linkedin.test/x' },
    ]);

    const [icon] = icons(html);
    expect(icon['aria-hidden']).toBe('true');
  });

  it('ne rend aucun texte dans le lien : pas de monogramme', () => {
    const html = render([
      { id: 'l-1', platform: 'instagram', url: 'https://instagram.test/a' },
    ]);

    // Le fournisseur Mantine ajoute une balise <style> hors du lien : on ne lit que le contenu du <a>.
    const [inner] = [...html.matchAll(/<a\b[^>]*>(.*?)<\/a>/g)].map(
      (m) => m[1],
    );
    expect(inner.replace(/<[^>]+>/g, '').trim()).toBe('');
  });

  it('donne à chaque icône le même libellé en aria-label et en info-bulle, et un lien sortant sécurisé', () => {
    const [link] = anchors(
      render([
        { id: 'l-1', platform: 'linkedin', url: 'https://linkedin.test/x' },
      ]),
    );

    expect(link.href).toBe('https://linkedin.test/x');
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
    expect(link['aria-label']).toBe('LinkedIn : https://linkedin.test/x');
    expect(link.title).toBe(link['aria-label']);
  });

  it('n’affiche pas un lien dont l’URL n’est pas http(s)', () => {
    const html = render([
      { id: 'l-1', platform: 'instagram', url: 'javascript:alert(1)' },
      { id: 'l-2', platform: 'tiktok', url: 'https://tiktok.test/ok' },
    ]);
    const links = anchors(html);

    expect(links).toHaveLength(1);
    expect(links[0].href).toBe('https://tiktok.test/ok');
    expect(icons(html)).toHaveLength(1);
  });
});
