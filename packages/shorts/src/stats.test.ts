import { describe, it, expect } from 'vitest';
import {
  dayKey,
  planCollect,
  formatStats,
  viewsPerDay,
  type StatsRow,
} from './stats.js';
import { parseStatsResponse } from './youtube-stats.js';

const target = (id: string) => ({ id, youtubeVideoId: `yt-${id}` });

describe('planCollect', () => {
  it('ignores a short already captured today', () => {
    const { todo, skipped } = planCollect(
      [target('a'), target('b')],
      new Map([['a', '2026-12-04']]),
      '2026-12-04',
      false,
    );
    expect(skipped).toEqual(['a']);
    expect(todo.map((t) => t.id)).toEqual(['b']);
  });

  it('captures again when the last capture is from another day', () => {
    const { todo, skipped } = planCollect(
      [target('a')],
      new Map([['a', '2026-12-03']]),
      '2026-12-04',
      false,
    );
    expect(skipped).toEqual([]);
    expect(todo.map((t) => t.id)).toEqual(['a']);
  });

  it('captures everything with force', () => {
    const { todo, skipped } = planCollect(
      [target('a')],
      new Map([['a', '2026-12-04']]),
      '2026-12-04',
      true,
    );
    expect(skipped).toEqual([]);
    expect(todo).toHaveLength(1);
  });

  it('keys a capture on its UTC day', () => {
    expect(dayKey(new Date('2026-12-04T23:30:00Z'))).toBe('2026-12-04');
  });
});

describe('parseStatsResponse', () => {
  it('reads the counters YouTube returns as strings', () => {
    expect(
      parseStatsResponse({
        items: [
          {
            id: 'abc',
            statistics: {
              viewCount: '1234',
              likeCount: '56',
              commentCount: '7',
            },
          },
        ],
      }),
    ).toEqual([{ youtubeVideoId: 'abc', views: 1234, likes: 56, comments: 7 }]);
  });

  it('keeps null for a hidden like or comment counter', () => {
    const [stats] = parseStatsResponse({
      items: [{ id: 'abc', statistics: { viewCount: '10' } }],
    });
    expect(stats).toEqual({
      youtubeVideoId: 'abc',
      views: 10,
      likes: null,
      comments: null,
    });
  });

  it('drops an item without view count and tolerates an empty response', () => {
    expect(
      parseStatsResponse({ items: [{ id: 'abc', statistics: {} }] }),
    ).toEqual([]);
    expect(parseStatsResponse({})).toEqual([]);
    expect(parseStatsResponse(null)).toEqual([]);
  });
});

const row = (over: Partial<StatsRow> = {}): StatsRow => ({
  id: 'id',
  score: 50,
  title: 'Un titre',
  youtubeVideoId: 'yt',
  publishedAt: new Date('2026-12-01T10:00:00Z'),
  views: 100,
  likes: 3,
  comments: 1,
  capturedAt: new Date('2026-12-04T05:30:00Z'),
  previousViews: null,
  ...over,
});

describe('formatStats', () => {
  it('says so when nothing is published', () => {
    expect(formatStats([])).toBe('Aucun short publié.');
  });

  it('shows the progression between two captures', () => {
    expect(formatStats([row({ views: 150, previousViews: 100 })])).toContain(
      '+50 depuis le relevé précédent',
    );
  });

  it('breaks views down by score band', () => {
    const out = formatStats([
      row({ id: '1', score: 17, views: 40 }),
      row({ id: '2', score: 35, views: 100 }),
      row({ id: '3', score: 45, views: 200 }),
      row({ id: '4', score: 88, views: 500 }),
    ]);
    expect(out).toContain('score < 30  : 40 vues · 14 vues/jour · 1 short(s)');
    expect(out).toContain('score 30–49 : 150 vues · 54 vues/jour · 2 short(s)');
    expect(out).toContain(
      'score ≥ 50  : 500 vues · 178 vues/jour · 1 short(s)',
    );
  });

  it('normalises views by the days since publication, with a one-day floor', () => {
    expect(
      viewsPerDay(
        row({
          views: 300,
          publishedAt: new Date('2026-12-01T05:00:00Z'),
          capturedAt: new Date('2026-12-04T05:00:00Z'),
        }),
      ),
    ).toBe(100);
    expect(
      viewsPerDay(
        row({
          views: 50,
          publishedAt: new Date('2026-12-04T01:00:00Z'),
          capturedAt: new Date('2026-12-04T05:00:00Z'),
        }),
      ),
    ).toBe(50);
    expect(viewsPerDay(row({ views: null }))).toBeNull();
    expect(viewsPerDay(row({ publishedAt: null }))).toBeNull();
  });

  it('marks a short that has never been captured', () => {
    const out = formatStats([
      row({ views: null, likes: null, comments: null, capturedAt: null }),
    ]);
    expect(out).toContain('jamais relevé');
    expect(out).not.toContain('médianes');
  });
});
