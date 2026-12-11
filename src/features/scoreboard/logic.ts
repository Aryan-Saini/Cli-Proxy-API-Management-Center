import type { ScoreboardData, ScoreboardRow } from '@/services/api/scoreboard';

export type ScoreboardMetric = 'requests' | 'tokens' | 'output';
export type ScoreboardWindow = 7 | 14 | 30 | 'all';

export const SCOREBOARD_METRICS: ScoreboardMetric[] = ['requests', 'tokens', 'output'];
export const SCOREBOARD_WINDOWS: ScoreboardWindow[] = [7, 14, 30, 'all'];

export interface ModelUsage {
  model: string;
  requests: number;
  tokens: number;
  output: number;
  /** The selected metric, for ranking and shares. */
  value: number;
}

export interface PersonScore {
  label: string;
  name: string;
  /** Position in the label-sorted people list: color follows the person, never the rank. */
  colorIndex: number;
  requests: number;
  tokens: number;
  output: number;
  reasoning: number;
  input: number;
  cacheRead: number;
  cacheWrite: number;
  failed: number;
  /** Mean latency per request in ms, null without requests. */
  avgLatencyMs: number | null;
  value: number;
  /** Share of the team's selected metric, 0..1. */
  share: number;
  /** The selected metric per day of the window, aligned with `days`. */
  daily: number[];
  /** Models by the selected metric, largest first. */
  models: ModelUsage[];
}

export interface TeamModelUsage extends ModelUsage {
  /** Labels of the people who used the model in the window, by their use of it. */
  people: string[];
}

export interface ScoreboardView {
  days: string[];
  /** People with any use in the window, ranked by the selected metric. */
  people: PersonScore[];
  team: {
    requests: number;
    tokens: number;
    output: number;
    failed: number;
    value: number;
    models: TeamModelUsage[];
  };
}

const DAY_MS = 86_400_000;

const parseDay = (day: string) => Date.parse(`${day}T00:00:00Z`);
const formatDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const metricOf = (row: Pick<ScoreboardRow, 'requests' | 'total' | 'output'>, metric: ScoreboardMetric) =>
  metric === 'requests' ? row.requests : metric === 'tokens' ? row.total : row.output;

/** Every calendar day of the window, oldest first, ending at `today`. */
export function windowDays(data: Pick<ScoreboardData, 'today' | 'rows'>, window: ScoreboardWindow): string[] {
  const end = parseDay(data.today);
  let start: number;
  if (window === 'all') {
    const first = data.rows.reduce((min, row) => (row.day < min ? row.day : min), data.today);
    start = parseDay(first);
  } else {
    start = end - (window - 1) * DAY_MS;
  }
  const days: string[] = [];
  for (let ms = start; ms <= end; ms += DAY_MS) days.push(formatDay(ms));
  return days;
}

interface ModelTotals {
  requests: number;
  tokens: number;
  output: number;
}

const addModel = (map: Map<string, ModelTotals>, row: ScoreboardRow) => {
  const entry = map.get(row.model) ?? { requests: 0, tokens: 0, output: 0 };
  entry.requests += row.requests;
  entry.tokens += row.total;
  entry.output += row.output;
  map.set(row.model, entry);
};

const rankModels = (map: Map<string, ModelTotals>, metric: ScoreboardMetric): ModelUsage[] =>
  [...map.entries()]
    .map(([model, totals]) => ({
      model,
      ...totals,
      value: metricOf({ requests: totals.requests, total: totals.tokens, output: totals.output }, metric),
    }))
    .sort((a, b) => b.value - a.value || b.requests - a.requests);

