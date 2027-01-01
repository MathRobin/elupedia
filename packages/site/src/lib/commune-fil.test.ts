/**
 * Tests du fil d'Ariane de la page commune (#646) : lien vers le département
 * seulement s'il a une page, JSON-LD aligné sur le fil visible. Noms fictifs.
 */
import { describe, it, expect } from 'vitest';
import {
  communeBreadcrumbJsonLd,
  communeDepartementHref,
  communeFilItems,
} from './commune-fil.js';

describe('communeFilItems', () => {
  it('ajoute Départements et le département quand le code a une page', () => {
    const items = communeFilItems({
      name: 'Commune Fictive',
      departmentCode: '32',
    });
    expect(items.map((i) => i.name)).toEqual([
      'Accueil',
      'Départements',
      'Gers',
      'Commune Fictive',
    ]);
    expect(items[2]?.href).toBe('/departement/32-gers');
    expect(items[3]?.href).toBeUndefined();
  });

  it("s'arrête à la commune sans département", () => {
    const items = communeFilItems({
      name: 'Commune Fictive',
      departmentCode: null,
    });
    expect(items.map((i) => i.name)).toEqual(['Accueil', 'Commune Fictive']);
  });

  it("n'ajoute aucun lien pour un code sans page département", () => {
    const code = '999';
    const commune = { name: 'Commune Fictive', departmentCode: code };
    expect(communeDepartementHref(commune)).toBeNull();
    const items = communeFilItems(commune);
    expect(items.map((i) => i.name)).toEqual(['Accueil', 'Commune Fictive']);
    expect(items.every((i) => !i.href || i.href === '/')).toBe(true);
  });
});

describe('communeBreadcrumbJsonLd', () => {
  it('reprend les mêmes items que le fil, URL absolues et canonique en dernier', () => {
    const items = communeFilItems({
      name: 'Commune Fictive',
      departmentCode: '32',
    });
    const json = communeBreadcrumbJsonLd(
      items,
      'https://www.elupedia.fr/commune/32001-x',
    );
    const list = json.itemListElement;
    expect(list.map((e) => e.name)).toEqual(items.map((i) => i.name));
    expect(list[0]?.item).toBe('https://www.elupedia.fr/');
    expect(list[2]?.item).toBe('https://www.elupedia.fr/departement/32-gers');
    expect(list[3]?.item).toBe('https://www.elupedia.fr/commune/32001-x');
    expect(list.map((e) => e.position)).toEqual([1, 2, 3, 4]);
  });
});
