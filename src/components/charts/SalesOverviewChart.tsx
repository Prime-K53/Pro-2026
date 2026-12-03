import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, Loader2, RefreshCw, WifiOff } from 'lucide-react';
import { biApi, type SalesTrend } from '../../services/v2Api';
import { formatCurrency, getCurrencySymbol } from '../../utils/currency';

type Period = 'daily' | 'weekly' | 'monthly' | 'quarterly';

const PERIODS: Array<{ value: Period; label: string }> = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
];

interface SalesOverviewChartProps {
  currency?: string;
  /** Optional custom panel title (defaults to "Sales Overview"). */
  title?: string;
  /** Optional custom link label (defaults to "Open report →"). */
  reportLabel?: string;
  /** Optional link to the full report. */
  onOpenReport?: () => void;
  /** Additional className applied to the outer card. */
  className?: string;
}

function formatPeriodLabel(raw: string, period: Period): string {
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) {
    return raw.length > 12 ? `${raw.slice(0, 11)}…` : raw;
  }
  if (period === 'daily') {
    return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(date);
  }
  if (period === 'weekly') {
    const label = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(date);
    return `Wk ${label}`;
  }
  if (period === 'quarterly') {
    const q = Math.floor(date.getUTCMonth() / 3) + 1;
    return `Q${q} ${date.getUTCFullYear()}`;
  }
  return new Intl.DateTimeFormat('en', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(date);
}

function computeNiceScale(maxVal: number, tickCount = 4): { niceMax: number; ticks: number[] } {
  const safeMax = Math.max(100, maxVal);
  const roughStep = safeMax / tickCount;
  const mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const norm = roughStep / mag;
  const niceNorm =
    norm <= 1 ? 1 : norm <= 1.5 ? 1.5 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  const step = niceNorm * mag;
  const niceMax = step * tickCount;
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) => i * step);
  return { niceMax, ticks };
}

function formatCompactAxisTick(val: number, sym: string): string {
  if (val === 0) return `${sym}0`;
  if (val >= 1000) {
    const k = val / 1000;
    const formatted = Number.isInteger(k) ? String(k) : k.toFixed(1).replace(/\.0$/, '');
    return `${sym}${formatted}k`;
  }
  return `${sym}${Math.round(val)}`;
}

/**
 * Sales Overview — revenue vs cost over time, sourced exclusively from the
 * authoritative `biApi.salesTrends` (posted invoices). No fabricated
 * seasonality: every bar is a real aggregated period. Includes period summary
 * metrics, period selector, legend, evenly-stepped axes and explicit
 * loading/empty/error states.
 */
