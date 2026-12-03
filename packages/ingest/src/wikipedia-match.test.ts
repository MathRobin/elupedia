/**
 * Tests de wikipedia-match.ts. Les homonymes utilisés sont ceux mesurés le
 * 03/12/2026 : avec le nom seul, « Philippe MORIN » maire allait sur le
 * footballeur et « Christian MEYER » sur le musicologue. La date de naissance
 * est ce qui les écarte, et c'est le point du module.
 */
import { describe, it, expect } from 'vitest';
import {
  matchKey,
  buildArticleIndex,
  matchOfficials,
  type MatchableArticle,
  type MatchableOfficial,
} from './wikipedia-match.js';

const article = (
  name: string,
  birthDate: string,
  articleUrl: string,
): MatchableArticle => ({ name, birthDate, articleUrl });

const official = (
  id: string,
  firstName: string,
  lastName: string,
  birthDate: string | null,
): MatchableOfficial => ({ id, firstName, lastName, birthDate });

describe('matchKey', () => {
  it('ignores case, accents and separators', () => {
    expect(matchKey('Benoît Jimenez', '1989-07-15')).toBe(
      matchKey('Benoît JIMENEZ', '1989-07-15'),
    );
    expect(matchKey('Jean-Yves Bony', '1960-01-01')).toBe(
      matchKey('Jean Yves BONY', '1960-01-01'),
    );
    expect(matchKey('Évelyne Corbière Naminzo', '1980-11-12')).toBe(
      matchKey('Evelyne Corbiere Naminzo', '1980-11-12'),
    );
  });

  it('keeps only the date part of an ISO timestamp', () => {
    expect(matchKey('Anne Hidalgo', '1952-10-07T00:00:00Z')).toBe(
      matchKey('Anne Hidalgo', '1952-10-07'),
    );
  });

  it('separates two people with the same name', () => {
    expect(matchKey('Philippe Morin', '1952-02-02')).not.toBe(
      matchKey('Philippe Morin', '1956-07-08'),
    );
  });
});

describe('buildArticleIndex', () => {
  it('groups the articles of same-name same-birthdate people', () => {
    const index = buildArticleIndex([
      article('Jean Dupont', '1960-01-01', 'https://fr.wikipedia.org/wiki/A'),
      article('Jean Dupont', '1960-01-01', 'https://fr.wikipedia.org/wiki/B'),
      article('Marie Durand', '1960-01-01', 'https://fr.wikipedia.org/wiki/C'),
    ]);
    expect(index.size).toBe(2);
    expect(index.get(matchKey('Jean Dupont', '1960-01-01'))?.size).toBe(2);
  });

  it('skips an article without a usable name or date', () => {
    const index = buildArticleIndex([
      article('', '1960-01-01', 'https://fr.wikipedia.org/wiki/A'),
      article('Jean Dupont', '', 'https://fr.wikipedia.org/wiki/B'),
    ]);
    expect(index.size).toBe(0);
  });
});

describe('matchOfficials', () => {
  it('matches an official to the article with the same name and birth date', () => {
    const index = buildArticleIndex([
      article(
        'Benoît Jimenez',
        '1989-07-15',
        'https://fr.wikipedia.org/wiki/Beno%C3%AEt_Jimenez',
      ),
    ]);
    const report = matchOfficials(
      [official('o1', 'Benoît', 'JIMENEZ', '1989-07-15')],
      index,
    );
    expect(report.matches).toEqual([
      {
        officialId: 'o1',
        officialName: 'Benoît JIMENEZ',
        articleUrl: 'https://fr.wikipedia.org/wiki/Beno%C3%AEt_Jimenez',
      },
    ]);
  });

  it('refuses a homonym whose birth date differs', () => {
    // Le footballeur est né en 1963, le maire en 1952 : sur le nom seul, le
    // lien partait quand même.
    const index = buildArticleIndex([
      article(
        'Philippe Morin',
        '1963-04-18',
        'https://fr.wikipedia.org/wiki/Philippe_Morin_(football)',
      ),
    ]);
    const report = matchOfficials(
      [official('o1', 'Philippe', 'MORIN', '1952-02-02')],
      index,
    );
    expect(report.matches).toEqual([]);
    expect(report.ambiguous).toBe(0);
  });

  it('drops an official whose name and date lead to two articles', () => {
    const index = buildArticleIndex([
      article('Jean Dupont', '1960-01-01', 'https://fr.wikipedia.org/wiki/A'),
      article('Jean Dupont', '1960-01-01', 'https://fr.wikipedia.org/wiki/B'),
    ]);
    const report = matchOfficials(
      [official('o1', 'Jean', 'DUPONT', '1960-01-01')],
      index,
    );
    expect(report.matches).toEqual([]);
    expect(report.ambiguous).toBe(1);
  });

  it('never matches an official without a birth date', () => {
    const index = buildArticleIndex([
      article('Jean Dupont', '1960-01-01', 'https://fr.wikipedia.org/wiki/A'),
    ]);
    const report = matchOfficials(
      [official('o1', 'Jean', 'DUPONT', null)],
      index,
    );
    expect(report.matches).toEqual([]);
    expect(report.withoutBirthDate).toBe(1);
  });

  it('counts each outcome over a mixed batch', () => {
    const index = buildArticleIndex([
      article(
        'Christian Simon',
        '1959-12-31',
        'https://fr.wikipedia.org/wiki/Christian_Simon_(homme_politique)',
      ),
      article(
        'Christian Meyer',
        '1957-03-05',
        'https://fr.wikipedia.org/wiki/Christian_Meyer_(musicologue)',
      ),
      article('Jean Dupont', '1960-01-01', 'https://fr.wikipedia.org/wiki/A'),
      article('Jean Dupont', '1960-01-01', 'https://fr.wikipedia.org/wiki/B'),
    ]);

    const report = matchOfficials(
      [
        official('o1', 'Christian', 'SIMON', '1959-12-31'),
        official('o2', 'Christian', 'MEYER', '1950-05-09'),
        official('o3', 'Jean', 'DUPONT', '1960-01-01'),
        official('o4', 'Sans', 'DATE', null),
        official('o5', 'Inconnu', 'TOTAL', '1970-07-07'),
      ],
      index,
    );

    expect(report.matches.map((match) => match.officialId)).toEqual(['o1']);
    expect(report.ambiguous).toBe(1);
    expect(report.withoutBirthDate).toBe(1);
  });
});
