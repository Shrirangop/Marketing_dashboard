import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  HistoricalTrendPoint,
  NormalizedWorkbookDataset,
  TrendGranularity,
  TrendMetricKey,
  TrendSeriesMode,
} from '../types/dataFoundation';
import { computeHistoricalTrendSeries } from '../utils/historicalAnalytics';
import { extractLocalDateInTimeZone } from '../utils/workbookParser';

interface HistoricalTrendChartProps {
  dataset: NormalizedWorkbookDataset;
  asOfDate: string;
  selectedChannel: string | null;
}

const METRIC_OPTIONS: { key: TrendMetricKey; label: string }[] = [
  { key: 'registrations', label: 'Unique Registrations' },
  { key: 'spend', label: 'Net Marketing Spend (₹)' },
  { key: 'leads', label: 'Identified Campaign Leads' },
  { key: 'confirmations', label: 'Confirmations (Snapshot)' },
  { key: 'attendance', label: 'Verified Attendance' },
  { key: 'ctr', label: 'Aggregate CTR (%)' },
  { key: 'cpr', label: 'Cost per Registration (₹)' },
];

function formatTrendValue(
  val: number | null,
  unit: 'INR' | 'people' | 'pct'
): string {
  if (val === null || !Number.isFinite(val)) return 'Unavailable';
  if (unit === 'INR') {
    return `₹${val.toLocaleString('en-US', {
      minimumFractionDigits: Math.abs(val) < 1000 && val % 1 !== 0 ? 2 : 0,
      maximumFractionDigits: Math.abs(val) < 1000 && val % 1 !== 0 ? 2 : 0,
    })}`;
  }
  if (unit === 'pct') {
    return `${val.toFixed(2)}%`;
  }
  return Math.round(val).toLocaleString('en-US');
}

