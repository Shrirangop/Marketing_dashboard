import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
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
import { DEFAULT_BENCHMARK_DATASET, HISTORICAL_AUDIT } from '../data/seedData';
import type {
  ActiveCampaignSummaryMetrics,
  HistoricalSnapshotMetrics,
  NormalizedWorkbookDataset,
} from '../types/dataFoundation';
import type {
  BenchmarkDataset,
  ChannelComputed,
  DashboardSummary,
  DatasetMode,
  FunnelStage,
  LiftDriver,
  NavView,
  OperationalAssumptions,
  VolunteerCohortSummary,
} from '../types/growth';
import {
  formatINR,
  formatNumber,
  formatSignedNumber,
} from '../utils/calculations';
import { HistoricalOverviewPanel } from './HistoricalOverviewPanel';

interface OverviewViewProps {
  datasetMode: DatasetMode;
  benchmarkDataset?: BenchmarkDataset;
  historicalDataset?: NormalizedWorkbookDataset;
  asOfDate?: string;
  onChangeAsOfDate?: (asOfDate: string) => void;
  historicalMetrics?: HistoricalSnapshotMetrics;
  activeCampaignSummary?: ActiveCampaignSummaryMetrics;
  summary: DashboardSummary;
  channels: ChannelComputed[];
  funnel: FunnelStage[];
  liftBreakdown: LiftDriver[];
  volunteerSummary: VolunteerCohortSummary;
  operationalAssumptions: OperationalAssumptions;
  onNavigate: (view: NavView) => void;
}

type SortKey = 'id' | 'currentSpend' | 'projectedAttendees' | 'modelCredit' | 'projectedCpa' | 'spendSharePct';

const FUNNEL_BAR_COLORS = ['#94A3B8', '#64748B', '#3B82F6', '#1D4ED8'];

