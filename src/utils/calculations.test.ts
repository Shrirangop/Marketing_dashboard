import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUDGET_CONSTANTS,
  CHANNEL_BENCHMARKS,
  DEFAULT_BENCHMARK_DATASET,
  REFERENCE_OPTIMAL_BUDGETS,
  createDefaultBudgetSettings,
  createOperationalPreset,
} from '../data/seedData';
import type { BenchmarkDataset, OperationalAssumptions } from '../types/growth';
import {
  computeDashboardSummary,
  computeHaloDecomposition,
  computeOperationalFunnel,
  computePhysicalCohortAttendance,
  computeSequentialWaterfall,
  createSolvedInitialState,
  getChannelBounds,
  redistributeManualAllocation,
  solveOptimalAllocation,
  solveTargetLedBudget,
  validateHaloPct,
  validateOperationalAssumptions,
} from './calculations';

function allLeversOff(ops: OperationalAssumptions): OperationalAssumptions {
  return {
    ...ops,
    creativeRefresh: { ...ops.creativeRefresh, enabled: false },
    earlyLaunch: { ...ops.earlyLaunch, enabled: false },
    volunteers: { ...ops.volunteers, enabled: false },
    gateRecovery: { ...ops.gateRecovery, enabled: false },
    waitlistRecovery: { ...ops.waitlistRecovery, enabled: false },
  };
}

test('Update 01 & 02: historical baseline reproduces exact CampusFest 2025 funnel and spend', () => {
  const state = createSolvedInitialState();
  const hist = computeDashboardSummary('historical_2025', state.channelBudgets, state.tasks);

  assert.equal(hist.summary.marketingSpend, 274_000);
  assert.equal(hist.summary.registeredAttendees, 1_925);
  assert.equal(hist.summary.walkInAttendees, 125);
  assert.equal(hist.summary.attendees, 2_050);
  assert.equal(hist.funnel[0].count, 3_500); // Leads
  assert.equal(hist.funnel[1].count, 2_800); // Registrations
  assert.equal(hist.funnel[2].count, 2_500); // Confirmations
  assert.equal(hist.funnel[3].count, 1_925); // Registered verified
});

test('Update 01 §6.1: uncapped default optimisation reproduces reference optimum (~2,302.84)', () => {
  const opt = solveOptimalAllocation({
    dataset: DEFAULT_BENCHMARK_DATASET,
    marketingBudget: 295_000,
    haloPct: 10,
    enforceLeadCaps: false,
    roundToRupees: true,
  });

  assert.equal(opt.feasible, true);
  assert.equal(opt.allocatedSpend, 295_000);
  assert.equal(opt.unallocatedSpend, 0);

  for (const ch of CHANNEL_BENCHMARKS) {
    const expected = REFERENCE_OPTIMAL_BUDGETS[ch.id];
    const actual = opt.allocations[ch.id];
    assert.ok(
      Math.abs(actual - expected) <= 10,
      `${ch.name} (${ch.id}): expected ${expected} ± 10, got ${actual}`
    );
  }

  assert.ok(Math.abs(opt.totalModelCredit - 2302.8376) <= 0.1);
  assert.ok(Math.abs(opt.totalModelCredit - 1925 - 377.8376) <= 0.1);
});