export function HistoricalTrendChart({
  dataset,
  asOfDate,
  selectedChannel,
}: HistoricalTrendChartProps) {
  const tz = dataset.event.timezone || 'Asia/Kolkata';
  const historyStart = extractLocalDateInTimeZone(dataset.event.history_start, tz);

  const [metric, setMetric] = useState<TrendMetricKey>('registrations');
  const [granularity, setGranularity] = useState<TrendGranularity>('weekly');
  const [mode, setMode] = useState<TrendSeriesMode>('cumulative');
  const [startDate, setStartDate] = useState<string>(historyStart);

  useEffect(() => {
    setStartDate(historyStart);
  }, [dataset.datasetId, historyStart]);

  const effectiveStart = startDate < historyStart ? historyStart : startDate > asOfDate ? asOfDate : startDate;

  const series = useMemo(
    () =>
      computeHistoricalTrendSeries({
        dataset,
        asOfDate,
        metric,
        granularity,
        mode,
        channel: selectedChannel,
        startDate: effectiveStart,
        endDate: asOfDate,
      }),
    [dataset, asOfDate, metric, granularity, mode, selectedChannel, effectiveStart]
  );

  const isSnapshot = metric === 'confirmations';
  const useBar = !isSnapshot && series.mode === 'period' && (metric === 'spend' || metric === 'leads' || metric === 'registrations' || metric === 'attendance');

  const yDomainMax = useMemo(() => {
    const vals = series.points
      .map((p) => p.value)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const maxVal = vals.length > 0 ? Math.max(...vals) : 0;
    if (series.finalTargetGoal) {
      return Math.max(maxVal, series.finalTargetGoal.value) * 1.08;
    }
    return undefined;
  }, [series]);

  const renderTooltip = (
    active: boolean | undefined,
    payload: readonly { payload?: HistoricalTrendPoint }[] | undefined
  ) => {
    if (!active || !payload?.length || !payload[0].payload) return null;
    const pt = payload[0].payload;
    return (
      <div className="bg-white border border-slate-200 rounded-md shadow-md p-3 text-xs max-w-xs">
        <div className="font-semibold text-slate-900">
          {pt.startDate === pt.endDate ? pt.startDate : `${pt.startDate} – ${pt.endDate}`}
          {pt.isPartial && (
            <span className="ml-1.5 text-[10px] font-medium text-amber-700 bg-amber-50 px-1 py-0.5 rounded">
              Partial week
            </span>
          )}
        </div>
        <div className="mt-1 font-mono-num text-sm font-semibold text-[#1D4ED8]">
          {formatTrendValue(pt.value, series.unit)}
        </div>
        {(metric === 'ctr' || metric === 'cpr') && (
          <div className="mt-1 text-slate-500 font-mono-num">
            {metric === 'ctr'
              ? `${pt.numerator.toLocaleString('en-US')} clicks / ${pt.denominator.toLocaleString('en-US')} impr.`
              : `₹${Math.round(pt.numerator).toLocaleString('en-US')} / ${pt.denominator.toLocaleString('en-US')} regs`}
          </div>
        )}
        {pt.reason && <div className="mt-1 text-slate-500">{pt.reason}</div>}
      </div>
    );
  };

  return (
    <section
      aria-label="Historical Trend Analysis"
      className="bg-white border border-slate-200 rounded-md p-5"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div>
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Historical Trend ({selectedChannel ?? 'All Channels'})
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {series.startDate} to {series.endDate} ({tz}) · {series.note}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="trend-metric-select">
            Trend Metric
          </label>
          <select
            id="trend-metric-select"
            value={metric}
            onChange={(e) => setMetric(e.target.value as TrendMetricKey)}
            className="h-8 px-2.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
          >
            {METRIC_OPTIONS.map((opt) => (
              <option key={opt.key} value={opt.key}>
                {opt.label}
              </option>
            ))}
          </select>

          <div
            role="group"
            aria-label="Trend Aggregation"
            className="inline-flex p-0.5 bg-slate-100 border border-slate-200 rounded-md"
          >
            {(['daily', 'weekly'] as TrendGranularity[]).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGranularity(g)}
                className={`px-2.5 py-1 text-xs font-medium rounded capitalize transition-colors ${
                  granularity === g
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {g}
              </button>
            ))}
          </div>

          {!isSnapshot ? (
            <div
              role="group"
              aria-label="Series Mode"
              className="inline-flex p-0.5 bg-slate-100 border border-slate-200 rounded-md"
            >
              {(['cumulative', 'period'] as TrendSeriesMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`px-2.5 py-1 text-xs font-medium rounded capitalize transition-colors ${
                    mode === m
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          ) : (
            <span className="px-2.5 py-1 text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200 rounded-md">
              Snapshot
            </span>
          )}

          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <label htmlFor="trend-start-date" className="text-[11px]">
              From
            </label>
            <input
              id="trend-start-date"
              type="date"
              min={historyStart}
              max={asOfDate}
              value={effectiveStart}
              onChange={(e) => {
                if (e.target.value) setStartDate(e.target.value);
              }}
              className="h-8 px-2 text-xs font-mono-num border border-slate-300 rounded-md bg-white text-slate-800"
            />
          </div>
        </div>
      </div>

      <div className="h-64 w-full mt-4">
        <ResponsiveContainer width="100%" height="100%">
          {useBar ? (
            <BarChart
              data={series.points}
              margin={{ top: 12, right: 16, left: 4, bottom: 4 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
              <XAxis
                dataKey="label"
                tick={{ fill: '#475569', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                axisLine={{ stroke: '#E2E8F0' }}
                tickLine={false}
                minTickGap={16}
              />
              <YAxis
                tick={{ fill: '#64748B', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v) =>
                  series.unit === 'INR'
                    ? `₹${Math.round(Number(v)).toLocaleString('en-US')}`
                    : Math.round(Number(v)).toLocaleString('en-US')
                }
              />
              <Tooltip
                content={({ active, payload }) =>
                  renderTooltip(
                    active,
                    payload as readonly { payload?: HistoricalTrendPoint }[] | undefined
                  )
                }
              />
              <Bar
                dataKey="value"
                fill="#1D4ED8"
                radius={[3, 3, 0, 0]}
                maxBarSize={36}
                isAnimationActive={false}
              />
            </BarChart>
          ) : (
            <LineChart
              data={series.points}
              margin={{ top: 12, right: 16, left: 4, bottom: 4 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
              <XAxis
                dataKey="label"
                tick={{ fill: '#475569', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                axisLine={{ stroke: '#E2E8F0' }}
                tickLine={false}
                minTickGap={16}
              />
              <YAxis
                domain={yDomainMax ? [0, Math.ceil(yDomainMax)] : ['auto', 'auto']}
                tick={{ fill: '#64748B', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v) =>
                  series.unit === 'INR'
                    ? `₹${Math.round(Number(v)).toLocaleString('en-US')}`
                    : series.unit === 'pct'
                    ? `${Number(v).toFixed(1)}%`
                    : Math.round(Number(v)).toLocaleString('en-US')
                }
              />
              <Tooltip
                content={({ active, payload }) =>
                  renderTooltip(
                    active,
                    payload as readonly { payload?: HistoricalTrendPoint }[] | undefined
                  )
                }
              />
              {series.finalTargetGoal && (
                <ReferenceLine
                  y={series.finalTargetGoal.value}
                  stroke="#0F766E"
                  strokeDasharray="4 4"
                  label={{
                    value: `${series.finalTargetGoal.label}: ${formatTrendValue(
                      series.finalTargetGoal.value,
                      series.unit
                    )}`,
                    position: 'insideTopRight',
                    fill: '#0F766E',
                    fontSize: 11,
                  }}
                />
              )}
              <Line
                type="monotone"
                dataKey="value"
                stroke="#1D4ED8"
                strokeWidth={2}
                dot={{ r: series.points.length <= 25 ? 3 : 0, fill: '#1D4ED8' }}
                activeDot={{ r: 5 }}
                connectNulls={false}
                isAnimationActive={false}
              />
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>
          {granularity === 'weekly'
            ? '* Partial calendar weeks (Mon–Sun in event timezone) are marked with an asterisk.'
            : 'Daily observations in event timezone; gaps/zero days shown explicitly.'}
        </span>
        {series.finalTargetGoal && (
          <span className="font-medium text-[#0F766E]">
            Dashed line = final campaign goal ({series.finalTargetGoal.targetVersion}), not a period pace
          </span>
        )}
      </div>
    </section>
  );
}
