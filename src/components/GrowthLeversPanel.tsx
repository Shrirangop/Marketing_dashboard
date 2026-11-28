import { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, RotateCcw } from 'lucide-react';
import { BUDGET_CONSTANTS, createOperationalPreset } from '../data/seedData';
import type {
  ChannelComputed,
  LiftDriver,
  OperationalAssumptions,
  VolunteerCohortSummary,
} from '../types/growth';
import {
  formatNumber,
  formatSignedNumber,
  isOperationalModifiedFromPreset,
  validateOperationalAssumptions,
} from '../utils/calculations';

interface GrowthLeversPanelProps {
  ops: OperationalAssumptions;
  channels: ChannelComputed[];
  volunteerSummary: VolunteerCohortSummary;
  liftBreakdown: LiftDriver[];
  onChange: (nextOps: OperationalAssumptions) => void;
}

export function GrowthLeversPanel({
  ops,
  channels,
  volunteerSummary,
  liftBreakdown,
  onChange,
}: GrowthLeversPanelProps) {
  const [expanded, setExpanded] = useState(true);
  const [capsExpanded, setCapsExpanded] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [confirmSwitch, setConfirmSwitch] = useState<'base' | 'stretch' | 'restore' | null>(null);

  const isCustom =
    ops.preset === 'custom' ||
    (ops.preset === 'base' && isOperationalModifiedFromPreset(ops, 'base')) ||
    (ops.preset === 'stretch' && isOperationalModifiedFromPreset(ops, 'stretch'));

  const validation = validateOperationalAssumptions(ops);

  const getDriverDelta = (id: string) =>
    liftBreakdown.find((d) => d.id === id)?.attendees ?? 0;

  const earlyLaunchDelta =
    liftBreakdown
      .find((d) => d.id === 'LIFT-02')
      ?.subComponents?.find((s) => s.label.includes('Early launch'))?.attendees ?? 0;
  const volunteerDelta =
    liftBreakdown
      .find((d) => d.id === 'LIFT-02')
      ?.subComponents?.find((s) => s.label.includes('volunteer'))?.attendees ?? 0;

  const commitOps = (candidate: OperationalAssumptions) => {
    const check = validateOperationalAssumptions(candidate);
    if (!check.valid) {
      setValidationError(check.errors[0]);
      return;
    }
    setValidationError(null);
    onChange({
      ...candidate,
      preset: 'custom',
    });
  };

  const applyPreset = (target: 'base' | 'stretch') => {
    const fresh = createOperationalPreset(target);
    setValidationError(null);
    setConfirmSwitch(null);
    onChange(fresh);
  };

  const handlePresetClick = (target: 'base' | 'stretch') => {
    if (isCustom) {
      setConfirmSwitch(target);
    } else {
      applyPreset(target);
    }
  };

  const walkInOutOfRange =
    ops.walkIns < BUDGET_CONSTANTS.WALK_IN_SENSITIVITY_MIN ||
    ops.walkIns > BUDGET_CONSTANTS.WALK_IN_SENSITIVITY_MAX;

  return (
    <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
      {/* Collapsible Header */}
      <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
          className="flex items-center gap-2 text-left focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
        >
          {expanded ? (
            <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
          ) : (
            <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
          )}
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Operational Growth Levers &amp; Capacity Constraints
              </h3>
              <span
                className={`px-2 py-0.5 text-[11px] font-medium rounded border ${
                  isCustom
                    ? 'bg-amber-50 text-[#B45309] border-amber-200'
                    : 'bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                {isCustom
                  ? 'Custom Edits'
                  : ops.preset === 'stretch'
                  ? 'Stretch Preset'
                  : 'Base Preset'}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Assumptions are held fixed during budget optimisation and applied to the deterministic attendance funnel
            </p>
          </div>
        </button>

        {/* Preset & Reset Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label="Operational scenario presets"
            className="inline-flex items-center p-0.5 bg-slate-100 rounded border border-slate-200"
          >
            <button
              type="button"
              onClick={() => handlePresetClick('base')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                ops.preset === 'base' && !isCustom
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Base Preset
            </button>
            <button
              type="button"
              onClick={() => handlePresetClick('stretch')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                ops.preset === 'stretch' && !isCustom
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Stretch Preset
            </button>
          </div>

          {isCustom && (
            <button
              type="button"
              onClick={() => setConfirmSwitch('restore')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restore Defaults
            </button>
          )}
        </div>
      </div>

      {/* Confirmation Banner if switching with unsaved custom edits */}
      {confirmSwitch && (
        <div className="px-5 py-3 bg-amber-50 border-b border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <span className="text-slate-800">
            {confirmSwitch === 'restore'
              ? 'Restore Base preset defaults? Your custom operational edits will be cleared.'
              : `Switch to ${confirmSwitch === 'stretch' ? 'Stretch' : 'Base'} preset? Your custom operational edits will be replaced.`}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmSwitch(null)}
              className="px-2.5 py-1 text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
            >
              Keep Custom
            </button>
            <button
              type="button"
              onClick={() =>
                applyPreset(confirmSwitch === 'restore' ? 'base' : confirmSwitch)
              }
              className="px-2.5 py-1 text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded font-medium"
            >
              Confirm Reset
            </button>
          </div>
        </div>
      )}

      {validationError && (
        <div
          role="alert"
          className="px-5 py-2.5 bg-red-50 border-b border-red-200 text-xs text-[#B91C1C] flex items-center justify-between gap-2"
        >
          <span>{validationError} Last valid operational scenario preserved.</span>
          <button
            type="button"
            onClick={() => setValidationError(null)}
            className="underline font-medium"
          >
            Dismiss
          </button>
        </div>
      )}

      {expanded && (
        <div className="p-5 space-y-5">
          {/* Planning warnings */}
          {validation.warnings.length > 0 && (
            <div className="p-3 rounded border border-amber-200 bg-amber-50/60 text-xs text-slate-700 space-y-1">
              {validation.warnings.map((w) => (
                <div key={w} className="flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-[#B45309] shrink-0 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {/* 1. Creative Refresh */}
            <div className="border border-slate-200 rounded-md p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-slate-900">
                    Creative Refresh (Paid Social)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Direct Paid Social leads only (excludes halo)
                  </div>
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ops.creativeRefresh.enabled}
                    onChange={(e) =>
                      commitOps({
                        ...ops,
                        creativeRefresh: { ...ops.creativeRefresh, enabled: e.target.checked },
                      })
                    }
                    className="rounded border-slate-300 text-[#1D4ED8]"
                  />
                  <span>{ops.creativeRefresh.enabled ? 'On' : 'Off'}</span>
                </label>
              </div>

              <div>
                <label
                  htmlFor="ops-creative-uplift"
                  className="block text-[11px] text-slate-600 mb-1"
                >
                  Direct Acquisition Uplift (%)
                </label>
                <input
                  id="ops-creative-uplift"
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  disabled={!ops.creativeRefresh.enabled}
                  value={ops.creativeRefresh.paidSocialUpliftPct}
                  onChange={(e) =>
                    commitOps({
                      ...ops,
                      creativeRefresh: {
                        ...ops.creativeRefresh,
                        paidSocialUpliftPct: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full h-8 px-2.5 text-xs font-mono-num border border-slate-300 rounded disabled:bg-slate-50 disabled:text-slate-400"
                />
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="text-slate-500">Sequential impact</span>
                <span className="font-mono-num font-semibold text-[#15803D]">
                  {formatSignedNumber(getDriverDelta('LIFT-05'), 1)} att.
                </span>
              </div>
            </div>

            {/* 2. Early Launch */}
            <div className="border border-slate-200 rounded-md p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-slate-900">
                    Early Week-1 Launch
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Relative reg. uplift on College &amp; Referrals
                  </div>
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ops.earlyLaunch.enabled}
                    onChange={(e) =>
                      commitOps({
                        ...ops,
                        earlyLaunch: { ...ops.earlyLaunch, enabled: e.target.checked },
                      })
                    }
                    className="rounded border-slate-300 text-[#1D4ED8]"
                  />
                  <span>{ops.earlyLaunch.enabled ? 'On' : 'Off'}</span>
                </label>
              </div>

              <div>
                <label
                  htmlFor="ops-early-uplift"
                  className="block text-[11px] text-slate-600 mb-1"
                >
                  Registration Uplift (%)
                </label>
                <input
                  id="ops-early-uplift"
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  disabled={!ops.earlyLaunch.enabled}
                  value={ops.earlyLaunch.registrationUpliftPct}
                  onChange={(e) =>
                    commitOps({
                      ...ops,
                      earlyLaunch: {
                        ...ops.earlyLaunch,
                        registrationUpliftPct: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full h-8 px-2.5 text-xs font-mono-num border border-slate-300 rounded disabled:bg-slate-50 disabled:text-slate-400"
                />
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="text-slate-500">Early-launch step impact</span>
                <span className="font-mono-num font-semibold text-[#15803D]">
                  {formatSignedNumber(earlyLaunchDelta, 1)} att.
                </span>
              </div>
            </div>

            {/* 3. Gate Recovery */}
            <div className="border border-slate-200 rounded-md p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-slate-900">
                    Gate-Entry Recovery
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Share of historical gate-failure bursts prevented
                  </div>
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ops.gateRecovery.enabled}
                    onChange={(e) =>
                      commitOps({
                        ...ops,
                        gateRecovery: { ...ops.gateRecovery, enabled: e.target.checked },
                      })
                    }
                    className="rounded border-slate-300 text-[#1D4ED8]"
                  />
                  <span>{ops.gateRecovery.enabled ? 'On' : 'Off'}</span>
                </label>
              </div>

              <div>
                <label
                  htmlFor="ops-gate-prev"
                  className="block text-[11px] text-slate-600 mb-1"
                >
                  Failures Prevented (%)
                </label>
                <input
                  id="ops-gate-prev"
                  type="number"
                  min={0}
                  max={100}
                  step={5}
                  disabled={!ops.gateRecovery.enabled}
                  value={ops.gateRecovery.preventionRatePct}
                  onChange={(e) =>
                    commitOps({
                      ...ops,
                      gateRecovery: {
                        ...ops.gateRecovery,
                        preventionRatePct: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full h-8 px-2.5 text-xs font-mono-num border border-slate-300 rounded disabled:bg-slate-50 disabled:text-slate-400"
                />
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="text-slate-500">Sequential impact</span>
                <span className="font-mono-num font-semibold text-[#15803D]">
                  {formatSignedNumber(getDriverDelta('LIFT-03'), 1)} att.
                </span>
              </div>
            </div>

            {/* 4. Waitlist Recovery */}
            <div className="border border-slate-200 rounded-md p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-slate-900">
                    Waitlist Hygiene Recovery
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Converts eligible unresolved waitlist to confirmed
                  </div>
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ops.waitlistRecovery.enabled}
                    onChange={(e) =>
                      commitOps({
                        ...ops,
                        waitlistRecovery: {
                          ...ops.waitlistRecovery,
                          enabled: e.target.checked,
                        },
                      })
                    }
                    className="rounded border-slate-300 text-[#1D4ED8]"
                  />
                  <span>{ops.waitlistRecovery.enabled ? 'On' : 'Off'}</span>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor="ops-wl-recovery"
                    className="block text-[11px] text-slate-600 mb-1"
                  >
                    Recovery (%)
                  </label>
                  <input
                    id="ops-wl-recovery"
                    type="number"
                    min={0}
                    max={100}
                    step={5}
                    disabled={!ops.waitlistRecovery.enabled}
                    value={ops.waitlistRecovery.recoveryRatePct}
                    onChange={(e) =>
                      commitOps({
                        ...ops,
                        waitlistRecovery: {
                          ...ops.waitlistRecovery,
                          recoveryRatePct: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full h-8 px-2 text-xs font-mono-num border border-slate-300 rounded disabled:bg-slate-50 disabled:text-slate-400"
                  />
                </div>
                <div>
                  <label
                    htmlFor="ops-wl-elig"
                    className="block text-[11px] text-slate-600 mb-1"
                  >
                    Eligible (%)
                  </label>
                  <input
                    id="ops-wl-elig"
                    type="number"
                    min={0}
                    max={100}
                    step={5}
                    disabled={!ops.waitlistRecovery.enabled}
                    value={ops.waitlistRecovery.eligibilityPct}
                    onChange={(e) =>
                      commitOps({
                        ...ops,
                        waitlistRecovery: {
                          ...ops.waitlistRecovery,
                          eligibilityPct: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full h-8 px-2 text-xs font-mono-num border border-slate-300 rounded disabled:bg-slate-50 disabled:text-slate-400"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="text-slate-500">Sequential impact</span>
                <span className="font-mono-num font-semibold text-[#15803D]">
                  {formatSignedNumber(getDriverDelta('LIFT-04'), 1)} att.
                </span>
              </div>
            </div>

            {/* 5. Walk-ins & Venue Capacity */}
            <div className="border border-slate-200 rounded-md p-4 space-y-3">
              <div>
                <div className="text-xs font-semibold text-slate-900">
                  Walk-ins &amp; Venue Capacity
                </div>
                <div className="text-[11px] text-slate-500">
                  Sensitivity range: 75–175 walk-ins · Optional cap K
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor="ops-walkins"
                    className="block text-[11px] text-slate-600 mb-1"
                  >
                    Walk-ins {walkInOutOfRange ? '(Warning)' : ''}
                  </label>
                  <input
                    id="ops-walkins"
                    type="number"
                    min={0}
                    step={5}
                    value={ops.walkIns}
                    onChange={(e) =>
                      commitOps({ ...ops, walkIns: Number(e.target.value) })
                    }
                    className={`w-full h-8 px-2 text-xs font-mono-num border rounded ${
                      walkInOutOfRange
                        ? 'border-amber-400 bg-amber-50/40'
                        : 'border-slate-300'
                    }`}
                  />
                </div>
                <div>
                  <label
                    htmlFor="ops-venue-cap"
                    className="block text-[11px] text-slate-600 mb-1"
                  >
                    Venue Cap (Optional)
                  </label>
                  <input
                    id="ops-venue-cap"
                    type="number"
                    min={0}
                    step={50}
                    placeholder="Unspecified"
                    value={ops.venueCapacity ?? ''}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      commitOps({
                        ...ops,
                        venueCapacity: raw === '' ? null : Math.round(Number(raw)),
                      });
                    }}
                    className="w-full h-8 px-2 text-xs font-mono-num border border-slate-300 rounded placeholder:text-slate-400"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="text-slate-500">
                  {ops.venueCapacity === null
                    ? 'Capacity not established'
                    : `Cap: ${formatNumber(ops.venueCapacity)}`}
                </span>
                <span className="font-mono-num text-slate-700">
                  Walk-in Δ {formatSignedNumber(getDriverDelta('LIFT-06'), 1)}
                </span>
              </div>
            </div>

            {/* 6. Unpaid Volunteers Cohort */}
            <div className="border border-slate-200 rounded-md p-4 space-y-3 md:col-span-2 xl:col-span-1">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-slate-900">
                    Unpaid Volunteers (C01 Cohort)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {volunteerSummary.grossLeadsPerVolunteer.toFixed(1)} gross /{' '}
                    {volunteerSummary.netLeadsPerVolunteer.toFixed(1)} net leads per volunteer
                  </div>
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ops.volunteers.enabled}
                    onChange={(e) =>
                      commitOps({
                        ...ops,
                        volunteers: { ...ops.volunteers, enabled: e.target.checked },
                      })
                    }
                    className="rounded border-slate-300 text-[#1D4ED8]"
                  />
                  <span>{ops.volunteers.enabled ? 'On' : 'Off'}</span>
                </label>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label
                    htmlFor="ops-vol-count"
                    className="block text-[11px] text-slate-600 mb-1"
                  >
                    Volunteers
                  </label>
                  <input
                    id="ops-vol-count"
                    type="number"
                    min={0}
                    step={1}
                    disabled={!ops.volunteers.enabled}
                    value={ops.volunteers.activeCount}
                    onChange={(e) =>
                      commitOps({
                        ...ops,
                        volunteers: {
                          ...ops.volunteers,
                          activeCount: Math.round(Number(e.target.value)),
                        },
                      })
                    }
                    className="w-full h-8 px-2 text-xs font-mono-num border border-slate-300 rounded disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label
                    htmlFor="ops-vol-gross"
                    className="block text-[11px] text-slate-600 mb-1"
                  >
                    Gross/Vol
                  </label>
                  <input
                    id="ops-vol-gross"
                    type="number"
                    min={0}
                    step={1}
                    disabled={!ops.volunteers.enabled}
                    value={ops.volunteers.grossLeadsPerVolunteer}
                    onChange={(e) =>
                      commitOps({
                        ...ops,
                        volunteers: {
                          ...ops.volunteers,
                          grossLeadsPerVolunteer: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full h-8 px-2 text-xs font-mono-num border border-slate-300 rounded disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label
                    htmlFor="ops-vol-dup"
                    className="block text-[11px] text-slate-600 mb-1"
                  >
                    Dup. %
                  </label>
                  <input
                    id="ops-vol-dup"
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    disabled={!ops.volunteers.enabled}
                    value={ops.volunteers.duplicateDeductionPct}
                    onChange={(e) =>
                      commitOps({
                        ...ops,
                        volunteers: {
                          ...ops.volunteers,
                          duplicateDeductionPct: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full h-8 px-2 text-xs font-mono-num border border-slate-300 rounded disabled:bg-slate-50"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label
                    htmlFor="ops-vol-reg"
                    className="block text-[11px] text-slate-600 mb-1"
                  >
                    Reg %
                  </label>
                  <input
                    id="ops-vol-reg"
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    disabled={!ops.volunteers.enabled}
                    value={ops.volunteers.registrationRatePct}
                    onChange={(e) =>
                      commitOps({
                        ...ops,
                        volunteers: {
                          ...ops.volunteers,
                          registrationRatePct: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full h-8 px-2 text-xs font-mono-num border border-slate-300 rounded disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label
                    htmlFor="ops-vol-conf"
                    className="block text-[11px] text-slate-600 mb-1"
                  >
                    Conf %
                  </label>
                  <input
                    id="ops-vol-conf"
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    disabled={!ops.volunteers.enabled}
                    value={ops.volunteers.confirmationRatePct}
                    onChange={(e) =>
                      commitOps({
                        ...ops,
                        volunteers: {
                          ...ops.volunteers,
                          confirmationRatePct: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full h-8 px-2 text-xs font-mono-num border border-slate-300 rounded disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label
                    htmlFor="ops-vol-att"
                    className="block text-[11px] text-slate-600 mb-1"
                  >
                    Att %
                  </label>
                  <input
                    id="ops-vol-att"
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    disabled={!ops.volunteers.enabled}
                    value={ops.volunteers.verifiedAttendanceRatePct}
                    onChange={(e) =>
                      commitOps({
                        ...ops,
                        volunteers: {
                          ...ops.volunteers,
                          verifiedAttendanceRatePct: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full h-8 px-2 text-xs font-mono-num border border-slate-300 rounded disabled:bg-slate-50"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="text-slate-500">
                  Realised {formatNumber(volunteerSummary.realisedNetLeads, 1)} /{' '}
                  {formatNumber(volunteerSummary.netLeads, 1)} net leads
                </span>
                <span className="font-mono-num font-semibold text-[#15803D]">
                  {formatSignedNumber(volunteerDelta, 1)} att.
                </span>
              </div>
            </div>
          </div>

          {/* Channel Lead Caps & Reach Assumption */}
          <div className="border border-slate-200 rounded-md overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setCapsExpanded(!capsExpanded)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800"
              >
                {capsExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                )}
                <span>Channel Lead Caps &amp; Reach Scenario Assumptions</span>
              </button>

              <div className="flex items-center gap-4 text-xs">
                {ops.estimatedUniqueReach !== null && (
                  <span className="text-slate-500">
                    Scenario Reach Assumption:{' '}
                    <strong className="font-mono-num text-slate-700">
                      {formatNumber(ops.estimatedUniqueReach)}
                    </strong>{' '}
                    (not spend-modelled)
                  </span>
                )}
                <label className="inline-flex items-center gap-1.5 font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ops.enforceLeadCaps}
                    onChange={(e) =>
                      commitOps({ ...ops, enforceLeadCaps: e.target.checked })
                    }
                    className="rounded border-slate-300 text-[#1D4ED8]"
                  />
                  <span>Enforce Channel Lead Caps</span>
                </label>
              </div>
            </div>

            {capsExpanded && (
              <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-white border-t border-slate-200">
                {channels.map((ch) => {
                  const capVal = ops.channelLeadCaps[ch.id];
                  return (
                    <div key={ch.id} className="text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <label
                          htmlFor={`lead-cap-${ch.id}`}
                          className="font-medium text-slate-700 truncate"
                        >
                          {ch.id} · {ch.name}
                        </label>
                        {ch.leadCapBinding && (
                          <span className="text-[10px] font-medium text-[#B45309]">
                            Binding
                          </span>
                        )}
                      </div>
                      <input
                        id={`lead-cap-${ch.id}`}
                        type="number"
                        min={0}
                        step={50}
                        disabled={!ops.enforceLeadCaps}
                        placeholder="No cap"
                        value={capVal ?? ''}
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          commitOps({
                            ...ops,
                            channelLeadCaps: {
                              ...ops.channelLeadCaps,
                              [ch.id]: raw === '' ? null : Math.round(Number(raw)),
                            },
                          });
                        }}
                        className="w-full h-8 px-2 font-mono-num text-xs border border-slate-300 rounded disabled:bg-slate-50"
                      />
                      <div className="text-[11px] text-slate-500 font-mono-num">
                        Demand: {formatNumber(ch.impliedBaselineLeads, 0)} · Realised:{' '}
                        {formatNumber(ch.totalChannelLeads, 0)}
                        {ch.lostBaselineLeads > 0.5 &&
                          ` (${formatNumber(ch.lostBaselineLeads, 0)} capped)`}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
