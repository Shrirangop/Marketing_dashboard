import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Lock,
  RotateCcw,
  Sparkles,
  Unlock,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BUDGET_CONSTANTS,
  DEFAULT_BENCHMARK_DATASET,
  createDefaultBudgetSettings,
  createOperationalPreset,
} from '../data/seedData';
import type {
  BudgetModelSettings,
  ChannelComputed,
  DashboardSummary,
  DatasetMode,
  HaloSensitivityRow,
  OperationalAssumptions,
  OptimisationResult,
  PlannerMode,
  TargetBasis,
  VolunteerCohortSummary,
} from '../types/growth';
import {
  formatINR,
  formatNumber,
  formatSignedNumber,
  isOperationalModifiedFromPreset,
  redistributeManualAllocation,
  solveOptimalAllocation,
  solveTargetLedBudget,
  validateBudgetInputs,
  validateHaloPct,
  validateOperationalAssumptions,
} from '../utils/calculations';

interface BudgetSimulatorViewProps {
  datasetMode: DatasetMode;
  onSwitchToPlan: () => void;
  channelBudgets: Record<string, number>;
  budgetSettings: BudgetModelSettings;
  operationalAssumptions: OperationalAssumptions;
  planChannels: ChannelComputed[];
  planSummary: DashboardSummary;
  optimisation: OptimisationResult;
  haloSensitivity: HaloSensitivityRow[];
  volunteerSummary: VolunteerCohortSummary;
  onUpdateBudgets: (budgets: Record<string, number>) => void;
  onUpdateBudgetSettings: (next: BudgetModelSettings, reoptimise?: boolean) => void;
  onUpdateOperationalAssumptions: (next: OperationalAssumptions, reoptimise?: boolean) => void;
}