/** Aggregates the file's rows into the leaderboard, team totals and daily series of a window. */
export function buildScoreboard(
  data: ScoreboardData,
  window: ScoreboardWindow,
  metric: ScoreboardMetric
): ScoreboardView {
  const days = windowDays(data, window);
  const dayIndex = new Map(days.map((day, index) => [day, index]));

  interface Acc {
    score: Omit<PersonScore, 'avgLatencyMs' | 'value' | 'share' | 'models'>;
    latencyMs: number;
    models: Map<string, ModelTotals>;
  }
  const byPerson = new Map<string, Acc>();
  const teamModels = new Map<string, ModelTotals>();
  const modelPeople = new Map<string, Map<string, number>>();

  data.people.forEach((person, colorIndex) => {
    byPerson.set(person.label, {
      score: {
        label: person.label,
        name: person.name,
        colorIndex,
        requests: 0,
        tokens: 0,
        output: 0,
        reasoning: 0,
        input: 0,
        cacheRead: 0,
        cacheWrite: 0,
        failed: 0,
        daily: days.map(() => 0),
      },
      latencyMs: 0,
      models: new Map(),
    });
  });

  for (const row of data.rows) {
    const at = dayIndex.get(row.day);
    const acc = byPerson.get(row.person);
    if (at === undefined || !acc) continue;
    const score = acc.score;
    score.requests += row.requests;
    score.tokens += row.total;
    score.output += row.output;
    score.reasoning += row.reasoning;
    score.input += row.input;
    score.cacheRead += row.cacheRead;
    score.cacheWrite += row.cacheWrite;
    score.failed += row.failed;
    score.daily[at] += metricOf(row, metric);
    acc.latencyMs += row.latencyMs;
    addModel(acc.models, row);
    addModel(teamModels, row);
    const users = modelPeople.get(row.model) ?? new Map<string, number>();
    users.set(row.person, (users.get(row.person) ?? 0) + metricOf(row, metric));
    modelPeople.set(row.model, users);
  }

  const active = [...byPerson.values()].filter((acc) => acc.score.requests > 0);
  const teamValue = active.reduce((sum, acc) => sum + metricOf({ ...acc.score, total: acc.score.tokens }, metric), 0);

  const people: PersonScore[] = active
    .map((acc) => {
      const value = metricOf({ ...acc.score, total: acc.score.tokens }, metric);
      return {
        ...acc.score,
        avgLatencyMs: acc.score.requests > 0 ? acc.latencyMs / acc.score.requests : null,
        value,
        share: teamValue > 0 ? value / teamValue : 0,
        models: rankModels(acc.models, metric),
      };
    })
    .sort((a, b) => b.value - a.value || b.requests - a.requests || a.label.localeCompare(b.label));

  const models: TeamModelUsage[] = rankModels(teamModels, metric).map((usage) => ({
    ...usage,
    people: [...(modelPeople.get(usage.model)?.entries() ?? [])]
      .sort((a, b) => b[1] - a[1])
      .map(([label]) => label),
  }));

  return {
    days,
    people,
    team: {
      requests: people.reduce((sum, p) => sum + p.requests, 0),
      tokens: people.reduce((sum, p) => sum + p.tokens, 0),
      output: people.reduce((sum, p) => sum + p.output, 0),
      failed: people.reduce((sum, p) => sum + p.failed, 0),
      value: teamValue,
      models,
    },
  };
}

/** Compact counts for dense tables: 1.2k, 3.4M, 2.06B. */
export function formatCompact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${(value / 1e9).toFixed(abs >= 1e10 ? 1 : 2)}B`;
  if (abs >= 1e6) return `${(value / 1e6).toFixed(1)}M`;
  if (abs >= 1e4) return `${(value / 1e3).toFixed(0)}k`;
  if (abs >= 1e3) return `${(value / 1e3).toFixed(1)}k`;
  return String(Math.round(value));
}

/** Readable model names: `claude-opus-5-5` → `opus 5.5`, `gpt-6.2-sol` → `gpt 6.2 sol`. */
export function shortModel(model: string): string {
  return model
    .replace(/^claude-/, '')
    .replace(/-(\d+)-(\d+)$/, ' $1.$2')
    .replace(/^gpt-/, 'gpt ')
    .replace(/-/g, ' ');
}