test('Update 01: halo 0%, 10%, 25% conservation and optimal forecast checks', () => {
  const histSpends = Object.fromEntries(CHANNEL_BENCHMARKS.map((c) => [c.id, c.histSpend]));

  for (const haloPct of [0, 10, 25]) {
    const halo = computeHaloDecomposition(CHANNEL_BENCHMARKS, haloPct);
    assert.equal(halo.valid, true);
    const atHist = computePhysicalCohortAttendance(CHANNEL_BENCHMARKS, histSpends, {}, halo);
    assert.ok(Math.abs(atHist.totalModelCredit - 1925) < 1e-6);

    const sumPhysical = Object.values(atHist.physicalAttendance).reduce((s, v) => s + v, 0);
    assert.ok(Math.abs(sumPhysical - 1925) < 1e-6);
  }

  // At 10% halo, 141 attendees credit transferred at historical spend
  const halo10 = computeHaloDecomposition(CHANNEL_BENCHMARKS, 10);
  const atHist10 = computePhysicalCohortAttendance(CHANNEL_BENCHMARKS, histSpends, {}, halo10);
  const sourceHaloSum = CHANNEL_BENCHMARKS.filter((c) => c.haloRole === 'source').reduce(
    (s, c) => s + atHist10.haloCredit[c.id],
    0
  );
  assert.ok(Math.abs(sourceHaloSum - 141) < 1e-6);

  // Optimal forecast at 0%, 10%, 25%
  const opt0 = solveOptimalAllocation({
    dataset: DEFAULT_BENCHMARK_DATASET,
    marketingBudget: 295_000,
    haloPct: 0,
    enforceLeadCaps: false,
  });
  const opt10 = solveOptimalAllocation({
    dataset: DEFAULT_BENCHMARK_DATASET,
    marketingBudget: 295_000,
    haloPct: 10,
    enforceLeadCaps: false,
  });
  const opt25 = solveOptimalAllocation({
    dataset: DEFAULT_BENCHMARK_DATASET,
    marketingBudget: 295_000,
    haloPct: 25,
    enforceLeadCaps: false,
  });

  assert.ok(Math.abs(opt0.totalModelCredit - 2375.57) <= 0.25);
  assert.ok(Math.abs(opt10.totalModelCredit - 2302.84) <= 0.25);
  assert.ok(Math.abs(opt25.totalModelCredit - 2193.74) <= 0.25);
});

test('Update 01: invalid halo values rejected and high-assumption flag works', () => {
  assert.equal(validateHaloPct(-1).valid, false);
  assert.equal(validateHaloPct(101).valid, false);
  assert.equal(validateHaloPct(25).isHighAssumption, false);
  assert.equal(validateHaloPct(30).valid, true);
  assert.equal(validateHaloPct(30).isHighAssumption, true);
});

test('Update 01: budget below minimum is infeasible; budget above maximum leaves surplus unallocated', () => {
  const belowMin = solveOptimalAllocation({
    dataset: DEFAULT_BENCHMARK_DATASET,
    marketingBudget: 200_000,
    haloPct: 10,
  });
  assert.equal(belowMin.feasible, false);
  assert.ok(belowMin.infeasibilityReason);

  const aboveMax = solveOptimalAllocation({
    dataset: DEFAULT_BENCHMARK_DATASET,
    marketingBudget: 600_000,
    haloPct: 10,
    enforceLeadCaps: false,
  });
  assert.equal(aboveMax.feasible, true);
  assert.ok(aboveMax.allocatedSpend <= 548_000);
  assert.ok(aboveMax.unallocatedSpend >= 52_000);
});

test('Update 01: manual redistribution respects locks, headroom, and rejects infeasible increases', () => {
  const initial = { ...REFERENCE_OPTIMAL_BUDGETS };
  const locks = { C02: true }; // Lock Paid Social

  // Feasible increase on C01 (+5,000)
  const inc = redistributeManualAllocation({
    dataset: DEFAULT_BENCHMARK_DATASET,
    currentBudgets: initial,
    channelId: 'C01',
    requestedSpend: initial.C01 + 5_000,
    marketingBudget: 295_000,
    lockedChannels: locks,
  });
  assert.equal(inc.accepted, true);
  assert.equal(inc.budgets.C01, initial.C01 + 5_000);
  assert.equal(inc.budgets.C02, initial.C02); // Locked untouched
  const total = Object.values(inc.budgets).reduce((s, v) => s + v, 0);
  assert.equal(total, 295_000);

  // Infeasible increase on C01 to 2x max (84,000) when others lack enough slack or if exceeding max
  const huge = redistributeManualAllocation({
    dataset: DEFAULT_BENCHMARK_DATASET,
    currentBudgets: initial,
    channelId: 'C01',
    requestedSpend: 84_000,
    marketingBudget: 295_000,
    lockedChannels: { C02: true, C03: true, C04: true, C05: true, C06: true, C07: true },
  });
  assert.equal(huge.accepted, false);
  assert.deepEqual(huge.budgets, initial);
  assert.ok(huge.reason?.includes('Maximum feasible'));
});

