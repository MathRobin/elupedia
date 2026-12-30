/**
 * Tests de SamePlatformNotice (same-platform-notice.tsx) : rendu HTML statique,
 * sans navigateur. Vérifie qu'il ne s'affiche que s'il y a un lien publié à
 * remplacer, que le libellé texte porte la plateforme, et que l'icône
 * d'avertissement est décorative (la couleur seule ne porte pas l'information).
 */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MantineProvider } from '@mantine/core';
import { SamePlatformNotice } from './same-platform-notice';

function render(
  platform: string,
  replaced: Array<{ id: string; platform: string; url: string }>,
) {
  // Les balises <style> de Mantine ne sont pas du rendu de la signalétique.
  return renderToStaticMarkup(
    <MantineProvider>
      <SamePlatformNotice platform={platform} replaced={replaced} />
    </MantineProvider>,
  ).replace(/<style[\s\S]*?<\/style>/g, '');
}

describe('SamePlatformNotice', () => {
  it('ne rend rien sans lien publié à remplacer', () => {
    expect(render('instagram', [])).toBe('');
  });

  it('affiche le libellé texte avec le nom de la plateforme', () => {
    const html = render('instagram', [
      { id: 'p-1', platform: 'instagram', url: 'https://instagram.test/a' },
    ]);

    expect(html).toContain('Remplace le lien publié : Instagram');
  });

  it("utilise une icône d'avertissement décorative, sans texte dans l'icône", () => {
    const html = render('youtube', [
      { id: 'p-1', platform: 'youtube', url: 'https://youtube.test/a' },
    ]);

    expect(html).toMatch(
      /<i class="fa-solid fa-triangle-exclamation" aria-hidden="true"><\/i>/,
    );
    expect(html).toContain('Remplace le lien publié : YouTube');
  });
});