export const SalesOverviewChart: React.FC<SalesOverviewChartProps> = ({
  currency = 'K',
  title = 'Sales Overview',
  reportLabel = 'Open report →',
  onOpenReport,
  className = '',
}) => {
  const sym = getCurrencySymbol(currency);
  const [period, setPeriod] = useState<Period>('monthly');
  const [trends, setTrends] = useState<SalesTrend[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await biApi.salesTrends(period);
      setTrends(res.trends || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load sales trends');
      setTrends([]);
    } finally {
      setLoading(false);
    }
  }, [period]);

  useEffect(() => {
    void load();
  }, [load]);

  const data = trends.map(t => ({
    raw: t.period,
    label: formatPeriodLabel(t.period, period),
    revenue: Number(t.revenue) || 0,
    cost: Number(t.cost) || 0,
    margin: Number(t.margin) || (Number(t.revenue) || 0) - (Number(t.cost) || 0),
    invoiceCount: Number(t.invoiceCount) || 0,
  }));

  const totalRevenue = data.reduce((sum, d) => sum + d.revenue, 0);
  const totalCost = data.reduce((sum, d) => sum + d.cost, 0);
  const totalMargin = totalRevenue - totalCost;
  const marginPct = totalRevenue > 0 ? (totalMargin / totalRevenue) * 100 : 0;
  const totalInvoices = data.reduce((sum, d) => sum + d.invoiceCount, 0);

  const maxVal = Math.max(0, ...data.map(d => Math.max(d.revenue, d.cost)));
  const { niceMax, ticks } = computeNiceScale(maxVal, 4);

  const chartHeight = 196;
  const chartWidth = 680;
  const padLeft = 56;
  const padRight = 16;
  const padTop = 20;
  const padBottom = 28;
  const plotW = chartWidth - padLeft - padRight;
  const plotH = chartHeight - padTop - padBottom;

  const isSparse = data.length > 0 && data.length <= 3;
  const effectivePlotW = isSparse ? Math.min(plotW, data.length * 140) : plotW;
  const startX = padLeft + (plotW - effectivePlotW) / 2;
  const groupWidth = data.length > 0 ? effectivePlotW / data.length : effectivePlotW;
  const barWidth = Math.min(28, Math.max(12, groupWidth * 0.24));
  const yFor = (val: number) => padTop + plotH - (val / niceMax) * plotH;
  const baseY = yFor(0);

  return (
    <section
      className={`surface dashboard-panel sales-overview-panel ${className}`.trim()}
      aria-label={title}
    >
      <div className="dashboard-panel-header flex-wrap">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-400" aria-hidden="true">
            <BarChart3 className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="section-title truncate">{title}</h2>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div className="period-pill-group" role="group" aria-label="Sales overview period">
            {PERIODS.map(p => (
              <button
                key={p.value}
                type="button"
                onClick={() => setPeriod(p.value)}
                aria-pressed={period === p.value}
                className={`period-pill ${period === p.value ? 'is-active' : ''}`}
              >
                {p.label}
              </button>
            ))}
          </div>
          {onOpenReport && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenReport}>
              {reportLabel}
            </button>
          )}
        </div>
      </div>

      <div className="dashboard-panel-body">
        {loading && (
          <div className="chart-empty-card flex-row gap-2">
            <Loader2 className="h-4 w-4 animate-spin text-brand-600 dark:text-brand-400" aria-hidden="true" />
            <span>Loading sales data…</span>
          </div>
        )}

        {!loading && error && (
          <div className="chart-empty-card">
            <WifiOff className="h-4 w-4 text-rose-500" aria-hidden="true" />
            <span>{error}</span>
            <button type="button" className="btn btn-secondary btn-sm mt-1" onClick={() => void load()}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </button>
          </div>
        )}

        {!loading && !error && data.length === 0 && (
          <div className="chart-empty-card">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              No posted invoices in this period
            </span>
            <span className="text-2xs text-slate-500 dark:text-slate-400">
              Post a customer invoice or switch period granularity to inspect historical billing.
            </span>
          </div>
        )}

        {!loading && !error && data.length > 0 && (
          <>
            <div className="chart-summary-strip">
              <div className="chart-summary-stat">
                <span className="chart-summary-label">
                  <span className="breakdown-dot bg-brand-600 dark:bg-brand-400" aria-hidden="true" />
                  Posted Revenue
                </span>
                <span className="chart-summary-value">{formatCurrency(totalRevenue, currency)}</span>
              </div>
              <div className="chart-summary-stat">
                <span className="chart-summary-label">
                  <span className="breakdown-dot bg-amber-500 dark:bg-amber-400" aria-hidden="true" />
                  Direct Cost
                </span>
                <span className="chart-summary-value">{formatCurrency(totalCost, currency)}</span>
              </div>
              <div className="chart-summary-stat">
                <span className="chart-summary-label">
                  <span className="breakdown-dot bg-emerald-600 dark:bg-emerald-400" aria-hidden="true" />
                  Gross Margin
                </span>
                <span className="chart-summary-value">
                  {formatCurrency(totalMargin, currency)}{' '}
                  <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                    ({marginPct.toFixed(1)}%)
                  </span>
                </span>
              </div>
              <div className="chart-summary-stat">
                <span className="chart-summary-label">
                  <span className="breakdown-dot bg-amber-500 dark:bg-amber-400" aria-hidden="true" />
                  Posted Invoices
                </span>
                <span className="chart-summary-value">
                  {totalInvoices} <span className="text-[11px] font-normal text-slate-500">({data.length} {data.length === 1 ? 'period' : 'periods'})</span>
                </span>
              </div>
            </div>

            <div className="chart-legend">
              <span className="chart-legend-item">
                <span className="chart-legend-swatch is-revenue" aria-hidden="true" />
                Revenue
              </span>
              <span className="chart-legend-item">
                <span className="chart-legend-swatch is-cost" aria-hidden="true" />
                Cost
              </span>
              <span className="chart-readout tabular-nums">
                {hoveredIdx !== null && data[hoveredIdx] ? (
                  <>
                    <strong>{data[hoveredIdx].label}</strong> · Rev{' '}
                    <span className="font-semibold text-brand-600 dark:text-brand-400">
                      {formatCurrency(data[hoveredIdx].revenue, currency)}
                    </span>{' '}
                    · Cost{' '}
                    <span className="text-slate-600 dark:text-slate-300">
                      {formatCurrency(data[hoveredIdx].cost, currency)}
                    </span>
                  </>
                ) : (
                  <span className="text-slate-400">
                    {data.length === 1
                      ? `${data[0].label} · ${data[0].invoiceCount} posted invoice${data[0].invoiceCount === 1 ? '' : 's'}`
                      : 'Hover a period bar for breakdown'}
                  </span>
                )}
              </span>
            </div>

            <div className="chart-canvas">
              <svg
                viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                className="w-full select-none"
                style={{ height: chartHeight }}
                role="img"
                aria-label="Revenue versus cost by period"
              >
                {ticks.map((val, idx) => {
                  const y = yFor(val);
                  return (
                    <g key={idx}>
                      <line
                        x1={padLeft}
                        y1={y}
                        x2={chartWidth - padRight}
                        y2={y}
                        className="stroke-slate-200 dark:stroke-slate-800"
                        strokeWidth="1"
                        strokeDasharray={val === 0 ? undefined : '4 4'}
                      />
                      <text
                        x={padLeft - 8}
                        y={y + 3}
                        textAnchor="end"
                        className="fill-slate-400 dark:fill-slate-500 font-mono text-2xs"
                      >
                        {formatCompactAxisTick(val, sym)}
                      </text>
                    </g>
                  );
                })}

                {data.map((d, i) => {
                  const gx = startX + i * groupWidth;
                  const cx = gx + groupWidth / 2;
                  const revY = yFor(d.revenue);
                  const costY = yFor(d.cost);
                  const isHovered = hoveredIdx === i;
                  return (
                    <g
                      key={`${d.raw}-${i}`}
                      onMouseEnter={() => setHoveredIdx(i)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      className="cursor-pointer"
                    >
                      <rect
                        x={gx + 2}
                        y={padTop}
                        width={Math.max(0, groupWidth - 4)}
                        height={plotH}
                        rx="6"
                        className={isHovered ? 'fill-slate-100/90 dark:fill-slate-800/60' : 'fill-transparent'}
                      />
                      <rect
                        x={cx - barWidth - 3}
                        y={revY}
                        width={barWidth}
                        height={Math.max(2, baseY - revY)}
                        rx="4"
                        className={isHovered ? 'fill-brand-500' : 'fill-brand-600 dark:fill-brand-500/90'}
                      />
                      <rect
                        x={cx + 3}
                        y={costY}
                        width={barWidth}
                        height={Math.max(2, baseY - costY)}
                        rx="4"
                        className={isHovered ? 'fill-amber-500 dark:fill-amber-400' : 'fill-amber-400/85 dark:fill-amber-500/75'}
                      />
                      {data.length <= 6 && (
                        <>
                          <text
                            x={cx - barWidth / 2 - 3}
                            y={Math.max(12, revY - 5)}
                            textAnchor="middle"
                            className="fill-slate-700 dark:fill-slate-200 font-mono text-[10px] font-semibold"
                          >
                            {formatCompactAxisTick(d.revenue, sym)}
                          </text>
                          <text
                            x={cx + barWidth / 2 + 3}
                            y={Math.max(12, costY - 5)}
                            textAnchor="middle"
                            className="fill-slate-500 dark:fill-slate-400 font-mono text-[10px]"
                          >
                            {formatCompactAxisTick(d.cost, sym)}
                          </text>
                        </>
                      )}
                      <text
                        x={cx}
                        y={chartHeight - 8}
                        textAnchor="middle"
                        className={`font-sans text-2xs ${
                          isHovered ? 'fill-slate-900 dark:fill-white font-bold' : 'fill-slate-500 dark:fill-slate-400'
                        }`}
                      >
                        {d.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </>
        )}
      </div>
    </section>
  );
};