test('Update 01: budget increase beats proportional scaling and respects locks', () => {
  const opt = solveOptimalAllocation({
    dataset: DEFAULT_BENCHMARK_DATASET,
    marketingBudget: 350_000,
    haloPct: 10,
    enforceLeadCaps: false,
  });
  assert.equal(opt.feasible, true);
  assert.equal(opt.allocatedSpend, 350_000);

  // Proportional scaling of 295k -> 350k
  const prop: Record<string, number> = {};
  for (const ch of CHANNEL_BENCHMARKS) {
    const { minSpend, maxSpend } = getChannelBounds(ch);
    prop[ch.id] = Math.min(maxSpend, Math.max(minSpend, Math.round(REFERENCE_OPTIMAL_BUDGETS[ch.id] * (350_000 / 295_000))));
  }
  const halo = computeHaloDecomposition(CHANNEL_BENCHMARKS, 10);
  const propAtt = computePhysicalCohortAttendance(CHANNEL_BENCHMARKS, prop, {}, halo).totalModelCredit;
  assert.ok(opt.totalModelCredit >= propAtt - 1e-6);
});

test('Update 01: target-led mode finds ~295k marketing / ~300k total for default campaign forecast', () => {
  const ops = allLeversOff(createOperationalPreset('base'));
  ops.enforceLeadCaps = false;
  const targetRes = solveTargetLedBudget({
    dataset: DEFAULT_BENCHMARK_DATASET,
    targetAttendance: 2302.8376,
    targetBasis: 'campaign_attributed',
    reserve: 5_000,
    haloPct: 10,
    elasticities: {},
    lockedChannels: {},
    currentAllocations: {},
    ops,
  });

  assert.equal(targetRes.feasible, true);
  assert.ok(Math.abs((targetRes.requiredMarketingBudget ?? 0) - 295_000) <= 50);
  assert.ok(Math.abs((targetRes.requiredTotalBudget ?? 0) - 300_000) <= 50);

  const impossible = solveTargetLedBudget({
    dataset: DEFAULT_BENCHMARK_DATASET,
    targetAttendance: 10_000,
    targetBasis: 'campaign_attributed',
    reserve: 5_000,
    haloPct: 10,
    elasticities: {},
    lockedChannels: {},
    currentAllocations: {},
    ops,
  });
  assert.equal(impossible.feasible, false);
  assert.ok(impossible.limitingConstraint);
});

test('Update 01: data independence and unsupported zero-spend guard', () => {
  const syntheticDataset: BenchmarkDataset = {
    id: 'synthetic_3ch',
    name: 'Synthetic 3-Channel Event',
    eventDates: '2026',
    histWalkIns: 50,
    histUnknownAttribution: 0,
    baseTarget: 1000,
    stretchTarget: 1200,
    defaultTotalBudget: 120_000,
    defaultReserve: 10_000,
    defaultHaloPct: 10,
    channels: [
      {
        id: 'S1',
        sourceKey: 'paid_social',
        name: 'Social Ads',
        histSpend: 50_000,
        histLeads: 500,
        histRegistrations: 400,
        histConfirmations: 350,
        histAttendees: 280,
        histGateLosses: 10,
        histUnresolvedWaitlist: 20,
        defaultElasticity: 0.65,
        minMultiplier: 0.75,
        maxMultiplier: 2.0,
        haloRole: 'source',
        defaultLeadCap: 1000,
        strategy: 'optimize',
        guardrailLabel: '0.75x–2.0x',
      },
      {
        id: 'S2',
        sourceKey: 'referrals',
        name: 'Peer Referrals',
        histSpend: 30_000,
        histLeads: 400,
        histRegistrations: 320,
        histConfirmations: 280,
        histAttendees: 220,
        histGateLosses: 5,
        histUnresolvedWaitlist: 15,
        defaultElasticity: 0.80,
        minMultiplier: 0.75,
        maxMultiplier: 2.0,
        haloRole: 'recipient',
        defaultLeadCap: 900,
        strategy: 'scale',
        guardrailLabel: '0.75x–2.0x',
      },
      {
        id: 'S3',
        sourceKey: 'organic',
        name: 'SEO',
        histSpend: 20_000,
        histLeads: 200,
        histRegistrations: 160,
        histConfirmations: 140,
        histAttendees: 100,
        histGateLosses: 0,
        histUnresolvedWaitlist: 5,
        defaultElasticity: 0.55,
        minMultiplier: 0.75,
        maxMultiplier: 2.0,
        haloRole: 'recipient',
        defaultLeadCap: 500,
        strategy: 'maintain',
        guardrailLabel: '0.75x–2.0x',
      },
    ],
  };

  const opt = solveOptimalAllocation({
    dataset: syntheticDataset,
    marketingBudget: 110_000,
    haloPct: 10,
  });
  assert.equal(opt.feasible, true);
  assert.equal(opt.allocatedSpend, 110_000);
  assert.ok(opt.totalModelCredit > 600);

  // Zero historical spend must report unsupported, never NaN
  const badDataset: BenchmarkDataset = {
    ...syntheticDataset,
    channels: [{ ...syntheticDataset.channels[0], histSpend: 0 }, syntheticDataset.channels[1]],
  };
  const badOpt = solveOptimalAllocation({
    dataset: badDataset,
    marketingBudget: 50_000,
    haloPct: 10,
  });
  assert.equal(badOpt.feasible, false);
  assert.ok(badOpt.unsupportedReason);
  assert.ok(!Number.isNaN(badOpt.totalModelCredit));
});

