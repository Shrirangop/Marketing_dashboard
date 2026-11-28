import {
  BUDGET_CONSTANTS,
  CHANNEL_SEEDS,
  OPERATIONAL_LIFT_DRIVERS,
} from '../data/seedData';
import type {
  ChannelComputed,
  ChannelSeed,
  DashboardSummary,
  DatasetMode,
  ExecutionTask,
  FunnelStage,
  LiftDriver,
} from '../types/growth';

export function formatINR(amount: number): string {
  const rounded = Math.round(amount);
  const sign = rounded < 0 ? '-' : '';
  return `${sign}₹${Math.abs(rounded).toLocaleString('en-US')}`;
}

export function formatNumber(value: number): string {
  return Math.round(value).toLocaleString('en-US');
}

export function formatSignedNumber(value: number): string {
  const rounded = Math.round(value);
  if (rounded > 0) return `+${rounded.toLocaleString('en-US')}`;
  if (rounded < 0) return `-${Math.abs(rounded).toLocaleString('en-US')}`;
  return '0';
}

export function getChannelBounds(channel: ChannelSeed): { minSpend: number; maxSpend: number } {
  return {
    minSpend: Math.round(channel.histSpend * channel.minMultiplier),
    maxSpend: Math.round(channel.histSpend * channel.maxMultiplier),
  };
}

export function clampChannelSpend(channel: ChannelSeed, spend: number): number {
  const { minSpend, maxSpend } = getChannelBounds(channel);
  if (!Number.isFinite(spend)) return channel.planSpend;
  return Math.min(maxSpend, Math.max(minSpend, Math.round(spend)));
}

/**
 * Computes projected attendees for a channel at a given spend using
 * calibrated diminishing returns anchored strictly at (planSpend, projBaseAtt).
 */
export function computeProjectedChannelAttendees(channel: ChannelSeed, spend: number): number {
  const clamped = clampChannelSpend(channel, spend);
  if (clamped === channel.planSpend) {
    return channel.projBaseAtt;
  }
  const ratio = clamped / channel.planSpend;
  return Math.max(1, Math.round(channel.projBaseAtt * Math.pow(ratio, channel.elasticity)));
}

/**
 * Updates a single channel budget while enforcing both 0.75x–2.0x per-channel guardrails
 * and (when enforceCap is true) the ₹295,000 total marketing budget ceiling.
 */
