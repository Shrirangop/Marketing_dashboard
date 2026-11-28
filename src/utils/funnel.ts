import type {
  BenchmarkDataset,
  ChannelBenchmark,
  ChannelComputed,
  LiftDriver,
  OperationalAssumptions,
  TargetBasis,
  TargetSearchResult,
  VolunteerCohortSummary,
} from '../types/growth';
import { BUDGET_CONSTANTS } from '../data/seedData';
import {
  computeChannelDirectAndHalo,
  computeHaloDecomposition,
  computePhysicalCohortAttendance,
  getChannelBounds,
  solveOptimalAllocation,
  validateBenchmarkDataset,
} from './optimizer';

export interface HistoricalCohortRates {
  valid: boolean;
  unsupportedReason: string | null;
  r: number; // R0 / L0
  c: number; // C0 / R0
  a: number; // A0 / C0
  f: number; // F0 / C0
  w: number; // W0 / R0
  baselineConv: number; // A0 / L0 = r * c * a
}

export interface OperationalFunnelResult {
  valid: boolean;
  unsupportedReasons: string[];
  warnings: string[];
  channelResults: ChannelComputed[];
  volunteerSummary: VolunteerCohortSummary;
  totalLeads: number;
  totalRegistrations: number;
  totalConfirmations: number;
  registeredVerifiedAttendees: number;
  walkIns: number;
  demandAttendees: number;
  deliverableAttendees: number;
  excessDemand: number;
  venueCapacity: number | null;
  campaignBaselineAttendees: number;
  totalModelCredit: number;
  totalDirectCredit: number;
  totalHaloCredit: number;
}

