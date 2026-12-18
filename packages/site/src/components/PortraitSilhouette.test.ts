/**
 * Tests de PortraitSilhouette (#542) : rendu SVG décoratif, sans texte
 * alternatif trompeur, avec la classe transmise. Rendu serveur (react-dom/server),
 * comme les pages Astro qui l'utilisent.
 */
import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import PortraitSilhouette from './PortraitSilhouette.tsx';

describe('PortraitSilhouette', () => {
  it('rend un SVG décoratif (aria-hidden), sans titre ni rôle img', () => {
    const html = renderToStaticMarkup(createElement(PortraitSilhouette));
    expect(html).toMatch(/^<svg[^>]*aria-hidden="true"/);
    expect(html).toContain('viewBox="0 0 24 24"');
    expect(html).not.toMatch(/role="img"|<title|alt=/);
  });

  it('transmet la classe Tailwind au SVG', () => {
    const html = renderToStaticMarkup(
      createElement(PortraitSilhouette, { className: 'h-10 w-10' }),
    );
    expect(html).toContain('class="h-10 w-10"');
  });

  it('dessine une tête et des épaules (deux formes, pas de genre)', () => {
    const html = renderToStaticMarkup(createElement(PortraitSilhouette));
    expect(html).toContain('<circle');
    expect(html).toContain('<path');
  });
});
