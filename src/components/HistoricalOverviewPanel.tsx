import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Filter,
  Info,
  Target,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  HistoricalFunnelStage,
  HistoricalInsight,
  NormalizedWorkbookDataset,
  RateMetric,
} from '../types/dataFoundation';
import { HISTORICAL_SYNTHETIC_FIDELITY_LABEL } from '../data/originalWorkbookFixture';
import { formatINR, formatNumber, formatSignedNumber } from '../utils/calculations';
import {
  computeHistoricalInsights,
  computeHistoricalOverviewAnalysis,
  sortHistoricalChannels,
  type ChannelSortKey,
} from '../utils/historicalAnalytics';
import { HistoricalTrendChart } from './HistoricalTrendChart';

interface HistoricalOverviewPanelProps {
  dataset: NormalizedWorkbookDataset;
  asOfDate: string;
  onChangeAsOfDate: (asOfDate: string) => void;
}

const FUNNEL_BAR_COLORS = ['#94A3B8', '#64748B', '#3B82F6', '#1D4ED8'];

function fmtCurrency2(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return 'Unavailable';
  return `₹${val.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtRate(rate: RateMetric, suffix = '%', decimals = 2): string {
  if (rate.status === 'unavailable' || rate.value === null || !Number.isFinite(rate.value)) {
    return 'Unavailable';
  }
  return `${rate.value.toFixed(decimals)}${suffix}`;
}

function insightAccent(sev: HistoricalInsight['severity']) {
  if (sev === 'warning') {
    return {
      border: 'border-amber-200 bg-amber-50/40',
      badge: 'bg-amber-100 text-amber-800',
      Icon: AlertTriangle,
      iconColor: 'text-amber-600',
    };
  }
  if (sev === 'positive') {
    return {
      border: 'border-emerald-200 bg-emerald-50/40',
      badge: 'bg-emerald-100 text-emerald-800',
      Icon: CheckCircle2,
      iconColor: 'text-emerald-600',
    };
  }
  return {
    border: 'border-slate-200 bg-slate-50/60',
    badge: 'bg-slate-200 text-slate-700',
    Icon: Info,
    iconColor: 'text-slate-600',
  };
}

export function HistoricalOverviewPanel({
  dataset,
  asOfDate,
  onChangeAsOfDate,
}: HistoricalOverviewPanelProps) {
  const [selectedChannel, setSelectedChannel] = useState<string | null>(null);
  const [selectedStageIndex, setSelectedStageIndex] = useState<number>(3);
  const [showLeakageDetail, setShowLeakageDetail] = useState<boolean>(true);
  const [showSecondaryCols, setShowSecondaryCols] = useState<boolean>(false);
  const [sortKey, setSortKey] = useState<ChannelSortKey>('spendInr');
  const [sortAsc, setSortAsc] = useState<boolean>(false);

  const analysis = useMemo(
    () => computeHistoricalOverviewAnalysis(dataset, asOfDate, selectedChannel),
    [dataset, asOfDate, selectedChannel]
  );

  const insights = useMemo(
    () => computeHistoricalInsights({ dataset, analysis }),
    [dataset, analysis]
  );

  const sortedChannels = useMemo(
    () => sortHistoricalChannels(analysis.channels, sortKey, sortAsc),
    [analysis.channels, sortKey, sortAsc]
  );

  const activeStage =
    analysis.funnelStages[selectedStageIndex] ??
    analysis.funnelStages[analysis.funnelStages.length - 1];

  const handleSort = (key: ChannelSortKey) => {
    if (sortKey === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(key);
      setSortAsc(
        key === 'channelName' || key === 'cpaInr' || key === 'cplInr' || key === 'cprInr'
      );
    }
  };

  const renderSortIcon = (key: ChannelSortKey) => {
    if (sortKey !== key) {
      return <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 inline ml-1" />;
    }
    return sortAsc ? (
      <ArrowUp className="w-3.5 h-3.5 text-[#1D4ED8] inline ml-1" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-[#1D4ED8] inline ml-1" />
    );
  };

  const quickDates = useMemo(() => {
    if (dataset.isProtectedOriginal) {
      return [
        { label: '14 Mar (v1)', date: '2025-03-14' },
        { label: '15 Mar (v2)', date: '2025-03-15' },
        { label: '11 Apr (Pre-event)', date: '2025-04-11' },
        { label: '20 Apr (End)', date: '2025-04-20' },
      ];
    }
    return [
      { label: 'Start', date: analysis.historyStart },
      { label: 'Event Start', date: analysis.eventStartDate },
      { label: 'End', date: analysis.historyEnd },
    ];
  }, [dataset.isProtectedOriginal, analysis.historyStart, analysis.eventStartDate, analysis.historyEnd]);

  const isSyntheticFixture = analysis.provenance === 'supplied_historical_synthetic';
  const provenanceLabel = isSyntheticFixture
    ? HISTORICAL_SYNTHETIC_FIDELITY_LABEL
    : 'Imported Historical Workbook';

  const stageLabel =
    analysis.eventStage === 'pre_event'
      ? 'Pre-event (attendance not yet measurable)'
      : analysis.eventStage === 'during_event'
      ? 'Event in progress'
      : 'Post-event final';

  const activeChannelRow = analysis.selectedChannel
    ? analysis.channels.find((c) => c.channelName === analysis.selectedChannel) ?? null
    : null;

  return (
    <div className="space-y-6">
      {/* Context Header + Global As-Of & Channel Controls */}
      <div className="bg-white border border-slate-200 rounded-md p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">
                {analysis.eventName} — Historical Analytics
              </h2>
              <span
                className={`px-2 py-0.5 text-[11px] font-medium rounded border ${
                  isSyntheticFixture
                    ? 'bg-amber-50 text-[#B45309] border-amber-200'
                    : 'bg-emerald-50 text-[#15803D] border-emerald-200'
                }`}
              >
                {provenanceLabel} (Read-only)
              </span>
              <span
                className={`px-2 py-0.5 text-[11px] font-medium rounded border ${
                  analysis.eventStage === 'pre_event'
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                {stageLabel}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Event dates: {analysis.eventStartDate} – {analysis.eventEndDate} ({analysis.timezone}) · History window: {analysis.historyStart} – {analysis.historyEnd} · As of{' '}
              <strong className="font-mono-num text-slate-800">{analysis.asOfDate}</strong> · Scope:{' '}
              <strong className="text-slate-800">{analysis.selectedChannel ?? 'All Channels'}</strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* As-Of Date Selector */}
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5">
              <Calendar className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <label htmlFor="hist-asof-input" className="text-[11px] font-medium text-slate-600">
                As-of
              </label>
              <input
                id="hist-asof-input"
                type="date"
                min={analysis.historyStart}
                max={analysis.historyEnd}
                value={analysis.asOfDate}
                onChange={(e) => {
                  if (e.target.value) onChangeAsOfDate(e.target.value);
                }}
                className="h-7 px-1.5 text-xs font-mono-num border border-slate-300 rounded bg-white text-slate-900"
              />
            </div>

            {/* Channel Filter */}
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5">
              <Filter className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <label htmlFor="hist-channel-select" className="text-[11px] font-medium text-slate-600">
                Channel
              </label>
              <select
                id="hist-channel-select"
                value={analysis.selectedChannel ?? 'ALL'}
                onChange={(e) =>
                  setSelectedChannel(e.target.value === 'ALL' ? null : e.target.value)
                }
                className="h-7 px-2 text-xs font-medium border border-slate-300 rounded bg-white text-slate-900"
              >
                <option value="ALL">All Channels ({analysis.availableChannels.length})</option>
                {analysis.availableChannels.map((ch) => (
                  <option key={ch} value={ch}>
                    {ch}
                  </option>
                ))}
              </select>
              {analysis.selectedChannel && (
                <button
                  type="button"
                  onClick={() => setSelectedChannel(null)}
                  className="text-[11px] font-medium text-[#1D4ED8] hover:underline ml-1"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-500 mr-1">Quick snapshots:</span>
            {quickDates.map((q) => (
              <button
                key={q.date}
                type="button"
                onClick={() => onChangeAsOfDate(q.date)}
                className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
                  analysis.asOfDate === q.date
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {q.label}
              </button>
            ))}
          </div>
          {analysis.selectedChannel && (
            <span className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
              Channel filter active: attributable funnel &amp; trends scoped to {analysis.selectedChannel}; targets &amp; walk-ins remain event-wide.
            </span>
          )}
        </div>
      </div>

      {/* 4 Headline Executive KPI Cards */}
      <section aria-label="Historical Headline KPIs" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* KPI 1: Verified External Attendance */}
        <div className="bg-white border border-slate-200 rounded-md p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">
              {analysis.selectedChannel
                ? `${analysis.selectedChannel} Verified Att.`
                : 'Verified External Attendance'}
            </span>
            <span className="text-[11px] font-medium text-[#15803D]"></span>
          </div>
          <div className="mt-2 font-mono-num text-2xl font-semibold text-slate-900">
            {analysis.eventStage === 'pre_event' && analysis.headline.verifiedExternalAttendance === 0
              ? 'Pre-event'
              : formatNumber(analysis.headline.verifiedExternalAttendance)}
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 text-xs text-slate-500 space-y-1">
            {analysis.eventStage === 'pre_event' && analysis.headline.verifiedExternalAttendance === 0 ? (
              <div className="text-amber-700">Not yet measurable before {analysis.eventStartDate}</div>
            ) : analysis.selectedChannel ? (
              <>
                <div className="flex justify-between gap-2">
                  <span>Share of event total (incl. walk-ins)</span>
                  <span className="font-mono-num font-medium text-slate-800">
                    {fmtRate(analysis.supporting.attendanceShareOfTotalPct)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Event total (incl. {formatNumber(analysis.supporting.walkInVerifiedAttendees)} walk-ins)</span>
                  <span className="font-mono-num text-slate-700">
                    {formatNumber(analysis.supporting.totalEventVerifiedAttendance)}
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="flex justify-between gap-2">
                  <span>Registered verified</span>
                  <span className="font-mono-num font-medium text-slate-800">
                    {formatNumber(analysis.supporting.registeredVerifiedAttendees)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Separate walk-ins</span>
                  <span className="font-mono-num text-slate-700">
                    +{formatNumber(analysis.supporting.walkInVerifiedAttendees)}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* KPI 2: Net Marketing Expenditure */}
        <div className="bg-white border border-slate-200 rounded-md p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">
              Net Marketing Expenditure
            </span>
            <span className="text-[11px] font-medium text-[#15803D]"></span>
          </div>
          <div className="mt-2 font-mono-num text-2xl font-semibold text-slate-900">
            {formatINR(analysis.headline.netMarketingSpendInr)}
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 text-xs text-slate-500 space-y-1">
            {analysis.selectedChannel ? (
              <>
                <div className="flex justify-between gap-2">
                  <span>Spend share of event</span>
                  <span className="font-mono-num font-medium text-slate-800">
                    {fmtRate(analysis.supporting.spendSharePct)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Event net spend</span>
                  <span className="font-mono-num text-slate-700">
                    {formatINR(analysis.supporting.eventNetSpendInr)}
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="flex justify-between gap-2">
                  <span>Budget utilisation</span>
                  <span className="font-mono-num font-medium text-slate-800">
                    {fmtRate(analysis.targets.budgetUtilisationPct)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Remaining vs target</span>
                  <span className="font-mono-num text-slate-700">
                    {analysis.targets.budgetRemainingInr !== null
                      ? formatINR(analysis.targets.budgetRemainingInr)
                      : 'Unavailable'}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* KPI 3: Unique Registrations */}
        <div className="bg-white border border-slate-200 rounded-md p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">
              Unique Registrations
            </span>
            <span className="text-[11px] font-medium text-[#15803D]"></span>
          </div>
          <div className="mt-2 font-mono-num text-2xl font-semibold text-slate-900">
            {formatNumber(analysis.headline.uniqueRegistrations)}
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 text-xs text-slate-500 space-y-1">
            <div className="flex justify-between gap-2">
              <span>Current confirmed (as of cutoff)</span>
              <span className="font-mono-num font-medium text-slate-800">
                {formatNumber(analysis.supporting.currentlyConfirmed)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span>Lead → Reg conversion</span>
              <span className="font-mono-num text-slate-700">
                {fmtRate(analysis.supporting.leadToRegPct)}
              </span>
            </div>
          </div>
        </div>

        {/* KPI 4: Cost per Verified Attendee (CPA) */}
        <div className="bg-white border border-slate-200 rounded-md p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">
              Cost per Verified Attendee (CPA)
            </span>
            <span className="text-[11px] font-medium text-[#15803D]"></span>
          </div>
          <div
            className="mt-2 font-mono-num text-2xl font-semibold text-slate-900"
            title={analysis.headline.cpaInr.reason ?? undefined}
          >
            {fmtCurrency2(analysis.headline.cpaInr.value)}
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 text-xs text-slate-500 space-y-1">
            <div className="flex justify-between gap-2">
              <span>Cost per lead (CPL)</span>
              <span className="font-mono-num text-slate-700">
                {fmtCurrency2(analysis.supporting.cplInr.value)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span>Cost per registration (CPR)</span>
              <span className="font-mono-num text-slate-700">
                {fmtCurrency2(analysis.supporting.cprInr.value)}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Targets vs Actuals + Supporting Essential/High-Value Metrics */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Event-wide Targets vs Actuals */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-md p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Event-Wide Targets vs Actuals
              </h3>
              <span className="text-[11px] font-medium text-slate-600 bg-slate-100 px-2 py-0.5 rounded">
                {analysis.targets.activeTarget
                  ? `Target ${analysis.targets.activeTarget.target_version}`
                  : 'No effective target'}
              </span>
            </div>

            {analysis.targets.activeTarget ? (
              <div className="mt-3 divide-y divide-slate-100">
                {analysis.targets.comparisons.map((row) => (
                  <div key={row.key} className="py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-700">{row.label}</span>
                      <span className="font-mono-num font-semibold text-slate-900">
                        {row.key === 'budget'
                          ? `${formatINR(row.actual)} / ${formatINR(row.target)}`
                          : `${formatNumber(row.actual)} / ${formatNumber(row.target)}`}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                      <span>
                        {row.note
                          ? row.note
                          : row.key === 'budget'
                          ? `Remaining: ${formatINR(row.remaining ?? 0)}`
                          : `Gap: ${formatSignedNumber(row.gap)}`}
                      </span>
                      <span className="font-mono-num font-medium text-slate-700">
                        {row.attainmentPct.status === 'ok' && row.attainmentPct.value !== null
                          ? `${row.attainmentPct.value.toFixed(2)}% attainment`
                          : 'Not yet measurable'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-4 p-3 rounded bg-slate-50 border border-slate-200 text-xs text-slate-600">
                {analysis.targets.targetAvailabilityReason}
              </div>
            )}
          </div>

          <p className="mt-3 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
            Targets apply event-wide (incl. walk-ins for identified people &amp; verified attendance) using the latest version effective on or before {analysis.asOfDate}.
          </p>
        </div>

        {/* Supporting KPIs Summary */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-md p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Cohort &amp; Media Summary ({analysis.selectedChannel ?? 'All Channels'})
              </h3>
              <span className="text-[11px] text-slate-500">
                Sourced cohort metrics
              </span>
            </div>

            <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="p-2.5 rounded border border-slate-200 bg-slate-50/50">
                <div className="text-[11px] text-slate-500">Identified People (Event)</div>
                <div className="mt-0.5 font-mono-num text-base font-semibold text-slate-900">
                  {formatNumber(analysis.supporting.identifiedExternalPeople)}
                </div>
                <div className="text-[10px] text-slate-500">
                  Incl. {formatNumber(analysis.supporting.unlinkedIdentifiedPeople)} non-campaign
                </div>
              </div>

              <div className="p-2.5 rounded border border-slate-200 bg-slate-50/50">
                <div className="text-[11px] text-slate-500">Campaign Leads (Scope)</div>
                <div className="mt-0.5 font-mono-num text-base font-semibold text-slate-900">
                  {formatNumber(analysis.supporting.identifiedCampaignLeads)}
                </div>
                <div className="text-[10px] text-slate-500">Excl. unlinked walk-ins</div>
              </div>

              <div className="p-2.5 rounded border border-slate-200 bg-slate-50/50">
                <div className="text-[11px] text-slate-500">Current Confirmations</div>
                <div className="mt-0.5 font-mono-num text-base font-semibold text-slate-900">
                  {formatNumber(analysis.supporting.currentlyConfirmed)}
                </div>
                <div className="text-[10px] text-slate-500">
                  Ever confirmed: {formatNumber(analysis.supporting.everConfirmed)}
                </div>
              </div>

              <div className="p-2.5 rounded border border-slate-200 bg-slate-50/50">
                <div className="text-[11px] text-slate-500">Impressions</div>
                <div className="mt-0.5 font-mono-num text-base font-semibold text-slate-900">
                  {formatNumber(analysis.supporting.impressions)}
                </div>
                <div className="text-[10px] text-slate-500">
                  {formatNumber(analysis.supporting.clicks)} clicks
                </div>
              </div>

              <div className="p-2.5 rounded border border-slate-200 bg-slate-50/50">
                <div className="text-[11px] text-slate-500">Aggregate CTR</div>
                <div className="mt-0.5 font-mono-num text-base font-semibold text-slate-900">
                  {fmtRate(analysis.supporting.ctrPct)}
                </div>
                <div className="text-[10px] text-slate-500">Total clicks / impressions</div>
              </div>

              <div className="p-2.5 rounded border border-slate-200 bg-slate-50/50">
                <div className="text-[11px] text-slate-500">Lead → Attendance</div>
                <div className="mt-0.5 font-mono-num text-base font-semibold text-slate-900">
                  {fmtRate(analysis.supporting.leadToAttendPct)}
                </div>
                <div className="text-[10px] text-slate-500">
                  Conf→Att: {fmtRate(analysis.supporting.confirmToAttendPct)}
                </div>
              </div>
            </div>
          </div>

          {analysis.reconciliationNotes.length > 0 && (
            <div className="mt-3 pt-2 border-t border-slate-100 space-y-1">
              {analysis.reconciliationNotes.map((note, idx) => (
                <p key={idx} className="text-[11px] text-slate-600">
                  • {note}
                </p>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Funnel & Leakage Detail */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Campaign-Acquired Funnel Chart */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-md p-5 flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Campaign-Acquired Funnel ({analysis.selectedChannel ?? 'All Channels'})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                First-campaign leads → registered → current confirmed → confirmed verified (+ {formatNumber(analysis.supporting.walkInVerifiedAttendees)} walk-ins separate)
              </p>
            </div>
            {activeChannelRow && (
              <span className="text-[11px] font-medium text-[#1D4ED8] bg-[#1D4ED8]/5 px-2 py-0.5 rounded border border-[#1D4ED8]/20">
                Channel Drill-Down
              </span>
            )}
          </div>

          <div className="h-56 w-full mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={analysis.funnelStages}
                margin={{ top: 20, right: 16, left: 0, bottom: 4 }}
                onClick={(state) => {
                  if (state && typeof state.activeTooltipIndex === 'number') {
                    setSelectedStageIndex(state.activeTooltipIndex);
                  }
                }}
              >
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                <XAxis
                  dataKey="shortLabel"
                  tick={{ fill: '#475569', fontSize: 12 }}
                  axisLine={{ stroke: '#E2E8F0' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#64748B', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => formatNumber(Number(v))}
                />
                <Tooltip
                  cursor={{ fill: '#F1F5F9' }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const item = payload[0].payload as HistoricalFunnelStage;
                    return (
                      <div className="bg-white border border-slate-200 rounded-md shadow-md p-3 text-xs max-w-xs">
                        <div className="font-semibold text-slate-900">{item.label}</div>
                        <div className="mt-1 font-mono-num text-sm font-semibold text-[#1D4ED8]">
                          {formatNumber(item.count)} people
                        </div>
                        <div className="mt-1 text-slate-600">
                          {fmtRate(item.conversionFromLeadsPct)} of leads · Step: {fmtRate(item.stepConversionPct)}
                        </div>
                        {item.note && <div className="mt-1 text-slate-500">{item.note}</div>}
                      </div>
                    );
                  }}
                />
                <Bar dataKey="count" radius={[4, 4, 0, 0]} maxBarSize={68} isAnimationActive={false}>
                  {analysis.funnelStages.map((entry, idx) => (
                    <Cell
                      key={entry.id}
                      fill={
                        idx === selectedStageIndex
                          ? '#1D4ED8'
                          : FUNNEL_BAR_COLORS[idx] ?? '#64748B'
                      }
                      className="cursor-pointer"
                    />
                  ))}
                  <LabelList
                    dataKey="count"
                    position="top"
                    formatter={(val: unknown) => formatNumber(Number(val))}
                    style={{
                      fill: '#0F172A',
                      fontSize: 12,
                      fontFamily: 'IBM Plex Mono',
                      fontWeight: 500,
                    }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-2">
            {analysis.funnelStages.map((stage, idx) => (
              <button
                key={stage.id}
                type="button"
                onClick={() => setSelectedStageIndex(idx)}
                className={`text-left px-2.5 py-2 rounded border transition-colors ${
                  idx === selectedStageIndex
                    ? 'border-[#1D4ED8] bg-[#1D4ED8]/5'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="text-[11px] text-slate-500 truncate">{stage.shortLabel}</div>
                <div className="mt-0.5 flex items-baseline justify-between gap-1">
                  <span className="font-mono-num text-sm font-semibold text-slate-900">
                    {formatNumber(stage.count)}
                  </span>
                  <span className="font-mono-num text-[11px] text-slate-500">
                    {fmtRate(stage.stepConversionPct, '%', 1)}
                  </span>
                </div>
              </button>
            ))}
          </div>

          {activeStage && (
            <div className="mt-3 text-xs text-slate-600 bg-slate-50 px-3 py-2 rounded flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong className="text-slate-900">{activeStage.label}:</strong>{' '}
                {activeStage.note ?? `${formatNumber(activeStage.count)} people`}
                {activeStage.dropOffFromPrevious !== null &&
                  ` · Drop-off from prior stage: ${formatNumber(activeStage.dropOffFromPrevious)}`}
              </span>
              <span className="font-mono-num text-slate-500">
                {activeStage.stepConversionPct.numerator}/{activeStage.stepConversionPct.denominator}
              </span>
            </div>
          )}
        </div>

        {/* Leakage & Reconciliation Panel */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-md p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Funnel Leakage &amp; Reconciliation
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Set-based breakdown for {analysis.selectedChannel ?? 'All Channels'} as of {analysis.asOfDate}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowLeakageDetail(!showLeakageDetail)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                {showLeakageDetail ? 'Compact' : 'Expand'}
                {showLeakageDetail ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            {showLeakageDetail && (
              <div className="mt-3 space-y-4">
                {/* Pre-confirmation status leakage */}
                <div>
                  <div className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1.5">
                    <span>Registered but not currently confirmed</span>
                    <span className="font-mono-num font-semibold text-slate-900">
                      {formatNumber(analysis.leakage.notConfirmedTotal)}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="p-2 rounded border border-slate-200 bg-slate-50">
                      <div className="text-[11px] text-slate-500">Cancelled</div>
                      <div className="font-mono-num font-semibold text-slate-900">
                        {formatNumber(analysis.leakage.cancelled)}
                      </div>
                    </div>
                    <div className="p-2 rounded border border-slate-200 bg-slate-50">
                      <div className="text-[11px] text-slate-500">Waitlisted</div>
                      <div className="font-mono-num font-semibold text-slate-900">
                        {formatNumber(analysis.leakage.waitlisted)}
                      </div>
                      {analysis.leakage.waitlisted > 0 && (
                        <div className="text-[10px] text-amber-700">
                          {analysis.leakage.waitlistedOlderThan7Days} &gt; 7 days
                        </div>
                      )}
                    </div>
                    <div className="p-2 rounded border border-slate-200 bg-slate-50">
                      <div className="text-[11px] text-slate-500">Interested</div>
                      <div className="font-mono-num font-semibold text-slate-900">
                        {formatNumber(analysis.leakage.interested)}
                      </div>
                    </div>
                  </div>
                  {analysis.leakage.otherStatus > 0 && (
                    <div className="mt-1.5 text-[11px] text-slate-600">
                      Other statuses retained: {formatNumber(analysis.leakage.otherStatus)} (
                      {Object.entries(analysis.leakage.otherStatusLabels)
                        .map(([k, v]) => `${k}: ${v}`)
                        .join(', ')}
                      )
                    </div>
                  )}
                </div>

                {/* Confirmed without verified admission */}
                <div className="pt-3 border-t border-slate-100">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1.5">
                    <span>{analysis.leakage.attendanceOutcomeLabel}</span>
                    <span className="font-mono-num font-semibold text-slate-900">
                      {analysis.leakage.attendanceOutcomeMeasurable
                        ? formatNumber(analysis.leakage.confirmedWithoutAttendance)
                        : 'Not measurable'}
                    </span>
                  </div>
                  {analysis.leakage.attendanceOutcomeMeasurable ? (
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
                        <div className="text-[11px] text-slate-500">
                          No recorded admission attempt
                        </div>
                        <div className="font-mono-num font-semibold text-slate-900 mt-0.5">
                          {formatNumber(analysis.leakage.noRecordedAttempt)}
                        </div>
                      </div>
                      <div className="p-2.5 rounded border border-amber-200 bg-amber-50/50">
                        <div className="text-[11px] text-amber-900">
                          Unresolved admission attempts
                        </div>
                        <div className="font-mono-num font-semibold text-amber-900 mt-0.5">
                          {formatNumber(analysis.leakage.unresolvedAttempts)}
                        </div>
                        <div className="text-[10px] text-amber-800">
                          {analysis.leakage.unresolvedDeniedAttempts} denied ·{' '}
                          {analysis.leakage.unresolvedPendingOrOtherAttempts} pending
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded p-2.5">
                      Pre-event cutoff ({analysis.asOfDate} &lt; {analysis.eventStartDate}): confirmed registrants have not reached check-in yet; attendance loss is not flagged as no-show.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 text-[11px] text-slate-500 space-y-1">
            <div>
              Reconciliation: {formatNumber(analysis.supporting.registeredVerifiedAttendees)} registered verified + {formatNumber(analysis.supporting.walkInVerifiedAttendees)} walk-ins ={' '}
              <strong className="font-mono-num text-slate-800">
                {formatNumber(analysis.supporting.totalEventVerifiedAttendance)}
              </strong>{' '}
              total event attendees.
            </div>
            {analysis.leakage.resolvedDeniedThenAdmitted > 0 && (
              <div>
                {formatNumber(analysis.leakage.resolvedDeniedThenAdmitted)} initially denied check-in(s) subsequently received verified admission and are counted as resolved attendees.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* One Simple Reusable Trend Chart */}
      <HistoricalTrendChart
        dataset={dataset}
        asOfDate={analysis.asOfDate}
        selectedChannel={analysis.selectedChannel}
      />

      {/* Sortable Channel Comparison Table */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Channel Performance Comparison (All Channels Reference)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              First-campaign attribution (`People.first_campaign_id`) · Click any channel row to open its detailed funnel &amp; filter trends
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowSecondaryCols(!showSecondaryCols)}
            className="self-start sm:self-auto px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 bg-slate-50 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap"
          >
            {showSecondaryCols ? 'Hide secondary KPIs' : 'Show secondary KPIs (CPL, CPR, CTR, stages)'}
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
                <th className="py-2.5 pl-5 pr-3 whitespace-nowrap">
                  <button type="button" onClick={() => handleSort('channelName')} className="inline-flex items-center hover:text-slate-900">
                    Channel {renderSortIcon('channelName')}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button type="button" onClick={() => handleSort('spendInr')} className="inline-flex items-center justify-end hover:text-slate-900">
                    Spend {renderSortIcon('spendInr')}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button type="button" onClick={() => handleSort('spendSharePct')} className="inline-flex items-center justify-end hover:text-slate-900">
                    Spend % {renderSortIcon('spendSharePct')}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button type="button" onClick={() => handleSort('identifiedLeads')} className="inline-flex items-center justify-end hover:text-slate-900">
                    Leads {renderSortIcon('identifiedLeads')}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button type="button" onClick={() => handleSort('registeredPeople')} className="inline-flex items-center justify-end hover:text-slate-900">
                    Reg. {renderSortIcon('registeredPeople')}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button type="button" onClick={() => handleSort('confirmedPeople')} className="inline-flex items-center justify-end hover:text-slate-900">
                    Conf. {renderSortIcon('confirmedPeople')}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button type="button" onClick={() => handleSort('verifiedAttendees')} className="inline-flex items-center justify-end hover:text-slate-900">
                    Attended {renderSortIcon('verifiedAttendees')}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap" title="Channel-attributed attendance / Total verified external attendance (incl. walk-ins)">
                  <button type="button" onClick={() => handleSort('attendanceShareOfTotalPct')} className="inline-flex items-center justify-end hover:text-slate-900">
                    Att % (of Total) {renderSortIcon('attendanceShareOfTotalPct')}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button type="button" onClick={() => handleSort('cpaInr')} className="inline-flex items-center justify-end hover:text-slate-900">
                    CPA {renderSortIcon('cpaInr')}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button type="button" onClick={() => handleSort('leadToAttendPct')} className="inline-flex items-center justify-end hover:text-slate-900">
                    Lead→Att % {renderSortIcon('leadToAttendPct')}
                  </button>
                </th>
                {showSecondaryCols && (
                  <>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button type="button" onClick={() => handleSort('cplInr')} className="inline-flex items-center justify-end hover:text-slate-900">
                        CPL {renderSortIcon('cplInr')}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button type="button" onClick={() => handleSort('cprInr')} className="inline-flex items-center justify-end hover:text-slate-900">
                        CPR {renderSortIcon('cprInr')}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button type="button" onClick={() => handleSort('ctrPct')} className="inline-flex items-center justify-end hover:text-slate-900">
                        CTR {renderSortIcon('ctrPct')}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Stages (L→R / R→C / C→A)</th>
                    <th className="py-2.5 pr-5 pl-3 text-right whitespace-nowrap">Waitlist / Gate</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {sortedChannels.map((ch) => {
                const isSelected = analysis.selectedChannel === ch.channelName;
                return (
                  <tr
                    key={ch.channelName}
                    onClick={() =>
                      setSelectedChannel(isSelected ? null : ch.channelName)
                    }
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-[#1D4ED8]/5 hover:bg-[#1D4ED8]/10' : 'hover:bg-slate-50/80'
                    }`}
                  >
                    <td className="py-3 pl-5 pr-3 whitespace-nowrap">
                      <span className="font-medium text-slate-900">{ch.channelName}</span>
                      {ch.campaignCount > 1 && (
                        <span className="ml-1.5 text-[10px] text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                          {ch.campaignCount} cmp
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-slate-900 whitespace-nowrap">
                      {formatINR(ch.spendInr)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-slate-600 whitespace-nowrap">
                      {ch.spendSharePct.value !== null ? `${ch.spendSharePct.value.toFixed(2)}%` : 'Unavailable'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-slate-700 whitespace-nowrap">
                      {formatNumber(ch.identifiedLeads)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-slate-700 whitespace-nowrap">
                      {formatNumber(ch.registeredPeople)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-slate-700 whitespace-nowrap">
                      {formatNumber(ch.confirmedPeople)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num font-medium text-slate-900 whitespace-nowrap">
                      {formatNumber(ch.verifiedAttendees)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-slate-600 whitespace-nowrap">
                      {fmtRate(ch.attendanceShareOfTotalPct)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-slate-800 whitespace-nowrap">
                      {fmtCurrency2(ch.cpaInr.value)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-slate-700 whitespace-nowrap">
                      {fmtRate(ch.leadToAttendPct)}
                    </td>
                    {showSecondaryCols && (
                      <>
                        <td className="py-3 px-3 text-right font-mono-num text-slate-600 whitespace-nowrap">
                          {fmtCurrency2(ch.cplInr.value)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-num text-slate-600 whitespace-nowrap">
                          {fmtCurrency2(ch.cprInr.value)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-num text-slate-600 whitespace-nowrap">
                          {fmtRate(ch.ctrPct)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-num text-xs text-slate-600 whitespace-nowrap">
                          {fmtRate(ch.leadToRegPct, '%', 1)} / {fmtRate(ch.regToConfirmPct, '%', 1)} /{' '}
                          {fmtRate(ch.confirmToAttendPct, '%', 1)}
                        </td>
                        <td className="py-3 pr-5 pl-3 text-right font-mono-num text-xs text-slate-600 whitespace-nowrap">
                          {ch.waitlistedPeople} WL / {ch.unresolvedAttempts} gate
                        </td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="text-xs">
              <tr className="border-t border-slate-200 bg-slate-50 font-semibold text-slate-900">
                <td className="py-2.5 pl-5 pr-3 whitespace-nowrap">
                  Total Campaign-Attributed
                </td>
                <td className="py-2.5 px-3 text-right font-mono-num whitespace-nowrap">
                  {formatINR(analysis.supporting.eventNetSpendInr)}
                </td>
                <td className="py-2.5 px-3 text-right font-mono-num whitespace-nowrap">100.00%</td>
                <td className="py-2.5 px-3 text-right font-mono-num whitespace-nowrap">
                  {formatNumber(
                    analysis.channels.reduce((s, c) => s + c.identifiedLeads, 0)
                  )}
                </td>
                <td className="py-2.5 px-3 text-right font-mono-num whitespace-nowrap">
                  {formatNumber(
                    analysis.channels.reduce((s, c) => s + c.registeredPeople, 0)
                  )}
                </td>
                <td className="py-2.5 px-3 text-right font-mono-num whitespace-nowrap">
                  {formatNumber(
                    analysis.channels.reduce((s, c) => s + c.confirmedPeople, 0)
                  )}
                </td>
                <td className="py-2.5 px-3 text-right font-mono-num whitespace-nowrap">
                  {formatNumber(analysis.supporting.campaignAttributedVerifiedAttendance)}
                </td>
                <td className="py-2.5 px-3 text-right font-mono-num whitespace-nowrap">
                  {analysis.supporting.totalEventVerifiedAttendance > 0
                    ? `${(
                        (analysis.supporting.campaignAttributedVerifiedAttendance /
                          analysis.supporting.totalEventVerifiedAttendance) *
                        100
                      ).toFixed(2)}%`
                    : 'Unavailable'}
                </td>
                <td className="py-2.5 px-3 text-right font-mono-num whitespace-nowrap">
                  {analysis.supporting.campaignAttributedVerifiedAttendance > 0
                    ? fmtCurrency2(
                        analysis.supporting.eventNetSpendInr /
                          analysis.supporting.campaignAttributedVerifiedAttendance
                      )
                    : 'Unavailable'}
                </td>
                <td className="py-2.5 px-3 text-right font-mono-num whitespace-nowrap">
                  {analysis.channels.reduce((s, c) => s + c.identifiedLeads, 0) > 0 &&
                  analysis.eventStage !== 'pre_event'
                    ? `${(
                        (analysis.supporting.campaignAttributedVerifiedAttendance /
                          analysis.channels.reduce((s, c) => s + c.identifiedLeads, 0)) *
                        100
                      ).toFixed(2)}%`
                    : 'Unavailable'}
                </td>
                {showSecondaryCols && <td colSpan={5} className="py-2.5 px-3" />}
              </tr>
              <tr className="border-t border-slate-100 bg-slate-50/50 text-slate-600">
                <td className="py-2 pl-5 pr-3 whitespace-nowrap">
                  Unlinked Walk-ins (separate)
                </td>
                <td className="py-2 px-3 text-right font-mono-num">—</td>
                <td className="py-2 px-3 text-right font-mono-num">—</td>
                <td className="py-2 px-3 text-right font-mono-num">
                  {formatNumber(analysis.supporting.unlinkedIdentifiedPeople)}
                </td>
                <td className="py-2 px-3 text-right font-mono-num">—</td>
                <td className="py-2 px-3 text-right font-mono-num">—</td>
                <td className="py-2 px-3 text-right font-mono-num">
                  +{formatNumber(analysis.supporting.walkInVerifiedAttendees)}
                </td>
                <td className="py-2 px-3 text-right font-mono-num">
                  {analysis.supporting.totalEventVerifiedAttendance > 0
                    ? `${(
                        (analysis.supporting.walkInVerifiedAttendees /
                          analysis.supporting.totalEventVerifiedAttendance) *
                        100
                      ).toFixed(2)}%`
                    : 'Unavailable'}
                </td>
                <td className="py-2 px-3 text-right font-mono-num">—</td>
                <td className="py-2 px-3 text-right font-mono-num">—</td>
                {showSecondaryCols && <td colSpan={5} className="py-2 px-3" />}
              </tr>
              <tr className="border-t border-slate-200 bg-slate-100 font-semibold text-slate-900">
                <td className="py-2.5 pl-5 pr-3 whitespace-nowrap">
                  Overall Event Total (incl. walk-ins)
                </td>
                <td className="py-2.5 px-3 text-right font-mono-num whitespace-nowrap">
                  {formatINR(analysis.supporting.eventNetSpendInr)}
                </td>
                <td className="py-2.5 px-3 text-right font-mono-num whitespace-nowrap">100.00%</td>
                <td className="py-2.5 px-3 text-right font-mono-num whitespace-nowrap">
                  {formatNumber(analysis.supporting.identifiedExternalPeople)}
                </td>
                <td className="py-2.5 px-3 text-right font-mono-num whitespace-nowrap">
                  {formatNumber(analysis.leakage.totalRegisteredInScope)}
                </td>
                <td className="py-2.5 px-3 text-right font-mono-num whitespace-nowrap">
                  {formatNumber(analysis.leakage.currentlyConfirmed)}
                </td>
                <td className="py-2.5 px-3 text-right font-mono-num whitespace-nowrap">
                  {formatNumber(analysis.supporting.totalEventVerifiedAttendance)}
                </td>
                <td className="py-2.5 px-3 text-right font-mono-num whitespace-nowrap">100.00%</td>
                <td className="py-2.5 px-3 text-right font-mono-num whitespace-nowrap">
                  {analysis.supporting.totalEventVerifiedAttendance > 0
                    ? fmtCurrency2(
                        analysis.supporting.eventNetSpendInr /
                          analysis.supporting.totalEventVerifiedAttendance
                      )
                    : 'Unavailable'}
                </td>
                <td className="py-2.5 px-3 text-right font-mono-num whitespace-nowrap">—</td>
                {showSecondaryCols && <td colSpan={5} className="py-2.5 px-3" />}
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {/* Dynamic Performance Diagnosis (Deterministic Rules, No AI) */}
      <section className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Performance Diagnosis &amp; Investigation Signals (Deterministic)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Rule-based diagnostics computed directly from active records as of {analysis.asOfDate}; observations are separated from investigation hypotheses.
            </p>
          </div>
          <span className="text-[11px] font-medium text-slate-600 bg-slate-100 px-2 py-0.5 rounded self-start sm:self-auto">
            {insights.length} signal{insights.length === 1 ? '' : 's'}
          </span>
        </div>

        {insights.length === 0 ? (
          <div className="p-4 rounded border border-slate-200 bg-slate-50 text-xs text-slate-600">
            No notable cost, funnel, waitlist, admission, or target gaps triggered under current scope and cutoff.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {insights.map((ins) => {
              const style = insightAccent(ins.severity);
              const Icon = style.Icon;
              return (
                <article
                  key={ins.id}
                  className={`p-4 rounded-md border ${style.border} flex flex-col justify-between gap-2.5`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Icon className={`w-4 h-4 shrink-0 ${style.iconColor}`} />
                        <h4 className="text-xs font-semibold text-slate-900">
                          {ins.title}
                        </h4>
                      </div>
                      <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded shrink-0 ${style.badge}`}>
                        {ins.scopeLabel}
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-slate-800 leading-relaxed">
                      <strong>Observation:</strong> {ins.observation}
                    </p>
                    <p className="mt-1 text-[11px] font-mono-num text-slate-600">
                      <strong>Evidence:</strong> {ins.evidence}
                    </p>
                  </div>
                  <div className="pt-2 border-t border-slate-200/70 text-[11px] text-slate-600">
                    <strong>Suggested investigation:</strong> {ins.investigationSuggestion}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