export function BudgetSimulatorView({
  datasetMode,
  onSwitchToPlan,
  channelBudgets,
  budgetSettings,
  operationalAssumptions,
  planChannels,
  planSummary,
  optimisation,
  haloSensitivity,
  volunteerSummary,
  onUpdateBudgets,
  onUpdateBudgetSettings,
  onUpdateOperationalAssumptions,
}: BudgetSimulatorViewProps) {
  const [feedbackNote, setFeedbackNote] = useState<string | null>(null);
  const [leversExpanded, setLeversExpanded] = useState(true);
  const [capsExpanded, setCapsExpanded] = useState(false);

  const marketingCap = Math.max(0, budgetSettings.totalBudget - budgetSettings.reserve);
  const marketingUsed = planSummary.marketingSpend;
  const marketingDiff = marketingCap - marketingUsed;
  const utilizationPct =
    marketingCap > 0 ? Math.min(100, Math.round((marketingUsed / marketingCap) * 100)) : 0;

  const budgetCheck = useMemo(
    () => validateBudgetInputs(budgetSettings.totalBudget, budgetSettings.reserve),
    [budgetSettings.totalBudget, budgetSettings.reserve]
  );
  const haloCheck = useMemo(
    () => validateHaloPct(budgetSettings.haloPct),
    [budgetSettings.haloPct]
  );
  const opsValidation = useMemo(
    () => validateOperationalAssumptions(operationalAssumptions),
    [operationalAssumptions]
  );

  const targetResult = useMemo(() => {
    if (budgetSettings.mode !== 'target_led') return null;
    return solveTargetLedBudget({
      dataset: DEFAULT_BENCHMARK_DATASET,
      targetAttendance: budgetSettings.targetAttendance,
      targetBasis: budgetSettings.targetBasis,
      reserve: budgetSettings.reserve,
      haloPct: budgetSettings.haloPct,
      elasticities: budgetSettings.elasticities,
      lockedChannels: budgetSettings.lockedChannels,
      currentAllocations: channelBudgets,
      ops: operationalAssumptions,
    });
  }, [budgetSettings, channelBudgets, operationalAssumptions]);

  const isCustomOps = useMemo(() => {
    if (operationalAssumptions.preset === 'custom') return true;
    return isOperationalModifiedFromPreset(operationalAssumptions, operationalAssumptions.preset);
  }, [operationalAssumptions]);

  const handleChannelChange = (channelId: string, rawValue: number) => {
    const result = redistributeManualAllocation({
      dataset: DEFAULT_BENCHMARK_DATASET,
      currentBudgets: channelBudgets,
      channelId,
      requestedSpend: rawValue,
      marketingBudget: marketingCap,
      lockedChannels: budgetSettings.lockedChannels,
    });

    if (!result.accepted) {
      setFeedbackNote(result.reason ?? 'Allocation rejected by guardrail constraints.');
      return;
    }

    onUpdateBudgets(result.budgets);
    if (result.rebalancedAmount > 0) {
      setFeedbackNote(
        `Redistributed ${formatINR(result.rebalancedAmount)} across unlocked channels within 0.75x–2.0x bounds.`
      );
    } else {
      setFeedbackNote(null);
    }
  };

  const handleToggleLock = (channelId: string) => {
    const nextLocked = {
      ...budgetSettings.lockedChannels,
      [channelId]: !budgetSettings.lockedChannels[channelId],
    };
    onUpdateBudgetSettings({ ...budgetSettings, lockedChannels: nextLocked }, false);
  };

  const handleRestoreOptimal = () => {
    const clearedLocks = Object.fromEntries(
      Object.keys(budgetSettings.lockedChannels).map((id) => [id, false])
    );
    const nextSettings = { ...budgetSettings, lockedChannels: clearedLocks };
    onUpdateBudgetSettings(nextSettings, true);
    setFeedbackNote('Cleared channel locks and restored constrained model-optimal allocation.');
  };

  const handleReoptimiseRemaining = () => {
    const opt = solveOptimalAllocation({
      dataset: DEFAULT_BENCHMARK_DATASET,
      marketingBudget: marketingCap,
      haloPct: budgetSettings.haloPct,
      elasticities: budgetSettings.elasticities,
      lockedChannels: budgetSettings.lockedChannels,
      currentAllocations: channelBudgets,
      leadCaps: operationalAssumptions.channelLeadCaps,
      enforceLeadCaps: operationalAssumptions.enforceLeadCaps,
      roundToRupees: true,
    });
    if (!opt.feasible) {
      setFeedbackNote(opt.infeasibilityReason ?? 'Cannot re-optimise under current locks.');
      return;
    }
    onUpdateBudgets(opt.allocations);
    setFeedbackNote('Re-optimised unlocked channels around locked allocations.');
  };

  const handleApplyPreset = (preset: 'base' | 'stretch') => {
    const nextOps = createOperationalPreset(preset, DEFAULT_BENCHMARK_DATASET.channels);
    onUpdateOperationalAssumptions(nextOps, false);
    setFeedbackNote(
      `Loaded ${preset === 'base' ? 'Base' : 'Stretch'} operational assumptions (allocations unchanged).`
    );
  };

  const handleRestorePresetDefaults = () => {
    const targetPreset = operationalAssumptions.preset === 'stretch' ? 'stretch' : 'base';
    handleApplyPreset(targetPreset);
  };

  const handleApplyTargetSolution = () => {
    if (!targetResult?.feasible || targetResult.requiredTotalBudget === null || !targetResult.allocations) {
      return;
    }
    onUpdateBudgetSettings(
      { ...budgetSettings, totalBudget: targetResult.requiredTotalBudget },
      false
    );
    onUpdateBudgets(targetResult.allocations);
    setFeedbackNote(
      `Applied target-led budget (${formatINR(targetResult.requiredTotalBudget)} total / ${formatINR(
        targetResult.requiredMarketingBudget
      )} marketing).`
    );
  };

  const updateOps = (patch: Partial<OperationalAssumptions>, reoptimise = false) => {
    onUpdateOperationalAssumptions(
      { ...operationalAssumptions, preset: 'custom', ...patch },
      reoptimise
    );
  };

  const chartData = useMemo(
    () =>
      planChannels.map((ch) => ({
        name: ch.id,
        fullName: ch.name,
        histAttendees: ch.histAttendees,
        projAttendees: Math.round(ch.projectedAttendees),
        histSpend: ch.histSpend,
        currentSpend: ch.currentSpend,
      })),
    [planChannels]
  );

  return (
    <div className="space-y-6">
      {/* Header strip */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">
            Mumbai 2026 Budget &amp; Funnel Simulator
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Constrained power-law optimiser (0.75x–2.0x bounds) + shared operational growth funnel
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleReoptimiseRemaining}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#1D4ED8]" />
            <span>Re-optimise Unlocked</span>
          </button>
          <button
            type="button"
            onClick={handleRestoreOptimal}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#1D4ED8] text-white hover:bg-[#1E40AF] transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restore Optimal</span>
          </button>
        </div>
      </div>

      {/* Notice if viewing simulator while Dataset Switcher is on 2025 Historical */}
      {datasetMode === 'historical_2025' && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 bg-white border border-amber-300 rounded-md text-xs">
          <p className="text-slate-700">
            Top-bar Dataset Switcher is set to{' '}
            <strong className="font-semibold text-slate-900">CampusFest 2025 Baseline</strong>. Edits
            below modify the live <strong className="font-semibold text-slate-900">2026 Plan</strong>{' '}
            scenario.
          </p>
          <button
            type="button"
            onClick={onSwitchToPlan}
            className="self-start sm:self-auto px-3 py-1.5 font-medium text-[#1D4ED8] border border-[#1D4ED8]/30 bg-[#1D4ED8]/5 hover:bg-[#1D4ED8]/10 rounded whitespace-nowrap shrink-0"
          >
            Switch Overview to 2026 Plan
          </button>
        </div>
      )}

      {/* Planning Controls Card */}
      <section className="bg-white border border-slate-200 rounded-md p-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-600">Planning Mode:</span>
            <div
              role="group"
              aria-label="Planning mode"
              className="inline-flex p-0.5 bg-slate-100 rounded border border-slate-200"
            >
              {(
                [
                  { id: 'budget_led', label: 'Budget-Led' },
                  { id: 'target_led', label: 'Target-Led' },
                ] as { id: PlannerMode; label: string }[]
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onUpdateBudgetSettings({ ...budgetSettings, mode: m.id }, false)}
                  className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                    budgetSettings.mode === m.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              const defaults = createDefaultBudgetSettings(DEFAULT_BENCHMARK_DATASET);
              onUpdateBudgetSettings(defaults, true);
              setFeedbackNote('Restored default ₹300,000 budget, ₹5,000 reserve, and 10% halo.');
            }}
            className="text-xs font-medium text-slate-600 hover:text-slate-900 self-start lg:self-auto"
          >
            Reset Budget Settings
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="total-budget-input" className="block text-xs font-medium text-slate-700 mb-1">
              Total Planning Budget (₹)
            </label>
            <input
              id="total-budget-input"
              type="number"
              min={0}
              step={1000}
              value={budgetSettings.totalBudget}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 0) {
                  onUpdateBudgetSettings({ ...budgetSettings, totalBudget: Math.round(v) }, true);
                }
              }}
              className="w-full h-9 px-3 text-xs font-mono-num bg-white border border-slate-300 rounded focus:outline-none focus:border-[#1D4ED8]"
            />
          </div>

          <div>
            <label htmlFor="reserve-input" className="block text-xs font-medium text-slate-700 mb-1">
              Operational Reserve (₹)
            </label>
            <input
              id="reserve-input"
              type="number"
              min={0}
              step={500}
              value={budgetSettings.reserve}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 0) {
                  onUpdateBudgetSettings({ ...budgetSettings, reserve: Math.round(v) }, true);
                }
              }}
              className="w-full h-9 px-3 text-xs font-mono-num bg-white border border-slate-300 rounded focus:outline-none focus:border-[#1D4ED8]"
            />
          </div>

          <div>
            <label htmlFor="halo-input" className="block text-xs font-medium text-slate-700 mb-1">
              Universal Halo (%) {haloCheck.isHighAssumption && <span className="text-[#B45309]">· High (&gt;25%)</span>}
            </label>
            <input
              id="halo-input"
              type="number"
              min={0}
              max={100}
              step={1}
              value={budgetSettings.haloPct}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 0 && v <= 100) {
                  onUpdateBudgetSettings({ ...budgetSettings, haloPct: v }, true);
                }
              }}
              className="w-full h-9 px-3 text-xs font-mono-num bg-white border border-slate-300 rounded focus:outline-none focus:border-[#1D4ED8]"
            />
          </div>
        </div>

        {budgetSettings.mode === 'target_led' && targetResult && (
          <div className="pt-3 border-t border-slate-200 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-3">
              <label htmlFor="target-att-input" className="block text-xs font-medium text-slate-700 mb-1">
                Desired Attendance Target
              </label>
              <input
                id="target-att-input"
                type="number"
                min={1}
                step={50}
                value={budgetSettings.targetAttendance}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v > 0) {
                    onUpdateBudgetSettings(
                      { ...budgetSettings, targetAttendance: Math.round(v) },
                      false
                    );
                  }
                }}
                className="w-full h-9 px-3 text-xs font-mono-num bg-white border border-slate-300 rounded focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div className="md:col-span-4">
              <label htmlFor="target-basis-select" className="block text-xs font-medium text-slate-700 mb-1">
                Target Basis
              </label>
              <select
                id="target-basis-select"
                value={budgetSettings.targetBasis}
                onChange={(e) =>
                  onUpdateBudgetSettings(
                    { ...budgetSettings, targetBasis: e.target.value as TargetBasis },
                    false
                  )
                }
                className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:border-[#1D4ED8]"
              >
                <option value="total_verified">Total Verified Attendance (incl. Ops + Walk-ins)</option>
                <option value="campaign_attributed">Campaign-Attributed Baseline Only</option>
              </select>
            </div>

            <div className="md:col-span-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded px-3 py-2 text-xs">
              {targetResult.feasible ? (
                <>
                  <div>
                    <div className="font-semibold text-slate-900 font-mono-num">
                      Min Total: {formatINR(targetResult.requiredTotalBudget)} (Mktg{' '}
                      {formatINR(targetResult.requiredMarketingBudget)})
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Achieves {formatNumber(targetResult.achievedAttendance, 1)} attendees
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleApplyTargetSolution}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded whitespace-nowrap"
                  >
                    Apply Budget
                  </button>
                </>
              ) : (
                <div className="text-[#B91C1C]">
                  <strong>Infeasible:</strong> {targetResult.reason} (Max:{' '}
                  {formatNumber(targetResult.maxAttainableAttendance, 1)})
                </div>
              )}
            </div>
          </div>
        )}

        {(!budgetCheck.valid || !opsValidation.valid || planSummary.warnings.length > 0) && (
          <div className="space-y-1.5 text-xs">
            {!budgetCheck.valid && (
              <div className="flex items-center gap-2 text-[#B91C1C] bg-red-50 border border-red-200 rounded px-3 py-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{budgetCheck.reason}</span>
              </div>
            )}
            {opsValidation.errors.map((err) => (
              <div key={err} className="flex items-center gap-2 text-[#B91C1C] bg-red-50 border border-red-200 rounded px-3 py-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{err}</span>
              </div>
            ))}
            {planSummary.warnings.map((w) => (
              <div key={w} className="flex items-center gap-2 text-[#B45309] bg-amber-50 border border-amber-200 rounded px-3 py-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Live Recalculation Summary Strip */}
      <section aria-label="Simulation Summary Metrics" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Marketing Allocation</span>
            <span
              className={`font-mono-num font-medium ${
                marketingDiff < 0
                  ? 'text-[#B91C1C]'
                  : marketingDiff === 0
                  ? 'text-[#15803D]'
                  : 'text-[#B45309]'
              }`}
            >
              {marketingDiff < 0
                ? `Over by ${formatINR(Math.abs(marketingDiff))}`
                : marketingDiff === 0
                ? 'On Cap'
                : `${formatINR(marketingDiff)} unallocated`}
            </span>
          </div>
          <div className="mt-1.5 font-mono-num text-2xl font-semibold text-slate-900">
            {formatINR(marketingUsed)}
          </div>
          <div className="mt-2 w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-150 ${
                marketingDiff < 0 ? 'bg-[#B91C1C]' : 'bg-[#1D4ED8]'
              }`}
              style={{ width: `${utilizationPct}%` }}
            />
          </div>
          <div className="mt-1.5 text-[11px] text-slate-500 font-mono-num">
            Cap {formatINR(marketingCap)} · Reserve {formatINR(planSummary.operationalReserve)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Forecast Attendees</span>
            <span className="text-[11px] font-medium text-[#B45309]">Model/Assumed</span>
          </div>
          <div className="mt-1.5 font-mono-num text-2xl font-semibold text-slate-900">
            {formatNumber(planSummary.attendees, 1)}
          </div>
          <div className="mt-2 text-xs text-slate-600 flex items-center justify-between">
            <span>vs Base (2,700)</span>
            <span
              className={`font-mono-num font-medium ${
                planSummary.deltaVsBaseTarget >= 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'
              }`}
            >
              {formatSignedNumber(planSummary.deltaVsBaseTarget, 1)}
            </span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500 flex items-center justify-between">
            <span>
              {planSummary.venueCapacity !== null
                ? `Venue Cap (${formatNumber(planSummary.venueCapacity)})`
                : 'Venue Cap'}
            </span>
            <span className="font-mono-num">
              {planSummary.venueCapacity !== null
                ? planSummary.excessDemand > 0
                  ? `${formatNumber(planSummary.excessDemand, 1)} excess`
                  : 'Within cap'
                : 'Unspecified'}
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Total Planning CPA</span>
            <span className="font-mono-num text-[11px] text-slate-500">Target ≤ ₹115</span>
          </div>
          <div className="mt-1.5 font-mono-num text-2xl font-semibold text-slate-900">
            {formatINR(planSummary.blendedCpa)}
          </div>
          <div className="mt-2 text-xs text-slate-600 flex items-center justify-between">
            <span>Marketing-Only CPA</span>
            <span className="font-mono-num">{formatINR(planSummary.marketingOnlyCpa)}</span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500 flex items-center justify-between">
            <span>vs 2025 Baseline (₹134)</span>
            {planSummary.blendedCpa !== null ? (
              <span
                className={`font-mono-num font-medium whitespace-nowrap ${
                  planSummary.blendedCpa <= 134 ? 'text-[#15803D]' : 'text-[#B91C1C]'
                }`}
              >
                {Math.round(planSummary.blendedCpa) === 134
                  ? 'Baseline'
                  : `${planSummary.blendedCpa < 134 ? '-' : '+'}${formatINR(
                      Math.abs(planSummary.blendedCpa - 134)
                    )}`}
              </span>
            ) : (
              <span className="font-mono-num text-slate-400">N/A</span>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="text-xs text-slate-500">Net Lift vs 2025 (2,050)</div>
          <div className="mt-1.5 font-mono-num text-2xl font-semibold text-[#15803D]">
            {formatSignedNumber(planSummary.deltaVsHistorical, 1)}
          </div>
          <div className="mt-2 text-xs text-slate-600 flex items-center justify-between">
            <span>Budget Realloc / Ops</span>
            <span className="font-mono-num text-slate-800">
              {formatSignedNumber(planSummary.budgetReallocationLift, 0)} /{' '}
              {formatSignedNumber(planSummary.operationalLift, 0)}
            </span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500 flex items-center justify-between">
            <span>Opp. Cost vs Optimum</span>
            <span className="font-mono-num">
              {planSummary.opportunityCostAttendees > 0.05
                ? `-${formatNumber(planSummary.opportunityCostAttendees, 1)} att`
                : '0 (Optimal)'}
            </span>
          </div>
        </div>
      </section>

      {feedbackNote && (
        <div
          role="status"
          className="bg-white border border-slate-200 rounded-md px-4 py-2.5 text-xs text-slate-700"
        >
          {feedbackNote}
        </div>
      )}

      {/* Expandable Growth Levers (Update 02) */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setLeversExpanded(!leversExpanded)}
            className="flex items-center gap-2 text-left"
          >
            {leversExpanded ? (
              <ChevronUp className="w-4 h-4 text-slate-500" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-500" />
            )}
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Growth Levers &amp; Operational Funnel Assumptions
                {isCustomOps && (
                  <span className="ml-2 px-1.5 py-0.5 text-[10px] font-medium bg-amber-100 text-[#B45309] rounded">
                    Custom Edited
                  </span>
                )}
              </h3>
              <p className="text-xs text-slate-500">
                Toggle interventions independently without altering channel budget allocations
              </p>
            </div>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleApplyPreset('base')}
              className={`px-2.5 py-1 text-xs font-medium rounded border ${
                operationalAssumptions.preset === 'base' && !isCustomOps
                  ? 'border-[#1D4ED8] bg-[#1D4ED8]/8 text-[#1D4ED8]'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              Base Preset
            </button>
            <button
              type="button"
              onClick={() => handleApplyPreset('stretch')}
              className={`px-2.5 py-1 text-xs font-medium rounded border ${
                operationalAssumptions.preset === 'stretch' && !isCustomOps
                  ? 'border-[#1D4ED8] bg-[#1D4ED8]/8 text-[#1D4ED8]'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              Stretch Preset
            </button>
            {isCustomOps && (
              <button
                type="button"
                onClick={handleRestorePresetDefaults}
                className="px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Restore Defaults
              </button>
            )}
          </div>
        </div>

        {leversExpanded && (
          <div className="p-5 space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 text-xs">
              {/* Creative Refresh */}
              <div className="border border-slate-200 rounded-md p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-semibold text-slate-900 flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={operationalAssumptions.creativeRefresh.enabled}
                      onChange={(e) =>
                        updateOps({
                          creativeRefresh: {
                            ...operationalAssumptions.creativeRefresh,
                            enabled: e.target.checked,
                          },
                        })
                      }
                    />
                    Creative Refresh (Paid Social)
                  </label>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    Direct Acquisition Uplift (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    value={operationalAssumptions.creativeRefresh.paidSocialUpliftPct}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v) && v >= 0) {
                        updateOps({
                          creativeRefresh: {
                            ...operationalAssumptions.creativeRefresh,
                            paidSocialUpliftPct: v,
                          },
                        });
                      }
                    }}
                    className="w-full h-8 px-2.5 font-mono-num border border-slate-300 rounded"
                  />
                </div>
              </div>

              {/* Early Launch */}
              <div className="border border-slate-200 rounded-md p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-semibold text-slate-900 flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={operationalAssumptions.earlyLaunch.enabled}
                      onChange={(e) =>
                        updateOps({
                          earlyLaunch: {
                            ...operationalAssumptions.earlyLaunch,
                            enabled: e.target.checked,
                          },
                        })
                      }
                    />
                    Early Launch (C04 &amp; C05)
                  </label>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    Relative Registration Uplift (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    value={operationalAssumptions.earlyLaunch.registrationUpliftPct}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v) && v >= 0) {
                        updateOps({
                          earlyLaunch: {
                            ...operationalAssumptions.earlyLaunch,
                            registrationUpliftPct: v,
                          },
                        });
                      }
                    }}
                    className="w-full h-8 px-2.5 font-mono-num border border-slate-300 rounded"
                  />
                </div>
              </div>

              {/* Gate Recovery */}
              <div className="border border-slate-200 rounded-md p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-semibold text-slate-900 flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={operationalAssumptions.gateRecovery.enabled}
                      onChange={(e) =>
                        updateOps({
                          gateRecovery: {
                            ...operationalAssumptions.gateRecovery,
                            enabled: e.target.checked,
                          },
                        })
                      }
                    />
                    Gate Verification Recovery
                  </label>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    Gate Failures Prevented (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={5}
                    value={operationalAssumptions.gateRecovery.preventionRatePct}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v) && v >= 0 && v <= 100) {
                        updateOps({
                          gateRecovery: {
                            ...operationalAssumptions.gateRecovery,
                            preventionRatePct: v,
                          },
                        });
                      }
                    }}
                    className="w-full h-8 px-2.5 font-mono-num border border-slate-300 rounded"
                  />
                </div>
              </div>

              {/* Waitlist Recovery */}
              <div className="border border-slate-200 rounded-md p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-semibold text-slate-900 flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={operationalAssumptions.waitlistRecovery.enabled}
                      onChange={(e) =>
                        updateOps({
                          waitlistRecovery: {
                            ...operationalAssumptions.waitlistRecovery,
                            enabled: e.target.checked,
                          },
                        })
                      }
                    />
                    Waitlist Hygiene &amp; Recovery
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Recovery (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={5}
                      value={operationalAssumptions.waitlistRecovery.recoveryRatePct}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v >= 0 && v <= 100) {
                          updateOps({
                            waitlistRecovery: {
                              ...operationalAssumptions.waitlistRecovery,
                              recoveryRatePct: v,
                            },
                          });
                        }
                      }}
                      className="w-full h-8 px-2 font-mono-num border border-slate-300 rounded"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Eligible (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={5}
                      value={operationalAssumptions.waitlistRecovery.eligibilityPct}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v >= 0 && v <= 100) {
                          updateOps({
                            waitlistRecovery: {
                              ...operationalAssumptions.waitlistRecovery,
                              eligibilityPct: v,
                            },
                          });
                        }
                      }}
                      className="w-full h-8 px-2 font-mono-num border border-slate-300 rounded"
                    />
                  </div>
                </div>
              </div>

              {/* Volunteers */}
              <div className="border border-slate-200 rounded-md p-3.5 space-y-2.5 md:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-semibold text-slate-900 flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={operationalAssumptions.volunteers.enabled}
                      onChange={(e) =>
                        updateOps({
                          volunteers: {
                            ...operationalAssumptions.volunteers,
                            enabled: e.target.checked,
                          },
                        })
                      }
                    />
                    Volunteer Programme (Campus Ambassadors Cohort)
                  </label>
                  <span className="font-mono-num text-[11px] text-slate-600">
                    Realised: {formatNumber(volunteerSummary.realisedNetLeads, 1)} net leads →{' '}
                    {formatNumber(volunteerSummary.verifiedAttendees, 1)} verified att.
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Active Vols</label>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={operationalAssumptions.volunteers.activeCount}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v >= 0) {
                          updateOps({
                            volunteers: {
                              ...operationalAssumptions.volunteers,
                              activeCount: Math.round(v),
                            },
                          });
                        }
                      }}
                      className="w-full h-8 px-2 font-mono-num border border-slate-300 rounded"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Gross Leads/Vol</label>
                    <input
                      type="number"
                      min={0}
                      step={0.5}
                      value={operationalAssumptions.volunteers.grossLeadsPerVolunteer}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v >= 0) {
                          updateOps({
                            volunteers: {
                              ...operationalAssumptions.volunteers,
                              grossLeadsPerVolunteer: v,
                            },
                          });
                        }
                      }}
                      className="w-full h-8 px-2 font-mono-num border border-slate-300 rounded"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Dup. Deduction %</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      value={operationalAssumptions.volunteers.duplicateDeductionPct}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v >= 0 && v <= 100) {
                          updateOps({
                            volunteers: {
                              ...operationalAssumptions.volunteers,
                              duplicateDeductionPct: v,
                            },
                          });
                        }
                      }}
                      className="w-full h-8 px-2 font-mono-num border border-slate-300 rounded"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Walk-ins, Venue Capacity & Lead Caps */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-slate-100 text-xs">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Expected Verified Walk-ins (75–175 ref.)
                </label>
                <input
                  type="number"
                  min={0}
                  step={5}
                  value={operationalAssumptions.walkIns}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v >= 0) {
                      updateOps({ walkIns: Math.round(v) });
                    }
                  }}
                  className="w-full h-8 px-2.5 font-mono-num border border-slate-300 rounded"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Venue Total Capacity (blank = unspecified)
                </label>
                <input
                  type="number"
                  min={0}
                  step={50}
                  placeholder="Unspecified"
                  value={operationalAssumptions.venueCapacity ?? ''}
                  onChange={(e) => {
                    const raw = e.target.value.trim();
                    if (raw === '') {
                      updateOps({ venueCapacity: null });
                    } else {
                      const v = Number(raw);
                      if (Number.isFinite(v) && v >= 0) {
                        updateOps({ venueCapacity: Math.round(v) });
                      }
                    }
                  }}
                  className="w-full h-8 px-2.5 font-mono-num border border-slate-300 rounded"
                />
              </div>

              <div className="flex items-end justify-between gap-2 pb-1">
                <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={operationalAssumptions.enforceLeadCaps}
                    onChange={(e) => updateOps({ enforceLeadCaps: e.target.checked }, true)}
                  />
                  Enforce Channel Lead Caps
                </label>
                <button
                  type="button"
                  onClick={() => setCapsExpanded(!capsExpanded)}
                  className="text-[#1D4ED8] hover:underline font-medium"
                >
                  {capsExpanded ? 'Hide Caps' : 'Edit Caps'}
                </button>
              </div>
            </div>

            {capsExpanded && (
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 pt-2">
                {DEFAULT_BENCHMARK_DATASET.channels.map((ch) => (
                  <div key={ch.id}>
                    <label className="block text-[11px] text-slate-600 truncate mb-1">
                      {ch.id} {ch.name}
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={50}
                      placeholder="No cap"
                      value={operationalAssumptions.channelLeadCaps[ch.id] ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        const nextCaps = { ...operationalAssumptions.channelLeadCaps };
                        if (raw === '') {
                          nextCaps[ch.id] = null;
                        } else {
                          const v = Number(raw);
                          if (Number.isFinite(v) && v >= 0) {
                            nextCaps[ch.id] = Math.round(v);
                          }
                        }
                        updateOps({ channelLeadCaps: nextCaps }, true);
                      }}
                      className="w-full h-8 px-2 text-xs font-mono-num border border-slate-300 rounded"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Main Simulator Workspace: Channel Sliders + Comparison Chart */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Channel Sliders & Guardrails */}
        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Channel Allocation Sliders (0.75x–2.0x Guardrails)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Lock individual channels or adjust spend; unlocked channels rebalance proportionally
              </p>
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {planChannels.map((ch) => {
              const sliderId = `slider-${ch.id}`;
              const inputId = `input-${ch.id}`;
              const histCpa = ch.histAttendees > 0 ? ch.histSpend / ch.histAttendees : null;

              return (
                <div key={ch.id} className="px-5 py-4 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono-num text-xs text-slate-400">{ch.id}</span>
                        <label
                          htmlFor={sliderId}
                          className="text-sm font-semibold text-slate-900 truncate"
                        >
                          {ch.name}
                        </label>
                        <button
                          type="button"
                          onClick={() => handleToggleLock(ch.id)}
                          aria-label={ch.isLocked ? `Unlock ${ch.name}` : `Lock ${ch.name}`}
                          className={`p-1 rounded border text-[11px] inline-flex items-center gap-1 ${
                            ch.isLocked
                              ? 'border-[#1D4ED8]/40 bg-[#1D4ED8]/10 text-[#1D4ED8]'
                              : 'border-slate-200 text-slate-500 hover:text-slate-800'
                          }`}
                        >
                          {ch.isLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                          <span>{ch.isLocked ? 'Locked' : 'Lock'}</span>
                        </button>
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        2025: <span className="font-mono-num">{formatINR(ch.histSpend)}</span> ({ch.histAttendees}{' '}
                        att · {formatINR(histCpa)} CPA) · Opt{' '}
                        <span className="font-mono-num">{formatINR(ch.optimalSpend)}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <div className="font-mono-num text-xs font-semibold text-slate-900">
                          {formatNumber(ch.projectedAttendees, 1)} att.
                        </div>
                        <div className="font-mono-num text-[11px] text-slate-500">
                          {formatINR(ch.projectedCpa)} CPA
                        </div>
                      </div>

                      <div className="flex items-center">
                        <label htmlFor={inputId} className="sr-only">
                          {ch.name} budget in rupees
                        </label>
                        <span className="px-2 py-1.5 text-xs font-mono-num text-slate-500 bg-slate-50 border border-r-0 border-slate-300 rounded-l">
                          ₹
                        </span>
                        <input
                          id={inputId}
                          type="number"
                          min={ch.minSpend}
                          max={ch.maxSpend}
                          step={250}
                          disabled={ch.isLocked}
                          value={ch.currentSpend}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            if (Number.isFinite(val)) {
                              handleChannelChange(ch.id, val);
                            }
                          }}
                          className="w-24 px-2 py-1.5 text-right font-mono-num text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-r focus:outline-none focus:border-[#1D4ED8] disabled:bg-slate-100 disabled:text-slate-500"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Slider Row */}
                  <div className="flex items-center gap-3">
                    <span className="font-mono-num text-[11px] text-slate-400 w-16 shrink-0">
                      {formatINR(ch.minSpend)}
                    </span>
                    <input
                      id={sliderId}
                      type="range"
                      min={ch.minSpend}
                      max={ch.maxSpend}
                      step={50}
                      disabled={ch.isLocked}
                      value={ch.currentSpend}
                      aria-label={`${ch.name} budget slider`}
                      onChange={(e) => handleChannelChange(ch.id, Number(e.target.value))}
                      className="risa-slider flex-1 w-full disabled:opacity-50"
                    />
                    <span className="font-mono-num text-[11px] text-slate-400 w-16 text-right shrink-0">
                      {formatINR(ch.maxSpend)}
                    </span>
                  </div>

                  {/* Guardrail status metadata line */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="font-mono-num">
                      {ch.multiplierVsHist.toFixed(2)}x · Marginal{' '}
                      <strong className="text-slate-700">{ch.marginalReturnPer1k.toFixed(2)}</strong> att/₹1k
                      {ch.atFloor && ' · Floor'}
                      {ch.atCeiling && ' · Cap'}
                      {ch.leadCapBinding && ' · Lead Cap Binding'}
                    </span>
                    <span
                      className={`font-mono-num ${
                        ch.attendeeDeltaVsHist > 0
                          ? 'text-[#15803D]'
                          : ch.attendeeDeltaVsHist < 0
                          ? 'text-[#B91C1C]'
                          : 'text-slate-500'
                      }`}
                    >
                      {formatSignedNumber(ch.attendeeDeltaVsHist, 1)} att. vs 2025
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Right Side: Live Attendance Impact Chart + Halo Sensitivity */}
        <div className="xl:col-span-5 space-y-6">
          <section className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
            <div className="pb-3 border-b border-slate-100">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Projected vs. 2025 Verified Attendees by Channel
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Physical cohort attendance (including ops levers &amp; caps)
              </p>
            </div>

            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 8, left: -12, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: '#475569', fontSize: 12, fontFamily: 'IBM Plex Mono' }}
                    axisLine={{ stroke: '#E2E8F0' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: '#64748B', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: '#F1F5F9' }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const row = payload[0].payload as (typeof chartData)[number];
                      return (
                        <div className="bg-white border border-slate-200 rounded-md shadow-md p-3 text-xs">
                          <div className="font-semibold text-slate-900">
                            {row.name} · {row.fullName}
                          </div>
                          <div className="mt-1.5 space-y-1 font-mono-num">
                            <div className="text-slate-600">
                              2025 Actual: {formatNumber(row.histAttendees)} att ({formatINR(row.histSpend)})
                            </div>
                            <div className="text-[#1D4ED8] font-semibold">
                              2026 Sim: {formatNumber(row.projAttendees)} att ({formatINR(row.currentSpend)})
                            </div>
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
                  <Bar
                    dataKey="histAttendees"
                    name="2025 Verified"
                    fill="#CBD5E1"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={22}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="projAttendees"
                    name="2026 Simulated"
                    fill="#1D4ED8"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={22}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Halo Sensitivity Table */}
          <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Halo Sensitivity ({formatINR(marketingCap)} Budget)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Baseline model credit across 0%–25% halo assumptions (elasticity 0.50)
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2 pl-5 pr-2">Halo %</th>
                    <th className="py-2 px-2 text-right">Baseline Att.</th>
                    <th className="py-2 px-2 text-right">Uplift vs 2025</th>
                    <th className="py-2 pl-2 pr-5 text-right">Source Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono-num">
                  {haloSensitivity.map((row) => (
                    <tr
                      key={row.haloPct}
                      className={
                        Math.abs(row.haloPct - budgetSettings.haloPct) < 0.01
                          ? 'bg-[#1D4ED8]/5 font-semibold'
                          : ''
                      }
                    >
                      <td className="py-2 pl-5 pr-2">{row.haloPct}%</td>
                      <td className="py-2 px-2 text-right">{formatNumber(row.campaignAttendees, 1)}</td>
                      <td className="py-2 px-2 text-right text-[#15803D]">
                        {formatSignedNumber(row.upliftVsHistorical, 1)}
                      </td>
                      <td className="py-2 pl-2 pr-5 text-right">{row.sourceGroupSharePct.toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