export function OverviewView({
  datasetMode,
  benchmarkDataset = DEFAULT_BENCHMARK_DATASET,
  historicalDataset,
  asOfDate,
  onChangeAsOfDate,
  historicalMetrics,
  activeCampaignSummary,
  summary,
  channels,
  funnel,
  liftBreakdown,
  volunteerSummary,
  operationalAssumptions,
  onNavigate,
}: OverviewViewProps) {
  const [sortKey, setSortKey] = useState<SortKey>('id');
  const [sortAsc, setSortAsc] = useState<boolean>(true);
  const [selectedStageIndex, setSelectedStageIndex] = useState<number>(3);

  const isPlan = datasetMode === 'plan_2026';

  const sortedChannels = useMemo(() => {
    const copy = [...channels];
    copy.sort((a, b) => {
      const valA = a[sortKey] ?? Number.MAX_SAFE_INTEGER;
      const valB = b[sortKey] ?? Number.MAX_SAFE_INTEGER;
      if (typeof valA === 'string' && typeof valB === 'string') {
        return sortAsc ? valA.localeCompare(valB) : valB.localeCompare(valA);
      }
      return sortAsc ? Number(valA) - Number(valB) : Number(valB) - Number(valA);
    });
    return copy;
  }, [channels, sortKey, sortAsc]);

  if (!isPlan && historicalDataset) {
    return (
      <HistoricalOverviewPanel
        dataset={historicalDataset}
        asOfDate={
          asOfDate ??
          historicalMetrics?.asOfDate ??
          historicalDataset.event.history_end.slice(0, 10)
        }
        onChangeAsOfDate={onChangeAsOfDate ?? (() => {})}
      />
    );
  }
  const isDefaultProject = benchmarkDataset.id === DEFAULT_BENCHMARK_DATASET.id;

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(key);
      setSortAsc(key === 'id' || key === 'projectedCpa');
    }
  };

  const activeStage = funnel[selectedStageIndex] ?? funnel[funnel.length - 1];

  const totalChannelSpend = channels.reduce((s, c) => s + c.currentSpend, 0);
  const totalChannelAtt = channels.reduce((s, c) => s + c.projectedAttendees, 0);
  const totalModelCredit = channels.reduce((s, c) => s + c.modelCredit, 0);
  const histRegTotal = benchmarkDataset.channels.reduce(
    (s, c) => s + c.histAttendees,
    0
  );
  const histTotalAttendees = histRegTotal + benchmarkDataset.histWalkIns;

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) {
      return <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 inline ml-1" />;
    }
    return sortAsc ? (
      <ArrowUp className="w-3.5 h-3.5 text-[#1D4ED8] inline ml-1" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-[#1D4ED8] inline ml-1" />
    );
  };

  return (
    <div className="space-y-6">
      {/* Context strip */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-200">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">
            {isPlan
              ? isDefaultProject
                ? 'Mumbai 2026 Growth Plan'
                : `${benchmarkDataset.name} — Active Growth Plan`
              : `${historicalMetrics?.eventName ?? benchmarkDataset.name} Historical Baseline`}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {isPlan ? (
              <>
                Targets: {formatNumber(summary.baseTarget)} Base /{' '}
                {formatNumber(summary.stretchTarget)} Stretch ·{' '}
                {formatINR(summary.marketingBudgetCap)} marketing +{' '}
                {formatINR(summary.operationalReserve)} operational reserve ·{' '}
                {summary.venueCapacity !== null
                  ? `Venue cap ${formatNumber(summary.venueCapacity)}`
                  : 'Venue capacity not established'}
                {activeCampaignSummary && (
                  <>
                    {' '}
                    · Active records:{' '}
                    <span className="font-medium text-[#B45309]">
                      {activeCampaignSummary.isSimulated ? 'Simulated Active' : 'Observed'}
                    </span>{' '}
                    ({formatINR(activeCampaignSummary.netMarketingSpendInr)} spent,{' '}
                    {formatNumber(activeCampaignSummary.campaignIdentifiedExternalPeople)} leads){' '}
                    <button
                      type="button"
                      onClick={() => onNavigate('campaigns')}
                      className="text-[#1D4ED8] font-medium hover:underline"
                    >
                      Manage Campaigns →
                    </button>
                  </>
                )}
              </>
            ) : (
              <>
                Event Dates: {benchmarkDataset.eventDates} · As of{' '}
                {historicalMetrics?.asOfDate ?? 'End of History'} ·{' '}
                {historicalMetrics?.provenance === 'supplied_historical_synthetic'
                  ? 'Supplied Historical Reference'
                  : 'Imported Workbook'}{' '}
                · {benchmarkDataset.channels.length} channels
              </>
            )}
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs text-slate-500 shrink-0">
          <span>
            Provenance:{' '}
            <span className="font-medium text-[#15803D]">
              {historicalMetrics?.provenance === 'supplied_historical_synthetic'
                ? 'Sourced (Historical Reference)'
                : 'Sourced'}
            </span>
            {' / '}
            <span className="font-medium text-[#B45309]">
              {activeCampaignSummary?.isSimulated ? 'Simulated & Model/Assumed' : 'Model/Assumed'}
            </span>
          </span>
        </div>
      </div>

      {/* Primary KPI Strip + Live Campaign Actuals */}
      <section aria-label="2026 Planning Model Forecast and Live Campaign Actuals" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-700">
              {isPlan ? '2026 Planning Model (assumption-based forecast)' : 'Historical Baseline KPIs'}
            </h3>
            {isPlan && (
              <span className="px-2 py-0.5 text-[11px] font-medium rounded bg-amber-50 text-[#B45309] border border-amber-200">
                2026 Planning Model (assumption-based forecast)
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
          <div
            aria-label="Key Performance Indicators"
            className={`${
              isPlan && activeCampaignSummary ? 'xl:col-span-9' : 'xl:col-span-12'
            } grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4`}
          >
        {/* KPI 1: Attendees */}
        <div className="bg-white border border-slate-200 rounded-md p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">
              {isPlan ? 'Deliverable Attendees' : 'Verified Attendees'}
            </span>
            <span
              className={`text-[11px] font-medium ${
                isPlan ? 'text-[#B45309]' : 'text-[#15803D]'
              }`}
            >
              {isPlan ? 'Model/Assumed' : 'Sourced'}
            </span>
          </div>
          <div
            className="mt-2 font-mono-num text-2xl font-semibold text-slate-900"
            title={`Exact computed: ${summary.attendees.toFixed(2)}`}
          >
            {formatNumber(summary.attendees)}
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 text-xs text-slate-500 space-y-1">
            {isPlan ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate">vs Base ({formatNumber(summary.baseTarget)})</span>
                  <span
                    className={`font-mono-num font-medium whitespace-nowrap shrink-0 ${
                      summary.deltaVsBaseTarget >= 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'
                    }`}
                  >
                    {formatSignedNumber(summary.deltaVsBaseTarget, 1)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate">vs Stretch ({formatNumber(summary.stretchTarget)})</span>
                  <span
                    className={`font-mono-num font-medium whitespace-nowrap shrink-0 ${
                      summary.deltaVsStretchTarget >= 0 ? 'text-[#15803D]' : 'text-slate-600'
                    }`}
                  >
                    {formatSignedNumber(summary.deltaVsStretchTarget, 1)}
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate">
                    {historicalMetrics?.activeTarget
                      ? `vs Target (${formatNumber(historicalMetrics.activeTarget.unique_external_visitors_goal)})`
                      : 'Target'}
                  </span>
                  <span className="font-mono-num font-medium text-[#B45309] whitespace-nowrap shrink-0">
                    {historicalMetrics?.activeTarget
                      ? formatSignedNumber(
                          summary.attendees -
                            historicalMetrics.activeTarget.unique_external_visitors_goal
                        )
                      : 'Unavailable'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate">Reg / Walk-in</span>
                  <span className="font-mono-num text-slate-700 whitespace-nowrap shrink-0">
                    {formatNumber(summary.registeredAttendees)} /{' '}
                    {formatNumber(summary.walkInAttendees)}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* KPI 2: Budget Used */}
        <div className="bg-white border border-slate-200 rounded-md p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 truncate">
              {isPlan ? 'Planning Budget' : `Net Spend (${historicalMetrics?.asOfDate ?? 'Hist'})`}
            </span>
            <span className="font-mono-num text-[11px] text-slate-500 whitespace-nowrap shrink-0">
              {isPlan
                ? `Plan ${formatINR(summary.totalBudgetCap)}`
                : historicalMetrics?.activeTarget
                ? `Cap ${formatINR(historicalMetrics.activeTarget.marketing_budget_inr)}`
                : 'Cap Unavailable'}
            </span>
          </div>
          <div className="mt-2 font-mono-num text-2xl font-semibold text-slate-900 whitespace-nowrap">
            {formatINR(summary.totalBudgetUsed)}
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 text-xs text-slate-500 space-y-1">
            {isPlan ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate">Allocated Mktg</span>
                  <span className="font-mono-num font-medium text-slate-700 whitespace-nowrap shrink-0">
                    {formatINR(summary.marketingSpend)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate">
                    {summary.marketingBudgetRemaining > 0 ? 'Unallocated' : 'Ops Reserve'}
                  </span>
                  <span className="font-mono-num text-slate-700 whitespace-nowrap shrink-0">
                    {summary.marketingBudgetRemaining > 0
                      ? formatINR(summary.marketingBudgetRemaining)
                      : formatINR(summary.operationalReserve)}
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate">vs Active Target Cap</span>
                  <span className="font-mono-num font-medium text-[#15803D] whitespace-nowrap shrink-0">
                    {historicalMetrics?.activeTarget
                      ? `${formatSignedNumber(
                          summary.totalBudgetUsed -
                            historicalMetrics.activeTarget.marketing_budget_inr
                        )} INR`
                      : 'Unavailable'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate">Reported Reach (Sum)</span>
                  <span className="font-mono-num text-slate-700 whitespace-nowrap shrink-0">
                    {historicalMetrics
                      ? formatNumber(historicalMetrics.reportedReachSum)
                      : 'N/A'}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* KPI 3: Blended CPA */}
        <div className="bg-white border border-slate-200 rounded-md p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 truncate">Total-Budget CPA</span>
            <span className="font-mono-num text-[11px] text-slate-500 whitespace-nowrap shrink-0">
              Target ≤ ₹115
            </span>
          </div>
          <div className="mt-2 font-mono-num text-2xl font-semibold text-slate-900 whitespace-nowrap">
            {formatINR(summary.blendedCpa)}
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 text-xs text-slate-500 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate">Marketing-Only</span>
              <span className="font-mono-num text-slate-700 whitespace-nowrap shrink-0">
                {formatINR(summary.marketingOnlyCpa)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="truncate">vs 2025 (₹134)</span>
              <span
                className={`font-mono-num font-medium whitespace-nowrap shrink-0 ${
                  summary.blendedCpa !== null && summary.blendedCpa <= 134
                    ? 'text-[#15803D]'
                    : 'text-[#B91C1C]'
                }`}
              >
                {summary.blendedCpa === null
                  ? 'N/A'
                  : Math.round(summary.blendedCpa) === 134
                  ? 'Baseline'
                  : `${summary.blendedCpa < 134 ? '-' : '+'}${formatINR(
                      Math.abs(summary.blendedCpa - 134)
                    )}`}
              </span>
            </div>
          </div>
        </div>

        {/* KPI 4: Funnel Conversion Rate */}
        <div className="bg-white border border-slate-200 rounded-md p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 truncate">
              Campaign Funnel
            </span>
            <span className="text-[11px] text-slate-500 whitespace-nowrap shrink-0">
              Leads → Verified
            </span>
          </div>
          <div className="mt-2 font-mono-num text-2xl font-semibold text-slate-900 whitespace-nowrap">
            {summary.funnelConversionRate.toFixed(1)}%
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 text-xs text-slate-500 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate">Confirmed Check-in</span>
              <span className="font-mono-num text-slate-700 whitespace-nowrap shrink-0">
                {summary.registeredShowUpRate.toFixed(1)}%
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="truncate">Separate Walk-ins</span>
              <span className="font-mono-num text-slate-700 whitespace-nowrap shrink-0">
                +{formatNumber(summary.walkInAttendees)}
              </span>
            </div>
          </div>
        </div>

        {/* KPI 5: Execution Task Completion */}
        <div className="bg-white border border-slate-200 rounded-md p-4 flex flex-col justify-between sm:col-span-2 xl:col-span-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">
              Task Completion
            </span>
            <button
              type="button"
              onClick={() => onNavigate('tasks')}
              className="text-xs font-medium text-[#1D4ED8] hover:underline whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
            >
              View tasks
            </button>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono-num text-2xl font-semibold text-slate-900">
              {summary.taskCompletionPct}%
            </span>
            <span className="font-mono-num text-xs text-slate-500">
              {summary.completedTasks}/{summary.totalTasks} done
            </span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100">
            <div
              className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden"
              role="progressbar"
              aria-valuenow={summary.taskCompletionPct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Execution task completion percentage"
            >
              <div
                className="h-full bg-[#1D4ED8] transition-all duration-200"
                style={{ width: `${summary.taskCompletionPct}%` }}
              />
            </div>
            <p className="mt-1.5 text-xs text-slate-500">
              Updates live from Execution Tracker
            </p>
          </div>
        </div>
          </div>

          {isPlan && activeCampaignSummary && (
            <aside
              aria-label="Live campaign actuals"
              className="xl:col-span-3 bg-white border border-slate-200 rounded-md p-4 flex flex-col justify-between"
            >
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <span className="text-xs font-semibold text-slate-900">
                  Live campaign actuals
                </span>
                <span className="text-[11px] font-medium text-[#B45309]">
                  {activeCampaignSummary.isSimulated ? 'Simulated' : 'Observed'}
                </span>
              </div>
              <dl className="mt-2.5 grid grid-cols-2 sm:grid-cols-5 xl:grid-cols-2 gap-x-3 gap-y-2 text-xs">
                <div>
                  <dt className="text-[11px] text-slate-500">Actual Spend</dt>
                  <dd className="font-mono-num font-semibold text-slate-900">
                    {formatINR(activeCampaignSummary.netMarketingSpendInr)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500">Leads</dt>
                  <dd className="font-mono-num font-semibold text-slate-900">
                    {formatNumber(activeCampaignSummary.campaignIdentifiedExternalPeople)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500">Registrations</dt>
                  <dd className="font-mono-num font-semibold text-slate-900">
                    {formatNumber(activeCampaignSummary.uniqueRegisteredExternalPeople)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500">Confirmations</dt>
                  <dd className="font-mono-num font-semibold text-slate-900">
                    {formatNumber(activeCampaignSummary.currentlyConfirmedExternalPeople)}
                  </dd>
                </div>
                <div className="col-span-2 sm:col-span-1 xl:col-span-2">
                  <dt className="text-[11px] text-slate-500">CPR</dt>
                  <dd className="font-mono-num font-semibold text-slate-900">
                    {activeCampaignSummary.uniqueRegisteredExternalPeople > 0
                      ? formatINR(
                          activeCampaignSummary.netMarketingSpendInr /
                            activeCampaignSummary.uniqueRegisteredExternalPeople
                        )
                      : 'Unavailable'}
                  </dd>
                </div>
              </dl>
              <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px]">
                <span className="text-slate-500">Updates from Campaigns</span>
                <button
                  type="button"
                  onClick={() => onNavigate('campaigns')}
                  className="text-[#1D4ED8] font-medium hover:underline"
                >
                  Edit →
                </button>
              </div>
            </aside>
          )}
        </div>
      </section>

      {/* Analytical Split: Funnel Chart + Lift Bridge / Historical Audit */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Interactive Funnel Bar/Step Chart */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-md p-5 flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Campaign Registration-to-Check-in Funnel (Excl. Walk-ins)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Unique campaign leads → registrations → confirmations → registered verified (+ {formatNumber(summary.walkInAttendees)} walk-ins separate)
              </p>
            </div>
            <span
              className={`text-xs font-medium shrink-0 ${
                isPlan ? 'text-[#B45309]' : 'text-[#15803D]'
              }`}
            >
              {isPlan ? '2026 Planning Model (assumption-based forecast)' : 'Sourced (2025 Actuals)'}
            </span>
          </div>

          {/* Recharts Bar Chart */}
          <div className="h-64 w-full mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={funnel}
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
                    const item = payload[0].payload as FunnelStage;
                    return (
                      <div className="bg-white border border-slate-200 rounded-md shadow-md p-3 text-xs max-w-xs">
                        <div className="font-semibold text-slate-900">{item.stage}</div>
                        <div className="mt-1 font-mono-num text-sm font-semibold text-[#1D4ED8]">
                          {formatNumber(item.count)} people
                        </div>
                        <div className="mt-1 text-slate-600">
                          {item.conversionFromTop}% of Campaign Leads · {item.stepConversion}% step retention
                        </div>
                        <div className="mt-1 text-slate-500">{item.detail}</div>
                      </div>
                    );
                  }}
                />
                <Bar
                  dataKey="count"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={68}
                  isAnimationActive={false}
                >
                  {funnel.map((entry, idx) => (
                    <Cell
                      key={entry.stage}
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

          {/* Interactive Step Selector Strip */}
          <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-2">
            {funnel.map((stage, idx) => {
              const isSelected = idx === selectedStageIndex;
              return (
                <button
                  key={stage.stage}
                  type="button"
                  onClick={() => setSelectedStageIndex(idx)}
                  className={`text-left px-3 py-2 rounded border transition-colors focus-visible:outline-2 focus-visible:outline-[#1D4ED8] ${
                    isSelected
                      ? 'border-[#1D4ED8] bg-[#1D4ED8]/5'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-[11px] text-slate-500 truncate">{stage.stage}</div>
                  <div className="mt-0.5 flex items-baseline justify-between gap-1">
                    <span className="font-mono-num text-sm font-semibold text-slate-900">
                      {formatNumber(stage.count)}
                    </span>
                    <span className="font-mono-num text-[11px] text-slate-500">
                      {stage.conversionFromTop}%
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {activeStage && (
            <div className="mt-3 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-3 py-2 rounded">
              <span>
                <strong className="font-medium text-slate-900">{activeStage.stage}:</strong>{' '}
                {activeStage.detail}
              </span>
              <span className="font-mono-num text-slate-500">
                Step retention {activeStage.stepConversion}%
              </span>
            </div>
          )}

          {isPlan && (
            <div className="mt-2 text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2 px-1">
              <span>
                Walk-ins: <strong className="font-mono-num text-slate-700">{formatNumber(summary.walkInAttendees)}</strong> ·{' '}
                Total Demand: <strong className="font-mono-num text-slate-700">{formatNumber(summary.demandAttendees, 1)}</strong> ·{' '}
                {summary.venueCapacity !== null
                  ? `Venue Cap ${formatNumber(summary.venueCapacity)} (Deliverable: ${formatNumber(summary.attendees, 1)}, Excess: ${formatNumber(summary.excessDemand, 1)})`
                  : 'Venue capacity not established'}
              </span>
              {operationalAssumptions.estimatedUniqueReach !== null && (
                <span>
                  Reach assumption: <strong className="font-mono-num text-slate-700">{formatNumber(operationalAssumptions.estimatedUniqueReach)}</strong> (unmodelled)
                </span>
              )}
            </div>
          )}
        </div>

        {/* Right Panel: Incremental Lift Breakdown (2026) OR Historical Baseline Audit (2025) */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-md p-5 flex flex-col justify-between">
          {isPlan ? (
            <>
              <div>
                <div className="flex items-start justify-between gap-2 pb-4 border-b border-slate-100">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900">
                      Sequential Lift Bridge ({formatNumber(histTotalAttendees)} → {formatNumber(summary.attendees, 1)})
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {formatSignedNumber(summary.deltaVsHistorical, 1)} net attendees vs historical baseline
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('simulator')}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
                  >
                    Simulate
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="mt-4 divide-y divide-slate-100">
                  {liftBreakdown.map((driver) => {
                    const barWidthPct = Math.min(
                      100,
                      Math.max(4, Math.round((Math.abs(driver.attendees) / 420) * 100))
                    );
                    return (
                      <div key={driver.id} className="py-2.5 first:pt-0">
                        <div className="flex items-start justify-between gap-3 text-xs">
                          <span className="text-slate-700 font-medium leading-snug">
                            {driver.label}
                          </span>
                          <span
                            className={`font-mono-num font-semibold shrink-0 ${
                              driver.attendees > 0
                                ? 'text-[#15803D]'
                                : driver.attendees < 0
                                ? 'text-[#B91C1C]'
                                : 'text-slate-500'
                            }`}
                          >
                            {formatSignedNumber(driver.attendees, 1)}
                          </span>
                        </div>
                        {driver.subComponents && (
                          <div className="mt-0.5 text-[11px] text-slate-500 font-mono-num">
                            {driver.subComponents
                              .map((s) => `${s.label}: ${formatSignedNumber(s.attendees, 1)}`)
                              .join(' · ')}
                          </div>
                        )}
                        <div className="mt-1.5 flex items-center gap-2">
                          <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                driver.category === 'budget_model'
                                  ? 'bg-[#1D4ED8]'
                                  : driver.category === 'cap' || driver.category === 'capacity'
                                  ? 'bg-[#B45309]'
                                  : 'bg-slate-500'
                              }`}
                              style={{ width: `${barWidthPct}%` }}
                            />
                          </div>
                          <span className="text-[11px] text-slate-400 whitespace-nowrap">
                            {driver.provenance}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-200 flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700">
                  Total Net Lift vs Baseline ({formatNumber(histTotalAttendees)})
                </span>
                <span className="font-mono-num text-sm font-semibold text-slate-900">
                  {formatSignedNumber(summary.deltaVsHistorical, 1)} → {formatNumber(summary.attendees, 1)}
                </span>
              </div>
            </>
          ) : (
            <div className="flex flex-col justify-between h-full space-y-5">
              <div>
                <div className="pb-4 border-b border-slate-100">
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    2025 Target Revisions &amp; Gate Audit
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Verified diagnostics from CampusFest 2025 ({HISTORICAL_AUDIT.eventDates})
                  </p>
                </div>

                {/* Target Revision Log */}
                <div className="mt-4">
                  <div className="text-xs font-medium text-slate-700 mb-2">
                    Plan vs. Actual Progression
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded">
                    {HISTORICAL_AUDIT.targetRevisions.map((rev) => (
                      <div
                        key={rev.date}
                        className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <div className="font-medium text-slate-800">{rev.label}</div>
                          <div className="text-[11px] text-slate-500">{rev.date}</div>
                        </div>
                        <div className="text-right font-mono-num">
                          <div className="font-semibold text-slate-900">
                            {formatNumber(rev.attendees)} att.
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {formatINR(rev.budget)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Gate Incident Finding */}
                <div className="mt-4 p-3.5 rounded border border-amber-200 bg-amber-50/50">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">
                      Gate Scanner Burst Incident
                    </span>
                    <span className="text-[11px] font-medium text-[#15803D]">Sourced</span>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-700 leading-relaxed">
                    <strong className="font-mono-num">60</strong> Campus Ambassador registrants failed gate checks across two 1-minute bursts, inflating the apparent no-show rate to{' '}
                    <strong className="font-mono-num text-[#B91C1C]">18.8%</strong> versus{' '}
                    <strong className="font-mono-num text-[#15803D]">~6.3%</strong> true no-show.
                  </p>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 text-xs text-slate-500">
                Registration status breakdown: <span className="font-mono-num text-slate-700">2,500</span> confirmed ·{' '}
                <span className="font-mono-num text-slate-700">183</span> cancelled ·{' '}
                <span className="font-mono-num text-slate-700">88</span> waitlisted ·{' '}
                <span className="font-mono-num text-slate-700">29</span> interested.
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Channel Performance Table */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Channel Performance Breakdown
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {isPlan
                ? 'Active Mumbai 2026 allocation showing both physical acquisition cohorts and halo-adjusted model credit'
                : 'CampusFest 2025 verified spend and registered attendees across 7 channels'}
            </p>
          </div>
          {isPlan && (
            <button
              type="button"
              onClick={() => onNavigate('simulator')}
              className="self-start sm:self-auto px-3 py-1.5 text-xs font-medium text-[#1D4ED8] border border-[#1D4ED8]/30 bg-[#1D4ED8]/5 hover:bg-[#1D4ED8]/10 rounded-md transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
            >
              Adjust Budgets in Simulator
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
                <th className="py-2.5 pl-5 pr-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('id')}
                    className="inline-flex items-center hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
                  >
                    Channel {renderSortIcon('id')}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('currentSpend')}
                    className="inline-flex items-center justify-end hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
                  >
                    {isPlan ? '2026 Budget' : '2025 Spend'} {renderSortIcon('currentSpend')}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('spendSharePct')}
                    className="inline-flex items-center justify-end hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
                  >
                    Mix % {renderSortIcon('spendSharePct')}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('projectedAttendees')}
                    className="inline-flex items-center justify-end hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
                  >
                    {isPlan ? 'Physical Cohort' : 'Verified Att.'}{' '}
                    {renderSortIcon('projectedAttendees')}
                  </button>
                </th>
                {isPlan && (
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort('modelCredit')}
                      className="inline-flex items-center justify-end hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
                    >
                      Model Credit {renderSortIcon('modelCredit')}
                    </button>
                  </th>
                )}
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('projectedCpa')}
                    className="inline-flex items-center justify-end hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
                  >
                    CPA {renderSortIcon('projectedCpa')}
                  </button>
                </th>
                {isPlan && (
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">
                    MR / ₹1k
                  </th>
                )}
                <th className="py-2.5 px-3 whitespace-nowrap">Constraints</th>
                <th className="py-2.5 pl-3 pr-5 text-right whitespace-nowrap">
                  Provenance
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {sortedChannels.map((ch) => (
                <tr key={ch.id} className="hover:bg-slate-50/80 transition-colors">
                  <td className="py-3 pl-5 pr-3 whitespace-nowrap">
                    <span className="font-mono-num text-xs text-slate-400 mr-2">
                      {ch.id}
                    </span>
                    <span className="font-medium text-slate-900">{ch.name}</span>
                  </td>
                  <td className="py-3 px-3 text-right font-mono-num text-slate-900 whitespace-nowrap">
                    {formatINR(ch.currentSpend)}
                    {isPlan && (
                      <span className="ml-1.5 text-xs text-slate-400">
                        ({ch.multiplierVsHist.toFixed(2)}x)
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-num text-slate-600 whitespace-nowrap">
                    {ch.spendSharePct.toFixed(1)}%
                  </td>
                  <td className="py-3 px-3 text-right font-mono-num font-medium text-slate-900 whitespace-nowrap">
                    {formatNumber(ch.projectedAttendees, isPlan ? 1 : 0)}
                  </td>
                  {isPlan && (
                    <td className="py-3 px-3 text-right font-mono-num text-slate-600 whitespace-nowrap">
                      {formatNumber(ch.modelCredit, 1)}
                    </td>
                  )}
                  <td className="py-3 px-3 text-right font-mono-num text-slate-800 whitespace-nowrap">
                    {formatINR(ch.projectedCpa)}
                  </td>
                  {isPlan && (
                    <td className="py-3 px-3 text-right font-mono-num text-xs text-slate-600 whitespace-nowrap">
                      +{ch.marginalReturnPer1k.toFixed(2)}
                    </td>
                  )}
                  <td className="py-3 px-3 text-xs text-slate-600 whitespace-nowrap">
                    {isPlan ? (
                      <>
                        {ch.atFloor ? '0.75x floor' : ch.atCeiling ? '2.0x cap' : ch.guardrailLabel}
                        {ch.leadCapBinding && ' · Lead cap'}
                      </>
                    ) : (
                      ch.guardrailLabel
                    )}
                  </td>
                  <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                    <span
                      className={`font-mono-num text-xs font-medium ${
                        ch.provenance === 'Sourced'
                          ? 'text-[#15803D]'
                          : 'text-[#B45309]'
                      }`}
                    >
                      {ch.provenance}
                    </span>
                  </td>
                </tr>
              ))}
              {isPlan && volunteerSummary.enabled && (
                <tr className="bg-slate-50/40 text-sm">
                  <td className="py-2.5 pl-5 pr-3 whitespace-nowrap text-slate-700">
                    <span className="font-mono-num text-xs text-slate-400 mr-2">VOL</span>
                    <span className="font-medium">Unpaid Volunteers (C01 cohort)</span>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-slate-500 whitespace-nowrap">
                    Shared reserve
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-slate-400">—</td>
                  <td className="py-2.5 px-3 text-right font-mono-num font-medium text-[#15803D] whitespace-nowrap">
                    +{formatNumber(volunteerSummary.verifiedAttendees, 1)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-slate-400">—</td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-slate-400">—</td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-slate-400">—</td>
                  <td className="py-2.5 px-3 text-xs text-slate-500 whitespace-nowrap">
                    {volunteerSummary.activeCount} active · {formatNumber(volunteerSummary.realisedNetLeads, 1)} net leads
                  </td>
                  <td className="py-2.5 pl-3 pr-5 text-right whitespace-nowrap">
                    <span className="font-mono-num text-xs font-medium text-[#B45309]">
                      Model/Assumed
                    </span>
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900">
                <td className="py-3 pl-5 pr-3 whitespace-nowrap">
                  {isPlan
                    ? 'Registered Total (Excl. Walk-ins)'
                    : 'Channel Total (Excl. Walk-ins)'}
                </td>
                <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">
                  {formatINR(totalChannelSpend)}
                </td>
                <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">
                  100.0%
                </td>
                <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">
                  {formatNumber(
                    totalChannelAtt + (isPlan ? volunteerSummary.verifiedAttendees : 0),
                    isPlan ? 1 : 0
                  )}
                </td>
                {isPlan && (
                  <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">
                    {formatNumber(totalModelCredit, 1)}
                  </td>
                )}
                <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">
                  {formatINR(
                    totalChannelAtt + (isPlan ? volunteerSummary.verifiedAttendees : 0) > 0
                      ? totalChannelSpend /
                          (totalChannelAtt + (isPlan ? volunteerSummary.verifiedAttendees : 0))
                      : null
                  )}
                </td>
                {isPlan && (
                  <td className="py-3 px-3 text-right font-mono-num text-[#15803D] whitespace-nowrap">
                    {formatSignedNumber(
                      totalChannelAtt +
                        (isPlan ? volunteerSummary.verifiedAttendees : 0) -
                        histRegTotal,
                      1
                    )}
                  </td>
                )}
                <td className="py-3 px-3 text-slate-500 font-normal whitespace-nowrap">
                  {isPlan
                    ? `+${formatNumber(summary.walkInAttendees)} walk-ins`
                    : `+${benchmarkDataset.histWalkIns} walk-ins`}
                </td>
                <td className="py-3 pl-3 pr-5 text-right font-mono-num whitespace-nowrap">
                  <span className={isPlan ? 'text-[#B45309]' : 'text-[#15803D]'}>
                    {isPlan ? 'Model/Assumed' : 'Sourced'}
                  </span>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    </div>
  );
}
