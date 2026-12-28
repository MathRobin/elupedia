import { describe, it, expect } from 'vitest';
import { buildBallotFacts, type ShortFacts } from './script-facts.js';
import type { ShortScript } from './script-schema.js';
import {
  allowedNumbers,
  findLlmPhrases,
  findRecencyPhrases,
  validateScript,
} from './script-validate.js';

const facts: ShortFacts = {
  shortId: 'short-1',
  ballots: [
    buildBallotFacts({
      id: 'b1',
      anId: 'scrutin-VTANR5L17V1',
      title: "l'ensemble du projet de loi de finances pour 2027",
      date: '2026-10-08',
      type: 'scrutin public solennel',
      result: 'adopted',
      counts: { for: 280, against: 260, abstain: 10, absent: 27 },
      groups: [
        {
          groupName: 'Ensemble pour la République (EPR)',
          memberCount: 95,
          position: 'for',
          votesFor: 90,
          votesAgainst: 0,
          votesAbstain: 2,
          votesAbsent: 3,
        },
        {
          groupName: 'Les Démocrates (Dem)',
          memberCount: 36,
          position: 'for',
          votesFor: 20,
          votesAgainst: 14,
          votesAbstain: 0,
          votesAbsent: 2,
        },
      ],
    }),
  ],
};

function script(over: Partial<ShortScript> = {}): ShortScript {
  return {
    title: 'Budget 2027 : le scrutin du 8 octobre',
    scenes: [
      {
        id: 's1',
        kind: 'hook',
        durationSec: 7,
        voiceover:
          "Le 8 octobre 2026, l'Assemblée nationale a voté le projet de loi de finances pour 2027.",
        onScreenText: '8 octobre 2026',
        visual: 'title',
        lowerThird: null,
      },
      {
        id: 's2',
        kind: 'result',
        durationSec: 10,
        voiceover:
          'Le texte est adopté : 280 voix pour, 260 contre, 10 abstentions.',
        onScreenText: '280 / 260',
        visual: 'hemicycle',
        lowerThird: null,
      },
      {
        id: 's3',
        kind: 'groups',
        durationSec: 12,
        voiceover:
          'Ensemble pour la République a voté pour. Les Démocrates aussi, mais 14 de ses membres ont voté contre.',
        onScreenText: '',
        visual: 'bars',
        lowerThird: null,
      },
      {
        id: 's4',
        kind: 'outro',
        durationSec: 8,
        voiceover: 'Le vote de chaque député est consultable sur Elupedia.',
        onScreenText: 'https://www.elupedia.fr/scrutins/b1',
        visual: 'source',
        lowerThird: null,
      },
    ],
    description:
      'Scrutin sur le projet de loi de finances pour 2027. Source : Elupedia — https://www.elupedia.fr/scrutins/b1. Données : Assemblée nationale, licence ouverte.',
    hashtags: ['#Elupedia', '#Assemblée', '#Budget'],
    ...over,
  };
}

describe('buildBallotFacts', () => {
  const b = facts.ballots[0];

  it('derives chamber, result, percentages and sorted groups', () => {
    expect(b.chamber).toBe('Assemblée nationale');
    expect(b.result).toBe('adopté');
    expect(b.dateLabel).toBe('8 octobre 2026');
    expect(b.counts.expressed).toBe(550);
    // Effectif : somme des groupes (131) < 577 votes enregistrés, on prend le max.
    expect(b.counts.seats).toBe(577);
    expect(b.counts.notVoting).toBe(27);
    expect(b.participationPercent).toBe(95);
    expect(b.percentOfExpressed).toEqual({ for: 51, against: 47, abstain: 2 });
    expect(b.groups.map((g) => g.name)).toEqual([
      'Ensemble pour la République (EPR)',
      'Les Démocrates (Dem)',
    ]);
    expect(b.groups[1].majorityPosition).toBe('pour');
    expect(b.url).toBe('https://www.elupedia.fr/scrutins/b1');
  });

  it('flags the most divided group', () => {
    expect(b.mostDividedGroup).toEqual({
      name: 'Les Démocrates (Dem)',
      majorityPosition: 'pour',
      minorityShare: 0.41,
    });
  });
});

describe('allowedNumbers', () => {
  it('collects counts, percentages, group figures, title and date numbers', () => {
    const allowed = allowedNumbers(facts);
    for (const n of [
      2027, 8, 2026, 280, 260, 10, 27, 550, 51, 47, 2, 95, 90, 36, 20, 14, 41,
    ]) {
      expect(allowed.has(n), String(n)).toBe(true);
    }
    expect(allowed.has(300)).toBe(false);
  });
});