test('Update 02 §8.1: historical model reproduction at historical spend & any valid halo', () => {
  const histSpends = Object.fromEntries(CHANNEL_BENCHMARKS.map((c) => [c.id, c.histSpend]));
  const ops = allLeversOff(createOperationalPreset('base'));
  ops.walkIns = 125;
  ops.enforceLeadCaps = false;

  for (const haloPct of [0, 10, 25]) {
    const res = computeOperationalFunnel({
      dataset: DEFAULT_BENCHMARK_DATASET,
      allocations: histSpends,
      haloPct,
      elasticities: {},
      ops,
    });
    assert.equal(res.valid, true);
    assert.ok(Math.abs(res.totalLeads - 3500) < 1e-6);
    assert.ok(Math.abs(res.totalRegistrations - 2800) < 1e-6);
    assert.ok(Math.abs(res.totalConfirmations - 2500) < 1e-6);
    assert.ok(Math.abs(res.registeredVerifiedAttendees - 1925) < 1e-6);
    assert.ok(Math.abs(res.deliverableAttendees - 2050) < 1e-6);
  }
});

test('Update 02 §5.3 & §8.1: volunteer Base & Stretch outputs match specification and respect cap', () => {
  const histSpends = Object.fromEntries(CHANNEL_BENCHMARKS.map((c) => [c.id, c.histSpend]));

  const baseOps = allLeversOff(createOperationalPreset('base'));
  baseOps.volunteers.enabled = true;
  baseOps.enforceLeadCaps = false;
  const baseVol = computeOperationalFunnel({
    dataset: DEFAULT_BENCHMARK_DATASET,
    allocations: histSpends,
    haloPct: 10,
    elasticities: {},
    ops: baseOps,
  }).volunteerSummary;

  assert.ok(Math.abs(baseVol.netLeads - 168) < 1e-6);
  assert.ok(Math.abs(baseVol.registrations - 126) < 1e-6);
  assert.ok(Math.abs(baseVol.confirmations - 113.4) < 1e-6);
  assert.ok(Math.abs(baseVol.verifiedAttendees - 96.39) < 1e-6);
  assert.ok(Math.abs(baseVol.netLeadsPerVolunteer - 8.4) < 1e-6);

  const stretchOps = allLeversOff(createOperationalPreset('stretch'));
  stretchOps.volunteers.enabled = true;
  stretchOps.enforceLeadCaps = false;
  const stretchVol = computeOperationalFunnel({
    dataset: DEFAULT_BENCHMARK_DATASET,
    allocations: histSpends,
    haloPct: 10,
    elasticities: {},
    ops: stretchOps,
  }).volunteerSummary;

  assert.ok(Math.abs(stretchVol.netLeads - 472.5) < 1e-6);
  assert.ok(Math.abs(stretchVol.registrations - 354.375) < 1e-6);
  assert.ok(Math.abs(stretchVol.confirmations - 318.9375) < 1e-6);
  assert.ok(Math.abs(stretchVol.verifiedAttendees - 271.096875) < 1e-6);
  assert.ok(Math.abs(stretchVol.netLeadsPerVolunteer - 13.5) < 1e-6);

  // Cap binding reduces realised net volunteer leads cleanly
  stretchOps.enforceLeadCaps = true;
  stretchOps.channelLeadCaps.C01 = 680; // C01 histLeads=600 -> 80 headroom
  const cappedVol = computeOperationalFunnel({
    dataset: DEFAULT_BENCHMARK_DATASET,
    allocations: histSpends,
    haloPct: 10,
    elasticities: {},
    ops: stretchOps,
  }).volunteerSummary;
  assert.ok(Math.abs(cappedVol.realisedNetLeads - 80) < 1e-6);
});

