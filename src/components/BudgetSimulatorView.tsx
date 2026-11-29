import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Lock,
  RotateCcw,
  Sparkles,
  Target,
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
  createDefaultElasticities,
} from '../data/seedData';
import { HISTORICAL_SYNTHETIC_FIDELITY_LABEL } from '../data/originalWorkbookFixture';
import type {
  BenchmarkDataset,
  BudgetModelSettings,
  DatasetMode,
  ExecutionTask,
  OperationalAssumptions,
  SavedScenario,
  TargetBasis,
} from '../types/growth';
import {
  type ComputedScenarioOutput,
  formatINR,
  formatNumber,
  formatSignedNumber,
  redistributeManualAllocation,
  solveTargetLedBudget,
  validateBudgetInputs,
  validateHaloPct,
} from '../utils/calculations';
import { GrowthLeversPanel } from './GrowthLeversPanel';
import { ScenarioManagerBar } from './ScenarioManagerBar';

interface BudgetSimulatorViewProps {
  datasetMode: DatasetMode;
  benchmarkDataset?: BenchmarkDataset;
  isHistoricalSynthetic?: boolean;
  onSwitchToPlan: () => void;
  channelBudgets: Record<string, number>;
  budgetSettings: BudgetModelSettings;
  operationalAssumptions: OperationalAssumptions;
  planComputed: ComputedScenarioOutput;
  activeScenarioId?: string;
  savedScenarios?: SavedScenario[];
  hasUnsavedScenarioEdits?: boolean;
  benchmarkMismatchMessage?: string | null;
  tasks?: ExecutionTask[];
  onSelectScenario?: (scenarioId: string) => void;
  onSaveNewScenario?: (name: string) => { ok: boolean; error?: string };
  onSaveChangesToScenario?: () => { ok: boolean; error?: string };
  onDeleteScenario?: (scenarioId: string) => void;
  onUpdateBudgets: (budgets: Record<string, number>) => void;
  onUpdateBudgetSettings: (settings: BudgetModelSettings, reoptimise?: boolean) => void;
  onToggleChannelLock: (channelId: string) => void;
  onRestoreOptimal: () => { ok: boolean; reason?: string } | void;
  onReoptimiseRemaining: () => { ok: boolean; reason?: string } | void;
  onUpdateOperationalAssumptions: (ops: OperationalAssumptions) => void;
  onApplyTargetResult: (
    requiredMarketingBudget: number,
    allocations: Record<string, number>
  ) => void;
}