export function updateChannelBudgetWithGuardrails(
  currentBudgets: Record<string, number>,
  channelId: string,
  requestedSpend: number,
  enforceCap: boolean
): {
  budgets: Record<string, number>;
  rebalancedAmount: number;
  cappedByCeiling: boolean;
} {
  const targetChannel = CHANNEL_SEEDS.find((c) => c.id === channelId);
  if (!targetChannel) {
    return { budgets: { ...currentBudgets }, rebalancedAmount: 0, cappedByCeiling: false };
  }

  const nextBudgets: Record<string, number> = {};
  for (const ch of CHANNEL_SEEDS) {
    nextBudgets[ch.id] = clampChannelSpend(ch, currentBudgets[ch.id] ?? ch.planSpend);
  }

  const clampedRequested = clampChannelSpend(targetChannel, requestedSpend);
  nextBudgets[channelId] = clampedRequested;

  if (!enforceCap) {
    return { budgets: nextBudgets, rebalancedAmount: 0, cappedByCeiling: false };
  }

  const totalSpend = Object.values(nextBudgets).reduce((sum, val) => sum + val, 0);
  const excess = totalSpend - BUDGET_CONSTANTS.MARKETING_BUDGET_CAP;

  if (excess <= 0) {
    return { budgets: nextBudgets, rebalancedAmount: 0, cappedByCeiling: false };
  }

  // Rebalance excess from other channels that have slack above their 0.75x guardrail floor
  const donorChannels = CHANNEL_SEEDS.filter((ch) => ch.id !== channelId).map((ch) => {
    const { minSpend } = getChannelBounds(ch);
    return {
      id: ch.id,
      minSpend,
      slack: Math.max(0, nextBudgets[ch.id] - minSpend),
    };
  });

  const totalSlack = donorChannels.reduce((sum, d) => sum + d.slack, 0);

  if (totalSlack === 0) {
    // No slack available in other channels; clamp the requested channel to stay <= ₹295,000
    nextBudgets[channelId] = Math.max(
      getChannelBounds(targetChannel).minSpend,
      clampedRequested - excess
    );
    return { budgets: nextBudgets, rebalancedAmount: 0, cappedByCeiling: true };
  }

  const reducible = Math.min(excess, totalSlack);
  let remainingToTrim = reducible;

  // Proportional reduction across donors
  for (let i = 0; i < donorChannels.length; i++) {
    const donor = donorChannels[i];
    if (donor.slack <= 0 || remainingToTrim <= 0) continue;
    const proportionalShare = Math.min(
      donor.slack,
      Math.floor((donor.slack / totalSlack) * reducible)
    );
    nextBudgets[donor.id] -= proportionalShare;
    donor.slack -= proportionalShare;
    remainingToTrim -= proportionalShare;
  }

  // Distribute rounding remainder rupee-by-rupee to donors with remaining slack
  for (const donor of donorChannels) {
    if (remainingToTrim <= 0) break;
    if (donor.slack > 0) {
      const trim = Math.min(donor.slack, remainingToTrim);
      nextBudgets[donor.id] -= trim;
      donor.slack -= trim;
      remainingToTrim -= trim;
    }
  }

  // If excess was larger than total slack, trim the target channel by the remaining excess
  let cappedByCeiling = false;
  const leftoverExcess = excess - reducible;
  if (leftoverExcess > 0) {
    nextBudgets[channelId] = Math.max(
      getChannelBounds(targetChannel).minSpend,
      nextBudgets[channelId] - leftoverExcess
    );
    cappedByCeiling = true;
  }

  return {
    budgets: nextBudgets,
    rebalancedAmount: reducible,
    cappedByCeiling,
  };
}

/**
 * Auto-fits current budgets to exactly ₹295,000 (or as close as guardrails permit)
 * by scaling channels within their 0.75x–2.0x bounds.
 */
export function fitBudgetsToMarketingCap(
  currentBudgets: Record<string, number>
): Record<string, number> {
  const next: Record<string, number> = {};
  for (const ch of CHANNEL_SEEDS) {
    next[ch.id] = clampChannelSpend(ch, currentBudgets[ch.id] ?? ch.planSpend);
  }

  const total = Object.values(next).reduce((s, v) => s + v, 0);
  let delta = BUDGET_CONSTANTS.MARKETING_BUDGET_CAP - total;
  if (delta === 0) return next;

  if (delta > 0) {
    // Distribute surplus into highest-efficiency channels (lowest historical CPA) first with headroom
    const ordered = [...CHANNEL_SEEDS].sort((a, b) => a.histCpa - b.histCpa);
    for (const ch of ordered) {
      if (delta <= 0) break;
      const { maxSpend } = getChannelBounds(ch);
      const room = maxSpend - next[ch.id];
      if (room > 0) {
        const add = Math.min(room, delta);
        next[ch.id] += add;
        delta -= add;
      }
    }
  } else {
    // Trim excess from highest-CPA channels first with floor slack
    let toCut = Math.abs(delta);
    const ordered = [...CHANNEL_SEEDS].sort((a, b) => b.histCpa - a.histCpa);
    for (const ch of ordered) {
      if (toCut <= 0) break;
      const { minSpend } = getChannelBounds(ch);
      const slack = next[ch.id] - minSpend;
      if (slack > 0) {
        const cut = Math.min(slack, toCut);
        next[ch.id] -= cut;
        toCut -= cut;
      }
    }
  }

  return next;
}

