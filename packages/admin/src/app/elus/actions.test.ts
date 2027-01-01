/**
 * Tests de updateOfficialField (actions.ts) sans base ni session réelles :
 * `auth` et `createDb` sont remplacés, le reste de `@elupedia/shared`
 * (liste blanche de photos) est le vrai. Vérifie que `photoUrl` n'accepte que
 * https sur un hôte autorisé (SSRF côté serveur : l'ingestion, les shorts et
 * l'image Open Graph téléchargent cette URL), que `field` est revalidé à
 * l'exécution (il vient du client) et qu'aucune écriture n'a lieu en cas de
 * refus.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  session: null as unknown,
  updates: [] as Array<Record<string, unknown>>,
  inserts: 0,
}));

vi.mock('@/lib/auth', () => ({ auth: async () => state.session }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

vi.mock('@elupedia/shared', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@elupedia/shared')>();
  return {
    ...actual,
    createDb: () => ({
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [
              { birthDate: null, deathDate: null, photoUrl: null },
            ],
          }),
        }),
      }),
      update: () => ({
        set: (values: Record<string, unknown>) => {
          state.updates.push(values);
          return { where: async () => undefined };
        },
      }),
      insert: () => ({
        values: async () => {
          state.inserts += 1;
        },
      }),
    }),
  };
});

import { updateOfficialField } from './actions';

describe('updateOfficialField', () => {
  beforeEach(() => {
    state.session = { user: { role: 'admin', email: 'a@example.test' } };
    state.updates = [];
    state.inserts = 0;
  });

  it('vide le crédit photo dans la même écriture quand la photo change', async () => {
    await updateOfficialField(
      'official-1',
      'photoUrl',
      'https://www.assemblee-nationale.fr/dyn/static/tribun/17/photos/carre/1.jpg',
    );
    const [update] = state.updates;
    expect(update).toHaveProperty('photoUrl');
    expect(update).toHaveProperty('photoCreditAuthor');
    expect(update).toHaveProperty('photoCreditLicense');
    expect(update).toHaveProperty('photoCreditLicenseUrl');
    expect(update).toHaveProperty('photoCreditSourceUrl');
  });

  it('ne touche pas au crédit quand on change une date', async () => {
    await updateOfficialField('official-1', 'birthDate', '1970-01-01');
    expect(state.updates[0]).not.toHaveProperty('photoCreditAuthor');
  });

  it('accepte une photo https sur un hôte autorisé', async () => {
    await updateOfficialField(
      'o1',
      'photoUrl',
      'https://www.senat.fr/senimg/x_carre.jpg',
    );
    expect(state.updates).toHaveLength(1);
    expect(state.updates[0].photoUrl).toBe(
      'https://www.senat.fr/senimg/x_carre.jpg',
    );
    expect(state.inserts).toBe(1);
  });

  it('stocke la forme normalisée : pas de `<`, `>` ni `"` dans l\'URL (JSON-LD)', async () => {
    await updateOfficialField(
      'o1',
      'photoUrl',
      'https://www.senat.fr/a</script><script>alert(1)</script>.jpg?x="y"',
    );
    const stored = state.updates[0].photoUrl as string;
    expect(stored).not.toMatch(/[<>"\s]/);
    expect(stored.startsWith('https://www.senat.fr/a%3C/script%3E')).toBe(true);
  });

  it.each([
    'http://www.senat.fr/senimg/x.jpg',
    'https://127.0.0.1/x.jpg',
    'https://169.254.169.254/latest/meta-data/',
    'https://evil.example/x.jpg',
    'https://www.senat.fr@evil.example/x.jpg',
  ])('refuse la photo %s sans écrire', async (url) => {
    await expect(updateOfficialField('o1', 'photoUrl', url)).rejects.toThrow(
      'URL de photo non autorisée',
    );
    expect(state.updates).toEqual([]);
    expect(state.inserts).toBe(0);
  });

  it('permet de vider la photo', async () => {
    await updateOfficialField('o1', 'photoUrl', '   ');
    expect(state.updates[0].photoUrl).toBeNull();
  });

  it('refuse un champ hors liste (valeur venue du client)', async () => {
    await expect(
      updateOfficialField('o1', 'slug' as 'photoUrl', 'x'),
    ).rejects.toThrow('Champ non modifiable');
    expect(state.updates).toEqual([]);
  });

  it('refuse un non-admin', async () => {
    state.session = { user: { role: 'moderator' } };
    await expect(
      updateOfficialField('o1', 'photoUrl', 'https://www.senat.fr/x.jpg'),
    ).rejects.toThrow('Forbidden');
    expect(state.updates).toEqual([]);
  });
});
