/**
 * Tests de `lib/parrainages-2027.ts` avec des données fictives : aucun nom
 * réel d'élu ni de candidat. Couvre la règle des 50 par département, les
 * seuils de 500 et 30, le regroupement, le tri et la date de publication.
 */
import { describe, it, expect } from 'vitest';
import {
  PLAFOND_PAR_DEPARTEMENT,
  SEUIL_DEPARTEMENTS,
  SEUIL_PARRAINAGES,
  bilanCandidat,
  cleDepartement,
  compterParDepartement,
  derniereDatePublication,
  formaterDatePublication,
  resumeCandidats,
  type ParrainageLigne,
} from './parrainages-2027.js';

/** Fabrique une ligne fictive ; les champs non précisés prennent une valeur neutre. */
function ligne(partial: Partial<ParrainageLigne> = {}): ParrainageLigne {
  return {
    candidat: 'Candidate Alpha',
    elu: 'Elu Fictif 1',
    fonction: 'maire',
    circonscription: 'Commune Test',
    departement: 'Departement Un',
    datePublication: '2027-02-10',
    ficheSlug: null,
    ...partial,
  };
}

/** N lignes pour un même candidat et un même département, élus distincts. */
function lignesDansUnDepartement(
  n: number,
  departement: string,
  candidat = 'Candidate Alpha',
): ParrainageLigne[] {
  return Array.from({ length: n }, (_, i) =>
    ligne({ candidat, departement, elu: `Elu ${departement} ${i + 1}` }),
  );
}

/** `n` départements fictifs, `parDepartement` parrains chacun, pour un candidat. */
function lignesParDepartements(
  n: number,
  parDepartement: number,
  prefixe = 'Departement',
): ParrainageLigne[] {
  return Array.from({ length: n }, (_, i) =>
    lignesDansUnDepartement(parDepartement, `${prefixe} ${i + 1}`),
  ).flat();
}

/** N départements distincts, un parrain chacun, pour un candidat. */
function lignesDansNDepartements(n: number, candidat = 'Candidate Alpha') {
  return Array.from({ length: n }, (_, i) =>
    ligne({
      candidat,
      departement: `Departement ${i + 1}`,
      elu: `Elu ${i + 1}`,
    }),
  );
}

describe('constantes légales', () => {
  it('reprennent les seuils de la règle des parrainages', () => {
    expect(SEUIL_PARRAINAGES).toBe(500);
    expect(SEUIL_DEPARTEMENTS).toBe(30);
    expect(PLAFOND_PAR_DEPARTEMENT).toBe(50);
  });
});

describe('cleDepartement', () => {
  it('ignore la casse, les accents et les espaces superflus', () => {
    expect(cleDepartement('  Élan-Test  ')).toBe('ELAN-TEST');
    expect(cleDepartement('élan-test')).toBe('ELAN-TEST');
    expect(cleDepartement('Élan   Test')).toBe('ELAN TEST');
  });

  it('renvoie null pour une valeur absente ou vide', () => {
    expect(cleDepartement(null)).toBeNull();
    expect(cleDepartement('   ')).toBeNull();
  });
});

describe('compterParDepartement', () => {
  it('compte sous une même clé les écritures différentes d’un département', () => {
    const compte = compterParDepartement([
      ligne({ departement: 'Ville-Test' }),
      ligne({ departement: 'VILLE-TEST' }),
      ligne({ departement: 'ville-test ' }),
    ]);
    expect(compte.get('VILLE-TEST')).toBe(3);
    expect(compte.size).toBe(1);
  });

  it('ignore les lignes sans département', () => {
    const compte = compterParDepartement([
      ligne({ departement: null }),
      ligne({ departement: '' }),
    ]);
    expect(compte.size).toBe(0);
  });
});

describe('règle des 50 par département (bilanCandidat)', () => {
  it('ne signale rien à 50 parrains d’un même département (limite atteinte, pas dépassée)', () => {
    const bilan = bilanCandidat(
      'Candidate Alpha',
      lignesDansUnDepartement(50, 'Departement Un'),
    );
    expect(bilan.plusDeParDepartement).toBe(50);
    expect(bilan.plafondDepasse).toBe(false);
  });

  it('signale un dépassement dès 51 parrains d’un même département', () => {
    const bilan = bilanCandidat(
      'Candidate Alpha',
      lignesDansUnDepartement(51, 'Departement Un'),
    );
    expect(bilan.plusDeParDepartement).toBe(51);
    expect(bilan.plafondDepasse).toBe(true);
  });

  it('compte le plafond par département, pas sur le total', () => {
    const bilan = bilanCandidat('Candidate Alpha', [
      ...lignesDansUnDepartement(30, 'Departement Un'),
      ...lignesDansUnDepartement(30, 'Departement Deux'),
    ]);
    expect(bilan.total).toBe(60);
    expect(bilan.plusDeParDepartement).toBe(30);
    expect(bilan.plafondDepasse).toBe(false);
  });

  it('regroupe les écritures différentes d’un même département pour le plafond', () => {
    const bilan = bilanCandidat('Candidate Alpha', [
      ...lignesDansUnDepartement(30, 'Ville-Test'),
      ...lignesDansUnDepartement(21, 'VILLE-TEST'),
    ]);
    expect(bilan.plusDeParDepartement).toBe(51);
    expect(bilan.plafondDepasse).toBe(true);
    expect(bilan.departements).toBe(1);
  });
});