test('Update 02 §8.1: creative isolation and early launch saturation', () => {
  const histSpends = Object.fromEntries(CHANNEL_BENCHMARKS.map((c) => [c.id, c.histSpend]));
  const baseOff = allLeversOff(createOperationalPreset('base'));
  baseOff.enforceLeadCaps = false;

  const offRes = computeOperationalFunnel({
    dataset: DEFAULT_BENCHMARK_DATASET,
    allocations: histSpends,
    haloPct: 10,
    elasticities: {},
    ops: baseOff,
  });

  const creativeOn = { ...baseOff, creativeRefresh: { enabled: true, paidSocialUpliftPct: 10 } };
  const crRes = computeOperationalFunnel({
    dataset: DEFAULT_BENCHMARK_DATASET,
    allocations: histSpends,
    haloPct: 10,
    elasticities: {},
    ops: creativeOn,
  });

  // Only Paid Social changes; halo credit unchanged
  for (let i = 0; i < crRes.channelResults.length; i++) {
    const cOff = offRes.channelResults[i];
    const cOn = crRes.channelResults[i];
    assert.ok(Math.abs(cOn.haloCredit - cOff.haloCredit) < 1e-9);
    if (cOn.sourceKey === 'paid_social') {
      assert.ok(cOn.creativeAddedLeads > 0);
    } else {
      assert.equal(cOn.creativeAddedLeads, 0);
      assert.ok(Math.abs(cOn.projectedAttendees - cOff.projectedAttendees) < 1e-9);
    }
  }

  // Early launch saturation: even 50% relative uplift never exceeds available leads
  const hugeEarly = { ...baseOff, earlyLaunch: { enabled: true, registrationUpliftPct: 50 } };
  const elRes = computeOperationalFunnel({
    dataset: DEFAULT_BENCHMARK_DATASET,
    allocations: histSpends,
    haloPct: 10,
    elasticities: {},
    ops: hugeEarly,
  });
  for (const ch of elRes.channelResults) {
    assert.ok(ch.registrations <= ch.totalChannelLeads + 1e-9);
  }
});

test('Update 02 §8.1: exact gate sanity & waitlist sanity checks', () => {
  const synthetic: BenchmarkDataset = {
    id: 'gate_wl_sanity',
    name: 'Sanity',
    eventDates: '2026',
    histWalkIns: 0,
    histUnknownAttribution: 0,
    baseTarget: 100,
    stretchTarget: 100,
    defaultTotalBudget: 1000,
    defaultReserve: 0,
    defaultHaloPct: 0,
    channels: [
      {
        id: 'X1',
        sourceKey: 'ambassadors',
        name: 'Test',
        histSpend: 1000,
        histLeads: 120,
        histRegistrations: 120,
        histConfirmations: 100,
        histAttendees: 77,
        histGateLosses: 3,
        histUnresolvedWaitlist: 10,
        defaultElasticity: 0.7,
        minMultiplier: 0.75,
        maxMultiplier: 2.0,
        haloRole: 'recipient',
        defaultLeadCap: null,
        strategy: 'optimize',
        guardrailLabel: '0.75x–2.0x',
      },
    ],
  };

  const ops = allLeversOff(createOperationalPreset('base', synthetic.channels));
  ops.walkIns = 0;
  ops.gateRecovery = { enabled: true, preventionRatePct: 80 };

  const gateOnly = computeOperationalFunnel({
    dataset: synthetic,
    allocations: { X1: 1000 },
    haloPct: 0,
    elasticities: { X1: 0.7 },
    ops,
  });
  assert.ok(Math.abs(gateOnly.channelResults[0].gateRecoveredAttendees - 2.4) < 1e-9);
  assert.ok(Math.abs(gateOnly.registeredVerifiedAttendees - 79.4) < 1e-9);

  // Waitlist sanity on top of gate a' = 0.794
  ops.waitlistRecovery = { enabled: true, recoveryRatePct: 70, eligibilityPct: 100 };
  const withWaitlist = computeOperationalFunnel({
    dataset: synthetic,
    allocations: { X1: 1000 },
    haloPct: 0,
    elasticities: { X1: 0.7 },
    ops,
  });
  assert.ok(Math.abs(withWaitlist.totalRegistrations - 120) < 1e-9);
  assert.ok(Math.abs(withWaitlist.totalConfirmations - 107) < 1e-9);
  assert.ok(Math.abs(withWaitlist.channelResults[0].waitlistRecoveredAttendees - 5.558) < 1e-9);
  assert.ok(withWaitlist.registeredVerifiedAttendees <= withWaitlist.totalConfirmations);
});

