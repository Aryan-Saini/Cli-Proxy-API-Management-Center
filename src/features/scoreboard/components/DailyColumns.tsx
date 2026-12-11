import { useMemo, useState } from 'react';
import { formatCompact } from '../logic';
import type { ChartSeries } from './ShareChart';
import styles from './ScoreboardCharts.module.scss';

interface DailyColumnsProps {
  days: string[];
  series: ChartSeries[];
  ariaLabel: string;
  formatDay: (day: string) => string;
  totalLabel: string;
}

const TICKS = 4;

/** Rounds a peak up to a 1/2/2.5/5 × 10^n step so the gridlines land on readable values. */
function niceMax(peak: number): number {
  if (peak <= 0) return 1;
  const raw = peak / TICKS;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= raw) ?? raw;
  return step * TICKS;
}

/**
 * Stacked columns, one per day: each person's amount of the selected metric, in the same fixed
 * person colors as the share chart, 2px gaps between segments, a hover tooltip per column.
 */
export function DailyColumns({ days, series, ariaLabel, formatDay, totalLabel }: DailyColumnsProps) {
  const [active, setActive] = useState<number | null>(null);

  const totals = useMemo(
    () => days.map((_, i) => series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0)),
    [days, series]
  );
  const max = useMemo(() => niceMax(Math.max(0, ...totals)), [totals]);
  const ticks = Array.from({ length: TICKS + 1 }, (_, i) => 1 - i / TICKS);
  const labelEvery = Math.max(1, Math.ceil(days.length / 8));

  return (
    <figure className={styles.chart}>
      <div className={styles.plotRow}>
        <div className={styles.yAxis} aria-hidden="true">
          {ticks.map((tick) => (
            <span key={tick} className={styles.yTick} style={{ top: `${(1 - tick) * 100}%` }}>
              {formatCompact(max * tick)}
            </span>
          ))}
        </div>
        <div
          className={`${styles.canvas} ${styles.columnsCanvas}`}
          role="img"
          aria-label={ariaLabel}
          onPointerLeave={() => setActive(null)}
        >
          {ticks.map((tick) => (
            <span
              key={tick}
              className={styles.gridline}
              style={{ top: `${(1 - tick) * 100}%` }}
              aria-hidden="true"
            />
          ))}
          <div className={styles.columns}>
            {days.map((day, i) => (
              <div
                key={day}
                className={`${styles.column} ${active === i ? styles.columnActive : ''}`}
                onPointerEnter={() => setActive(i)}
              >
                <div
                  className={styles.stack}
                  style={{ height: `${(totals[i] / max) * 100}%` }}
                  aria-hidden="true"
                >
                  {series.map((s) =>
                    (s.values[i] ?? 0) > 0 ? (
                      <span
                        key={s.label}
                        className={styles.segment}
                        style={{ flexGrow: s.values[i], background: s.color }}
                      />
                    ) : null
                  )}
                </div>
                {active === i && (
                  <div
                    className={`${styles.tooltip} ${styles.columnTooltip} ${
                      i > days.length * 0.6 ? styles.tooltipLeft : ''
                    }`}
                  >
                    <div className={styles.tooltipTitle}>{formatDay(day)}</div>
                    {series.map((s) => (
                      <div key={s.label} className={styles.tooltipRow}>
                        <i className={styles.swatch} style={{ background: s.color }} />
                        <span className={styles.tooltipName}>{s.name}</span>
                        <b>{formatCompact(s.values[i] ?? 0)}</b>
                      </div>
                    ))}
                    <div className={`${styles.tooltipRow} ${styles.tooltipTotal}`}>
                      <span className={styles.tooltipName}>{totalLabel}</span>
                      <b>{formatCompact(totals[i])}</b>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className={`${styles.xAxis} ${styles.xAxisColumns}`} aria-hidden="true">
        {days.map((day, i) => (
          <span key={day} className={styles.xColumnTick}>
            {i % labelEvery === 0 ? formatDay(day) : ''}
          </span>
        ))}
      </div>
    </figure>
  );
}