describe('validateScript', () => {
  it('accepts a compliant script', () => {
    expect(validateScript(script(), facts)).toEqual([]);
  });

  it('rejects numbers absent from the facts', () => {
    const s = script();
    s.scenes[1].voiceover = 'Le texte est adopté : 300 voix pour.';
    const issues = validateScript(s, facts);
    expect(issues.map((i) => i.code)).toContain('unknown_number');
    expect(issues[0].message).toContain('300');
  });

  it('accepts thousands separators and date numbers', () => {
    const s = script();
    s.scenes[0].onScreenText = '8 octobre 2026';
    expect(validateScript(s, facts)).toEqual([]);
  });

  it('rejects evaluative vocabulary, accents and case ignored', () => {
    const s = script();
    s.scenes[0].voiceover = 'Un vote HISTORIQUE, enfin, à l’Assemblée.';
    const codes = validateScript(s, facts).map((i) => i.code);
    expect(codes.filter((c) => c === 'banned_word')).toHaveLength(2);
  });

  it('rejects model-sounding phrases, accents and apostrophes ignored', () => {
    const s = script();
    s.scenes[0].voiceover =
      'Décryptage. En effet, le texte est adopté. Qu’en pensez-vous ?';
    s.description = 'Ce qu’il faut retenir : le texte est adopté.';
    s.title = 'Zoom sur le scrutin';
    const issues = validateScript(s, facts);
    expect(
      issues.filter((i) => i.code === 'llm_phrase').map((i) => i.message),
    ).toEqual([
      expect.stringContaining('« decryptage »'),
      expect.stringContaining('« en effet »'),
      expect.stringContaining("« qu'en pensez-vous »"),
      expect.stringContaining('Titre : formule artificielle « zoom sur »'),
      expect.stringContaining(
        "Description : formule artificielle « ce qu'il faut retenir »",
      ),
    ]);
    expect(issues.map((i) => i.code)).toContain('punctuation');
    // Une question dans le titre reste admise.
    s.title = 'Quel âge ont les députés ?';
    s.scenes[0].voiceover = 'Le texte est adopté.';
    s.description = 'Le texte est adopté.';
    expect(
      validateScript(s, facts).filter((i) => i.code === 'punctuation'),
    ).toEqual([]);
  });

  it('does not match phrases inside longer words', () => {
    expect(findLlmPhrases('La décryptageuse. Il passe en revue.')).toEqual([]);
    expect(findLlmPhrases('En bref, voilà.')).toEqual(['en bref']);
  });

  it('rejects spoken punctuation that reads as written text', () => {
    const s = script();
    s.scenes[0].voiceover = 'Et maintenant… le résultat !';
    s.title = 'Et après !';
    const codes = validateScript(s, facts).map((i) => i.code);
    expect(codes.filter((c) => c === 'punctuation')).toHaveLength(2);
  });

  // ElevenLabs prononce « & » « and » : le signe n'a rien à faire dans un
  // texte lu, mais reste admis à l'écran, dans le titre et la description.
  it('rejects « & » in the voiceover only', () => {
    const s = script();
    s.scenes[0].voiceover =
      'Horizons & Indépendants a voté pour, Les Démocrates aussi.';
    s.scenes[1].onScreenText = 'Horizons & Indépendants';
    s.title = 'Horizons & Indépendants face au budget';
    s.description = 'Horizons & Indépendants a voté pour. Le texte est adopté.';
    const issues = validateScript(s, facts);
    expect(
      issues.filter((i) => i.code === 'spoken_ampersand').map((i) => i.message),
    ).toEqual([expect.stringContaining('Scène s1 (voiceover)')]);

    s.scenes[0].voiceover =
      'Horizons et Indépendants a voté pour, Les Démocrates aussi.';
    expect(
      validateScript(s, facts).filter((i) => i.code === 'spoken_ampersand'),
    ).toEqual([]);
  });

  it('enforces total duration and reading speed', () => {
    const tooShort = script();
    tooShort.scenes = tooShort.scenes.map((sc) => ({ ...sc, durationSec: 3 }));
    expect(validateScript(tooShort, facts).map((i) => i.code)).toContain(
      'too_short',
    );

    const tooLong = script();
    tooLong.scenes = [
      ...tooLong.scenes.map((sc) => ({ ...sc, durationSec: 20 })),
      { ...tooLong.scenes[1], id: 's5', durationSec: 5 },
    ];
    expect(validateScript(tooLong, facts).map((i) => i.code)).toContain(
      'too_long',
    );

    const tooFast = script();
    tooFast.scenes[0].durationSec = 3;
    tooFast.scenes[3].durationSec = 11;
    expect(validateScript(tooFast, facts).map((i) => i.code)).toContain(
      'too_fast',
    );
  });

  it('requires a source scene, and checks the description like the voice', () => {
    const noSource = script();
    noSource.scenes = noSource.scenes.filter((sc) => sc.visual !== 'source');
    expect(validateScript(noSource, facts).map((i) => i.code)).toContain(
      'missing_source',
    );
    const bad = script({ description: 'Un vote historique : 999 voix pour.' });
    const codes = validateScript(bad, facts).map((i) => i.code);
    expect(codes).toContain('banned_word');
    expect(codes).toContain('unknown_number');
    const plain = script({
      description: 'Scrutin du 8 octobre 2026 sur le budget.',
    });
    expect(validateScript(plain, facts)).toEqual([]);
  });

  it('rejects duplicate scene ids and overlong titles', () => {
    const s = script({ title: 'x'.repeat(80) });
    s.scenes[1].id = 's1';
    const codes = validateScript(s, facts).map((i) => i.code);
    expect(codes).toContain('duplicate_scene_id');
    expect(codes).toContain('title_too_long');
  });

  // Mesuré le 04/12/2026 : 12 des 33 titres publiés citaient une référence
  // chiffrée, qui ne dit rien au spectateur et mange le peu de caractères
  // visibles avant le clic.
  it('rejects a numbered reference in the title', () => {
    for (const title of [
      "Logement : l'Assemblée rejette l'amendement n° 347",
      "Fin de gestion 2026 : l'article 7 rejeté au Sénat",
      'PLF 2027 : amendements n° I-2246 adoptés',
      'Essais nucléaires : amendement 6 rejeté',
    ]) {
      const issues = validateScript(script({ title }), facts);
      expect(issues.map((i) => i.code)).toContain('title_reference');
    }
  });

  it('accepts a title that names the vote in words, a year or a date', () => {
    for (const title of [
      'Essais nucléaires : un amendement du Gouvernement rejeté',
      "Rapports locatifs : l'article premier adopté",
      'PLF 2027 : le Sénat adopte deux amendements identiques',
      'Budget 2027 : le scrutin du 8 octobre',
    ]) {
      const issues = validateScript(script({ title }), facts);
      expect(issues.filter((i) => i.code === 'title_reference')).toEqual([]);
    }
  });

  it('rejects a lower third naming someone absent from the data', () => {
    const s = script();
    s.scenes[0].lowerThird = { name: 'Personne Inventée', role: 'Auteur' };
    expect(validateScript(s, facts).map((i) => i.code)).toContain(
      'unknown_person',
    );
    s.scenes[0].lowerThird = {
      name: 'Les Démocrates (Dem)',
      role: "Groupe à l'Assemblée nationale",
    };
    expect(validateScript(s, facts)).toEqual([]);
  });

  it('requires the official result to be spoken', () => {
    const s = script();
    s.scenes[1].voiceover = '280 voix pour, 260 contre, 10 abstentions.';
    expect(validateScript(s, facts).map((i) => i.code)).toContain(
      'missing_result',
    );
    s.scenes[1].voiceover = 'Le texte est adopté : 280 voix pour.';
    expect(validateScript(s, facts).map((i) => i.code)).not.toContain(
      'missing_result',
    );
  });

  it('rejects group acronyms spoken aloud and suggests the full name', () => {
    const s = script();
    s.scenes[2].voiceover = 'EPR a voté pour, Dem aussi.';
    const issues = validateScript(s, facts).filter(
      (i) => i.code === 'spoken_acronym',
    );
    expect(issues).toHaveLength(2);
    expect(issues[0].message).toContain('Ensemble pour la République');
    // LFI-NFP et LIOT se prononcent : leur sigle est admis à voix haute.
    s.scenes[2].voiceover = 'LFI-NFP et LIOT ont voté contre.';
    const withPronounceable = {
      ...facts,
      ballots: [
        {
          ...facts.ballots[0],
          groups: [
            ...facts.ballots[0].groups,
            ...[
              [
                'La France insoumise - Nouveau Front Populaire (LFI-NFP)',
                'LFI-NFP',
              ],
              [
                'Libertés, Indépendants, Outre-mer et Territoires (LIOT)',
                'LIOT',
              ],
            ].map(([name, spokenName]) => ({
              name,
              spokenName,
              memberCount: 20,
              majorityPosition: 'contre',
              for: 0,
              against: 15,
              abstain: 0,
              absent: 0,
            })),
          ],
        },
      ],
    };
    expect(
      validateScript(s, withPronounceable).filter(
        (i) => i.code === 'spoken_acronym',
      ),
    ).toEqual([]);
    // ... alors que SOC ou EPR restent refusés à voix haute.
    s.scenes[2].voiceover = 'EPR et LFI-NFP ont voté contre.';
    expect(
      validateScript(s, withPronounceable).filter(
        (i) => i.code === 'spoken_acronym',
      ),
    ).toHaveLength(1);
    // Un mot qui contient le sigle n'est pas le sigle.
    s.scenes[2].voiceover =
      'Les Démocrates ont voté pour, dans un cadre démocratique.';
    expect(
      validateScript(s, facts).filter((i) => i.code === 'spoken_acronym'),
    ).toEqual([]);
  });

  it('only allows « la gauche » / « la droite » when the bloc votes as one', () => {
    const grp = (name: string, spokenName: string, pos: string) => ({
      name,
      spokenName,
      memberCount: 30,
      majorityPosition: pos,
      for: 20,
      against: 5,
      abstain: 0,
      absent: 0,
    });
    const make = (leftPos: string, rightPos: string) => ({
      ...facts,
      ballots: [
        {
          ...facts.ballots[0],
          blocs: {
            left: {
              groups: ['a', 'b'],
              unanimousPosition: leftPos as 'pour' | null,
            },
            right: {
              groups: ['c', 'd'],
              unanimousPosition: rightPos as 'contre' | null,
            },
          },
          groups: [grp('G', 'g', 'pour')],
        },
      ],
    });
    const s = script();
    s.scenes[2].voiceover = 'La gauche a voté pour. La droite a voté contre.';
    const unanimous = make('pour', 'contre');
    expect(
      validateScript(s, unanimous).filter(
        (i) => i.code === 'bloc_not_unanimous',
      ),
    ).toEqual([]);

    const split = make('pour', null as unknown as string);
    const issues = validateScript(s, split).filter(
      (i) => i.code === 'bloc_not_unanimous',
    );
    expect(issues).toHaveLength(1);
    expect(issues[0].message).toContain('la droite');

    // Le groupe « Droite Républicaine » n'est pas le bloc de droite.
    s.scenes[2].voiceover = 'La Droite Républicaine a voté pour.';
    expect(
      validateScript(s, split).filter((i) => i.code === 'bloc_not_unanimous'),
    ).toEqual([]);
  });
});

