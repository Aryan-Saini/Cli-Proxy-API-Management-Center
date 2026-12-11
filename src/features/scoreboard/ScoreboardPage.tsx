/**
 * Scoreboard (my-changes): who uses the hub how much. Reads hub-devices' per day, person and
 * model file through `scoreboardApi`; admins get it from the hub fork, members from the /hub
 * gateway, and both see everyone. Windows and metrics are computed in the browser.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { Sparkline } from '@/features/dashboard/components/Sparkline';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { scoreboardApi, type ScoreboardData } from '@/services/api/scoreboard';
import { useAuthStore } from '@/stores';
import { DailyColumns } from './components/DailyColumns';
import { ShareChart, type ChartSeries } from './components/ShareChart';
import {
  SCOREBOARD_METRICS,
  SCOREBOARD_WINDOWS,
  buildScoreboard,
  formatCompact,
  shortModel,
  type PersonScore,
  type ScoreboardMetric,
  type ScoreboardWindow,
} from './logic';
import styles from './ScoreboardPage.module.scss';

const REFRESH_MS = 60 * 1000;
const MIX_MODELS = 4;
const MIX_SHADES = ['var(--sb-m0)', 'var(--sb-m1)', 'var(--sb-m2)', 'var(--sb-m3)', 'var(--sb-m4)'];

type LoadState =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; data: ScoreboardData };

const personColor = (person: Pick<PersonScore, 'colorIndex'>) => `var(--sb-p${person.colorIndex % 4})`;

const errorStatus = (error: unknown) =>
  error && typeof error === 'object' && 'status' in error && typeof error.status === 'number'
    ? error.status
    : null;

export function ScoreboardPage() {
  const { t, i18n } = useTranslation();
  const apiBase = useAuthStore((state) => state.apiBase);
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [metric, setMetric] = useState<ScoreboardMetric>('tokens');
  const [range, setRange] = useState<ScoreboardWindow>(7);
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const request = ++requestRef.current;
    try {
      const data = await scoreboardApi.get();
      if (request !== requestRef.current) return;
      setState(data ? { kind: 'ready', data } : { kind: 'error', message: t('scoreboard.bad_data') });
    } catch (error) {
      if (request !== requestRef.current) return;
      if (errorStatus(error) === 404) setState({ kind: 'missing' });
      else setState((prev) => (prev.kind === 'ready' ? prev : { kind: 'error', message: t('scoreboard.load_failed') }));
    }
  }, [t]);

  useHeaderRefresh(load);

  // Reload on connection change and once a minute; the collector rewrites the file every minute.
  useEffect(() => {
    setState({ kind: 'loading' });
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => {
      clearInterval(timer);
      requestRef.current += 1;
    };
  }, [apiBase, load]);

  const dayFormat = useMemo(
    () => new Intl.DateTimeFormat(i18n.language, { month: 'short', day: 'numeric', timeZone: 'UTC' }),
    [i18n.language]
  );
  const formatDay = useCallback((day: string) => dayFormat.format(new Date(`${day}T00:00:00Z`)), [dayFormat]);
  const percentFormat = useMemo(
    () => new Intl.NumberFormat(i18n.language, { style: 'percent', maximumFractionDigits: 1 }),
    [i18n.language]
  );
  const formatPercent = useCallback((ratio: number) => percentFormat.format(ratio), [percentFormat]);
  const timeFormat = useMemo(
    () => new Intl.DateTimeFormat(i18n.language, { hour: 'numeric', minute: '2-digit' }),
    [i18n.language]
  );

  const view = useMemo(
    () => (state.kind === 'ready' ? buildScoreboard(state.data, range, metric) : null),
    [state, range, metric]
  );

  const series: ChartSeries[] = useMemo(
    () =>
      view
        ? [...view.people]
            .sort((a, b) => a.colorIndex - b.colorIndex)
            .map((p) => ({ label: p.label, name: p.name, color: personColor(p), values: p.daily }))
        : [],
    [view]
  );

  const metricLabel = t(`scoreboard.metric_${metric}`);

  const renderBody = () => {
    if (state.kind === 'loading') {
      return (
        <div className={styles.center}>
          <LoadingSpinner size={24} />
        </div>
      );
    }
    if (state.kind === 'missing') return <p className={styles.note}>{t('scoreboard.missing')}</p>;
    if (state.kind === 'error') return <p className={styles.note}>{state.message}</p>;
    if (!view || view.people.length === 0) return <p className={styles.note}>{t('scoreboard.empty')}</p>;

    const leader = view.people[0];
    return (
      <>
        {/* ---------- Team share ---------- */}
        <section className={styles.section}>
          <div className={styles.shareHeads}>
            {series.map((s) => {
              const person = view.people.find((p) => p.label === s.label);
              if (!person) return null;
              return (
                <div key={s.label} className={styles.shareHead}>
                  <span className={styles.shareName}>
                    <i className={styles.dot} style={{ background: s.color }} />
                    {person.name}
                  </span>
                  <span className={styles.shareValue} style={{ color: s.color }}>
                    {formatPercent(person.share)}
                  </span>
                  <span className={styles.shareSub}>
                    {formatCompact(person.value)} {metricLabel.toLowerCase()}
                  </span>
                </div>
              );
            })}
          </div>
          <ShareChart
            days={view.days}
            series={series}
            formatDay={formatDay}
            formatPercent={formatPercent}
            ariaLabel={t('scoreboard.share_chart_label', { metric: metricLabel })}
          />
          <p className={styles.caption}>{t('scoreboard.share_caption', { metric: metricLabel.toLowerCase() })}</p>
        </section>

        {/* ---------- Leaderboard ---------- */}
        <section className={styles.section}>
          <header className={styles.sectionHead}>
            <span className={styles.eyebrow}>{t('scoreboard.leaderboard_eyebrow')}</span>
            <h2 className={styles.sectionTitle}>
              {t('scoreboard.leaderboard_title', { name: leader.name })}
            </h2>
          </header>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th className={styles.left}>#</th>
                  <th className={styles.left}>{t('scoreboard.col_person')}</th>
                  <th>{metricLabel}</th>
                  <th className={styles.left}>{t('scoreboard.col_share')}</th>
                  <th>{t('scoreboard.metric_requests')}</th>
                  <th>{t('scoreboard.metric_tokens')}</th>
                  <th>{t('scoreboard.metric_output')}</th>
                  <th className={styles.left}>{t('scoreboard.col_top_model')}</th>
                  <th>{t('scoreboard.col_failed')}</th>
                  <th className={styles.left}>{t('scoreboard.col_trend')}</th>
                </tr>
              </thead>
              <tbody>
                {view.people.map((person, rank) => {
                  const top = person.models[0];
                  return (
                    <tr key={person.label}>
                      <td className={`${styles.left} ${styles.rank}`}>{rank + 1}</td>
                      <td className={styles.left}>
                        <span className={styles.person}>
                          <i className={styles.dot} style={{ background: personColor(person) }} />
                          {person.name}
                        </span>
                      </td>
                      <td className={styles.strong}>{formatCompact(person.value)}</td>
                      <td className={styles.left}>
                        <span className={styles.shareCell}>
                          <span
                            className={styles.shareBar}
                            style={{
                              width: `${(person.value / leader.value) * 100}%`,
                              background: personColor(person),
                            }}
                          />
                          <span className={styles.muted}>{formatPercent(person.share)}</span>
                        </span>
                      </td>
                      <td>{person.requests.toLocaleString()}</td>
                      <td>{formatCompact(person.tokens)}</td>
                      <td>{formatCompact(person.output)}</td>
                      <td className={styles.left}>
                        {top ? (
                          <>
                            {shortModel(top.model)}{' '}
                            <span className={styles.muted}>
                              {formatPercent(person.value > 0 ? top.value / person.value : 0)}
                            </span>
                          </>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td className={styles.muted}>
                        {formatPercent(person.requests > 0 ? person.failed / person.requests : 0)}
                      </td>
                      <td className={styles.left}>
                        <Sparkline
                          points={person.daily}
                          color={personColor(person)}
                          className={styles.spark}
                          ariaLabel={t('scoreboard.trend_label', { name: person.name, metric: metricLabel })}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td />
                  <td className={styles.left}>{t('scoreboard.team')}</td>
                  <td className={styles.strong}>{formatCompact(view.team.value)}</td>
                  <td />
                  <td>{view.team.requests.toLocaleString()}</td>
                  <td>{formatCompact(view.team.tokens)}</td>
                  <td>{formatCompact(view.team.output)}</td>
                  <td className={styles.left}>
                    {view.team.models[0] ? shortModel(view.team.models[0].model) : '-'}
                  </td>
                  <td className={styles.muted}>
                    {formatPercent(view.team.requests > 0 ? view.team.failed / view.team.requests : 0)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        {/* ---------- Per day ---------- */}
        <section className={styles.section}>
          <header className={styles.sectionHead}>
            <span className={styles.eyebrow}>{t('scoreboard.daily_eyebrow')}</span>
            <h2 className={styles.sectionTitle}>{t('scoreboard.daily_title', { metric: metricLabel.toLowerCase() })}</h2>
          </header>
          <div className={styles.legend}>
            {series.map((s) => (
              <span key={s.label}>
                <i className={styles.dot} style={{ background: s.color }} />
                {s.name}
              </span>
            ))}
          </div>
          <DailyColumns
            days={view.days}
            series={series}
            formatDay={formatDay}
            totalLabel={t('scoreboard.team')}
            ariaLabel={t('scoreboard.daily_chart_label', { metric: metricLabel })}
          />
        </section>

        {/* ---------- Models ---------- */}
        <section className={styles.section}>
          <header className={styles.sectionHead}>
            <span className={styles.eyebrow}>{t('scoreboard.models_eyebrow')}</span>
            <h2 className={styles.sectionTitle}>{t('scoreboard.models_title')}</h2>
          </header>
          <div className={styles.mixList}>
            {view.people.map((person) => {
              const top = person.models.slice(0, MIX_MODELS);
              const rest = person.value - top.reduce((sum, m) => sum + m.value, 0);
              const parts = [
                ...top.map((m) => ({ key: m.model, label: shortModel(m.model), value: m.value })),
                ...(rest > 0 ? [{ key: '(rest)', label: t('scoreboard.other_models'), value: rest }] : []),
              ];
              return (
                <div key={person.label} className={styles.mixRow}>
                  <span className={styles.person}>
                    <i className={styles.dot} style={{ background: personColor(person) }} />
                    {person.name}
                  </span>
                  <div className={styles.mixBar}>
                    {parts.map((part, i) => {
                      const share = person.value > 0 ? part.value / person.value : 0;
                      return (
                        <span
                          key={part.key}
                          className={styles.mixPart}
                          style={{ flexGrow: part.value, background: MIX_SHADES[i] }}
                          title={`${part.label} · ${formatPercent(share)} · ${formatCompact(part.value)}`}
                          data-dark={i >= 2 ? 'true' : undefined}
                        >
                          {share >= 0.1 ? part.label : ''}
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th className={styles.left}>{t('scoreboard.col_model')}</th>
                  <th>{t('scoreboard.metric_requests')}</th>
                  <th>{t('scoreboard.metric_tokens')}</th>
                  <th>{t('scoreboard.metric_output')}</th>
                  <th className={styles.left}>{t('scoreboard.col_share')}</th>
                  <th className={styles.left}>{t('scoreboard.col_used_by')}</th>
                </tr>
              </thead>
              <tbody>
                {view.team.models.map((model) => (
                  <tr key={model.model}>
                    <td className={styles.left}>{shortModel(model.model)}</td>
                    <td>{model.requests.toLocaleString()}</td>
                    <td>{formatCompact(model.tokens)}</td>
                    <td>{formatCompact(model.output)}</td>
                    <td className={styles.left}>
                      <span className={styles.shareCell}>
                        <span
                          className={`${styles.shareBar} ${styles.shareBarNeutral}`}
                          style={{
                            width: `${view.team.models[0].value > 0 ? (model.value / view.team.models[0].value) * 100 : 0}%`,
                          }}
                        />
                        <span className={styles.muted}>
                          {formatPercent(view.team.value > 0 ? model.value / view.team.value : 0)}
                        </span>
                      </span>
                    </td>
                    <td className={styles.left}>
                      <span className={styles.users}>
                        {model.people.map((label) => {
                          const person = view.people.find((p) => p.label === label);
                          return person ? (
                            <span key={label} className={styles.user}>
                              <i className={styles.dot} style={{ background: personColor(person) }} />
                              {person.name}
                            </span>
                          ) : null;
                        })}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </>
    );
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>{t('scoreboard.title')}</h1>
          {state.kind === 'ready' && state.data.generatedAt && (
            <p className={styles.meta}>
              {t('scoreboard.updated', { time: timeFormat.format(new Date(state.data.generatedAt)) })}
            </p>
          )}
        </div>
        <div className={styles.controls}>
          <div className={styles.tabs} role="tablist" aria-label={t('scoreboard.metric_label')}>
            {SCOREBOARD_METRICS.map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={metric === m}
                className={`${styles.tab} ${metric === m ? styles.tabActive : ''}`}
                onClick={() => setMetric(m)}
              >
                {t(`scoreboard.metric_${m}`)}
              </button>
            ))}
          </div>
          <span className={styles.divider} aria-hidden="true" />
          <div className={styles.tabs} role="tablist" aria-label={t('scoreboard.window_label')}>
            {SCOREBOARD_WINDOWS.map((w) => (
              <button
                key={w}
                type="button"
                role="tab"
                aria-selected={range === w}
                className={`${styles.tab} ${range === w ? styles.tabActive : ''}`}
                onClick={() => setRange(w)}
              >
                {w === 'all' ? t('scoreboard.window_all') : t('scoreboard.window_days', { count: w })}
              </button>
            ))}
          </div>
        </div>
      </header>
      {renderBody()}
    </div>
  );
}
