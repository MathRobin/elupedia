/**
 * Tests de lib/json-ld.ts (#555) : sérialisation sûre des blocs ld+json.
 * Fonction pure.
 */
import { describe, it, expect } from 'vitest';
import { serializeJsonLd } from './json-ld.js';

describe('serializeJsonLd', () => {
  it('n’émet aucun < ni > ni & brut, même dans une chaîne hostile', () => {
    const out = serializeJsonLd({
      name: '</script><script>alert(1)</script>',
      note: '<!-- x --> & y',
    });
    expect(out).not.toContain('<');
    expect(out).not.toContain('>');
    expect(out).not.toContain('&');
  });

  it('échappe U+2028 et U+2029', () => {
    const out = serializeJsonLd({ s: 'a\u2028b\u2029c' });
    expect(out).not.toContain('\u2028');
    expect(out).not.toContain('\u2029');
    expect(out).toContain('\\u2028');
    expect(out).toContain('\\u2029');
  });

  it('reste du JSON valide qui revient à la valeur d’origine', () => {
    const value = {
      '@context': 'https://schema.org',
      name: 'Élu <b>&</b> "guillemets" \\ </script> <!-- \u2028 \u2029',
      list: [1, true, null, 'x>y'],
    };
    const out = serializeJsonLd(value);
    expect(JSON.parse(out)).toEqual(value);
  });

  it('ne modifie pas un JSON sans caractère sensible', () => {
    const value = { '@type': 'Person', name: 'Jean Dupont' };
    expect(serializeJsonLd(value)).toBe(JSON.stringify(value));
  });

  it('valeur non sérialisable : null', () => {
    expect(serializeJsonLd(undefined)).toBe('null');
  });
});
