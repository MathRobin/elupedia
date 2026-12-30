/**
 * Tests de DecreeUrlField.tsx (#538) : rendu HTML statique (ni navigateur ni
 * jsdom) du champ, du compteur et du filtre ; logique d'envoi.
 */
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MantineProvider } from '@mantine/core';
import {
  DecreeUrlField,
  DecreeUrlSummary,
  filterWithoutDecree,
  submitDecreeUrl,
} from './DecreeUrlField';

const URL_OK = 'https://www.legifrance.gouv.fr/jorf/id/X';

function render(node: ReactNode) {
  return renderToStaticMarkup(
    <MantineProvider>{node}</MantineProvider>,
  ).replaceAll('<!-- -->', '');
}

function field(saved: string | null) {
  return render(
    <DecreeUrlField
      name="Camille Exemple"
      typeLabel="Ministre"
      saved={saved}
      save={vi.fn()}
      onSaved={vi.fn()}
    />,
  );
}

describe('DecreeUrlField', () => {
  it('says in words that the decree is missing', () => {
    const html = field(null);
    expect(html).toContain('Décret absent');
    expect(html).not.toContain('Décret saisi');
    expect(html).not.toContain('<a ');
    expect(html).toContain(
      'aria-label="Lien du décret JORF : Camille Exemple, Ministre"',
    );
    expect(html).toContain('Enregistrer');
  });

  it('says in words that the decree is filled, with a safe link', () => {
    const html = field(URL_OK);
    expect(html).toContain('Décret saisi');
    expect(html).toContain(`value="${URL_OK}"`);
    expect(html).toContain(`href="${URL_OK}"`);
    expect(html).toContain('rel="noopener noreferrer"');
  });
});

describe('DecreeUrlSummary', () => {
  const rows = [
    { decreeUrl: URL_OK },
    { decreeUrl: null },
    { decreeUrl: null },
  ];

  it('counts the filled rows and offers the filter', () => {
    const html = render(
      <DecreeUrlSummary rows={rows} withoutDecree={false} onChange={vi.fn()} />,
    );
    expect(html).toContain('1 sur 3 renseigné(s)');
    expect(html).toContain('Sans décret');
  });

  it('filters the rows without a decree', () => {
    expect(filterWithoutDecree(rows)).toHaveLength(2);
  });
});

describe('submitDecreeUrl', () => {
  it('does not call the server for a refused value', async () => {
    const save = vi.fn();
    const result = await submitDecreeUrl('https://example.org/x', save);
    expect(result.ok).toBe(false);
    expect(result.message).toContain('legifrance.gouv.fr');
    expect(save).not.toHaveBeenCalled();
  });

  it('sends the trimmed value, or an empty string to remove it', async () => {
    const save = vi.fn(async () => ({ ok: true, message: 'ok' }));
    await submitDecreeUrl(`  ${URL_OK} `, save);
    await submitDecreeUrl('   ', save);
    expect(save.mock.calls).toEqual([[URL_OK], ['']]);
  });

  it('turns a failed call into a message', async () => {
    const result = await submitDecreeUrl(URL_OK, async () => {
      throw new Error('réseau');
    });
    expect(result).toEqual({
      ok: false,
      message: 'erreur technique : lien non enregistré, réessayer',
    });
  });
});
