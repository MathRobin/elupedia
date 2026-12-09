import { describe, it, expect, vi } from 'vitest';
import { activityKey, QUESTION_TYPES } from './parliamentary-activity.js';

vi.mock('../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const SOURCE = 'assemblee_nationale';
const URL_Q = 'https://questions.assemblee-nationale.fr/q17/1-1234QE.htm';

describe('activityKey', () => {
  it('reconnaît les types question', () => {
    expect([...QUESTION_TYPES].sort()).toEqual([
      'oral_question',
      'written_question',
    ]);
  });

  it('clé une question écrite avec URL sur son URL, indépendamment du titre et de la date', () => {
    const a = activityKey(
      SOURCE,
      'written_question',
      'Titre A',
      '2024-01-01',
      URL_Q,
    );
    const b = activityKey(
      SOURCE,
      'written_question',
      'Titre B',
      '2024-02-02',
      URL_Q,
    );
    expect(a).toBe(`${SOURCE}|written_question|url|${URL_Q}`);
    expect(a).toBe(b);
  });

  it('clé une question orale avec URL sur son URL', () => {
    expect(activityKey(SOURCE, 'oral_question', 'T', '2024-01-01', URL_Q)).toBe(
      `${SOURCE}|oral_question|url|${URL_Q}`,
    );
  });

  it('retombe sur titre|date pour une question sans URL', () => {
    expect(
      activityKey(SOURCE, 'written_question', 'T', '2024-01-01', null),
    ).toBe(`${SOURCE}|written_question|T|2024-01-01`);
    expect(activityKey(SOURCE, 'oral_question', 'T', '2024-01-01')).toBe(
      `${SOURCE}|oral_question|T|2024-01-01`,
    );
  });

  it('garde titre|date pour les amendements et rapports, même avec URL', () => {
    expect(activityKey(SOURCE, 'amendment', 'T', '2024-01-01', URL_Q)).toBe(
      `${SOURCE}|amendment|T|2024-01-01`,
    );
    expect(activityKey(SOURCE, 'report', 'T', '2024-01-01', URL_Q)).toBe(
      `${SOURCE}|report|T|2024-01-01`,
    );
  });
});
