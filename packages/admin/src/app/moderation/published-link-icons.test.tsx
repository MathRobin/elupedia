/**
 * Tests de PublishedLinkIcons (published-link-icons.tsx) : rendu HTML statique
 * (pas de navigateur ni de jsdom). Vérifie une icône par lien publié, le
 * libellé accessible et l'info-bulle (plateforme et URL), l'ouverture dans un
 * nouvel onglet avec rel sécurisé, et le rejet des URL qui ne sont pas http(s).
 */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MantineProvider } from '@mantine/core';
import { PublishedLinkIcons } from './published-link-icons';

function render(links: Parameters<typeof PublishedLinkIcons>[0]['links']) {
  return renderToStaticMarkup(
    <MantineProvider>
      <PublishedLinkIcons links={links} />
    </MantineProvider>,
  );
}

/** Extrait les balises <a> du rendu, avec leurs attributs. */
function anchors(html: string) {
  return [...html.matchAll(/<a\b([^>]*)>/g)].map((m) => {
    const attrs: Record<string, string> = {};
    for (const a of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) attrs[a[1]] = a[2];
    return attrs;
  });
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
    expect(links.map((a) => a['aria-label'])).toEqual([
      'Instagram : https://instagram.test/a',
      'Instagram : https://instagram.test/b',
      'YouTube : https://youtube.test/c',
    ]);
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
    const links = anchors(
      render([
        { id: 'l-1', platform: 'instagram', url: 'javascript:alert(1)' },
        { id: 'l-2', platform: 'tiktok', url: 'https://tiktok.test/ok' },
      ]),
    );

    expect(links).toHaveLength(1);
    expect(links[0].href).toBe('https://tiktok.test/ok');
  });
});
