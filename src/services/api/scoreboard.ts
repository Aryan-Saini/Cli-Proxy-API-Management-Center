/**
 * Hub Scoreboard data (my-changes): `GET /observability/scoreboard` returns hub-devices'
 * scoreboard.json on dragon, one row per local day, person (client key label) and model. The
 * admin hub serves it from the fork; the member gateway (/hub) serves the same file to everyone.
 */

import { apiClient } from './client';

const SCOREBOARD_TIMEOUT_MS = 15 * 1000;

export interface ScoreboardPerson {
  label: string;
  name: string;
}

/** Usage of one person on one model on one local day (dragon's zone). */
export interface ScoreboardRow {
  day: string;
  person: string;
  model: string;
  requests: number;
  failed: number;
  input: number;
  output: number;
  reasoning: number;
  cacheRead: number;
  cacheWrite: number;
  total: number;
  latencyMs: number;
}

export interface ScoreboardData {
  generatedAt: string;
  /** Today in dragon's zone, `YYYY-MM-DD`; windows end here. */
  today: string;
  people: ScoreboardPerson[];
  rows: ScoreboardRow[];
}

const NUMBER_COLUMNS = {
  requests: 'requests',
  failed: 'failed',
  input: 'input',
  output: 'output',
  reasoning: 'reasoning',
  cache_read: 'cacheRead',
  cache_write: 'cacheWrite',
  total: 'total',
  latency_ms: 'latencyMs',
} as const satisfies Record<string, keyof ScoreboardRow>;

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const toCount = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;

/**
 * Validates the file's column-table shape into typed rows. Unknown columns are ignored and bad
 * rows dropped, so a newer collector with extra columns still renders. Null when unusable.
 */
export function parseScoreboard(raw: unknown): ScoreboardData | null {
  if (!isRecord(raw) || !Array.isArray(raw.columns) || !Array.isArray(raw.rows)) return null;
  const today = typeof raw.today === 'string' && DAY_PATTERN.test(raw.today) ? raw.today : null;
  if (!today) return null;

  const index = new Map<string, number>();
  raw.columns.forEach((column, position) => {
    if (typeof column === 'string') index.set(column, position);
  });
  const dayAt = index.get('day');
  const personAt = index.get('person');
  const modelAt = index.get('model');
  if (dayAt === undefined || personAt === undefined || modelAt === undefined) return null;

  const rows: ScoreboardRow[] = [];
  for (const entry of raw.rows) {
    if (!Array.isArray(entry)) continue;
    const day = entry[dayAt];
    const person = entry[personAt];
    const model = entry[modelAt];
    if (typeof day !== 'string' || !DAY_PATTERN.test(day)) continue;
    if (typeof person !== 'string' || !person) continue;
    const row: ScoreboardRow = {
      day,
      person,
      model: typeof model === 'string' && model ? model : '(other)',
      requests: 0,
      failed: 0,
      input: 0,
      output: 0,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0,
      total: 0,
      latencyMs: 0,
    };
    for (const [column, field] of Object.entries(NUMBER_COLUMNS)) {
      const at = index.get(column);
      if (at !== undefined) row[field] = toCount(entry[at]);
    }
    rows.push(row);
  }

  const names = new Map<string, string>();
  if (Array.isArray(raw.people)) {
    for (const person of raw.people) {
      if (isRecord(person) && typeof person.label === 'string' && person.label) {
        names.set(person.label, typeof person.name === 'string' && person.name ? person.name : person.label);
      }
    }
  }
  for (const row of rows) if (!names.has(row.person)) names.set(row.person, row.person);
  const people = [...names.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([label, name]) => ({ label, name }));

  return {
    generatedAt: typeof raw.generated_at === 'string' ? raw.generated_at : '',
    today,
    people,
    rows,
  };
}

export const scoreboardApi = {
  get: async () =>
    parseScoreboard(
      await apiClient.get<unknown>('/observability/scoreboard', { timeout: SCOREBOARD_TIMEOUT_MS })
    ),
};