test('Update 02 §8.1: venue capacity cap, waterfall reconciliation, and invalid ops validation', () => {
  const ops = createOperationalPreset('base');
  ops.venueCapacity = 2_400;
  const opt = solveOptimalAllocation({
    dataset: DEFAULT_BENCHMARK_DATASET,
    marketingBudget: 295_000,
    haloPct: 10,
    leadCaps: ops.channelLeadCaps,
    enforceLeadCaps: ops.enforceLeadCaps,
  });

  const funnel = computeOperationalFunnel({
    dataset: DEFAULT_BENCHMARK_DATASET,
    allocations: opt.allocations,
    haloPct: 10,
    elasticities: {},
    ops,
  });
  assert.ok(funnel.demandAttendees > 2_400);
  assert.equal(funnel.deliverableAttendees, 2_400);
  assert.ok(Math.abs(funnel.excessDemand - (funnel.demandAttendees - 2_400)) < 1e-9);

  // Waterfall reconciliation: histRef + sum(deltas) === final deliverable outcome
  const waterfall = computeSequentialWaterfall({
    dataset: DEFAULT_BENCHMARK_DATASET,
    allocations: opt.allocations,
    haloPct: 10,
    elasticities: {},
    ops,
  });
  const sumDeltas = waterfall.reduce((s, d) => s + d.attendees, 0);
  assert.ok(Math.abs(2050 + sumDeltas - funnel.deliverableAttendees) < 1e-6);

  // Invalid operational inputs rejected
  const badOps = createOperationalPreset('base');
  badOps.volunteers.activeCount = -5;
  badOps.gateRecovery.preventionRatePct = 120;
  const check = validateOperationalAssumptions(badOps);
  assert.equal(check.valid, false);
  assert.ok(check.errors.length >= 2);
});

test('Update 02 §8.1: cap-aware optimisation shifts budget away from saturated channels', () => {
  const uncapped = solveOptimalAllocation({
    dataset: DEFAULT_BENCHMARK_DATASET,
    marketingBudget: 295_000,
    haloPct: 10,
    enforceLeadCaps: false,
  });
  const tightCaps = {
    ...createOperationalPreset('base').channelLeadCaps,
    C04: 750, // Below 2x demand (~870.55) so C04 saturates and shifts budget elsewhere
  };
  const capped = solveOptimalAllocation({
    dataset: DEFAULT_BENCHMARK_DATASET,
    marketingBudget: 295_000,
    haloPct: 10,
    leadCaps: tightCaps,
    enforceLeadCaps: true,
  });

  assert.equal(capped.feasible, true);
  assert.equal(capped.allocatedSpend, 295_000);
  assert.ok(capped.allocations.C04 < uncapped.allocations.C04);

  const capOps = createOperationalPreset('base');
  capOps.channelLeadCaps = tightCaps;
  const funnel = computeOperationalFunnel({
    dataset: DEFAULT_BENCHMARK_DATASET,
    allocations: capped.allocations,
    haloPct: 10,
    elasticities: {},
    ops: capOps,
  });
  for (const ch of funnel.channelResults) {
    if (ch.leadCap !== null) {
      assert.ok(ch.totalChannelLeads <= ch.leadCap + 1e-6);
    }
  }
});

test('Update 01 & 02: task completion and persistence compatibility in summary', () => {
  const state = createSolvedInitialState();
  const s0 = computeDashboardSummary(
    'plan_2026',
    state.channelBudgets,
    state.tasks,
    state.budgetSettings,
    state.operationalAssumptions
  );
  assert.equal(s0.summary.taskCompletionPct, 0);

  const updatedTasks = state.tasks.map((t, i) => (i < 2 ? { ...t, status: 'Done' as const } : t));
  const s1 = computeDashboardSummary(
    'plan_2026',
    state.channelBudgets,
    updatedTasks,
    state.budgetSettings,
    state.operationalAssumptions
  );
  assert.equal(s1.summary.taskCompletionPct, 50);
  assert.equal(s1.summary.completedTasks, 2);
});
