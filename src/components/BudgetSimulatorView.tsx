import { useMemo, useState } from 'react';
import { Lock, RotateCcw, Scale, Unlock } from 'lucide-react';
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
  CHANNEL_SEEDS,
  getInitialChannelBudgets,
} from '../data/seedData';
import type {
  ChannelComputed,
  DashboardSummary,
  DatasetMode,
} from '../types/growth';
import {
  clampChannelSpend,
  fitBudgetsToMarketingCap,
  formatINR,
  formatNumber,
  formatSignedNumber,
  updateChannelBudgetWithGuardrails,
} from '../utils/calculations';

interface BudgetSimulatorViewProps {
  datasetMode: DatasetMode;
  onSwitchToPlan: () => void;
  channelBudgets: Record<string, number>;
  planChannels: ChannelComputed[];
  planSummary: DashboardSummary;
  capEnforcement: boolean;
  onToggleCapEnforcement: (enabled: boolean) => void;
  onUpdateBudgets: (budgets: Record<string, number>) => void;
}

export function BudgetSimulatorView({
  datasetMode,
  onSwitchToPlan,
  channelBudgets,
  planChannels,
  planSummary,
  capEnforcement,
  onToggleCapEnforcement,
  onUpdateBudgets,
}: BudgetSimulatorViewProps) {
  const [feedbackNote, setFeedbackNote] = useState<string | null>(null);

  const marketingUsed = planSummary.marketingSpend;
  const marketingCap = BUDGET_CONSTANTS.MARKETING_BUDGET_CAP;
  const marketingDiff = marketingCap - marketingUsed;
  const utilizationPct = Math.min(100, Math.round((marketingUsed / marketingCap) * 100));
  const isOverCap = marketingUsed > marketingCap;

  const handleChannelChange = (channelId: string, rawValue: number) => {
    const result = updateChannelBudgetWithGuardrails(
      channelBudgets,
      channelId,
      rawValue,
      capEnforcement
    );
    onUpdateBudgets(result.budgets);

    if (result.rebalancedAmount > 0) {
      setFeedbackNote(
        `Auto-rebalanced ${formatINR(result.rebalancedAmount)} from channels with guardrail slack to keep marketing spend ≤ ${formatINR(marketingCap)}.`
      );
    } else if (result.cappedByCeiling) {
      setFeedbackNote(
        `Reached the ${formatINR(marketingCap)} marketing ceiling. Lower another channel or disable Cap Lock to test over-cap scenarios.`
      );
    } else {
      setFeedbackNote(null);
    }
  };

  const handleApplyPreset = (preset: 'recommended' | 'proportional_2025' | 'max_low_cpa') => {
    if (preset === 'recommended') {
      onUpdateBudgets(getInitialChannelBudgets());
      setFeedbackNote('Restored recommended Mumbai 2026 channel allocation (₹295,000).');
      return;
    }

    if (preset === 'proportional_2025') {
      // Scale 2025 spend proportionally to ₹295,000 within 0.75x–2.0x guardrails
      const scale = marketingCap / BUDGET_CONSTANTS.HIST_TOTAL_SPEND;
      const next: Record<string, number> = {};
      for (const ch of CHANNEL_SEEDS) {
        next[ch.id] = clampChannelSpend(ch, Math.round(ch.histSpend * scale));
      }
      onUpdateBudgets(fitBudgetsToMarketingCap(next));
      setFeedbackNote('Applied 2025 proportional mix scaled to ₹295,000 marketing cap.');
      return;
    }

    // Max Low-CPA Scale: max out C05, C06, C04, C07 within guardrails, floor C02/C03, balance C01
    const rawMaxLowCpa: Record<string, number> = {
      C01: 44_000,
      C02: 69_750, // 0.75x floor
      C03: 44_250, // 0.75x floor
      C04: 62_000, // 2.0x cap
      C05: 38_000, // 2.0x cap
      C06: 21_000, // 1.5x scale
      C07: 16_000, // 1.0x maintain
    };
    onUpdateBudgets(fitBudgetsToMarketingCap(rawMaxLowCpa));
    setFeedbackNote('Applied Max Low-CPA Scale scenario within 0.75x–2.0x guardrails.');
  };

  const handleAutoFit = () => {
    onUpdateBudgets(fitBudgetsToMarketingCap(channelBudgets));
    setFeedbackNote(`Auto-fitted marketing spend to exactly ${formatINR(marketingCap)}.`);
  };

  const chartData = useMemo(
    () =>
      planChannels.map((ch) => ({
        name: ch.id,
        fullName: ch.name,
        histAttendees: ch.histAttendees,
        projAttendees: ch.projectedAttendees,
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
            Mumbai 2026 Budget Simulator
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Enforces 0.75x–2.0x per-channel guardrails vs. 2025 spend and the ₹295,000 marketing cap (+₹5,000 ops reserve)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onToggleCapEnforcement(!capEnforcement)}
            aria-pressed={capEnforcement}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#1D4ED8] ${
              capEnforcement
                ? 'border-[#1D4ED8]/30 bg-[#1D4ED8]/8 text-[#1D4ED8]'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {capEnforcement ? (
              <Lock className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Unlock className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{capEnforcement ? '₹295k Cap Locked' : 'Cap Unlocked'}</span>
          </button>

          {marketingDiff !== 0 && (
            <button
              type="button"
              onClick={handleAutoFit}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#1D4ED8] text-white hover:bg-[#1E40AF] transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
            >
              <Scale className="w-3.5 h-3.5 shrink-0" />
              <span>Auto-Fit to ₹295,000</span>
            </button>
          )}
        </div>
      </div>

      {/* Notice if viewing simulator while Dataset Switcher is on 2025 Historical */}
      {datasetMode === 'historical_2025' && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 bg-white border border-amber-300 rounded-md text-xs">
          <p className="text-slate-700">
            Top-bar Dataset Switcher is currently set to{' '}
            <strong className="font-semibold text-slate-900">
              CampusFest 2025 Historical Baseline
            </strong>
            . Edits below modify the live{' '}
            <strong className="font-semibold text-slate-900">Mumbai 2026 Plan</strong>{' '}
            model and persist automatically.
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
                isOverCap
                  ? 'text-[#B91C1C]'
                  : marketingDiff === 0
                  ? 'text-[#15803D]'
                  : 'text-[#B45309]'
              }`}
            >
              {isOverCap
                ? `Over by ${formatINR(Math.abs(marketingDiff))}`
                : marketingDiff === 0
                ? 'On Cap'
                : `${formatINR(marketingDiff)} free`}
            </span>
          </div>
          <div className="mt-1.5 font-mono-num text-2xl font-semibold text-slate-900">
            {formatINR(marketingUsed)}
          </div>
          <div className="mt-2 w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-150 ${
                isOverCap ? 'bg-[#B91C1C]' : 'bg-[#1D4ED8]'
              }`}
              style={{ width: `${utilizationPct}%` }}
            />
          </div>
          <div className="mt-1.5 text-[11px] text-slate-500 font-mono-num">
            Cap {formatINR(marketingCap)} · Total w/ Reserve {formatINR(planSummary.totalBudgetUsed)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Projected Attendees</span>
            <span className="text-[11px] font-medium text-[#B45309]">Model/Assumed</span>
          </div>
          <div className="mt-1.5 font-mono-num text-2xl font-semibold text-slate-900">
            {formatNumber(planSummary.attendees)}
          </div>
          <div className="mt-2 text-xs text-slate-600 flex items-center justify-between">
            <span>vs Base (2,700)</span>
            <span
              className={`font-mono-num font-medium ${
                planSummary.deltaVsBaseTarget >= 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'
              }`}
            >
              {formatSignedNumber(planSummary.deltaVsBaseTarget)}
            </span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500 flex items-center justify-between">
            <span>vs Stretch (3,000)</span>
            <span className="font-mono-num">
              {formatSignedNumber(planSummary.deltaVsStretchTarget)}
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Simulated Blended CPA</span>
            <span className="font-mono-num text-[11px] text-slate-500">Target ≤ ₹115</span>
          </div>
          <div className="mt-1.5 font-mono-num text-2xl font-semibold text-slate-900">
            {formatINR(planSummary.blendedCpa)}
          </div>
          <div className="mt-2 text-xs text-slate-600 flex items-center justify-between">
            <span>Channel-Only CPA</span>
            <span className="font-mono-num">{formatINR(planSummary.marketingOnlyCpa)}</span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500 flex items-center justify-between">
            <span>vs 2025 Baseline (₹134)</span>
            <span
              className={`font-mono-num font-medium whitespace-nowrap ${
                planSummary.blendedCpa <= 134 ? 'text-[#15803D]' : 'text-[#B91C1C]'
              }`}
            >
              {planSummary.blendedCpa === 134
                ? 'Baseline'
                : `${planSummary.blendedCpa < 134 ? '-' : '+'}${formatINR(
                    Math.abs(planSummary.blendedCpa - 134)
                  )}`}
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="text-xs text-slate-500">Budget Reallocation Lift</div>
          <div className="mt-1.5 font-mono-num text-2xl font-semibold text-[#15803D]">
            {formatSignedNumber(planSummary.budgetReallocationLift)}
          </div>
          <div className="mt-2 text-xs text-slate-600 flex items-center justify-between">
            <span>Ops &amp; Gate Lift</span>
            <span className="font-mono-num text-slate-800">
              +{planSummary.operationalLift}
            </span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500 flex items-center justify-between">
            <span>Walk-ins (125 + 5)</span>
            <span className="font-mono-num">{planSummary.walkInAttendees}</span>
          </div>
        </div>
      </section>

      {/* Scenario Presets & Live Feedback */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white border border-slate-200 rounded-md px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-600 mr-1">Scenarios:</span>
          <button
            type="button"
            onClick={() => handleApplyPreset('recommended')}
            className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/80 rounded transition-colors whitespace-nowrap"
          >
            Recommended 2026 Plan
          </button>
          <button
            type="button"
            onClick={() => handleApplyPreset('max_low_cpa')}
            className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/80 rounded transition-colors whitespace-nowrap"
          >
            Max Low-CPA Scale
          </button>
          <button
            type="button"
            onClick={() => handleApplyPreset('proportional_2025')}
            className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/80 rounded transition-colors whitespace-nowrap"
          >
            2025 Proportional Mix
          </button>
        </div>

        {feedbackNote && (
          <div
            role="status"
            className="text-xs text-slate-600 flex items-center gap-2"
          >
            <span>{feedbackNote}</span>
          </div>
        )}
      </div>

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
                Drag sliders or type exact rupee figures; bounds lock strictly to 0.75x–2.0x of 2025 spend
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleApplyPreset('recommended')}
              aria-label="Reset channel sliders to recommended 2026 plan"
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Mix
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {planChannels.map((ch) => {
              const sliderId = `slider-${ch.id}`;
              const inputId = `input-${ch.id}`;
              const atFloor = ch.currentSpend <= ch.minSpend;
              const atCeiling = ch.currentSpend >= ch.maxSpend;

              return (
                <div key={ch.id} className="px-5 py-4 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono-num text-xs text-slate-400">
                          {ch.id}
                        </span>
                        <label
                          htmlFor={sliderId}
                          className="text-sm font-semibold text-slate-900 truncate"
                        >
                          {ch.name}
                        </label>
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        2025: <span className="font-mono-num">{formatINR(ch.histSpend)}</span> ({ch.histAttendees} att · {formatINR(ch.histCpa)} CPA) · {ch.guardrailLabel}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <div className="font-mono-num text-xs font-semibold text-slate-900">
                          {formatNumber(ch.projectedAttendees)} att.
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
                          value={ch.currentSpend}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            if (Number.isFinite(val)) {
                              handleChannelChange(ch.id, val);
                            }
                          }}
                          className="w-24 px-2 py-1.5 text-right font-mono-num text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-r focus:outline-none focus:border-[#1D4ED8] focus:ring-1 focus:ring-[#1D4ED8]"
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
                      value={ch.currentSpend}
                      aria-label={`${ch.name} budget slider`}
                      onChange={(e) => handleChannelChange(ch.id, Number(e.target.value))}
                      className="risa-slider flex-1 w-full"
                    />
                    <span className="font-mono-num text-[11px] text-slate-400 w-16 text-right shrink-0">
                      {formatINR(ch.maxSpend)}
                    </span>
                  </div>

                  {/* Guardrail status metadata line */}
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span className="font-mono-num">
                      Multiplier: <strong className="text-slate-700">{ch.multiplierVsHist.toFixed(2)}x</strong> vs 2025
                      {atFloor && ' · At 0.75x floor'}
                      {atCeiling && ' · At 2.0x cap'}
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
                      {formatSignedNumber(ch.attendeeDeltaVsHist)} attendees vs 2025
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Right Side: Live Attendance Impact Chart */}
        <section className="xl:col-span-5 bg-white border border-slate-200 rounded-md p-5 space-y-5">
          <div className="pb-3 border-b border-slate-100">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Projected vs. 2025 Verified Attendees by Channel
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Updates in real time as you adjust channel spend guardrails
            </p>
          </div>

          <div className="h-72 w-full">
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
                <Legend
                  wrapperStyle={{ fontSize: 12, paddingTop: 8 }}
                />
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

          {/* Guardrail Rule Summary */}
          <div className="pt-4 border-t border-slate-100 space-y-2 text-xs text-slate-600">
            <div className="font-semibold text-slate-900">Model Guardrails &amp; Reserve</div>
            <p className="leading-relaxed">
              Every channel is bounded to <span className="font-mono-num text-slate-800">0.75x–2.0x</span> of 2025 spend with diminishing-returns elasticity anchored to the Mumbai 2026 base forecast.
            </p>
            <p className="leading-relaxed">
              Total event budget of <span className="font-mono-num text-slate-800">₹300,000</span> reserves <span className="font-mono-num text-slate-800">₹5,000</span> for gate scanners, volunteer onboarding, and waitlist hygiene operations.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