describe('seuils de 500 parrainages et de 30 départements', () => {
  it('signale 500 parrainages à partir de 500, pas à 499', () => {
    // 10 départements de 50 : 500 comptés, plafond respecté.
    const atteint = bilanCandidat(
      'Candidate Alpha',
      lignesParDepartements(10, 50),
    );
    expect(atteint.total).toBe(500);
    expect(atteint.parrainagesComptes).toBe(500);
    expect(atteint.seuilParrainagesAtteint).toBe(true);

    const sous = bilanCandidat('Candidate Alpha', [
      ...lignesParDepartements(9, 50),
      ...lignesDansUnDepartement(49, 'Departement Dix'),
    ]);
    expect(sous.total).toBe(499);
    expect(sous.seuilParrainagesAtteint).toBe(false);
  });

  it('n’écarte du seuil de 500 que l’excédent au-delà de 50 par département', () => {
    // 520 publiés, dont 55 d’un même département : 515 comptés, seuil atteint.
    const legerExces = bilanCandidat('Candidate Alpha', [
      ...lignesDansUnDepartement(55, 'Departement Un'),
      ...lignesParDepartements(9, 50, 'Departement Deux'),
      ...lignesDansUnDepartement(15, 'Departement Dix'),
    ]);
    expect(legerExces.total).toBe(520);
    expect(legerExces.parrainagesComptes).toBe(515);
    expect(legerExces.seuilParrainagesAtteint).toBe(true);
    expect(legerExces.plafondDepasse).toBe(true);

    // 520 publiés, dont 100 d’un même département : 470 comptés, seuil non atteint.
    const fortExces = bilanCandidat('Candidate Alpha', [
      ...lignesDansUnDepartement(100, 'Departement Un'),
      ...lignesParDepartements(9, 46, 'Departement Deux'),
      ...lignesDansUnDepartement(6, 'Departement Dix'),
    ]);
    expect(fortExces.total).toBe(520);
    expect(fortExces.parrainagesComptes).toBe(470);
    expect(fortExces.seuilParrainagesAtteint).toBe(false);
  });

  it('signale 30 départements à partir de 30, pas à 29', () => {
    expect(
      bilanCandidat('Candidate Alpha', lignesDansNDepartements(29))
        .seuilDepartementsAtteint,
    ).toBe(false);
    expect(
      bilanCandidat('Candidate Alpha', lignesDansNDepartements(30))
        .seuilDepartementsAtteint,
    ).toBe(true);
  });

  it('compte les collectivités sans département comme absentes du décompte', () => {
    const bilan = bilanCandidat('Candidate Alpha', [
      ...lignesDansNDepartements(29),
      ligne({ departement: null, elu: 'Elu Sans Departement' }),
    ]);
    expect(bilan.departements).toBe(29);
    expect(bilan.seuilDepartementsAtteint).toBe(false);
  });
});

describe('resumeCandidats', () => {
  it('renvoie une liste vide quand rien n’est publié', () => {
    expect(resumeCandidats([])).toEqual([]);
  });

  it('regroupe par candidat et trie les candidats par nom', () => {
    const resume = resumeCandidats([
      ligne({ candidat: 'Candidate Gamma', elu: 'Elu G' }),
      ligne({ candidat: 'Candidate Beta', elu: 'Elu B' }),
      ligne({ candidat: 'Candidate Alpha', elu: 'Elu A1' }),
      ligne({ candidat: 'Candidate Alpha', elu: 'Elu A2' }),
    ]);
    expect(resume.map((c) => c.nom)).toEqual([
      'Candidate Alpha',
      'Candidate Beta',
      'Candidate Gamma',
    ]);
    expect(resume[0]!.total).toBe(2);
    expect(resume[1]!.total).toBe(1);
  });

  it('trie les candidats en français, sans tenir compte des accents', () => {
    const resume = resumeCandidats([
      ligne({ candidat: 'Zoé Test' }),
      ligne({ candidat: 'Éric Test' }),
      ligne({ candidat: 'Eva Test' }),
    ]);
    expect(resume.map((c) => c.nom)).toEqual([
      'Éric Test',
      'Eva Test',
      'Zoé Test',
    ]);
  });

  it('trie les parrains d’un candidat par nom d’élu', () => {
    const [bilan] = resumeCandidats([
      ligne({ elu: 'Elu Zeta' }),
      ligne({ elu: 'Elu Alpha' }),
    ]);
    expect(bilan!.parrains.map((p) => p.elu)).toEqual([
      'Elu Alpha',
      'Elu Zeta',
    ]);
  });
});

describe('derniereDatePublication', () => {
  it('renvoie la date la plus récente des lignes', () => {
    expect(
      derniereDatePublication([
        ligne({ datePublication: '2027-02-10' }),
        ligne({ datePublication: '2027-03-01' }),
        ligne({ datePublication: '2027-02-20' }),
      ]),
    ).toBe('2027-03-01');
  });

  it('ignore les dates absentes ou illisibles', () => {
    expect(
      derniereDatePublication([
        ligne({ datePublication: null }),
        ligne({ datePublication: '01/03/2027' }),
        ligne({ datePublication: '2027-02-10' }),
      ]),
    ).toBe('2027-02-10');
  });

  it('renvoie null sans aucune date', () => {
    expect(derniereDatePublication([])).toBeNull();
    expect(
      derniereDatePublication([ligne({ datePublication: null })]),
    ).toBeNull();
  });
});

describe('formaterDatePublication', () => {
  it('écrit la date en JJ/MM/AAAA', () => {
    expect(formaterDatePublication('2027-03-01')).toBe('01/03/2027');
    expect(formaterDatePublication(null)).toBeNull();
  });
});
