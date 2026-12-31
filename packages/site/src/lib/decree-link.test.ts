/**
 * Tests de `decree-link.ts` (#538, lot 3) : choix du lien de décret d'un mandat.
 * Données fictives uniquement (adresses d'exemple, aucun élu réel).
 */
import { describe, expect, it } from 'vitest';
import {
  buildDecreeLinks,
  decreeDestinationLabel,
  decreeLinkFor,
} from './decree-link.js';

const DECREE = 'https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000000000001';
const MISSION_SOURCE = 'https://www.example.org/publications/mission-1';

describe('décret de nomination (membres du Gouvernement)', () => {
  it.each(['premier_ministre', 'ministre', 'secretaire_etat'])(
    '%s avec decree_url : lien « Décret de nomination (Légifrance) »',
    (type) => {
      expect(
        decreeLinkFor({ type, decreeUrl: DECREE, missionSourceUrl: null }),
      ).toEqual({
        href: DECREE,
        label: 'Décret de nomination (Légifrance)',
      });
    },
  );

  it('sans decree_url : aucun lien, même avec une source de mission', () => {
    expect(
      decreeLinkFor({
        type: 'ministre',
        decreeUrl: null,
        missionSourceUrl: MISSION_SOURCE,
      }),
    ).toBeNull();
  });

  it('decree_url vide ou blanc : aucun lien', () => {
    expect(
      decreeLinkFor({
        type: 'ministre',
        decreeUrl: '',
        missionSourceUrl: null,
      }),
    ).toBeNull();
    expect(
      decreeLinkFor({
        type: 'ministre',
        decreeUrl: '   ',
        missionSourceUrl: null,
      }),
    ).toBeNull();
  });

  it('decree_url invalide (hors Légifrance, ou non http) : aucun lien', () => {
    for (const bad of [
      'https://www.example.org/decret',
      'javascript:alert(1)',
      'http://legifrance.gouv.fr.evil.example/jorf',
      'https://legifrance.gouv.fr:8443/jorf',
    ]) {
      expect(
        decreeLinkFor({
          type: 'ministre',
          decreeUrl: bad,
          missionSourceUrl: null,
        }),
      ).toBeNull();
    }
  });

  it('decree_url avec espaces de bord : retirés avant le lien', () => {
    expect(
      decreeLinkFor({
        type: 'premier_ministre',
        decreeUrl: `  ${DECREE}  `,
        missionSourceUrl: null,
      })?.href,
    ).toBe(DECREE);
  });
});

describe('décret de mission (chargé de mission)', () => {
  it('decree_url renseigné : « Décret de mission (Légifrance) »', () => {
    expect(
      decreeLinkFor({
        type: 'charge_de_mission',
        decreeUrl: DECREE,
        missionSourceUrl: null,
      }),
    ).toEqual({ href: DECREE, label: 'Décret de mission (Légifrance)' });
  });

  it('decree_url prioritaire sur la source de la correction (#536)', () => {
    expect(
      decreeLinkFor({
        type: 'charge_de_mission',
        decreeUrl: DECREE,
        missionSourceUrl: MISSION_SOURCE,
      })?.href,
    ).toBe(DECREE);
  });

  it('sans decree_url : repli sur la source de la correction, nom d’hôte affiché', () => {
    expect(
      decreeLinkFor({
        type: 'charge_de_mission',
        decreeUrl: null,
        missionSourceUrl: MISSION_SOURCE,
      }),
    ).toEqual({
      href: MISSION_SOURCE,
      label: 'Décret de mission (example.org)',
    });
  });

  it('source de correction non http(s) : aucun lien', () => {
    expect(
      decreeLinkFor({
        type: 'charge_de_mission',
        decreeUrl: null,
        missionSourceUrl: 'ftp://www.example.org/x',
      }),
    ).toBeNull();
  });

  it('sans decree_url ni source : aucun lien', () => {
    expect(
      decreeLinkFor({
        type: 'charge_de_mission',
        decreeUrl: null,
        missionSourceUrl: null,
      }),
    ).toBeNull();
  });
});