export function computeChannels(
  mode: DatasetMode,
  channelBudgets: Record<string, number>
): ChannelComputed[] {
  const totalSpend =
    mode === 'historical_2025'
      ? BUDGET_CONSTANTS.HIST_TOTAL_SPEND
      : CHANNEL_SEEDS.reduce(
          (sum, ch) => sum + clampChannelSpend(ch, channelBudgets[ch.id] ?? ch.planSpend),
          0
        );

  return CHANNEL_SEEDS.map((ch) => {
    const { minSpend, maxSpend } = getChannelBounds(ch);
    const isHist = mode === 'historical_2025';
    const currentSpend = isHist
      ? ch.histSpend
      : clampChannelSpend(ch, channelBudgets[ch.id] ?? ch.planSpend);
    const projectedAttendees = isHist
      ? ch.histAttendees
      : computeProjectedChannelAttendees(ch, currentSpend);
    const projectedCpa = isHist
      ? ch.histCpa
      : Math.round(currentSpend / Math.max(1, projectedAttendees));

    return {
      ...ch,
      currentSpend,
      minSpend,
      maxSpend,
      multiplierVsHist: Number((currentSpend / ch.histSpend).toFixed(2)),
      projectedAttendees,
      projectedCpa,
      attendeeDeltaVsHist: projectedAttendees - ch.histAttendees,
      spendDeltaVsHist: currentSpend - ch.histSpend,
      spendSharePct: totalSpend > 0 ? Number(((currentSpend / totalSpend) * 100).toFixed(1)) : 0,
      provenance: isHist ? 'Sourced' : 'Model/Assumed',
    };
  });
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

export function computeLiftBreakdown(channels: ChannelComputed[]): LiftDriver[] {
  const channelTotalAtt = channels.reduce((sum, ch) => sum + ch.projectedAttendees, 0);
  const budgetModelLift = channelTotalAtt - BUDGET_CONSTANTS.HIST_REGISTERED_ATTENDEES;

  return [
    {
      id: 'LIFT-01',
      label: 'Budget reallocation & halo model',
      attendees: budgetModelLift,
      category: 'budget_model',
      provenance: 'Model/Assumed',
      detail: 'Net channel-attributed attendance change from shifting spend across C01–C07.',
    },
    ...OPERATIONAL_LIFT_DRIVERS,
  ];
}

export function computeFunnelStages(
  mode: DatasetMode,
  summary: Pick<DashboardSummary, 'attendees' | 'registeredAttendees' | 'walkInAttendees'>
): FunnelStage[] {
  if (mode === 'historical_2025') {
    const ext = BUDGET_CONSTANTS.HIST_EXTERNAL_PEOPLE;
    const regs = BUDGET_CONSTANTS.HIST_REGISTRATIONS;
    const conf = BUDGET_CONSTANTS.HIST_CONFIRMED;
    const att = BUDGET_CONSTANTS.HIST_VERIFIED_ATTENDEES;

    return [
      {
        stage: 'External People',
        shortLabel: 'External People',
        count: ext,
        conversionFromTop: 100,
        stepConversion: 100,
        detail: '3,500 campaign-attributed + 125 walk-ins',
        provenance: 'Sourced',
      },
      {
        stage: 'Registrations',
        shortLabel: 'Registrations',
        count: regs,
        conversionFromTop: Number(((regs / ext) * 100).toFixed(1)),
        stepConversion: Number(((regs / ext) * 100).toFixed(1)),
        detail: '2,500 confirmed · 183 cancelled · 88 waitlisted · 29 interested',
        provenance: 'Sourced',
      },
      {
        stage: 'Confirmed',
        shortLabel: 'Confirmed',
        count: conf,
        conversionFromTop: Number(((conf / ext) * 100).toFixed(1)),
        stepConversion: Number(((conf / regs) * 100).toFixed(1)),
        detail: '11.8% attrition across cancellations, waitlist & interested',
        provenance: 'Sourced',
      },
      {
        stage: 'Verified Attendees',
        shortLabel: 'Verified Attendees',
        count: att,
        conversionFromTop: Number(((att / ext) * 100).toFixed(1)),
        stepConversion: Number(((att / conf) * 100).toFixed(1)),
        detail: '1,925 registered + 125 walk-ins (60 lost in gate scanner bursts)',
        provenance: 'Sourced',
      },
    ];
  }

  // Mumbai 2026 Modelled Funnel (scales dynamically with simulated attendees)
  const att = summary.attendees;
  const regAtt = summary.registeredAttendees;
  // After gate fix (+55) & waitlist hygiene (+51), registered check-in efficiency rises to ~85.7%
  const conf = Math.round(regAtt / 0.8567);
  // Higher confirmation rate (90%) due to >7-day waitlist sweep
  const regs = Math.round(conf / 0.9);
  // External people top-of-funnel needed at ~76.4% registration capture
  const ext = Math.round(regs / 0.764);

  return [
    {
      stage: 'External People',
      shortLabel: 'External People',
      count: ext,
      conversionFromTop: 100,
      stepConversion: 100,
      detail: `${formatNumber(ext - summary.walkInAttendees)} campaign-attributed + ${formatNumber(summary.walkInAttendees)} walk-ins`,
      provenance: 'Model/Assumed',
    },
    {
      stage: 'Registrations',
      shortLabel: 'Registrations',
      count: regs,
      conversionFromTop: Number(((regs / ext) * 100).toFixed(1)),
      stepConversion: Number(((regs / ext) * 100).toFixed(1)),
      detail: 'Early Week-1 launch + unpaid volunteer ambassador demand',
      provenance: 'Model/Assumed',
    },
    {
      stage: 'Confirmed',
      shortLabel: 'Confirmed',
      count: conf,
      conversionFromTop: Number(((conf / ext) * 100).toFixed(1)),
      stepConversion: Number(((conf / regs) * 100).toFixed(1)),
      detail: 'Improved confirmation rate via weekly >7-day waitlist sweep',
      provenance: 'Model/Assumed',
    },
    {
      stage: 'Verified Attendees',
      shortLabel: 'Verified Attendees',
      count: att,
      conversionFromTop: Number(((att / ext) * 100).toFixed(1)),
      stepConversion: Number(((att / conf) * 100).toFixed(1)),
      detail: `${formatNumber(regAtt)} registered + ${formatNumber(summary.walkInAttendees)} walk-ins (gate burst loss eliminated)`,
      provenance: 'Model/Assumed',
    },
  ];
}

export function computeDashboardSummary(
  mode: DatasetMode,
  channelBudgets: Record<string, number>,
  tasks: ExecutionTask[]
): {
  channels: ChannelComputed[];
  summary: DashboardSummary;
  funnel: FunnelStage[];
  liftBreakdown: LiftDriver[];
} {
  const channels = computeChannels(mode, channelBudgets);
  const { completedTasks, totalTasks, taskCompletionPct } = computeTaskCompletion(tasks);

  if (mode === 'historical_2025') {
    const attendees = BUDGET_CONSTANTS.HIST_VERIFIED_ATTENDEES;
    const registeredAttendees = BUDGET_CONSTANTS.HIST_REGISTERED_ATTENDEES;
    const walkInAttendees = BUDGET_CONSTANTS.HIST_WALK_INS;
    const marketingSpend = BUDGET_CONSTANTS.HIST_TOTAL_SPEND;
    const totalBudgetUsed = marketingSpend;
    const blendedCpa = Math.round(totalBudgetUsed / attendees);
    const marketingOnlyCpa = Math.round(marketingSpend / registeredAttendees);
    const funnelConversionRate = Number(
      ((attendees / BUDGET_CONSTANTS.HIST_EXTERNAL_PEOPLE) * 100).toFixed(1)
    );
    const registeredShowUpRate = Number(
      ((registeredAttendees / BUDGET_CONSTANTS.HIST_CONFIRMED) * 100).toFixed(1)
    );

    const summary: DashboardSummary = {
      attendees,
      registeredAttendees,
      walkInAttendees,
      baseTarget: 2_200, // Mar 15 revised 2025 plan
      stretchTarget: 2_200,
      deltaVsBaseTarget: attendees - 2_200,
      deltaVsStretchTarget: attendees - 2_200,
      deltaVsHistorical: 0,
      marketingSpend,
      operationalReserve: 0,
      totalBudgetUsed,
      totalBudgetCap: BUDGET_CONSTANTS.TOTAL_PLAN_BUDGET,
      marketingBudgetCap: BUDGET_CONSTANTS.TOTAL_PLAN_BUDGET,
      marketingBudgetRemaining: BUDGET_CONSTANTS.TOTAL_PLAN_BUDGET - marketingSpend,
      blendedCpa,
      marketingOnlyCpa,
      funnelConversionRate,
      registeredShowUpRate,
      budgetReallocationLift: 0,
      operationalLift: 0,
      walkInAdjustment: 0,
      taskCompletionPct,
      completedTasks,
      totalTasks,
    };

    const funnel = computeFunnelStages(mode, summary);
    return { channels, summary, funnel, liftBreakdown: [] };
  }

  // Mumbai 2026 Plan mode
  const marketingSpend = channels.reduce((sum, ch) => sum + ch.currentSpend, 0);
  const operationalReserve = BUDGET_CONSTANTS.OPERATIONAL_RESERVE;
  const totalBudgetUsed = marketingSpend + operationalReserve;
  const channelProjTotal = channels.reduce((sum, ch) => sum + ch.projectedAttendees, 0);
  const budgetReallocationLift = channelProjTotal - BUDGET_CONSTANTS.HIST_REGISTERED_ATTENDEES;

  const operationalLift = OPERATIONAL_LIFT_DRIVERS.filter(
    (d) => d.category === 'operational'
  ).reduce((sum, d) => sum + d.attendees, 0);
  const walkInAdjustment = BUDGET_CONSTANTS.PLAN_WALK_IN_ADJUSTMENT;
  const walkInAttendees = BUDGET_CONSTANTS.HIST_WALK_INS + walkInAdjustment;
  const registeredAttendees = channelProjTotal + operationalLift;
  const attendees = registeredAttendees + walkInAttendees;

  const blendedCpa = Math.round(totalBudgetUsed / Math.max(1, attendees));
  const marketingOnlyCpa = Math.round(marketingSpend / Math.max(1, channelProjTotal));

  const preliminarySummary = {
    attendees,
    registeredAttendees,
    walkInAttendees,
  };
  const funnel = computeFunnelStages(mode, preliminarySummary);
  const topFunnelCount = funnel[0]?.count || 1;
  const confirmedCount = funnel[2]?.count || 1;

  const summary: DashboardSummary = {
    attendees,
    registeredAttendees,
    walkInAttendees,
    baseTarget: BUDGET_CONSTANTS.PLAN_BASE_TARGET,
    stretchTarget: BUDGET_CONSTANTS.PLAN_STRETCH_TARGET,
    deltaVsBaseTarget: attendees - BUDGET_CONSTANTS.PLAN_BASE_TARGET,
    deltaVsStretchTarget: attendees - BUDGET_CONSTANTS.PLAN_STRETCH_TARGET,
    deltaVsHistorical: attendees - BUDGET_CONSTANTS.HIST_VERIFIED_ATTENDEES,
    marketingSpend,
    operationalReserve,
    totalBudgetUsed,
    totalBudgetCap: BUDGET_CONSTANTS.TOTAL_PLAN_BUDGET,
    marketingBudgetCap: BUDGET_CONSTANTS.MARKETING_BUDGET_CAP,
    marketingBudgetRemaining: BUDGET_CONSTANTS.MARKETING_BUDGET_CAP - marketingSpend,
    blendedCpa,
    marketingOnlyCpa,
    funnelConversionRate: Number(((attendees / topFunnelCount) * 100).toFixed(1)),
    registeredShowUpRate: Number(((registeredAttendees / confirmedCount) * 100).toFixed(1)),
    budgetReallocationLift,
    operationalLift,
    walkInAdjustment,
    taskCompletionPct,
    completedTasks,
    totalTasks,
  };

  const liftBreakdown = computeLiftBreakdown(channels);
  return { channels, summary, funnel, liftBreakdown };
}
