import {
  BUDGET_CONSTANTS,
  DEFAULT_BENCHMARK_DATASET,
  createDefaultBudgetSettings,
  createExperimentsForDataset,
  createInitialState,
  createOperationalPreset,
} from '../data/seedData';
import type {
  BenchmarkDataset,
  BudgetModelSettings,
  ChannelComputed,
  DashboardSummary,
  DatasetMode,
  ExecutionTask,
  FunnelStage,
  HaloSensitivityRow,
  LiftDriver,
  OperationalAssumptions,
  PersistedDashboardState,
  VolunteerCohortSummary,
} from '../types/growth';
import {
  computeHaloSensitivity,
  getChannelBounds,
  redistributeManualAllocation,
  solveOptimalAllocation,
} from './optimizer';
import {
  computeOperationalFunnel,
  computeSequentialWaterfall,
  solveTargetLedBudget,
  validateOperationalAssumptions,
} from './funnel';

export {
  computeChannelDirectAndHalo,
  computeHaloDecomposition,
  computeHaloSensitivity,
  computePhysicalCohortAttendance,
  getChannelBounds,
  redistributeManualAllocation,
  solveOptimalAllocation,
  validateBenchmarkDataset,
  validateHaloPct,
} from './optimizer';

export {
  computeChannelHistoricalRates,
  computeOperationalFunnel,
  computeSequentialWaterfall,
  solveTargetLedBudget,
  validateOperationalAssumptions,
} from './funnel';

export function formatINR(amount: number | null): string {
  if (amount === null || !Number.isFinite(amount)) return 'N/A';
  const rounded = Math.round(amount);
  const sign = rounded < 0 ? '-' : '';
  return `${sign}₹${Math.abs(rounded).toLocaleString('en-US')}`;
}

export function formatNumber(value: number | null, decimals = 0): string {
  if (value === null || !Number.isFinite(value)) return 'N/A';
  if (decimals > 0) {
    return value.toLocaleString('en-US', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }
  return Math.round(value).toLocaleString('en-US');
}

export function formatSignedNumber(value: number, decimals = 0): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = decimals > 0 ? Number(value.toFixed(decimals)) : Math.round(value);
  if (rounded > 0) {
    return `+${
      decimals > 0
        ? rounded.toLocaleString('en-US', {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
          })
        : rounded.toLocaleString('en-US')
    }`;
  }
  if (rounded < 0) {
    return `-${
      decimals > 0
        ? Math.abs(rounded).toLocaleString('en-US', {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
          })
        : Math.abs(rounded).toLocaleString('en-US')
    }`;
  }
  return '0';
}

export function computeTaskCompletion(tasks: ExecutionTask[]): {
  completedTasks: number;
  totalTasks: number;
  taskCompletionPct: number;
} {
  const totalTasks = tasks.length;
  const completedTasks = tasks.filter((t) => t.status === 'Done').length;
  const taskCompletionPct =
    totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;
  return { completedTasks, totalTasks, taskCompletionPct };
}

export function createSolvedInitialState(
  dataset: BenchmarkDataset = DEFAULT_BENCHMARK_DATASET
): PersistedDashboardState {
  const base = createInitialState();
  const isDefault = dataset.id === DEFAULT_BENCHMARK_DATASET.id;
  const budgetSettings = createDefaultBudgetSettings(dataset);
  const operationalAssumptions = createOperationalPreset('base', dataset.channels);
  const marketingBudget = Math.max(0, budgetSettings.totalBudget - budgetSettings.reserve);

  const opt = solveOptimalAllocation({
    dataset,
    marketingBudget,
    haloPct: budgetSettings.haloPct,
    elasticities: budgetSettings.elasticities,
    lockedChannels: budgetSettings.lockedChannels,
    leadCaps: operationalAssumptions.channelLeadCaps,
    enforceLeadCaps: operationalAssumptions.enforceLeadCaps,
    roundToRupees: true,
  });

  const fallbackChannelBudgets = Object.fromEntries(
    dataset.channels.map((ch) => [ch.id, Math.round(ch.histSpend)])
  );
  const channelBudgets = opt.feasible
    ? opt.allocations
    : isDefault
    ? base.channelBudgets
    : fallbackChannelBudgets;
  const experiments = isDefault ? base.experiments : createExperimentsForDataset(dataset);
  const tasks = isDefault ? base.tasks : [];

  return {
    ...base,
    activeDatasetId: dataset.id,
    activeScenarioId: 'preset_base',
    savedScenarios: [],
    budgetSettings,
    operationalAssumptions,
    channelBudgets,
    experiments,
    tasks,
    campaignRecords: [],
    simulatorChanges: [],
    projectRecordsByDataset: {
      [dataset.id]: {
        experiments,
        tasks,
        campaignRecords: [],
        simulatorChanges: [],
        savedScenarios: [],
        activeScenarioId: 'preset_base',
        datasetMode: 'plan_2026',
        channelBudgets,
        budgetSettings,
        operationalAssumptions,
        capEnforcement: true,
      },
    },
  };
}

