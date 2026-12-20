/**
 * Tests du plafond de journal détaillé (detail-log.ts) : une catégorie
 * journalise ses premières lignes, puis un compteur final ; les écritures
 * ne dépendent pas du journal. Aucun appel réseau ni base.
 */
import { describe, it, expect } from 'vitest';
import { DetailLog, DETAIL_LOG_LIMIT } from './detail-log.js';

function recorder() {
  const lines: Array<{ level: string; message: string }> = [];
  return {
    lines,
    sink: (level: 'info' | 'warn', message: string) =>
      lines.push({ level, message }),
  };
}

describe('DetailLog', () => {
  it('plafond par défaut à 200 lignes', () => {
    expect(DETAIL_LOG_LIMIT).toBe(200);
  });

  it('journalise au plus `limit` lignes par catégorie', () => {
    const rec = recorder();
    const log = new DetailLog(3, rec.sink);
    for (let i = 0; i < 10; i++) log.add('mise à jour', 'info', `m${i}`);
    expect(rec.lines.map((l) => l.message)).toEqual(['m0', 'm1', 'm2']);
    expect(log.count('mise à jour')).toBe(10);
  });

  it('émet un compteur final pour les lignes non journalisées', () => {
    const rec = recorder();
    const log = new DetailLog(3, rec.sink);
    for (let i = 0; i < 10; i++) log.add('réouverture', 'info', `r${i}`);
    log.flush();
    const last = rec.lines[rec.lines.length - 1];
    expect(last.message).toContain('7 autre(s) ligne(s)');
    expect(last.message).toContain('« réouverture »');
  });

  it("n'émet pas de compteur pour une catégorie sous le plafond", () => {
    const rec = recorder();
    const log = new DetailLog(3, rec.sink);
    log.add('conflit', 'warn', 'c0');
    log.flush();
    expect(rec.lines).toEqual([{ level: 'warn', message: 'c0' }]);
  });

  it('plafonne chaque catégorie séparément, avec le niveau d’origine', () => {
    const rec = recorder();
    const log = new DetailLog(2, rec.sink);
    for (let i = 0; i < 5; i++) {
      log.add('a', 'info', `a${i}`);
      log.add('b', 'warn', `b${i}`);
    }
    log.flush();
    const messages = rec.lines.map((l) => `${l.level}:${l.message}`);
    expect(messages.filter((m) => m.startsWith('info:a'))).toHaveLength(2);
    expect(messages.filter((m) => m.startsWith('warn:b'))).toHaveLength(2);
    expect(messages.filter((m) => m.includes('3 autre(s)'))).toHaveLength(2);
  });
});