describe('validateScript : scrutin ancien (#624)', () => {
  const archiveFacts: ShortFacts = { ...facts, archive: true };
  const flags = (s: ShortScript, f: ShortFacts = archiveFacts) =>
    validateScript(s, f)
      .filter((i) => i.code === 'recency_phrase' || i.code === 'missing_year')
      .map((i) => i.code);
  const withVoice = (sceneId: string, voiceover: string): ShortScript => {
    const base = script();
    return {
      ...base,
      scenes: base.scenes.map((sc) =>
        sc.id === sceneId ? { ...sc, voiceover } : sc,
      ),
    };
  };

  it('accepts the default archive script: full date, past tense', () => {
    expect(flags(script())).toEqual([]);
  });

  it('leaves a recent script untouched', () => {
    expect(
      flags(withVoice('s3', 'Cette semaine, les groupes ont voté.'), facts),
    ).toEqual([]);
  });

  it.each([
    ['cette semaine', 'Cette semaine, les groupes ont voté.'],
    ['aujourd’hui', 'Le vote a eu lieu aujourd’hui.'],
    ['hier', 'Le vote a eu lieu hier.'],
    ['vient d’être', 'Le texte vient d’être adopté.'],
    ['récemment', 'Le texte a été adopté récemment.'],
    ['actuellement', 'Le texte est actuellement en discussion.'],
    ['il y a quelques jours', 'Le vote remonte à il y a quelques jours.'],
  ])('refuses the recency phrase « %s » in the voice', (_label, voice) => {
    expect(flags(withVoice('s3', voice))).toContain('recency_phrase');
  });

  it('refuses a weekday written alone', () => {
    expect(flags(withVoice('s3', 'Mardi, les groupes ont voté.'))).toContain(
      'recency_phrase',
    );
  });

  it.each([
    ['il y a peu', 'Le texte a été adopté il y a peu.'],
    ['depuis peu', 'Le texte est en vigueur depuis peu.'],
    ['ces derniers jours', 'Les députés ont voté ces derniers jours.'],
    ["l'an dernier", "Le texte a été adopté l'an dernier."],
    ['depuis mardi', 'Le texte est adopté depuis mardi.'],
    ['dès lundi', 'Le texte est adopté dès lundi.'],
    ['ce jeudi', 'Les groupes ont voté ce jeudi.'],
  ])('refuses the recency wording « %s »', (_label, voice) => {
    expect(flags(withVoice('s3', voice))).toContain('recency_phrase');
  });

  it('accepts a weekday immediately followed by the full date', () => {
    expect(
      flags(
        withVoice('s3', 'Depuis mardi 8 octobre 2026, le texte est adopté.'),
      ),
    ).toEqual([]);
  });

  it('refuses a weekday followed by a date that lacks the year', () => {
    expect(
      flags(withVoice('s3', 'Le texte est adopté depuis mardi 8 octobre.')),
    ).toContain('recency_phrase');
  });

  it('accepts a weekday written with the full date and year', () => {
    expect(
      flags(withVoice('s3', 'Mardi 8 octobre 2026, les groupes ont voté.')),
    ).toEqual([]);
  });

  it('refuses a recency phrase in the description', () => {
    const s = { ...script(), description: 'Scrutin récent sur le budget.' };
    expect(flags(s)).toContain('recency_phrase');
  });

  it('refuses a recency hashtag', () => {
    const s = { ...script(), hashtags: ['#Aujourdhui', '#Budget'] };
    expect(flags(s)).toContain('recency_phrase');
  });

  it('admits a recency phrase quoted in the official title', () => {
    const titled: ShortFacts = {
      ...archiveFacts,
      ballots: [
        {
          ...archiveFacts.ballots[0],
          title: 'projet de loi sur les travaux récents',
        },
      ],
    };
    expect(
      flags(
        withVoice('s3', 'Le projet sur les travaux récents a été adopté.'),
        titled,
      ),
    ).toEqual([]);
  });

  it("requires the vote's year in the hook or the title", () => {
    const s: ShortScript = {
      ...script({ title: 'Budget 2027 : le scrutin du 8 octobre' }),
    };
    s.scenes = s.scenes.map((sc) =>
      sc.id === 's1'
        ? {
            ...sc,
            voiceover: "L'Assemblée a voté le projet.",
            onScreenText: '',
          }
        : sc,
    );
    expect(flags(s)).toContain('missing_year');
  });
});