export interface ComputedScenarioOutput {
  channels: ChannelComputed[];
  summary: DashboardSummary;
  funnel: FunnelStage[];
  liftBreakdown: LiftDriver[];
  volunteerSummary: VolunteerCohortSummary;
  optimisation: ReturnType<typeof solveOptimalAllocation>;
  haloSensitivity: HaloSensitivityRow[];
}

export function computeScenarioDashboard(params: {
  mode: DatasetMode;
  dataset?: BenchmarkDataset;
  channelBudgets: Record<string, number>;
  budgetSettings?: BudgetModelSettings;
  operationalAssumptions?: OperationalAssumptions;
  tasks: ExecutionTask[];
}): ComputedScenarioOutput {
  const dataset = params.dataset ?? DEFAULT_BENCHMARK_DATASET;
  const budgetSettings = params.budgetSettings ?? createDefaultBudgetSettings(dataset);
  const ops = params.operationalAssumptions ?? createOperationalPreset('base', dataset.channels);
  const { completedTasks, totalTasks, taskCompletionPct } = computeTaskCompletion(params.tasks);

  const histSpendTotal = dataset.channels.reduce((s, c) => s + c.histSpend, 0);
  const histRegAtt = dataset.channels.reduce((s, c) => s + c.histAttendees, 0);
  const histTotalAtt = histRegAtt + dataset.histWalkIns;
  const histLeads = dataset.channels.reduce((s, c) => s + c.histLeads, 0);
  const histRegs = dataset.channels.reduce((s, c) => s + c.histRegistrations, 0);
  const histConf = dataset.channels.reduce((s, c) => s + c.histConfirmations, 0);

  if (params.mode === 'historical_2025') {
    const funnelRes = computeOperationalFunnel({
      dataset,
      allocations: {},
      haloPct: 0,
      elasticities: budgetSettings.elasticities,
      ops,
      isHistoricalMode: true,
    });

    const blendedCpa = histTotalAtt > 0 ? histSpendTotal / histTotalAtt : null;
    const marketingOnlyCpa = histTotalAtt > 0 ? histSpendTotal / histTotalAtt : null;

    const funnel: FunnelStage[] = [
      {
        stage: 'Campaign Leads',
        shortLabel: 'Leads',
        count: histLeads,
        conversionFromTop: 100,
        stepConversion: 100,
        detail: `${formatNumber(histLeads)} campaign-attributed leads (excl. ${dataset.histWalkIns} walk-ins)`,
        provenance: 'Sourced',
      },
      {
        stage: 'Registrations',
        shortLabel: 'Registrations',
        count: histRegs,
        conversionFromTop: histLeads > 0 ? Number(((histRegs / histLeads) * 100).toFixed(1)) : 0,
        stepConversion: histLeads > 0 ? Number(((histRegs / histLeads) * 100).toFixed(1)) : 0,
        detail: `${formatNumber(histConf)} confirmed · ${BUDGET_CONSTANTS.HIST_CANCELLED} cancelled · ${BUDGET_CONSTANTS.HIST_WAITLISTED} waitlisted · ${BUDGET_CONSTANTS.HIST_INTERESTED} interested`,
        provenance: 'Sourced',
      },
      {
        stage: 'Confirmations',
        shortLabel: 'Confirmations',
        count: histConf,
        conversionFromTop: histLeads > 0 ? Number(((histConf / histLeads) * 100).toFixed(1)) : 0,
        stepConversion: histRegs > 0 ? Number(((histConf / histRegs) * 100).toFixed(1)) : 0,
        detail: '11.8% attrition across cancellations, waitlist & interested',
        provenance: 'Sourced',
      },
      {
        stage: 'Registered Verified',
        shortLabel: 'Verified Reg.',
        count: histRegAtt,
        conversionFromTop: histLeads > 0 ? Number(((histRegAtt / histLeads) * 100).toFixed(1)) : 0,
        stepConversion: histConf > 0 ? Number(((histRegAtt / histConf) * 100).toFixed(1)) : 0,
        detail: `${formatNumber(histRegAtt)} registered verified (+ ${dataset.histWalkIns} walk-ins = ${formatNumber(histTotalAtt)} total; 60 lost in gate scanner bursts)`,
        provenance: 'Sourced',
      },
    ];

    const summary: DashboardSummary = {
      attendees: histTotalAtt,
      demandAttendees: histTotalAtt,
      excessDemand: 0,
      venueCapacity: null,
      registeredAttendees: histRegAtt,
      walkInAttendees: dataset.histWalkIns,
      campaignBaselineAttendees: histRegAtt,
      totalModelCredit: histRegAtt,
      optimalCampaignAttendees: histRegAtt,
      opportunityCostAttendees: 0,
      baseTarget: 2_200,
      stretchTarget: 2_200,
      deltaVsBaseTarget: histTotalAtt - 2_200,
      deltaVsStretchTarget: histTotalAtt - 2_200,
      deltaVsHistorical: 0,
      marketingSpend: histSpendTotal,
      operationalReserve: 0,
      totalBudgetUsed: histSpendTotal,
      totalBudgetCap: dataset.defaultTotalBudget,
      marketingBudgetCap: dataset.defaultTotalBudget,
      marketingBudgetRemaining: dataset.defaultTotalBudget - histSpendTotal,
      blendedCpa,
      marketingOnlyCpa,
      funnelConversionRate:
        histLeads > 0 ? Number(((histRegAtt / histLeads) * 100).toFixed(1)) : 0,
      registeredShowUpRate:
        histConf > 0 ? Number(((histRegAtt / histConf) * 100).toFixed(1)) : 0,
      budgetReallocationLift: 0,
      operationalLift: 0,
      walkInAdjustment: 0,
      taskCompletionPct,
      completedTasks,
      totalTasks,
      warnings: [],
      unsupportedReasons: [],
    };

    const dummyOpt = solveOptimalAllocation({
      dataset,
      marketingBudget: histSpendTotal,
      haloPct: 0,
      elasticities: budgetSettings.elasticities,
      roundToRupees: true,
    });

    return {
      channels: funnelRes.channelResults,
      summary,
      funnel,
      liftBreakdown: [],
      volunteerSummary: funnelRes.volunteerSummary,
      optimisation: dummyOpt,
      haloSensitivity: [],
    };
  }

  // Plan 2026 Mode
  const marketingBudgetCap = Math.max(0, budgetSettings.totalBudget - budgetSettings.reserve);

  const optimisation = solveOptimalAllocation({
    dataset,
    marketingBudget: marketingBudgetCap,
    haloPct: budgetSettings.haloPct,
    elasticities: budgetSettings.elasticities,
    lockedChannels: budgetSettings.lockedChannels,
    currentAllocations: params.channelBudgets,
    leadCaps: ops.channelLeadCaps,
    enforceLeadCaps: ops.enforceLeadCaps,
    roundToRupees: true,
  });

  // Normalize current allocations within bounds
  const normalizedBudgets: Record<string, number> = {};
  for (const ch of dataset.channels) {
    const { minSpend, maxSpend } = getChannelBounds(ch);
    const val = params.channelBudgets[ch.id] ?? optimisation.allocations[ch.id] ?? ch.histSpend;
    normalizedBudgets[ch.id] = Math.min(maxSpend, Math.max(minSpend, Math.round(val)));
  }

  const funnelRes = computeOperationalFunnel({
    dataset,
    allocations: normalizedBudgets,
    optimalAllocations: optimisation.optimalAllocations,
    lockedChannels: budgetSettings.lockedChannels,
    haloPct: budgetSettings.haloPct,
    elasticities: budgetSettings.elasticities,
    ops,
    isHistoricalMode: false,
  });

  // Evaluate model-optimal allocation under the SAME assumptions for opportunity cost comparison
  const optFunnelRes = optimisation.feasible
    ? computeOperationalFunnel({
        dataset,
        allocations: optimisation.optimalAllocations,
        optimalAllocations: optimisation.optimalAllocations,
        lockedChannels: budgetSettings.lockedChannels,
        haloPct: budgetSettings.haloPct,
        elasticities: budgetSettings.elasticities,
        ops,
        isHistoricalMode: false,
      })
    : funnelRes;

  const uncappedOpt = solveOptimalAllocation({
    dataset,
    marketingBudget: marketingBudgetCap,
    haloPct: budgetSettings.haloPct,
    elasticities: budgetSettings.elasticities,
    lockedChannels: {},
    leadCaps: ops.channelLeadCaps,
    enforceLeadCaps: ops.enforceLeadCaps,
    roundToRupees: true,
  });

  const optimalCampaignAttendees = optFunnelRes.campaignBaselineAttendees;
  const opportunityCostAttendees = Math.max(
    0,
    optFunnelRes.deliverableAttendees - funnelRes.deliverableAttendees
  );

  const liftBreakdown = computeSequentialWaterfall({
    dataset,
    allocations: normalizedBudgets,
    haloPct: budgetSettings.haloPct,
    elasticities: budgetSettings.elasticities,
    ops,
  });

  const marketingSpend = dataset.channels.reduce((s, ch) => s + normalizedBudgets[ch.id], 0);
  const operationalReserve = budgetSettings.reserve;
  const totalBudgetUsed = marketingSpend + operationalReserve;
  const unallocatedMarketing = Math.max(0, marketingBudgetCap - marketingSpend);

  const attendees = funnelRes.deliverableAttendees;
  const blendedCpa = attendees > 0 ? totalBudgetUsed / attendees : null;
  const marketingOnlyCpa = attendees > 0 ? marketingSpend / attendees : null;

  const budgetReallocationLift = liftBreakdown
    .filter((d) => d.category === 'budget_model' || d.category === 'cap')
    .reduce((s, d) => s + d.attendees, 0);
  const operationalLift = liftBreakdown
    .filter((d) => d.category === 'operational')
    .reduce((s, d) => s + d.attendees, 0);
  const walkInAdjustment = funnelRes.walkIns - dataset.histWalkIns;

  const leads = funnelRes.totalLeads;
  const regs = funnelRes.totalRegistrations;
  const conf = funnelRes.totalConfirmations;
  const regVerified = funnelRes.registeredVerifiedAttendees;

  const funnel: FunnelStage[] = [
    {
      stage: 'Campaign Leads',
      shortLabel: 'Leads',
      count: leads,
      conversionFromTop: 100,
      stepConversion: 100,
      detail: `${formatNumber(leads)} unique campaign leads (excl. ${formatNumber(funnelRes.walkIns)} walk-ins)${
        funnelRes.volunteerSummary.enabled
          ? ` · incl. ${formatNumber(funnelRes.volunteerSummary.realisedNetLeads)} vol. net leads`
          : ''
      }`,
      provenance: 'Model/Assumed',
    },
    {
      stage: 'Registrations',
      shortLabel: 'Registrations',
      count: regs,
      conversionFromTop: leads > 0 ? Number(((regs / leads) * 100).toFixed(1)) : 0,
      stepConversion: leads > 0 ? Number(((regs / leads) * 100).toFixed(1)) : 0,
      detail: ops.earlyLaunch.enabled
        ? `Includes +${ops.earlyLaunch.registrationUpliftPct}% early-launch registration uplift on C04/C05`
        : 'Baseline channel registration rates (early launch disabled)',
      provenance: 'Model/Assumed',
    },
    {
      stage: 'Confirmations',
      shortLabel: 'Confirmations',
      count: conf,
      conversionFromTop: leads > 0 ? Number(((conf / leads) * 100).toFixed(1)) : 0,
      stepConversion: regs > 0 ? Number(((conf / regs) * 100).toFixed(1)) : 0,
      detail: ops.waitlistRecovery.enabled
        ? `Includes ${ops.waitlistRecovery.recoveryRatePct}% waitlist recovery (${ops.waitlistRecovery.eligibilityPct}% eligibility assumed)`
        : 'Baseline confirmations (waitlist recovery disabled)',
      provenance: 'Model/Assumed',
    },
    {
      stage: 'Registered Verified',
      shortLabel: 'Verified Reg.',
      count: regVerified,
      conversionFromTop: leads > 0 ? Number(((regVerified / leads) * 100).toFixed(1)) : 0,
      stepConversion: conf > 0 ? Number(((regVerified / conf) * 100).toFixed(1)) : 0,
      detail: `${formatNumber(regVerified)} reg. verified + ${formatNumber(funnelRes.walkIns)} walk-ins = ${formatNumber(funnelRes.demandAttendees)} demand${
        funnelRes.venueCapacity !== null
          ? ` (cap ${formatNumber(funnelRes.venueCapacity)})`
          : ''
      }`,
      provenance: 'Model/Assumed',
    },
  ];

  const haloSensitivity = computeHaloSensitivity({
    dataset,
    marketingBudget: marketingBudgetCap,
    elasticities: budgetSettings.elasticities,
    leadCaps: ops.channelLeadCaps,
    enforceLeadCaps: ops.enforceLeadCaps,
  });

  const warnings = [...funnelRes.warnings];
  if (!optimisation.feasible && optimisation.infeasibilityReason) {
    warnings.unshift(optimisation.infeasibilityReason);
  }
  if (unallocatedMarketing > 0 && marketingBudgetCap > optimisation.maxFeasibleMarketingBudget) {
    warnings.push(
      `Marketing budget (${formatINR(marketingBudgetCap)}) exceeds maximum channel capacity (${formatINR(optimisation.maxFeasibleMarketingBudget)}). ${formatINR(unallocatedMarketing)} remains unallocated.`
    );
  }

  const summary: DashboardSummary = {
    attendees,
    demandAttendees: funnelRes.demandAttendees,
    excessDemand: funnelRes.excessDemand,
    venueCapacity: funnelRes.venueCapacity,
    registeredAttendees: regVerified,
    walkInAttendees: funnelRes.walkIns,
    campaignBaselineAttendees: funnelRes.campaignBaselineAttendees,
    totalModelCredit: funnelRes.totalModelCredit,
    optimalCampaignAttendees,
    opportunityCostAttendees,
    baseTarget: dataset.baseTarget,
    stretchTarget: dataset.stretchTarget,
    deltaVsBaseTarget: attendees - dataset.baseTarget,
    deltaVsStretchTarget: attendees - dataset.stretchTarget,
    deltaVsHistorical: attendees - histTotalAtt,
    marketingSpend,
    operationalReserve,
    totalBudgetUsed,
    totalBudgetCap: budgetSettings.totalBudget,
    marketingBudgetCap,
    marketingBudgetRemaining: unallocatedMarketing,
    blendedCpa,
    marketingOnlyCpa,
    funnelConversionRate: leads > 0 ? Number(((regVerified / leads) * 100).toFixed(1)) : 0,
    registeredShowUpRate: conf > 0 ? Number(((regVerified / conf) * 100).toFixed(1)) : 0,
    budgetReallocationLift,
    operationalLift,
    walkInAdjustment,
    taskCompletionPct,
    completedTasks,
    totalTasks,
    warnings,
    unsupportedReasons: funnelRes.unsupportedReasons,
  };

  return {
    channels: funnelRes.channelResults,
    summary,
    funnel,
    liftBreakdown,
    volunteerSummary: funnelRes.volunteerSummary,
    optimisation: {
      ...optimisation,
      unconstrainedOptimalAllocations: uncappedOpt.optimalAllocations,
      unconstrainedOptimalModelCredit: uncappedOpt.optimalModelCredit,
      opportunityCostAttendees,
    },
    haloSensitivity,
  };
}

