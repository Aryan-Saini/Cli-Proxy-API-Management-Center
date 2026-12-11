import { describe, expect, test } from 'bun:test';
import { parseScoreboard } from '@/services/api/scoreboard';
import { buildScoreboard, shortModel, windowDays } from '@/features/scoreboard/logic';

const COLUMNS = ['day', 'person', 'model', 'requests', 'failed', 'input', 'output',
  'reasoning', 'cache_read', 'cache_write', 'total', 'latency_ms'];

const file = (rows: unknown[][], extra: Record<string, unknown> = {}) => ({
  version: 1,
  generated_at: '2026-12-11T10:00:00Z',
  today: '2026-12-11',
  people: [
    { label: 'as', name: 'Aryan S' },
    { label: 'jp', name: 'Jay' },
  ],
  columns: COLUMNS,
  rows,
  ...extra,
});

describe('parseScoreboard', () => {
  test('reads the column table, drops bad rows and adds unnamed people', () => {
    const data = parseScoreboard(
      file([
        ['2026-12-11', 'as', 'claude-opus-5-5', 3, 1, 10, 20, 5, 100, 0, 130, 900],
        ['not-a-day', 'as', 'x', 1, 0, 0, 0, 0, 0, 0, 0, 0],
        ['2026-12-10', 'zz', '', 2, 0, 0, 4, 0, 0, 0, 4, 0],
        'garbage' as unknown as unknown[],
      ])
    );
    expect(data?.rows).toHaveLength(2);
    expect(data?.rows[0]).toMatchObject({ requests: 3, failed: 1, total: 130, cacheRead: 100, latencyMs: 900 });
    expect(data?.rows[1].model).toBe('(other)');
    expect(data?.people.map((p) => p.label)).toEqual(['as', 'jp', 'zz']);
  });

  test('rejects files without the key columns or a valid today', () => {
    expect(parseScoreboard(null)).toBeNull();
    expect(parseScoreboard(file([], { today: 'soon' }))).toBeNull();
    expect(parseScoreboard({ ...file([]), columns: ['person', 'model'] })).toBeNull();
  });
});

describe('buildScoreboard', () => {
  const data = parseScoreboard(
    file([
      ['2026-12-01', 'jp', 'gpt-6.2-sol', 100, 0, 0, 50, 0, 0, 0, 5000, 0],
      ['2026-12-10', 'as', 'claude-opus-5-5', 10, 1, 0, 30, 0, 0, 0, 900, 1000],
      ['2026-12-11', 'as', 'gpt-6.2-sol', 5, 0, 0, 10, 0, 0, 0, 100, 500],
      ['2026-12-11', 'jp', 'claude-opus-5-5', 2, 0, 0, 1, 0, 0, 0, 2000, 0],
    ])
  )!;

  test('windows end today and include every calendar day', () => {
    expect(windowDays(data, 7)).toEqual([
      '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11',
    ]);
    expect(windowDays(data, 'all')[0]).toBe('2026-12-01');
    expect(windowDays(data, 'all')).toHaveLength(11);
  });

  test('ranks by the metric, keeps colors on the person and leaves out older days', () => {
    const view = buildScoreboard(data, 7, 'tokens');
    expect(view.people.map((p) => p.label)).toEqual(['jp', 'as']);
    const [jp, as] = view.people;
    expect(jp).toMatchObject({ value: 2000, requests: 2, colorIndex: 1 });
    expect(as).toMatchObject({ value: 1000, requests: 15, colorIndex: 0, failed: 1, avgLatencyMs: 100 });
    expect(as.daily.slice(-2)).toEqual([900, 100]);
    expect(view.team.value).toBe(3000);
    expect(jp.share).toBeCloseTo(2 / 3);

    const byRequests = buildScoreboard(data, 7, 'requests');
    expect(byRequests.people.map((p) => p.label)).toEqual(['as', 'jp']);
    expect(byRequests.people[0].colorIndex).toBe(0);
  });

  test('team models list who used them, heaviest user first', () => {
    const view = buildScoreboard(data, 'all', 'tokens');
    expect(view.team.models[0]).toMatchObject({ model: 'gpt-6.2-sol', tokens: 5100, people: ['jp', 'as'] });
    expect(view.team.models.find((m) => m.model === 'claude-opus-5-5')?.people).toEqual(['jp', 'as']);
  });
});

test('shortModel trims vendor prefixes and version dashes', () => {
  expect(shortModel('claude-opus-5-5')).toBe('opus 5.5');
  expect(shortModel('gpt-6.2-sol')).toBe('gpt 6.2 sol');
  expect(shortModel('gpt-image-1-mini')).toBe('gpt image 1 mini');
});