describe('autres types', () => {
  it('député ou sénateur : jamais de lien de décret', () => {
    for (const type of ['depute', 'senateur', 'maire', 'eurodepute']) {
      expect(
        decreeLinkFor({
          type,
          decreeUrl: DECREE,
          missionSourceUrl: MISSION_SOURCE,
        }),
      ).toBeNull();
    }
  });
});

describe('decreeDestinationLabel', () => {
  it('Légifrance et ses sous-domaines', () => {
    expect(decreeDestinationLabel('https://www.legifrance.gouv.fr/x')).toBe(
      'Légifrance',
    );
    expect(decreeDestinationLabel('https://legifrance.gouv.fr/x')).toBe(
      'Légifrance',
    );
  });

  it('autre source : nom d’hôte sans www', () => {
    expect(decreeDestinationLabel('https://www.example.org/x')).toBe(
      'example.org',
    );
  });
});

describe('buildDecreeLinks', () => {
  it('une entrée par mandat avec lien, aucune pour les autres', () => {
    const links = buildDecreeLinks([
      {
        mandateId: 'm1',
        type: 'ministre',
        decreeUrl: DECREE,
        missionSourceUrl: null,
      },
      {
        mandateId: 'm2',
        type: 'ministre',
        decreeUrl: null,
        missionSourceUrl: null,
      },
      {
        mandateId: 'm3',
        type: 'depute',
        decreeUrl: DECREE,
        missionSourceUrl: null,
      },
      {
        mandateId: 'm4',
        type: 'charge_de_mission',
        decreeUrl: null,
        missionSourceUrl: MISSION_SOURCE,
      },
    ]);
    expect([...links.keys()]).toEqual(['m1', 'm4']);
    expect(links.get('m4')?.label).toBe('Décret de mission (example.org)');
  });
});

describe('mandat terminé : le lien reste affiché (décision de Mathieu)', () => {
  // Le lien ne reçoit pas de date de fin : `DecreeLinkInput` n'a pas de champ
  // `endDate`, donc aucune condition sur la fin du mandat ne peut être écrite
  // ici. Le test ci-dessous porte un mandat terminé (fin passée) à travers
  // `buildDecreeLinks`, comme la fiche le fait : une future condition sur la
  // date de fin casserait ce test. La fiche ne filtre pas non plus les mandats
  // terminés avant d'appeler `buildDecreeLinks` (voir `index.astro`).
  const ended = {
    startDate: '2019-01-01',
    endDate: '2024-07-18',
  };

  it('ministre terminé avec decree_url : le lien s’affiche', () => {
    const row = {
      mandateId: 'fixture-ministre-termine',
      type: 'ministre',
      decreeUrl: DECREE,
      missionSourceUrl: null,
      ...ended,
    };
    const links = buildDecreeLinks([row]);
    expect(links.get('fixture-ministre-termine')).toEqual({
      href: DECREE,
      label: 'Décret de nomination (Légifrance)',
    });
  });

  it('chargé de mission terminé avec decree_url : le lien s’affiche', () => {
    const row = {
      mandateId: 'fixture-mission-terminee',
      type: 'charge_de_mission',
      decreeUrl: DECREE,
      missionSourceUrl: null,
      ...ended,
    };
    const links = buildDecreeLinks([row]);
    expect(links.get('fixture-mission-terminee')).toEqual({
      href: DECREE,
      label: 'Décret de mission (Légifrance)',
    });
  });

  it('chargé de mission terminé sans decree_url, avec source de correction : repli affiché', () => {
    const row = {
      mandateId: 'fixture-mission-terminee-repli',
      type: 'charge_de_mission',
      decreeUrl: null,
      missionSourceUrl: MISSION_SOURCE,
      ...ended,
    };
    expect(
      buildDecreeLinks([row]).get('fixture-mission-terminee-repli')?.href,
    ).toBe(MISSION_SOURCE);
  });
});