export function validateOperationalAssumptions(
  ops: OperationalAssumptions
): { valid: boolean; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];

  const checkPct = (val: number, label: string) => {
    if (!Number.isFinite(val) || val < 0 || val > 100) {
      errors.push(`${label} must be between 0% and 100%.`);
    }
  };
  const checkNonNeg = (val: number, label: string) => {
    if (!Number.isFinite(val) || val < 0) {
      errors.push(`${label} must be non-negative.`);
    }
  };

  checkNonNeg(ops.creativeRefresh.paidSocialUpliftPct, 'Creative acquisition uplift');
  if (ops.creativeRefresh.paidSocialUpliftPct > 25) {
    warnings.push(`Creative uplift (${ops.creativeRefresh.paidSocialUpliftPct}%) exceeds typical planning range (0–25%).`);
  }

  checkNonNeg(ops.earlyLaunch.registrationUpliftPct, 'Early-launch registration uplift');
  if (ops.earlyLaunch.registrationUpliftPct > 25) {
    warnings.push(`Early-launch uplift (${ops.earlyLaunch.registrationUpliftPct}%) exceeds typical planning range (0–25%).`);
  }

  if (!Number.isFinite(ops.volunteers.activeCount) || ops.volunteers.activeCount < 0 || !Number.isInteger(ops.volunteers.activeCount)) {
    errors.push('Active volunteers must be a non-negative integer.');
  }
  checkNonNeg(ops.volunteers.grossLeadsPerVolunteer, 'Gross leads per volunteer');
  checkPct(ops.volunteers.duplicateDeductionPct, 'Duplicate lead deduction');
  checkPct(ops.volunteers.registrationRatePct, 'Volunteer registration rate');
  checkPct(ops.volunteers.confirmationRatePct, 'Volunteer confirmation rate');
  checkPct(ops.volunteers.verifiedAttendanceRatePct, 'Volunteer verified attendance rate');

  checkPct(ops.gateRecovery.preventionRatePct, 'Gate failures prevented');
  checkPct(ops.waitlistRecovery.recoveryRatePct, 'Waitlist recovery rate');
  checkPct(ops.waitlistRecovery.eligibilityPct, 'Waitlist eligibility assumption');

  checkNonNeg(ops.walkIns, 'Expected verified walk-ins');
  if (
    Number.isFinite(ops.walkIns) &&
    (ops.walkIns < BUDGET_CONSTANTS.WALK_IN_SENSITIVITY_MIN ||
      ops.walkIns > BUDGET_CONSTANTS.WALK_IN_SENSITIVITY_MAX)
  ) {
    warnings.push(
      `Walk-ins (${ops.walkIns}) sit outside the 75–175 historical sensitivity reference range.`
    );
  }

  if (ops.venueCapacity !== null) {
    if (!Number.isFinite(ops.venueCapacity) || ops.venueCapacity < 0 || !Number.isInteger(ops.venueCapacity)) {
      errors.push('Total attendance capacity must be a non-negative integer.');
    }
  }

  for (const [chId, cap] of Object.entries(ops.channelLeadCaps)) {
    if (cap !== null && (!Number.isFinite(cap) || cap < 0 || !Number.isInteger(cap))) {
      errors.push(`Channel lead cap for ${chId} must be a non-negative integer.`);
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function computeChannelHistoricalRates(ch: ChannelBenchmark): HistoricalCohortRates {
  const {
    histLeads: L0,
    histRegistrations: R0,
    histConfirmations: C0,
    histAttendees: A0,
    histGateLosses: F0,
    histUnresolvedWaitlist: W0,
  } = ch;

  if (
    !Number.isFinite(L0) ||
    !Number.isFinite(R0) ||
    !Number.isFinite(C0) ||
    !Number.isFinite(A0) ||
    L0 <= 0 ||
    R0 <= 0 ||
    C0 <= 0 ||
    A0 <= 0
  ) {
    return {
      valid: false,
      unsupportedReason: `${ch.name}: zero or invalid historical funnel denominator (L0=${L0}, R0=${R0}, C0=${C0}, A0=${A0}).`,
      r: 0,
      c: 0,
      a: 0,
      f: 0,
      w: 0,
      baselineConv: 0,
    };
  }

  if (R0 > L0 || C0 > R0 || A0 + F0 > C0 || F0 < 0 || W0 < 0 || W0 > R0 - C0) {
    return {
      valid: false,
      unsupportedReason: `${ch.name}: historical funnel counts violate nested cohort invariants (L0≥R0≥C0≥A0+F0, W0≤R0−C0).`,
      r: 0,
      c: 0,
      a: 0,
      f: 0,
      w: 0,
      baselineConv: 0,
    };
  }

  const r = R0 / L0;
  const c = C0 / R0;
  const a = A0 / C0;
  const f = F0 / C0;
  const w = W0 / R0;

  if (f < 0 || f > 1 - a + 1e-9) {
    return {
      valid: false,
      unsupportedReason: `${ch.name}: historical gate loss fraction f=${f.toFixed(3)} exceeds 1 − a.`,
      r,
      c,
      a,
      f,
      w,
      baselineConv: r * c * a,
    };
  }

  return {
    valid: true,
    unsupportedReason: null,
    r,
    c,
    a,
    f,
    w,
    baselineConv: r * c * a,
  };
}

export function computeOperationalFunnel(params: {
  dataset: BenchmarkDataset;
  allocations: Record<string, number>;
  optimalAllocations?: Record<string, number>;
  lockedChannels?: Record<string, boolean>;
  haloPct: number;
  elasticities: Record<string, number>;
  ops: OperationalAssumptions;
  isHistoricalMode?: boolean;
}): OperationalFunnelResult {
  const {
    dataset,
    allocations,
    optimalAllocations = allocations,
    lockedChannels = {},
    haloPct,
    elasticities,
    ops,
    isHistoricalMode = false,
  } = params;

  const channels = dataset.channels;
  const dsCheck = validateBenchmarkDataset(dataset, elasticities);
  const halo = computeHaloDecomposition(channels, haloPct);
  const opsCheck = validateOperationalAssumptions(ops);

  const unsupportedReasons: string[] = [...dsCheck.errors];
  if (halo.unsupportedReason) unsupportedReasons.push(halo.unsupportedReason);
  if (!opsCheck.valid) unsupportedReasons.push(...opsCheck.errors);

  const warnings: string[] = [...opsCheck.warnings];
  if (haloPct > BUDGET_CONSTANTS.HALO_SENSITIVITY_MAX_PCT && !isHistoricalMode) {
    warnings.push(
      `Halo (${haloPct}%) exceeds the 0–25% planning sensitivity range (high-assumption scenario).`
    );
  }
  if (ops.waitlistRecovery.enabled && !isHistoricalMode) {
    warnings.push(
      `Waitlist eligibility assumed at ${ops.waitlistRecovery.eligibilityPct}% of unresolved waitlist (upper-bound planning convention).`
    );
  }

  const totalSpend = channels.reduce(
    (s, ch) => s + (isHistoricalMode ? ch.histSpend : (allocations[ch.id] ?? ch.histSpend)),
    0
  );

  const effectiveSpends: Record<string, number> = {};
  for (const ch of channels) {
    effectiveSpends[ch.id] = isHistoricalMode ? ch.histSpend : (allocations[ch.id] ?? ch.histSpend);
  }

  const cohortResp = halo.valid
    ? computePhysicalCohortAttendance(channels, effectiveSpends, elasticities, halo)
    : {
        directCredit: {} as Record<string, number>,
        haloCredit: {} as Record<string, number>,
        modelCredit: {} as Record<string, number>,
        physicalAttendance: {} as Record<string, number>,
        totalModelCredit: 0,
      };

  const creativeU = !isHistoricalMode && ops.creativeRefresh.enabled ? ops.creativeRefresh.paidSocialUpliftPct / 100 : 0;
  const earlyU = !isHistoricalMode && ops.earlyLaunch.enabled ? ops.earlyLaunch.registrationUpliftPct / 100 : 0;
  const gatePrev = !isHistoricalMode && ops.gateRecovery.enabled ? ops.gateRecovery.preventionRatePct / 100 : 0;
  const wlRecovery = !isHistoricalMode && ops.waitlistRecovery.enabled ? ops.waitlistRecovery.recoveryRatePct / 100 : 0;
  const wlElig = ops.waitlistRecovery.eligibilityPct / 100;

  let totalLeads = 0;
  let totalRegistrations = 0;
  let totalConfirmations = 0;
  let registeredVerifiedAttendees = 0;
  let campaignBaselineAttendees = 0;
  let totalModelCredit = 0;
  let totalDirectCredit = 0;
  let totalHaloCredit = 0;

  let ambassadorCapHeadroom = Infinity;

  const channelResults: ChannelComputed[] = channels.map((ch) => {
    const { minSpend, maxSpend } = getChannelBounds(ch);
    const currentSpend = effectiveSpends[ch.id];
    const optimalSpend = isHistoricalMode ? ch.histSpend : (optimalAllocations[ch.id] ?? currentSpend);
    const beta = elasticities[ch.id] ?? ch.defaultElasticity;
    const rates = computeChannelHistoricalRates(ch);
    if (!rates.valid && rates.unsupportedReason) {
      unsupportedReasons.push(rates.unsupportedReason);
    }

    const creditRes = halo.valid
      ? computeChannelDirectAndHalo(ch, currentSpend, beta, halo)
      : { directCredit: 0, haloCredit: 0, modelCredit: 0, marginalReturnPer1k: 0 };

    const physicalBaseline = halo.valid ? (cohortResp.physicalAttendance[ch.id] ?? 0) : ch.histAttendees;
    const activeCap = !isHistoricalMode && ops.enforceLeadCaps ? (ops.channelLeadCaps[ch.id] ?? null) : null;

    if (isHistoricalMode) {
      totalLeads += ch.histLeads;
      totalRegistrations += ch.histRegistrations;
      totalConfirmations += ch.histConfirmations;
      registeredVerifiedAttendees += ch.histAttendees;
      campaignBaselineAttendees += ch.histAttendees;
      totalModelCredit += ch.histAttendees;
      totalDirectCredit += ch.histAttendees;

      return {
        ...ch,
        elasticity: beta,
        currentSpend,
        optimalSpend,
        minSpend,
        maxSpend,
        isLocked: false,
        atFloor: false,
        atCeiling: false,
        leadCap: activeCap,
        leadCapBinding: false,
        multiplierVsHist: 1,
        directCredit: ch.histAttendees,
        haloCredit: 0,
        modelCredit: ch.histAttendees,
        physicalBaselineAttendees: ch.histAttendees,
        marginalReturnPer1k: creditRes.marginalReturnPer1k,
        impliedBaselineLeads: ch.histLeads,
        cappedBaselineLeads: ch.histLeads,
        lostBaselineLeads: 0,
        creativeAddedLeads: 0,
        totalChannelLeads: ch.histLeads,
        registrations: ch.histRegistrations,
        confirmations: ch.histConfirmations,
        gateRecoveredAttendees: 0,
        waitlistRecoveredConfirmations: 0,
        waitlistRecoveredAttendees: 0,
        projectedAttendees: ch.histAttendees,
        projectedCpa: ch.histAttendees > 0 ? currentSpend / ch.histAttendees : null,
        attendeeDeltaVsHist: 0,
        spendDeltaVsHist: 0,
        spendSharePct: totalSpend > 0 ? (currentSpend / totalSpend) * 100 : 0,
        provenance: 'Sourced',
        unsupportedReason: rates.unsupportedReason,
      };
    }

    if (!rates.valid || !halo.valid) {
      return {
        ...ch,
        elasticity: beta,
        currentSpend,
        optimalSpend,
        minSpend,
        maxSpend,
        isLocked: Boolean(lockedChannels[ch.id]),
        atFloor: currentSpend <= minSpend + 0.5,
        atCeiling: currentSpend >= maxSpend - 0.5,
        leadCap: activeCap,
        leadCapBinding: false,
        multiplierVsHist: ch.histSpend > 0 ? currentSpend / ch.histSpend : 0,
        directCredit: 0,
        haloCredit: 0,
        modelCredit: 0,
        physicalBaselineAttendees: 0,
        marginalReturnPer1k: 0,
        impliedBaselineLeads: 0,
        cappedBaselineLeads: 0,
        lostBaselineLeads: 0,
        creativeAddedLeads: 0,
        totalChannelLeads: 0,
        registrations: 0,
        confirmations: 0,
        gateRecoveredAttendees: 0,
        waitlistRecoveredConfirmations: 0,
        waitlistRecoveredAttendees: 0,
        projectedAttendees: 0,
        projectedCpa: null,
        attendeeDeltaVsHist: 0,
        spendDeltaVsHist: currentSpend - ch.histSpend,
        spendSharePct: totalSpend > 0 ? (currentSpend / totalSpend) * 100 : 0,
        provenance: 'Model/Assumed',
        unsupportedReason: rates.unsupportedReason ?? halo.unsupportedReason,
      };
    }

    const impliedBaselineLeads = physicalBaseline / rates.baselineConv;
    const cappedBaselineLeads =
      activeCap !== null ? Math.min(impliedBaselineLeads, activeCap) : impliedBaselineLeads;
    const lostBaselineLeads = Math.max(0, impliedBaselineLeads - cappedBaselineLeads);
    const cappedBaselineAtt = cappedBaselineLeads * rates.baselineConv;

    // Creative refresh: Paid Social direct acquisition only
    let creativeAddedLeads = 0;
    if (ch.sourceKey === 'paid_social' && creativeU > 0) {
      const directImpliedLeads = creditRes.directCredit / rates.baselineConv;
      const requestedCreative = creativeU * directImpliedLeads;
      const headroom = activeCap !== null ? Math.max(0, activeCap - cappedBaselineLeads) : Infinity;
      creativeAddedLeads = Math.min(requestedCreative, headroom);
    }

    const totalChannelLeads = cappedBaselineLeads + creativeAddedLeads;
    if (ch.sourceKey === 'ambassadors') {
      ambassadorCapHeadroom = activeCap !== null ? Math.max(0, activeCap - totalChannelLeads) : Infinity;
    }

    // Early launch: College Partnerships & Student Referrals relative registration uplift
    const baseRegs = totalChannelLeads * rates.r;
    const registrations =
      (ch.sourceKey === 'college_partners' || ch.sourceKey === 'referrals') && earlyU > 0
        ? Math.min(totalChannelLeads, baseRegs * (1 + earlyU))
        : baseRegs;

    const baseConfirmations = registrations * rates.c;
    const projectedGateLoss = baseConfirmations * rates.f;
    const gateRecoveredAttendees = projectedGateLoss * gatePrev;
    const postGateVerifiedRate = rates.a + rates.f * gatePrev;

    const unresolvedWaitlist = Math.max(
      0,
      Math.min(registrations - baseConfirmations, registrations * rates.w)
    );
    const eligibleWaitlist = unresolvedWaitlist * wlElig;
    const waitlistRecoveredConfirmations = eligibleWaitlist * wlRecovery;
    const waitlistRecoveredAttendees = waitlistRecoveredConfirmations * postGateVerifiedRate;

    const finalConfirmations = baseConfirmations + waitlistRecoveredConfirmations;
    const finalVerified = finalConfirmations * postGateVerifiedRate;

    totalLeads += totalChannelLeads;
    totalRegistrations += registrations;
    totalConfirmations += finalConfirmations;
    registeredVerifiedAttendees += finalVerified;
    campaignBaselineAttendees += cappedBaselineAtt;
    totalModelCredit += creditRes.modelCredit;
    totalDirectCredit += creditRes.directCredit;
    totalHaloCredit += creditRes.haloCredit;

    return {
      ...ch,
      elasticity: beta,
      currentSpend,
      optimalSpend,
      minSpend,
      maxSpend,
      isLocked: Boolean(lockedChannels[ch.id]),
      atFloor: currentSpend <= minSpend + 0.5,
      atCeiling: currentSpend >= maxSpend - 0.5,
      leadCap: activeCap,
      leadCapBinding: activeCap !== null && impliedBaselineLeads >= activeCap - 1e-6,
      multiplierVsHist: ch.histSpend > 0 ? currentSpend / ch.histSpend : 0,
      directCredit: creditRes.directCredit,
      haloCredit: creditRes.haloCredit,
      modelCredit: creditRes.modelCredit,
      physicalBaselineAttendees: physicalBaseline,
      marginalReturnPer1k: creditRes.marginalReturnPer1k,
      impliedBaselineLeads,
      cappedBaselineLeads,
      lostBaselineLeads,
      creativeAddedLeads,
      totalChannelLeads,
      registrations,
      confirmations: finalConfirmations,
      gateRecoveredAttendees,
      waitlistRecoveredConfirmations,
      waitlistRecoveredAttendees,
      projectedAttendees: finalVerified,
      projectedCpa: finalVerified > 0 ? currentSpend / finalVerified : null,
      attendeeDeltaVsHist: finalVerified - ch.histAttendees,
      spendDeltaVsHist: currentSpend - ch.histSpend,
      spendSharePct: totalSpend > 0 ? (currentSpend / totalSpend) * 100 : 0,
      provenance: 'Model/Assumed',
      unsupportedReason: null,
    };
  });

  // Volunteers cohort (within Campus Ambassadors lead cap)
  let volunteerSummary: VolunteerCohortSummary;
  if (!isHistoricalMode && ops.volunteers.enabled && opsCheck.valid) {
    const grossLeads = ops.volunteers.activeCount * ops.volunteers.grossLeadsPerVolunteer;
    const dupFrac = ops.volunteers.duplicateDeductionPct / 100;
    const netLeads = grossLeads * (1 - dupFrac);
    const realisedNetLeads = Math.min(netLeads, ambassadorCapHeadroom);
    const vReg = realisedNetLeads * (ops.volunteers.registrationRatePct / 100);
    const vConf = vReg * (ops.volunteers.confirmationRatePct / 100);
    const vVer = vConf * (ops.volunteers.verifiedAttendanceRatePct / 100);

    totalLeads += realisedNetLeads;
    totalRegistrations += vReg;
    totalConfirmations += vConf;
    registeredVerifiedAttendees += vVer;

    volunteerSummary = {
      enabled: true,
      activeCount: ops.volunteers.activeCount,
      grossLeads,
      netLeads,
      realisedNetLeads,
      capHeadroomRemaining: Math.max(0, ambassadorCapHeadroom - realisedNetLeads),
      grossLeadsPerVolunteer: ops.volunteers.grossLeadsPerVolunteer,
      netLeadsPerVolunteer:
        ops.volunteers.activeCount > 0 ? netLeads / ops.volunteers.activeCount : 0,
      registrations: vReg,
      confirmations: vConf,
      verifiedAttendees: vVer,
    };
  } else {
    volunteerSummary = {
      enabled: false,
      activeCount: 0,
      grossLeads: 0,
      netLeads: 0,
      realisedNetLeads: 0,
      capHeadroomRemaining: ambassadorCapHeadroom,
      grossLeadsPerVolunteer: 0,
      netLeadsPerVolunteer: 0,
      registrations: 0,
      confirmations: 0,
      verifiedAttendees: 0,
    };
  }

  // Also flag Ambassador row as cap-binding if volunteer leads hit ambassador cap
  if (!isHistoricalMode && ops.volunteers.enabled && volunteerSummary.netLeads > volunteerSummary.realisedNetLeads + 1e-6) {
    const amb = channelResults.find((c) => c.sourceKey === 'ambassadors');
    if (amb) amb.leadCapBinding = true;
  }

  const walkIns = isHistoricalMode ? dataset.histWalkIns : ops.walkIns;
  const demandAttendees = registeredVerifiedAttendees + walkIns;
  const venueCapacity = isHistoricalMode ? null : ops.venueCapacity;
  const deliverableAttendees =
    venueCapacity !== null ? Math.min(demandAttendees, venueCapacity) : demandAttendees;
  const excessDemand =
    venueCapacity !== null ? Math.max(0, demandAttendees - venueCapacity) : 0;

  return {
    valid: unsupportedReasons.length === 0,
    unsupportedReasons,
    warnings,
    channelResults,
    volunteerSummary,
    totalLeads,
    totalRegistrations,
    totalConfirmations,
    registeredVerifiedAttendees,
    walkIns,
    demandAttendees,
    deliverableAttendees,
    excessDemand,
    venueCapacity,
    campaignBaselineAttendees,
    totalModelCredit,
    totalDirectCredit,
    totalHaloCredit,
  };
}

/**
 * Sequential contribution accounting per Update 02 §6:
 * 1. Historical attendance reference
 * 2. Budget change/optimisation (current halo & caps, no levers, historical walk-ins, no venue cap)
 * 3. Creative refresh
 * 4. Early launch + Volunteers (combined strategy with component detail)
 * 5. Gate recovery
 * 6. Waitlist recovery (with post-gate a')
 * 7. Change to selected walk-ins
 * 8. Venue capacity constraint (if set)
 */
export function computeSequentialWaterfall(params: {
  dataset: BenchmarkDataset;
  allocations: Record<string, number>;
  haloPct: number;
  elasticities: Record<string, number>;
  ops: OperationalAssumptions;
}): LiftDriver[] {
  const { dataset, allocations, haloPct, elasticities, ops } = params;
  const histReg = dataset.channels.reduce((s, c) => s + c.histAttendees, 0);
  const histRef = histReg + dataset.histWalkIns;

  const baseDisabledOps: OperationalAssumptions = {
    ...ops,
    creativeRefresh: { ...ops.creativeRefresh, enabled: false },
    earlyLaunch: { ...ops.earlyLaunch, enabled: false },
    volunteers: { ...ops.volunteers, enabled: false },
    gateRecovery: { ...ops.gateRecovery, enabled: false },
    waitlistRecovery: { ...ops.waitlistRecovery, enabled: false },
    walkIns: dataset.histWalkIns,
    venueCapacity: null,
  };

  const run = (overrideOps: OperationalAssumptions) =>
    computeOperationalFunnel({
      dataset,
      allocations,
      haloPct,
      elasticities,
      ops: overrideOps,
      isHistoricalMode: false,
    }).deliverableAttendees;

  const s2Uncapped = run({ ...baseDisabledOps, enforceLeadCaps: false });
  const s2Capped = run(baseDisabledOps);

  const s3Creative = run({ ...baseDisabledOps, creativeRefresh: ops.creativeRefresh });
  const s4aEarly = run({
    ...baseDisabledOps,
    creativeRefresh: ops.creativeRefresh,
    earlyLaunch: ops.earlyLaunch,
  });
  const s4bVol = run({
    ...baseDisabledOps,
    creativeRefresh: ops.creativeRefresh,
    earlyLaunch: ops.earlyLaunch,
    volunteers: ops.volunteers,
  });
  const s5Gate = run({
    ...baseDisabledOps,
    creativeRefresh: ops.creativeRefresh,
    earlyLaunch: ops.earlyLaunch,
    volunteers: ops.volunteers,
    gateRecovery: ops.gateRecovery,
  });
  const s6Waitlist = run({
    ...baseDisabledOps,
    creativeRefresh: ops.creativeRefresh,
    earlyLaunch: ops.earlyLaunch,
    volunteers: ops.volunteers,
    gateRecovery: ops.gateRecovery,
    waitlistRecovery: ops.waitlistRecovery,
  });
  const s7WalkIns = run({
    ...ops,
    venueCapacity: null,
  });
  const s8Venue = run(ops);

  const drivers: LiftDriver[] = [
    {
      id: 'LIFT-01',
      label: 'Budget & channel allocation (halo-adjusted)',
      attendees: s2Uncapped - histRef,
      category: 'budget_model',
      provenance: 'Model/Assumed',
      detail: 'Campaign attendance shift from spend change & allocation under current halo assumption.',
    },
  ];

  const capDelta = s2Capped - s2Uncapped;
  if (Math.abs(capDelta) > 1e-6) {
    drivers.push({
      id: 'LIFT-CAP',
      label: 'Channel lead cap saturation',
      attendees: capDelta,
      category: 'cap',
      provenance: 'Model/Assumed',
      detail: 'Reduction from baseline channel lead ceilings binding before operational levers.',
    });
  }

  const earlyDelta = s4aEarly - s3Creative;
  const volDelta = s4bVol - s4aEarly;

  drivers.push(
    {
      id: 'LIFT-05',
      label: 'Paid Social creative refresh',
      attendees: s3Creative - s2Capped,
      category: 'operational',
      provenance: 'Model/Assumed',
      detail: 'Direct Paid Social lead uplift within remaining channel lead headroom.',
    },
    {
      id: 'LIFT-02',
      label: 'Early Week-1 launch & unpaid volunteers',
      attendees: earlyDelta + volDelta,
      category: 'operational',
      provenance: 'Model/Assumed',
      detail: 'Early-launch registration uplift (C04/C05) plus unpaid Ambassador volunteer cohort.',
      subComponents: [
        { label: 'Early launch (C04/C05)', attendees: earlyDelta },
        { label: 'Unpaid volunteers (C01 cohort)', attendees: volDelta },
      ],
    },
    {
      id: 'LIFT-03',
      label: 'Gate-entry recovery',
      attendees: s5Gate - s4bVol,
      category: 'operational',
      provenance: 'Model/Assumed',
      detail: 'Prevents scanner/gate failures on confirmed non-volunteer cohorts.',
    },
    {
      id: 'LIFT-04',
      label: 'Waitlist hygiene recovery',
      attendees: s6Waitlist - s5Gate,
      category: 'operational',
      provenance: 'Model/Assumed',
      detail: 'Converts eligible unresolved waitlist registrations using post-gate check-in rate.',
    },
    {
      id: 'LIFT-06',
      label: 'Walk-in assumption change',
      attendees: s7WalkIns - s6Waitlist,
      category: 'baseline',
      provenance: 'Model/Assumed',
      detail: `Change from historical ${dataset.histWalkIns} walk-ins to selected ${ops.walkIns} walk-ins.`,
    }
  );

  const venueDelta = s8Venue - s7WalkIns;
  if (ops.venueCapacity !== null && Math.abs(venueDelta) > 1e-6) {
    drivers.push({
      id: 'LIFT-VENUE',
      label: `Venue capacity limit (${ops.venueCapacity.toLocaleString('en-US')})`,
      attendees: venueDelta,
      category: 'capacity',
      provenance: 'Model/Assumed',
      detail: 'Excess demand above confirmed total unique-attendance capacity.',
    });
  }

  return drivers;
}

/**
 * Target-led budget search (Update 01 §3.4 & Update 02 §7):
 * Explores feasible marketing budgets [B_min, B_max] without assuming monotonicity,
 * holding operational assumptions constant and respecting locks, bounds, lead caps & venue cap.
 */
export function solveTargetLedBudget(params: {
  dataset: BenchmarkDataset;
  targetAttendance: number;
  targetBasis: TargetBasis;
  reserve: number;
  haloPct: number;
  elasticities: Record<string, number>;
  lockedChannels: Record<string, boolean>;
  currentAllocations: Record<string, number>;
  ops: OperationalAssumptions;
}): TargetSearchResult {
  const {
    dataset,
    targetAttendance,
    targetBasis,
    reserve,
    haloPct,
    elasticities,
    lockedChannels,
    currentAllocations,
    ops,
  } = params;

  if (!Number.isFinite(targetAttendance) || targetAttendance < 0) {
    return {
      feasible: false,
      reason: 'Attendance target must be a non-negative number.',
      targetAttendance,
      targetBasis,
      requiredMarketingBudget: null,
      requiredTotalBudget: null,
      achievedAttendance: 0,
      maxAttainableAttendance: 0,
      limitingConstraint: 'Invalid target',
      allocations: null,
    };
  }

  // Compute feasible marketing budget interval [minB, maxB]
  let minB = 0;
  let maxB = 0;
  for (const ch of dataset.channels) {
    const { minSpend, maxSpend } = getChannelBounds(ch);
    if (lockedChannels[ch.id]) {
      const lockedVal = Math.min(maxSpend, Math.max(minSpend, currentAllocations[ch.id] ?? ch.histSpend));
      minB += lockedVal;
      maxB += lockedVal;
    } else {
      minB += minSpend;
      maxB += maxSpend;
    }
  }

  const evalBudget = (marketingBudget: number, roundToRupees = false) => {
    const opt = solveOptimalAllocation({
      dataset,
      marketingBudget,
      haloPct,
      elasticities,
      lockedChannels,
      currentAllocations,
      leadCaps: ops.channelLeadCaps,
      enforceLeadCaps: targetBasis === 'total_verified' ? ops.enforceLeadCaps : false,
      roundToRupees,
    });
    if (!opt.feasible) {
      return { ok: false, reason: opt.infeasibilityReason ?? opt.unsupportedReason, value: 0, opt };
    }
    if (targetBasis === 'campaign_attributed') {
      return { ok: true, reason: null, value: opt.totalModelCredit, opt };
    }
    const funnel = computeOperationalFunnel({
      dataset,
      allocations: opt.allocations,
      optimalAllocations: opt.optimalAllocations,
      lockedChannels,
      haloPct,
      elasticities,
      ops,
      isHistoricalMode: false,
    });
    if (!funnel.valid) {
      return { ok: false, reason: funnel.unsupportedReasons.join(' '), value: 0, opt };
    }
    return { ok: true, reason: null, value: funnel.deliverableAttendees, opt };
  };

  // Check venue capacity upfront for total_verified
  if (targetBasis === 'total_verified' && ops.venueCapacity !== null && targetAttendance > ops.venueCapacity) {
    const maxEval = evalBudget(maxB, true);
    return {
      feasible: false,
      reason: `Target (${targetAttendance.toLocaleString('en-US')}) exceeds venue attendance capacity (${ops.venueCapacity.toLocaleString('en-US')}).`,
      targetAttendance,
      targetBasis,
      requiredMarketingBudget: null,
      requiredTotalBudget: null,
      achievedAttendance: maxEval.value,
      maxAttainableAttendance: Math.min(maxEval.value, ops.venueCapacity),
      limitingConstraint: `Venue capacity (${ops.venueCapacity.toLocaleString('en-US')})`,
      allocations: null,
    };
  }

  // Sample grid across [minB, maxB] to handle potential non-monotonicity
  const steps = 64;
  const grid: { budget: number; val: number; opt: ReturnType<typeof evalBudget> }[] = [];
  let maxVal = -Infinity;
  let maxBudgetPoint = maxB;

  for (let i = 0; i <= steps; i++) {
    const b = minB + ((maxB - minB) * i) / steps;
    const res = evalBudget(b, false);
    if (!res.ok) {
      return {
        feasible: false,
        reason: res.reason ?? 'Model inputs are unsupported for target search.',
        targetAttendance,
        targetBasis,
        requiredMarketingBudget: null,
        requiredTotalBudget: null,
        achievedAttendance: 0,
        maxAttainableAttendance: 0,
        limitingConstraint: res.reason ?? 'Unsupported inputs',
        allocations: null,
      };
    }
    grid.push({ budget: b, val: res.value, opt: res });
    if (res.value > maxVal) {
      maxVal = res.value;
      maxBudgetPoint = b;
    }
  }

  if (grid[0].val >= targetAttendance - 1e-6) {
    const roundedEval = evalBudget(Math.ceil(minB), true);
    return {
      feasible: true,
      reason: null,
      targetAttendance,
      targetBasis,
      requiredMarketingBudget: Math.ceil(minB),
      requiredTotalBudget: Math.ceil(minB) + reserve,
      achievedAttendance: roundedEval.value,
      maxAttainableAttendance: maxVal,
      limitingConstraint: null,
      allocations: roundedEval.opt.allocations,
    };
  }

  // Find the smallest bracket where target is met
  let bracketIdx = -1;
  for (let i = 0; i < grid.length - 1; i++) {
    if (grid[i].val < targetAttendance && grid[i + 1].val >= targetAttendance - 1e-6) {
      bracketIdx = i;
      break;
    }
  }

  if (bracketIdx === -1) {
    // Target is above max across the entire grid
    const atMax = evalBudget(maxBudgetPoint, true);
    const anyLeadCapBinding =
      targetBasis === 'total_verified' && ops.enforceLeadCaps
        ? '0.75x–2.0x spending bounds and active channel lead caps'
        : '0.75x–2.0x channel spending bounds';
    return {
      feasible: false,
      reason: `Target (${targetAttendance.toLocaleString('en-US')}) exceeds maximum modelled capacity (${maxVal.toFixed(1)}) within active constraints.`,
      targetAttendance,
      targetBasis,
      requiredMarketingBudget: null,
      requiredTotalBudget: null,
      achievedAttendance: atMax.value,
      maxAttainableAttendance: maxVal,
      limitingConstraint: anyLeadCapBinding,
      allocations: null,
    };
  }

  let lo = grid[bracketIdx].budget;
  let hi = grid[bracketIdx + 1].budget;
  for (let iter = 0; iter < 40; iter++) {
    const mid = 0.5 * (lo + hi);
    const res = evalBudget(mid, false);
    if (res.value >= targetAttendance - 1e-6) {
      hi = mid;
    } else {
      lo = mid;
    }
  }

  let reqMarketing = Math.ceil(hi);
  // Check if floor(hi) already meets target after rounding
  const floorCandidate = Math.max(Math.ceil(minB), Math.floor(hi));
  const floorEval = evalBudget(floorCandidate, true);
  if (floorEval.ok && floorEval.value >= targetAttendance - 1e-4) {
    reqMarketing = floorCandidate;
  }
  const finalEval = evalBudget(reqMarketing, true);

  return {
    feasible: true,
    reason: null,
    targetAttendance,
    targetBasis,
    requiredMarketingBudget: reqMarketing,
    requiredTotalBudget: reqMarketing + reserve,
    achievedAttendance: finalEval.value,
    maxAttainableAttendance: maxVal,
    limitingConstraint: null,
    allocations: finalEval.opt.allocations,
  };
}
