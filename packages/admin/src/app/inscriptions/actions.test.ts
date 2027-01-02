/**
 * Tests des actions de /inscriptions (actions.ts) sans base ni session réelles :
 * `auth`, `createDb`, `deleteEmailAddress`, `chargerInscriptions` et
 * `revalidatePath` sont remplacés. Vérifie le refus pour un modérateur ou sans
 * session (aucune lecture ni écriture), la suppression passant par
 * `deleteEmailAddress`, et l'absence d'adresse dans la trace. Adresse fictive `.invalid`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  session: null as unknown,
  suppression: vi.fn(),
  chargement: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ auth: async () => state.session }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('@elupedia/shared', () => ({ createDb: () => ({}) }));
vi.mock('@elupedia/shared/src/email-subscriptions.js', () => ({
  deleteEmailAddress: (...args: unknown[]) => state.suppression(...args),
}));
vi.mock('@/lib/email-inscriptions', () => ({
  chargerInscriptions: (...args: unknown[]) => state.chargement(...args),
}));

import {
  chargerPageInscriptions,
  supprimerAdresseInscription,
} from './actions';

const ADRESSE = 'retiree@exemple.invalid';

describe('actions /inscriptions', () => {
  beforeEach(() => {
    state.suppression
      .mockReset()
      .mockResolvedValue({ deleted: true, subscriptionsDeleted: 2 });
    state.chargement.mockReset().mockResolvedValue({ status: 'table_absente' });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('sans rôle admin', () => {
    it.each([
      ['aucune session', null],
      ['un modérateur', { user: { role: 'moderator' } }],
    ])(
      'refuse le chargement pour %s, sans lecture de base',
      async (_, session) => {
        state.session = session;
        await expect(chargerPageInscriptions()).rejects.toThrow('Forbidden');
        expect(state.chargement).not.toHaveBeenCalled();
      },
    );

    it('refuse la suppression pour un modérateur, sans écriture', async () => {
      state.session = { user: { role: 'moderator' } };
      await expect(supprimerAdresseInscription(ADRESSE)).rejects.toThrow(
        'Forbidden',
      );
      expect(state.suppression).not.toHaveBeenCalled();
    });
  });

  describe('avec le rôle admin', () => {
    beforeEach(() => {
      state.session = { user: { role: 'admin' } };
    });

    it('délègue le chargement à chargerInscriptions', async () => {
      await expect(chargerPageInscriptions()).resolves.toEqual({
        status: 'table_absente',
      });
      expect(state.chargement).toHaveBeenCalledTimes(1);
    });

    it('supprime par deleteEmailAddress et ne trace que le nombre, sans adresse', async () => {
      const info = vi
        .spyOn(console, 'info')
        .mockImplementation(() => undefined);
      const resultat = await supprimerAdresseInscription(ADRESSE);
      expect(state.suppression).toHaveBeenCalledWith(
        expect.anything(),
        ADRESSE,
      );
      expect(resultat).toEqual({ deleted: true, subscriptionsDeleted: 2 });
      expect(info).toHaveBeenCalledTimes(1);
      expect(info.mock.calls[0][0]).toContain('2 inscription(s)');
      expect(info.mock.calls[0][0]).not.toContain(ADRESSE);
    });
  });
});