/**
 * Legacy-compatible helper preserved for simpler callers/tests.
 */
export function computeDashboardSummary(
  mode: DatasetMode,
  channelBudgets: Record<string, number>,
  tasks: ExecutionTask[],
  budgetSettings?: BudgetModelSettings,
  operationalAssumptions?: OperationalAssumptions
) {
  return computeScenarioDashboard({
    mode,
    channelBudgets,
    tasks,
    budgetSettings,
    operationalAssumptions,
  });
}

export function validateBudgetInputs(totalBudget: number, reserve: number): { valid: boolean; reason: string | null } {
  if (!Number.isFinite(totalBudget) || totalBudget < 0) {
    return { valid: false, reason: 'Total planning budget must be non-negative.' };
  }
  if (!Number.isFinite(reserve) || reserve < 0) {
    return { valid: false, reason: 'Operational reserve must be non-negative.' };
  }
  if (reserve > totalBudget) {
    return { valid: false, reason: 'Operational reserve cannot exceed total planning budget.' };
  }
  return { valid: true, reason: null };
}

export function isOperationalModifiedFromPreset(
  ops: OperationalAssumptions,
  preset: 'base' | 'stretch'
): boolean {
  const ref = createOperationalPreset(preset);
  return JSON.stringify({ ...ops, preset }) !== JSON.stringify(ref);
}