describe('findRecencyPhrases : tournures de récence (#624, revue 63cdf85)', () => {
  it.each([
    ['il y a un an', 'Le texte a été adopté il y a un an.'],
    ['il y a deux ans', 'Le texte a été voté il y a deux ans.'],
    ['il y a 3 mois', 'Le texte est entré en vigueur il y a 3 mois.'],
    ['en décembre dernier', 'Le texte a été adopté en décembre dernier.'],
    ['le mois dernier', 'Le texte a été adopté le mois dernier.'],
    ["l'été dernier", "Le texte a été adopté l'été dernier."],
    ["vient juste d'être adopté", "Le texte vient juste d'être adopté."],
  ])('signale « %s »', (_label, text) => {
    expect(findRecencyPhrases(text, '')).not.toEqual([]);
  });

  it('refuse « hier » même lorsque le titre contient « hiérarchie »', () => {
    expect(
      findRecencyPhrases(
        'Le texte est adopté hier.',
        'Projet de loi sur la hiérarchie des normes',
      ),
    ).toEqual(['hier']);
  });

  it('admet « hier » lorsque le titre le contient comme mot entier', () => {
    expect(
      findRecencyPhrases('Le texte est adopté hier.', 'Loi « hier » du pays'),
    ).toEqual([]);
  });

  it('accepte « mardi 1er décembre 2025 » comme date complète', () => {
    expect(
      findRecencyPhrases(
        'Le scrutin de mardi 1er décembre 2025 a été adopté.',
        '',
      ),
    ).toEqual([]);
  });

  it('accepte la date avec espace insécable', () => {
    expect(
      findRecencyPhrases(
        'Le scrutin de mardi 8\u00a0octobre\u00a02026 a été adopté.',
        '',
      ),
    ).toEqual([]);
  });

  it('refuse toujours un jour seul suivi d’une date sans année', () => {
    expect(
      findRecencyPhrases('Le scrutin de mardi 1er décembre a été adopté.', ''),
    ).toContain('mardi');
  });
});
