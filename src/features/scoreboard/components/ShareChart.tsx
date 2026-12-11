import { useMemo, useState, type PointerEvent } from 'react';
import { formatCompact } from '../logic';
import styles from './ScoreboardCharts.module.scss';

export interface ChartSeries {
  label: string;
  name: string;
  color: string;
  /** One value per day, aligned with `days`. */
  values: number[];
}

interface ShareChartProps {
  days: string[];
  series: ChartSeries[];
  ariaLabel: string;
  formatDay: (day: string) => string;
  formatPercent: (ratio: number) => string;
}

const VIEW_W = 1000;
const VIEW_H = 300;
const Y_TICKS = [1, 0.75, 0.5, 0.25, 0];

/**
 * 100% stacked area of each person's daily share of the team (the slopalytics head-to-head
 * look): straight segments between days, a hairline ring between layers, a crosshair tooltip
 * with every person's share and value. Days with no use at all are drawn as gaps of zero.
 */
export function ShareChart({ days, series, ariaLabel, formatDay, formatPercent }: ShareChartProps) {
  const [active, setActive] = useState<number | null>(null);

  const { paths, shares } = useMemo(() => {
    const totals = days.map((_, i) => series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0));
    const shares = series.map((s) => s.values.map((v, i) => (totals[i] > 0 ? v / totals[i] : 0)));
    const xs =
      days.length > 1 ? days.map((_, i) => (i / (days.length - 1)) * VIEW_W) : [0, VIEW_W];
    const widen = (values: number[]) => (days.length > 1 ? values : [values[0] ?? 0, values[0] ?? 0]);

    const base = xs.map(() => 0);
    const paths = series.map((_, si) => {
      const lower = [...base];
      const share = widen(shares[si]);
      share.forEach((v, i) => {
        base[i] += v;
      });
      const upper = [...base];
      const top = upper.map((v, i) => `${xs[i].toFixed(1)},${(VIEW_H - v * VIEW_H).toFixed(1)}`);
      const bottom = lower
        .map((v, i) => `${xs[i].toFixed(1)},${(VIEW_H - v * VIEW_H).toFixed(1)}`)
        .reverse();
      return `M${top.join(' L')} L${bottom.join(' L')} Z`;
    });
    return { paths, shares };
  }, [days, series]);

  const onMove = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || days.length === 0) return;
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    setActive(days.length > 1 ? Math.round(ratio * (days.length - 1)) : 0);
  };

  const xLabels = useMemo(() => {
    if (days.length === 0) return [];
    const count = Math.min(5, days.length);
    const picks = new Set(
      Array.from({ length: count }, (_, i) =>
        count > 1 ? Math.round((i / (count - 1)) * (days.length - 1)) : 0
      )
    );
    return [...picks].map((i) => ({ i, label: formatDay(days[i]) }));
  }, [days, formatDay]);

  const activeLeft =
    active === null ? 0 : days.length > 1 ? (active / (days.length - 1)) * 100 : 50;

  return (
    <figure className={styles.chart}>
      <div className={styles.plotRow}>
        <div className={styles.yAxis} aria-hidden="true">
          {Y_TICKS.map((tick) => (
            <span key={tick} className={styles.yTick} style={{ top: `${(1 - tick) * 100}%` }}>
              {formatPercent(tick)}
            </span>
          ))}
        </div>
        <div
          className={styles.canvas}
          role="img"
          aria-label={ariaLabel}
          onPointerMove={onMove}
          onPointerLeave={() => setActive(null)}
        >
          <svg
            className={styles.svg}
            viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {paths.map((d, i) => (
              <path
                key={series[i].label}
                d={d}
                fill={series[i].color}
                stroke="var(--sb-surface)"
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
          {active !== null && (
            <>
              <span className={styles.crosshair} style={{ left: `${activeLeft}%` }} />
              <div
                className={`${styles.tooltip} ${activeLeft > 60 ? styles.tooltipLeft : ''}`}
                style={{ left: `${activeLeft}%` }}
              >
                <div className={styles.tooltipTitle}>{formatDay(days[active])}</div>
                {series.map((s, si) => (
                  <div key={s.label} className={styles.tooltipRow}>
                    <i className={styles.swatch} style={{ background: s.color }} />
                    <span className={styles.tooltipName}>{s.name}</span>
                    <b>{formatPercent(shares[si][active] ?? 0)}</b>
                    <span className={styles.tooltipValue}>
                      {formatCompact(s.values[active] ?? 0)}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
      <div className={styles.xAxis} aria-hidden="true">
        {xLabels.map(({ i, label }) => (
          <span
            key={i}
            className={styles.xTick}
            style={{ left: `${days.length > 1 ? (i / (days.length - 1)) * 100 : 50}%` }}
          >
            {label}
          </span>
        ))}
      </div>
    </figure>
  );
}