export function BudgetSimulatorView({
  datasetMode,
  benchmarkDataset = DEFAULT_BENCHMARK_DATASET,
  isHistoricalSynthetic = false,
  onSwitchToPlan,
  channelBudgets,
  budgetSettings,
  operationalAssumptions,
  planComputed,
  activeScenarioId = 'preset_base',
  savedScenarios = [],
  hasUnsavedScenarioEdits = false,
  benchmarkMismatchMessage = null,
  tasks = [],
  onSelectScenario,
  onSaveNewScenario,
  onSaveChangesToScenario,
  onDeleteScenario,
  onUpdateBudgets,
  onUpdateBudgetSettings,
  onToggleChannelLock,
  onRestoreOptimal,
  onReoptimiseRemaining,
  onUpdateOperationalAssumptions,
  onApplyTargetResult,
}: BudgetSimulatorViewProps) {
  const [feedbackNote, setFeedbackNote] = useState<{
    type: 'info' | 'error';
    text: string;
  } | null>(null);
  const [confirmRestoreOpt, setConfirmRestoreOpt] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const {
    channels: planChannels,
    summary: planSummary,
    optimisation,
    haloSensitivity,
    liftBreakdown,
    volunteerSummary,
  } = planComputed;

  const marketingCap = planSummary.marketingBudgetCap;
  const marketingUsed = planSummary.marketingSpend;
  const unallocated = planSummary.marketingBudgetRemaining;
  const utilizationPct =
    marketingCap > 0 ? Math.min(100, Math.round((marketingUsed / marketingCap) * 100)) : 0;

  const hasLockedChannels = Object.values(budgetSettings.lockedChannels).some(Boolean);
  const hasManualDeviation = planChannels.some(
    (ch) => Math.abs(ch.currentSpend - ch.optimalSpend) > 1
  );

  const haloCheck = validateHaloPct(budgetSettings.haloPct);

  const targetResult = useMemo(() => {
    if (budgetSettings.mode !== 'target_led') return null;
    return solveTargetLedBudget({
      dataset: benchmarkDataset,
      targetAttendance: budgetSettings.targetAttendance,
      targetBasis: budgetSettings.targetBasis,
      reserve: budgetSettings.reserve,
      haloPct: budgetSettings.haloPct,
      elasticities: budgetSettings.elasticities,
      lockedChannels: budgetSettings.lockedChannels,
      currentAllocations: channelBudgets,
      ops: operationalAssumptions,
    });
  }, [benchmarkDataset, budgetSettings, channelBudgets, operationalAssumptions]);

  const handleTotalBudgetChange = (raw: number) => {
    const check = validateBudgetInputs(raw, budgetSettings.reserve);
    if (!check.valid) {
      setFeedbackNote({ type: 'error', text: check.reason ?? 'Invalid total budget.' });
      return;
    }
    setFeedbackNote(null);
    onUpdateBudgetSettings({ ...budgetSettings, totalBudget: Math.round(raw) }, true);
  };

  const handleReserveChange = (raw: number) => {
    const check = validateBudgetInputs(budgetSettings.totalBudget, raw);
    if (!check.valid) {
      setFeedbackNote({ type: 'error', text: check.reason ?? 'Invalid reserve.' });
      return;
    }
    setFeedbackNote(null);
    onUpdateBudgetSettings({ ...budgetSettings, reserve: Math.round(raw) }, true);
  };

  const handleHaloChange = (raw: number) => {
    const check = validateHaloPct(raw);
    if (!check.valid) {
      setFeedbackNote({
        type: 'error',
        text: `${check.reason} Preserved last valid halo (${budgetSettings.haloPct}%).`,
      });
      return;
    }
    setFeedbackNote(null);
    onUpdateBudgetSettings({ ...budgetSettings, haloPct: raw }, true);
  };

  const handleElasticityChange = (channelId: string, raw: number) => {
    if (!Number.isFinite(raw) || raw <= 0 || raw > 1) {
      setFeedbackNote({
        type: 'error',
        text: 'Direct elasticity must satisfy 0 < β <= 1. Preserved last valid assumption.',
      });
      return;
    }
    setFeedbackNote(null);
    onUpdateBudgetSettings(
      {
        ...budgetSettings,
        elasticities: { ...budgetSettings.elasticities, [channelId]: raw },
      },
      true
    );
  };

  const handleChannelSpendChange = (channelId: string, rawValue: number) => {
    const res = redistributeManualAllocation({
      dataset: benchmarkDataset,
      currentBudgets: channelBudgets,
      channelId,
      requestedSpend: rawValue,
      marketingBudget: marketingCap,
      lockedChannels: budgetSettings.lockedChannels,
    });

    if (!res.accepted) {
      setFeedbackNote({
        type: 'error',
        text: res.reason ?? 'Requested allocation is infeasible. Preserved last valid state.',
      });
      return;
    }

    onUpdateBudgets(res.budgets);
    if (res.rebalancedAmount > 0) {
      setFeedbackNote({
        type: 'info',
        text: `Redistributed ${formatINR(res.rebalancedAmount)} proportionally across unlocked channels within 0.75x–2.0x bounds.`,
      });
    } else if (res.unallocatedSpend > 0) {
      setFeedbackNote({
        type: 'info',
        text: `${formatINR(res.unallocatedSpend)} remains unallocated (other unlocked channels at ceiling or locked).`,
      });
    } else {
      setFeedbackNote(null);
    }
  };

  const handleRequestRestoreOptimal = () => {
    if (!optimisation.feasible) {
      setFeedbackNote({
        type: 'error',
        text:
          optimisation.infeasibilityReason ??
          optimisation.unsupportedReason ??
          'Cannot restore optimal: current budget is infeasible.',
      });
      return;
    }
    if (hasLockedChannels || hasManualDeviation) {
      setConfirmRestoreOpt(true);
    } else {
      const res = onRestoreOptimal();
      if (res && !res.ok) {
        setFeedbackNote({
          type: 'error',
          text: res.reason ?? 'Cannot restore optimal: current budget is infeasible.',
        });
      } else {
        setFeedbackNote({ type: 'info', text: 'Allocation matches the model optimum.' });
      }
    }
  };

  const chartData = useMemo(
    () =>
      planChannels.map((ch) => ({
        name: ch.id,
        fullName: ch.name,
        histAttendees: ch.histAttendees,
        projAttendees: Math.round(ch.projectedAttendees),
        modelCredit: Math.round(ch.modelCredit),
        histSpend: ch.histSpend,
        currentSpend: ch.currentSpend,
      })),
    [planChannels]
  );

  const histRegisteredTotal = benchmarkDataset.channels.reduce(
    (s, c) => s + c.histAttendees,
    0
  );
  const histBaselineTotal = histRegisteredTotal + benchmarkDataset.histWalkIns;

  return (
    <div className="space-y-6">
      {/* Header strip */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">
            Mumbai 2026 Budget Simulator
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Constrained power-law optimiser (0.75x–2.0x bounds) coupled with deterministic operational funnel
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Mode Switcher */}
          <div
            role="group"
            aria-label="Planning mode"
            className="inline-flex items-center p-0.5 bg-slate-100 rounded-md border border-slate-200"
          >
            <button
              type="button"
              onClick={() =>
                onUpdateBudgetSettings({ ...budgetSettings, mode: 'budget_led' }, false)
              }
              aria-pressed={budgetSettings.mode === 'budget_led'}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                budgetSettings.mode === 'budget_led'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Budget-led
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateBudgetSettings({ ...budgetSettings, mode: 'target_led' }, false)
              }
              aria-pressed={budgetSettings.mode === 'target_led'}
              className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                budgetSettings.mode === 'target_led'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Target className="w-3.5 h-3.5" />
              <span>Target-led</span>
            </button>
          </div>

          {(hasLockedChannels || hasManualDeviation) && (
            <button
              type="button"
              onClick={() => {
                const res = onReoptimiseRemaining();
                if (res && !res.ok) {
                  setFeedbackNote({
                    type: 'error',
                    text:
                      res.reason ??
                      'Cannot re-optimise unlocked channels: current budget or constraints are infeasible.',
                  });
                  return;
                }
                if (!optimisation.feasible) {
                  setFeedbackNote({
                    type: 'error',
                    text:
                      optimisation.infeasibilityReason ??
                      'Cannot re-optimise unlocked channels: current budget or constraints are infeasible.',
                  });
                  return;
                }
                setFeedbackNote({
                  type: 'info',
                  text: hasLockedChannels
                    ? 'Re-optimised unlocked channels while holding locked allocations fixed.'
                    : 'Re-optimised all channels to the constrained optimum.',
                });
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#1D4ED8]/30 bg-[#1D4ED8]/8 text-[#1D4ED8] hover:bg-[#1D4ED8]/15 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Re-optimise Remaining</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleRequestRestoreOptimal}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restore Optimal</span>
          </button>
        </div>
      </div>

      {/* Confirmation Banner for Restore Optimal */}
      {confirmRestoreOpt && (
        <div className="px-4 py-3 bg-amber-50 border border-amber-200 rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <span className="text-slate-800">
            Clear all manual overrides and channel locks, then solve the unconstrained model optimum?
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmRestoreOpt(false)}
              className="px-3 py-1 bg-white border border-slate-300 rounded text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmRestoreOpt(false);
                const res = onRestoreOptimal();
                if (res && !res.ok) {
                  setFeedbackNote({
                    type: 'error',
                    text:
                      res.reason ??
                      'Cannot restore optimal: current budget or constraints are infeasible.',
                  });
                  return;
                }
                if (!optimisation.feasible) {
                  setFeedbackNote({
                    type: 'error',
                    text:
                      optimisation.infeasibilityReason ??
                      'Cannot restore optimal: current budget is infeasible.',
                  });
                  return;
                }
                setFeedbackNote({
                  type: 'info',
                  text: 'Cleared locks and manual overrides; restored constrained optimum.',
                });
              }}
              className="px-3 py-1 bg-[#1D4ED8] text-white rounded font-medium hover:bg-[#1E40AF]"
            >
              Confirm Restore
            </button>
          </div>
        </div>
      )}

      {/* Historical mode notice */}
      {datasetMode === 'historical_2025' && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 bg-white border border-amber-300 rounded-md text-xs">
          <p className="text-slate-700">
            Top-bar Dataset Switcher is on{' '}
            <strong className="font-semibold text-slate-900">
              {benchmarkDataset.name} Historical Baseline
              {isHistoricalSynthetic ? ` (${HISTORICAL_SYNTHETIC_FIDELITY_LABEL})` : ''}
            </strong>
            . Changes here update the live{' '}
            <strong className="font-semibold text-slate-900">Mumbai 2026 Plan</strong>.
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

      {/* Scenario Save / Load / Compare Bar (Update 07) */}
      {onSelectScenario && onSaveNewScenario && onSaveChangesToScenario && onDeleteScenario && (
        <ScenarioManagerBar
          dataset={benchmarkDataset}
          activeScenarioId={activeScenarioId}
          savedScenarios={savedScenarios}
          hasUnsavedEdits={hasUnsavedScenarioEdits}
          benchmarkMismatchMessage={benchmarkMismatchMessage}
          tasks={tasks}
          onSelectScenario={onSelectScenario}
          onSaveNewScenario={onSaveNewScenario}
          onSaveChangesToScenario={onSaveChangesToScenario}
          onDeleteScenario={onDeleteScenario}
        />
      )}

      {/* Planning Controls Card */}
      <section className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label
              htmlFor="total-planning-budget"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Total Planning Budget (₹)
            </label>
            <input
              id="total-planning-budget"
              type="number"
              min={0}
              step={1000}
              value={budgetSettings.totalBudget}
              onChange={(e) => handleTotalBudgetChange(Number(e.target.value))}
              className="w-full h-9 px-3 text-sm font-mono-num font-medium text-slate-900 border border-slate-300 rounded focus:outline-none focus:border-[#1D4ED8] focus:ring-1 focus:ring-[#1D4ED8]"
            />
            <div className="mt-1 text-[11px] text-slate-500 font-mono-num">
              Feasible marketing: {formatINR(optimisation.minFeasibleMarketingBudget)}–
              {formatINR(optimisation.maxFeasibleMarketingBudget)}
            </div>
          </div>

          <div>
            <label
              htmlFor="contingency-reserve"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Operational Reserve (₹)
            </label>
            <input
              id="contingency-reserve"
              type="number"
              min={0}
              step={500}
              value={budgetSettings.reserve}
              onChange={(e) => handleReserveChange(Number(e.target.value))}
              className="w-full h-9 px-3 text-sm font-mono-num font-medium text-slate-900 border border-slate-300 rounded focus:outline-none focus:border-[#1D4ED8] focus:ring-1 focus:ring-[#1D4ED8]"
            />
            <div className="mt-1 text-[11px] text-slate-500 font-mono-num">
              Marketing Budget = {formatINR(marketingCap)}
            </div>
          </div>

          <div>
            <label
              htmlFor="universal-halo-pct"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Universal Halo (%)
            </label>
            <input
              id="universal-halo-pct"
              type="number"
              min={0}
              max={100}
              step={1}
              value={budgetSettings.haloPct}
              onChange={(e) => handleHaloChange(Number(e.target.value))}
              className={`w-full h-9 px-3 text-sm font-mono-num font-medium text-slate-900 border rounded focus:outline-none focus:border-[#1D4ED8] focus:ring-1 focus:ring-[#1D4ED8] ${
                haloCheck.isHighAssumption
                  ? 'border-amber-400 bg-amber-50/40'
                  : 'border-slate-300'
              }`}
            />
            <div className="mt-1 text-[11px] text-slate-500">
              {haloCheck.isHighAssumption
                ? 'High-assumption (>25% sensitivity range)'
                : 'Sensitivity range 0–25% · Halo β = 0.50'}
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded p-3 flex flex-col justify-between text-xs">
            <div className="text-slate-500">Re-optimisation Behaviour</div>
            <p className="text-slate-700 leading-snug mt-1">
              Changing budget, reserve, halo, or caps re-optimises{' '}
              <strong>unlocked</strong> channels. Locked channels stay fixed.
            </p>
          </div>
        </div>

        {/* Target-led mode controls */}
        {budgetSettings.mode === 'target_led' && targetResult && (
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
              <div>
                <label
                  htmlFor="target-attendance-input"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Desired Attendance Target
                </label>
                <input
                  id="target-attendance-input"
                  type="number"
                  min={0}
                  step={10}
                  value={budgetSettings.targetAttendance}
                  onChange={(e) =>
                    onUpdateBudgetSettings(
                      {
                        ...budgetSettings,
                        targetAttendance: Math.max(0, Number(e.target.value)),
                      },
                      false
                    )
                  }
                  className="w-full h-9 px-3 text-sm font-mono-num font-medium border border-slate-300 rounded focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>

              <div>
                <label
                  htmlFor="target-basis-select"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Target Definition
                </label>
                <select
                  id="target-basis-select"
                  value={budgetSettings.targetBasis}
                  onChange={(e) =>
                    onUpdateBudgetSettings(
                      {
                        ...budgetSettings,
                        targetBasis: e.target.value as TargetBasis,
                      },
                      false
                    )
                  }
                  className="w-full h-9 px-3 text-xs font-medium bg-white border border-slate-300 rounded focus:outline-none focus:border-[#1D4ED8]"
                >
                  <option value="total_verified">
                    Total Verified Attendance (incl. ops levers &amp; walk-ins)
                  </option>
                  <option value="campaign_attributed">
                    Campaign-Attributed Baseline (pre-intervention model)
                  </option>
                </select>
              </div>

              <div>
                {targetResult.feasible &&
                targetResult.requiredMarketingBudget !== null &&
                targetResult.allocations ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        targetResult.requiredMarketingBudget !== null &&
                        targetResult.allocations
                      ) {
                        onApplyTargetResult(
                          targetResult.requiredMarketingBudget,
                          targetResult.allocations
                        );
                        setFeedbackNote({
                          type: 'info',
                          text: `Applied target-led budget (${formatINR(
                            targetResult.requiredTotalBudget
                          )} total) to active scenario.`,
                        });
                      }
                    }}
                    className="w-full h-9 px-4 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded transition-colors"
                  >
                    Apply Minimum Budget ({formatINR(targetResult.requiredTotalBudget)})
                  </button>
                ) : (
                  <div className="h-9 px-3 flex items-center text-xs font-medium text-[#B91C1C] bg-red-50 border border-red-200 rounded">
                    Target Infeasible
                  </div>
                )}
              </div>
            </div>

            {targetResult.feasible ? (
              <div className="p-3 bg-[#1D4ED8]/5 border border-[#1D4ED8]/20 rounded text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Minimum Marketing Spend:{' '}
                  <strong className="font-mono-num text-slate-900">
                    {formatINR(targetResult.requiredMarketingBudget)}
                  </strong>{' '}
                  + Reserve{' '}
                  <strong className="font-mono-num text-slate-900">
                    {formatINR(budgetSettings.reserve)}
                  </strong>{' '}
                  = Total{' '}
                  <strong className="font-mono-num text-[#1D4ED8]">
                    {formatINR(targetResult.requiredTotalBudget)}
                  </strong>
                </span>
                <span className="font-mono-num text-slate-600">
                  Modelled outcome: {formatNumber(targetResult.achievedAttendance, 2)} attendees
                </span>
              </div>
            ) : (
              <div
                role="alert"
                className="p-3 bg-red-50 border border-red-200 rounded text-xs text-[#B91C1C]"
              >
                <strong>Infeasible Target:</strong> {targetResult.reason} Maximum attainable:{' '}
                <strong className="font-mono-num">
                  {formatNumber(targetResult.maxAttainableAttendance, 1)}
                </strong>{' '}
                (limiting constraint: {targetResult.limitingConstraint}).
              </div>
            )}
          </div>
        )}

        {/* Infeasibility / Unsupported / Feedback alerts */}
        {!optimisation.feasible && (
          <div
            role="alert"
            className="p-3 bg-red-50 border border-red-200 rounded text-xs text-[#B91C1C] flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <strong>Infeasible Budget:</strong>{' '}
              {optimisation.infeasibilityReason ?? optimisation.unsupportedReason}{' '}
              {optimisation.minFeasibleMarketingBudget > 0 && (
                <>
                  Minimum marketing spend at the 0.75x floor is{' '}
                  <strong className="font-mono-num">
                    {formatINR(optimisation.minFeasibleMarketingBudget)}
                  </strong>
                  , which exceeds the{' '}
                  <strong className="font-mono-num">{formatINR(marketingCap)}</strong> marketing budget.
                  Raise Total Planning Budget to at least{' '}
                  <strong className="font-mono-num">
                    {formatINR(optimisation.minFeasibleMarketingBudget + budgetSettings.reserve)}
                  </strong>{' '}
                  to restore a valid allocation and forecast.
                </>
              )}
            </span>
          </div>
        )}

        {planSummary.unsupportedReasons.length > 0 && (
          <div
            role="alert"
            className="p-3 bg-red-50 border border-red-200 rounded text-xs text-[#B91C1C]"
          >
            <strong>Model Limitation:</strong> {planSummary.unsupportedReasons.join(' ')}
          </div>
        )}

        {feedbackNote && (
          <div
            role="status"
            className={`p-3 rounded border text-xs flex items-center justify-between gap-2 ${
              feedbackNote.type === 'error'
                ? 'bg-red-50 border-red-200 text-[#B91C1C]'
                : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            <span>{feedbackNote.text}</span>
            <button
              type="button"
              onClick={() => setFeedbackNote(null)}
              className="underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}
      </section>

      {/* Live Recalculation Summary Strip */}
      <section
        aria-label="Simulation Summary Metrics"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
      >
        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Marketing Allocation</span>
            <span
              className={`font-mono-num font-medium ${
                !optimisation.feasible
                  ? 'text-[#B91C1C]'
                  : unallocated === 0
                  ? 'text-[#15803D]'
                  : 'text-[#B45309]'
              }`}
            >
              {!optimisation.feasible
                ? 'Infeasible'
                : unallocated === 0
                ? 'Fully Allocated'
                : `${formatINR(unallocated)} unallocated`}
            </span>
          </div>
          <div className="mt-1.5 font-mono-num text-2xl font-semibold text-slate-900">
            {optimisation.feasible ? formatINR(marketingUsed) : '—'}
          </div>
          <div className="mt-2 w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-150 ${
                !optimisation.feasible ? 'bg-[#B91C1C]' : 'bg-[#1D4ED8]'
              }`}
              style={{ width: `${optimisation.feasible ? utilizationPct : 0}%` }}
            />
          </div>
          <div className="mt-1.5 text-[11px] text-slate-500 font-mono-num">
            {optimisation.feasible
              ? `Budget ${formatINR(marketingCap)} · Reserve ${formatINR(planSummary.operationalReserve)}`
              : `Budget ${formatINR(marketingCap)} < min ${formatINR(optimisation.minFeasibleMarketingBudget)}`}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Deliverable Attendees</span>
            <span className="text-[11px] font-medium text-[#B45309]">
              {optimisation.feasible ? 'Model/Assumed' : 'Suspended'}
            </span>
          </div>
          <div
            className="mt-1.5 font-mono-num text-2xl font-semibold text-slate-900"
            title={
              optimisation.feasible
                ? `Exact computed: ${planSummary.attendees.toFixed(2)}`
                : 'Forecast suspended while budget is infeasible'
            }
          >
            {optimisation.feasible ? (
              <>
                {formatNumber(planSummary.attendees)}
                <span className="ml-1.5 text-xs font-normal text-slate-400">
                  ({planSummary.attendees.toFixed(1)})
                </span>
              </>
            ) : (
              '—'
            )}
          </div>
          <div className="mt-2 text-xs text-slate-600 flex items-center justify-between">
            <span>vs Base ({formatNumber(planSummary.baseTarget)})</span>
            <span
              className={`font-mono-num font-medium ${
                !optimisation.feasible
                  ? 'text-[#B91C1C]'
                  : planSummary.deltaVsBaseTarget >= 0
                  ? 'text-[#15803D]'
                  : 'text-[#B91C1C]'
              }`}
            >
              {optimisation.feasible ? formatSignedNumber(planSummary.deltaVsBaseTarget, 1) : 'Infeasible'}
            </span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500 flex items-center justify-between">
            <span>
              {planSummary.venueCapacity !== null
                ? `Demand (${formatNumber(planSummary.demandAttendees, 0)}) vs Cap`
                : `vs Stretch (${formatNumber(planSummary.stretchTarget)})`}
            </span>
            <span className="font-mono-num">
              {!optimisation.feasible
                ? '—'
                : planSummary.venueCapacity !== null
                ? planSummary.excessDemand > 0
                  ? `${formatNumber(planSummary.excessDemand, 0)} excess`
                  : 'Within cap'
                : formatSignedNumber(planSummary.deltaVsStretchTarget, 1)}
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Total-Budget CPA</span>
            <span className="font-mono-num text-[11px] text-slate-500">Target ≤ ₹115</span>
          </div>
          <div className="mt-1.5 font-mono-num text-2xl font-semibold text-slate-900">
            {optimisation.feasible ? formatINR(planSummary.blendedCpa) : '—'}
          </div>
          <div className="mt-2 text-xs text-slate-600 flex items-center justify-between">
            <span>Marketing-Only CPA</span>
            <span className="font-mono-num">
              {optimisation.feasible ? formatINR(planSummary.marketingOnlyCpa) : '—'}
            </span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500 flex items-center justify-between">
            <span>vs 2025 Baseline (₹134)</span>
            <span
              className={`font-mono-num font-medium whitespace-nowrap ${
                !optimisation.feasible
                  ? 'text-slate-500'
                  : planSummary.blendedCpa !== null && planSummary.blendedCpa <= 134
                  ? 'text-[#15803D]'
                  : 'text-[#B91C1C]'
              }`}
            >
              {!optimisation.feasible
                ? '—'
                : planSummary.blendedCpa === null
                ? 'N/A'
                : Math.round(planSummary.blendedCpa) === 134
                ? 'Baseline'
                : `${planSummary.blendedCpa < 134 ? '-' : '+'}${formatINR(
                    Math.abs(planSummary.blendedCpa - 134)
                  )}`}
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>vs Model Optimum</span>
            <span className="font-mono-num text-[11px] text-slate-500">
              {!optimisation.feasible
                ? 'Infeasible'
                : planSummary.opportunityCostAttendees > 0.1
                ? 'Opportunity Cost'
                : 'Optimal'}
            </span>
          </div>
          <div
            className={`mt-1.5 font-mono-num text-2xl font-semibold ${
              !optimisation.feasible
                ? 'text-[#B91C1C]'
                : planSummary.opportunityCostAttendees > 0.1
                ? 'text-[#B45309]'
                : 'text-[#15803D]'
            }`}
          >
            {!optimisation.feasible
              ? '—'
              : planSummary.opportunityCostAttendees > 0.1
              ? `-${formatNumber(planSummary.opportunityCostAttendees, 1)}`
              : '0.0'}
          </div>
          <div className="mt-2 text-xs text-slate-600 flex items-center justify-between">
            <span>Campaign Model Credit</span>
            <span className="font-mono-num text-slate-800">
              {optimisation.feasible ? formatNumber(planSummary.totalModelCredit, 1) : '—'}
            </span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500 flex items-center justify-between">
            <span>Ops Lift + Walk-ins</span>
            <span className="font-mono-num">
              {optimisation.feasible
                ? `+${formatNumber(planSummary.operationalLift, 1)} / ${planSummary.walkInAttendees}`
                : '—'}
            </span>
          </div>
        </div>
      </section>

      {/* Main Simulator Workspace: Channel Sliders + Right Column Analytics */}
      {!optimisation.feasible ? (
        <section
          role="alert"
          aria-label="Infeasible Allocation Notice"
          className="bg-white border border-red-200 rounded-md p-6 text-xs text-slate-700 space-y-2"
        >
          <div className="flex items-center gap-2 font-semibold text-[#B91C1C] text-sm">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Allocation &amp; Forecast Suspended — Current Budget Is Infeasible</span>
          </div>
          <p>
            The prior channel allocation is hidden and is not valid for a{' '}
            <strong className="font-mono-num">{formatINR(budgetSettings.totalBudget)}</strong>{' '}
            planning budget ({formatINR(marketingCap)} marketing after {formatINR(budgetSettings.reserve)} reserve).
            Minimum marketing spend under the 0.75x channel floor and active locks is{' '}
            <strong className="font-mono-num">
              {formatINR(optimisation.minFeasibleMarketingBudget)}
            </strong>.
          </p>
          <p className="text-slate-600">
            Increase Total Planning Budget to at least{' '}
            <strong className="font-mono-num">
              {formatINR(optimisation.minFeasibleMarketingBudget + budgetSettings.reserve)}
            </strong>{' '}
            (for example ₹300,000) to restore normal channel allocations and forecasts.
          </p>
        </section>
      ) : (
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Channel Sliders, Locks & Optimum Reference */}
        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Channel Allocation &amp; Marginal Returns (0.75x–2.0x Bounds)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Manual edits redistribute proportionally across unlocked channels · Lock channels to hold fixed
              </p>
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {planChannels.map((ch) => {
              const sliderId = `slider-${ch.id}`;
              const inputId = `input-${ch.id}`;
              const diffFromOpt = ch.currentSpend - ch.optimalSpend;

              return (
                <div key={ch.id} className="px-5 py-4 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono-num text-xs text-slate-400">{ch.id}</span>
                        <label
                          htmlFor={sliderId}
                          className="text-sm font-semibold text-slate-900 truncate"
                        >
                          {ch.name}
                        </label>
                        <span
                          className={`px-1.5 py-0.5 text-[10px] font-medium rounded ${
                            ch.haloRole === 'source'
                              ? 'bg-[#1D4ED8]/10 text-[#1D4ED8]'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {ch.haloRole === 'source' ? 'Halo Source' : 'Recipient'}
                        </span>
                        {ch.leadCapBinding && (
                          <span className="px-1.5 py-0.5 text-[10px] font-medium rounded bg-amber-50 text-[#B45309] border border-amber-200">
                            Lead Cap ({formatNumber(ch.leadCap)})
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 font-mono-num">
                        2025: {formatINR(ch.histSpend)} ({ch.histAttendees} att) · Opt:{' '}
                        <strong className="text-slate-700">{formatINR(ch.optimalSpend)}</strong>
                        {Math.abs(diffFromOpt) > 1 && (
                          <span className="text-[#B45309] ml-1">
                            ({diffFromOpt > 0 ? '+' : ''}
                            {formatINR(diffFromOpt)})
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <div className="text-right">
                        <div className="font-mono-num text-xs font-semibold text-slate-900">
                          {formatNumber(ch.projectedAttendees, 1)} att.
                        </div>
                        <div className="font-mono-num text-[11px] text-slate-500">
                          Credit {formatNumber(ch.modelCredit, 1)} ·{' '}
                          {ch.projectedCpa !== null ? `${formatINR(ch.projectedCpa)} CPA` : 'N/A'}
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
                              handleChannelSpendChange(ch.id, val);
                            }
                          }}
                          className="w-24 px-2 py-1.5 text-right font-mono-num text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-r focus:outline-none focus:border-[#1D4ED8] focus:ring-1 focus:ring-[#1D4ED8] disabled:bg-slate-100 disabled:text-slate-500"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => onToggleChannelLock(ch.id)}
                        aria-pressed={ch.isLocked}
                        title={
                          ch.isLocked
                            ? 'Unlock channel so optimiser and redistribution can adjust it'
                            : 'Lock channel allocation during re-optimisation and redistribution'
                        }
                        className={`p-1.5 rounded border transition-colors ${
                          ch.isLocked
                            ? 'bg-[#1D4ED8]/10 border-[#1D4ED8]/30 text-[#1D4ED8]'
                            : 'bg-white border-slate-200 text-slate-400 hover:text-slate-700'
                        }`}
                      >
                        {ch.isLocked ? (
                          <Lock className="w-3.5 h-3.5" />
                        ) : (
                          <Unlock className="w-3.5 h-3.5" />
                        )}
                      </button>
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
                      onChange={(e) => handleChannelSpendChange(ch.id, Number(e.target.value))}
                      className="risa-slider flex-1 w-full disabled:opacity-50"
                    />
                    <span className="font-mono-num text-[11px] text-slate-400 w-16 text-right shrink-0">
                      {formatINR(ch.maxSpend)}
                    </span>
                  </div>

                  {/* Metadata line */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 font-mono-num">
                    <span>
                      {ch.multiplierVsHist.toFixed(2)}x · MR:{' '}
                      <strong className="text-slate-700">
                        +{ch.marginalReturnPer1k.toFixed(2)} att/₹1k
                      </strong>
                      {ch.atFloor && ' · At 0.75x floor'}
                      {ch.atCeiling && ' · At 2.0x cap'}
                      {ch.isLocked && ' · Locked'}
                    </span>
                    <span
                      className={
                        ch.attendeeDeltaVsHist > 0
                          ? 'text-[#15803D]'
                          : ch.attendeeDeltaVsHist < 0
                          ? 'text-[#B91C1C]'
                          : 'text-slate-500'
                      }
                    >
                      {formatSignedNumber(ch.attendeeDeltaVsHist, 1)} vs 2025 ({ch.histAttendees})
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Right Side: Live Chart + Halo Sensitivity + Forecast Bridge */}
        <div className="xl:col-span-5 space-y-6">
          <section className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
            <div className="pb-3 border-b border-slate-100">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Projected vs. 2025 Verified Attendees by Channel
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Physical cohort verified attendance (excl. separate volunteer cohort)
              </p>
            </div>

            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={chartData}
                  margin={{ top: 8, right: 8, left: -12, bottom: 4 }}
                >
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
                              2025 Actual: {formatNumber(row.histAttendees)} att (
                              {formatINR(row.histSpend)})
                            </div>
                            <div className="text-[#1D4ED8] font-semibold">
                              2026 Cohort: {formatNumber(row.projAttendees)} att (
                              {formatINR(row.currentSpend)})
                            </div>
                            <div className="text-slate-500">
                              Model Credit: {formatNumber(row.modelCredit)} att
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
                    maxBarSize={20}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="projAttendees"
                    name="2026 Cohort"
                    fill="#1D4ED8"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={20}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Halo Sensitivity Table (Update 01 §3.5) */}
          <section className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
            <div className="pb-2 border-b border-slate-100">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Halo Assumption Sensitivity ({formatINR(marketingCap)} Budget)
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Deterministic re-optimisation across 0–25% halo assumptions (not statistical confidence intervals)
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-1.5 pr-2">Halo</th>
                    <th className="py-1.5 px-2 text-right">Baseline Att.</th>
                    <th className="py-1.5 px-2 text-right">Uplift vs {histRegisteredTotal}</th>
                    <th className="py-1.5 pl-2 text-right">Source Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono-num">
                  {haloSensitivity.map((row) => {
                    const isActive = Math.abs(row.haloPct - budgetSettings.haloPct) < 0.01;
                    return (
                      <tr
                        key={row.haloPct}
                        className={isActive ? 'bg-[#1D4ED8]/5 font-semibold text-slate-900' : 'text-slate-700'}
                      >
                        <td className="py-1.5 pr-2">{row.haloPct}%</td>
                        <td className="py-1.5 px-2 text-right">
                          {row.feasible ? formatNumber(row.campaignAttendees, 2) : 'Infeasible'}
                        </td>
                        <td className="py-1.5 px-2 text-right text-[#15803D]">
                          {row.feasible ? formatSignedNumber(row.upliftVsHistorical, 2) : '—'}
                        </td>
                        <td className="py-1.5 pl-2 text-right">
                          {row.feasible ? `${row.sourceGroupSharePct.toFixed(1)}%` : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Sequential Forecast Bridge Summary */}
          <section className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
            <div className="pb-2 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Sequential Forecast Bridge ({formatNumber(histBaselineTotal)} → {formatNumber(planSummary.attendees, 1)})
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Reconciled sequential accounting (deltas sum exactly to final forecast)
                </p>
              </div>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {liftBreakdown.map((driver) => (
                <div key={driver.id} className="py-2 flex items-start justify-between gap-3">
                  <div>
                    <div className="font-medium text-slate-800">{driver.label}</div>
                    {driver.subComponents && (
                      <div className="mt-0.5 text-[11px] text-slate-500 font-mono-num">
                        {driver.subComponents
                          .map((s) => `${s.label}: ${formatSignedNumber(s.attendees, 1)}`)
                          .join(' · ')}
                      </div>
                    )}
                  </div>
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
              ))}
            </div>
          </section>
        </div>
      </div>
      )}

      {/* Update 02 Expandable Growth Levers & Capacity Panel */}
      <GrowthLeversPanel
        ops={operationalAssumptions}
        channels={planChannels}
        volunteerSummary={volunteerSummary}
        liftBreakdown={liftBreakdown}
        onChange={onUpdateOperationalAssumptions}
      />

      {/* Collapsible Advanced Model Assumptions (Direct Elasticities) */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-5 py-3.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setAdvancedOpen(!advancedOpen)}
            aria-expanded={advancedOpen}
            className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800"
          >
            {advancedOpen ? (
              <ChevronDown className="w-4 h-4 text-slate-500" />
            ) : (
              <ChevronRight className="w-4 h-4 text-slate-500" />
            )}
            <span>Advanced Model Assumptions: Direct Channel Elasticities (0 &lt; β ≤ 1)</span>
          </button>
          <span className="text-[11px] text-[#B45309] font-medium">
            Planning assumptions · Not fitted causal estimates
          </span>
        </div>

        {advancedOpen && (
          <div className="px-5 pb-5 pt-3 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>
                Adjusting an elasticity triggers immediate re-optimisation across unlocked channels.
              </span>
              <button
                type="button"
                onClick={() => {
                  onUpdateBudgetSettings(
                    {
                      ...budgetSettings,
                      elasticities: createDefaultElasticities(benchmarkDataset.channels),
                    },
                    true
                  );
                  setFeedbackNote({
                    type: 'info',
                    text: 'Restored default channel elasticity assumptions.',
                  });
                }}
                className="text-[#1D4ED8] hover:underline font-medium shrink-0"
              >
                Reset Elasticities
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
              {benchmarkDataset.channels.map((ch) => (
                <div key={ch.id} className="text-xs space-y-1">
                  <label
                    htmlFor={`elasticity-${ch.id}`}
                    className="block font-medium text-slate-700 truncate"
                    title={ch.name}
                  >
                    {ch.id} · {ch.name}
                  </label>
                  <input
                    id={`elasticity-${ch.id}`}
                    type="number"
                    min={0.05}
                    max={1}
                    step={0.05}
                    value={budgetSettings.elasticities[ch.id] ?? ch.defaultElasticity}
                    onChange={(e) => handleElasticityChange(ch.id, Number(e.target.value))}
                    className="w-full h-8 px-2 font-mono-num text-xs border border-slate-300 rounded"
                  />
                  <div className="text-[10px] text-slate-400 font-mono-num">
                    Default: {ch.defaultElasticity.toFixed(2)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
