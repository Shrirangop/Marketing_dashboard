import assert from 'node:assert/strict';
import test from 'node:test';
import { PROTECTED_ORIGINAL_DATASET } from '../data/originalWorkbookFixture';
import {
  CHANNEL_BENCHMARKS,
  DEFAULT_BENCHMARK_DATASET,
  REFERENCE_OPTIMAL_BUDGETS,
  createOperationalPreset,
} from '../data/seedData';
import type { BenchmarkDataset } from '../types/growth';
import {
  computeOperationalFunnel,
  computeScenarioDashboard,
  computeSequentialWaterfall,
  createSolvedInitialState,
  solveOptimalAllocation,
} from './calculations';
import { applyConfirmedSimulatorUpdate, evaluateExperiment } from './experiments';
import { computeHistoricalOverviewAnalysis } from './historicalAnalytics';
import {
  PRESET_BASE_ID,
  PRESET_STRETCH_ID,
  createPresetWorkingState,
  evaluateScenarioComparison,
  hasUnsavedScenarioEdits,
  loadScenarioWorkingState,
  saveNewCustomScenario,
  updateCustomScenario,
} from './scenarios';
import { loadDashboardState, saveDashboardState, switchDatasetWorkspace } from './storage';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem(k: string) {
      return store.get(k) ?? null;
    },
    setItem(k: string, v: string) {
      store.set(k, v);
    },
    removeItem(k: string) {
      store.delete(k);
    },
  };
}

function approxEqual(actual: number, expected: number, tol = 0.1, label = '') {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${label}: expected ${expected} ± ${tol}, got ${actual}`
  );
}

test('S01, S02, S03 & S04: Presets, save/reload persistence, manual allocation retention, and isolation', () => {
  (globalThis as { window?: unknown }).window = { localStorage: createMemoryStorage() };
  try {
    // S01: Base and Stretch presets are independent and separate from rounded targets
    const baseWorking = createPresetWorkingState(DEFAULT_BENCHMARK_DATASET, 'base');
    const stretchWorking = createPresetWorkingState(DEFAULT_BENCHMARK_DATASET, 'stretch');
    const baseDash = computeScenarioDashboard({
      mode: 'plan_2026',
      dataset: DEFAULT_BENCHMARK_DATASET,
      ...baseWorking,
      tasks: [],
    });
    const stretchDash = computeScenarioDashboard({
      mode: 'plan_2026',
      dataset: DEFAULT_BENCHMARK_DATASET,
      ...stretchWorking,
      tasks: [],
    });
    approxEqual(baseDash.summary.attendees, 2_698.06, 0.1, 'Base preset total');
    approxEqual(stretchDash.summary.attendees, 3_006.80, 0.1, 'Stretch preset total');
    assert.equal(baseDash.summary.baseTarget, 2_700);
    assert.equal(stretchDash.summary.stretchTarget, 3_000);

    // S02: Change budget and halo, save named scenario -> persists across reload, preset unchanged
    const editedWorking = {
      ...baseWorking,
      budgetSettings: { ...baseWorking.budgetSettings, totalBudget: 320_000, haloPct: 15 },
    };
    const rejectPresetOverwrite = saveNewCustomScenario({
      name: 'Base',
      dataset: DEFAULT_BENCHMARK_DATASET,
      working: editedWorking,
      existingScenarios: [],
    });
    assert.equal(rejectPresetOverwrite.ok, false);

    const saved1 = saveNewCustomScenario({
      name: 'High Halo 320k',
      dataset: DEFAULT_BENCHMARK_DATASET,
      working: editedWorking,
      existingScenarios: [],
    });
    assert.equal(saved1.ok, true);

    // S03: Save manual channel allocations with lock -> reopening keeps exact manual allocation
    const manualBudgets = {
      ...baseWorking.channelBudgets,
      C01: baseWorking.channelBudgets.C01 + 4_000,
      C02: baseWorking.channelBudgets.C02 - 4_000,
    };
    const manualWorking = {
      ...baseWorking,
      channelBudgets: manualBudgets,
      budgetSettings: {
        ...baseWorking.budgetSettings,
        lockedChannels: { ...baseWorking.budgetSettings.lockedChannels, C01: true },
      },
    };
    const savedManual = saveNewCustomScenario({
      name: 'Manual C01 Boost',
      dataset: DEFAULT_BENCHMARK_DATASET,
      working: manualWorking,
      existingScenarios: saved1.nextScenarios,
    });
    assert.equal(savedManual.ok, true);
    assert.equal(savedManual.scenario!.allocationStrategy, 'manual');

    // Persist & reload
    let state = createSolvedInitialState(DEFAULT_BENCHMARK_DATASET);
    state = {
      ...state,
      savedScenarios: savedManual.nextScenarios,
      activeScenarioId: savedManual.scenario!.id,
      ...manualWorking,
    };
    saveDashboardState(state);
    const reloaded = loadDashboardState();
    assert.equal(reloaded.savedScenarios?.length, 2);

    const reopenedManual = loadScenarioWorkingState({
      scenarioId: savedManual.scenario!.id,
      dataset: DEFAULT_BENCHMARK_DATASET,
      savedScenarios: reloaded.savedScenarios!,
    });
    assert.equal(reopenedManual.ok, true);
    assert.deepEqual(reopenedManual.working.channelBudgets, manualBudgets);
    assert.equal(reopenedManual.working.budgetSettings.lockedChannels.C01, true);

    // Unsaved edit detection
    assert.equal(
      hasUnsavedScenarioEdits({
        working: manualWorking,
        activeScenarioId: savedManual.scenario!.id,
        dataset: DEFAULT_BENCHMARK_DATASET,
        savedScenarios: reloaded.savedScenarios!,
      }),
      false
    );

    // S04: Editing one custom scenario does not mutate other custom scenarios or Base preset
    const editedFirst = updateCustomScenario({
      scenarioId: saved1.scenario!.id,
      dataset: DEFAULT_BENCHMARK_DATASET,
      working: {
        ...editedWorking,
        budgetSettings: { ...editedWorking.budgetSettings, haloPct: 20 },
      },
      existingScenarios: reloaded.savedScenarios!,
    });
    assert.equal(editedFirst.ok, true);
    const untouchedManual = editedFirst.nextScenarios.find(
      (s) => s.id === savedManual.scenario!.id
    )!;
    assert.deepEqual(untouchedManual.channelBudgets, manualBudgets);
    approxEqual(
      computeScenarioDashboard({
        mode: 'plan_2026',
        dataset: DEFAULT_BENCHMARK_DATASET,
        ...createPresetWorkingState(DEFAULT_BENCHMARK_DATASET, 'base'),
        tasks: [],
      }).summary.attendees,
      2_698.06,
      0.1
    );
  } finally {
    delete (globalThis as { window?: unknown }).window;
  }
});

test('S05, S06 & S07: Scenario comparison with capacity/infeasible flags, dataset isolation, and experiment apply without reoptimisation', () => {
  const baseWorking = createPresetWorkingState(DEFAULT_BENCHMARK_DATASET, 'base');
  const capped = saveNewCustomScenario({
    name: 'Venue Cap 2500',
    dataset: DEFAULT_BENCHMARK_DATASET,
    working: {
      ...baseWorking,
      operationalAssumptions: { ...baseWorking.operationalAssumptions, venueCapacity: 2_500 },
    },
    existingScenarios: [],
  });
  const infeasible = saveNewCustomScenario({
    name: 'Too Low Budget',
    dataset: DEFAULT_BENCHMARK_DATASET,
    working: {
      ...baseWorking,
      budgetSettings: { ...baseWorking.budgetSettings, totalBudget: 150_000 },
    },
    existingScenarios: capped.nextScenarios,
  });

  // S05: Comparison table uses shared definitions, reports capacity & infeasible clearly
  const comp = evaluateScenarioComparison({
    scenarioIds: [
      PRESET_BASE_ID,
      PRESET_STRETCH_ID,
      capped.scenario!.id,
      infeasible.scenario!.id,
    ],
    dataset: DEFAULT_BENCHMARK_DATASET,
    savedScenarios: infeasible.nextScenarios,
    tasks: [],
  });
  assert.equal(comp.length, 4);
  const capRow = comp.find((r) => r.id === capped.scenario!.id)!;
  assert.equal(capRow.deliverableAttendees, 2_500);
  assert.ok(capRow.demandAttendees > 2_500);
  approxEqual(capRow.totalBudgetCpa!, 300_000 / 2_500, 0.01);
  assert.equal(capRow.targetGapVsBase, -200);

  const infRow = comp.find((r) => r.id === infeasible.scenario!.id)!;
  assert.equal(infRow.valid, false);
  assert.equal(infRow.totalBudgetCpa, null);

  // S06: Dataset switching isolates scenarios cleanly
  let appState = createSolvedInitialState(DEFAULT_BENCHMARK_DATASET);
  appState = {
    ...appState,
    savedScenarios: infeasible.nextScenarios,
    activeScenarioId: capped.scenario!.id,
  };
  const altDataset: BenchmarkDataset = {
    ...DEFAULT_BENCHMARK_DATASET,
    id: 'delhi_2027',
    name: 'Delhi 2027',
  };
  appState = switchDatasetWorkspace(appState, altDataset);
  assert.equal(appState.savedScenarios?.length ?? 0, 0);
  assert.equal(appState.activeScenarioId, PRESET_BASE_ID);
  appState = switchDatasetWorkspace(appState, DEFAULT_BENCHMARK_DATASET);
  assert.equal(appState.savedScenarios?.length, 2);
  assert.equal(appState.activeScenarioId, capped.scenario!.id);

  // S07: Applying supported experiment assumption updates only intended scenario & leaves spend untouched
  const exp6 = {
    ...appState.experiments[5],
    measurement: {
      ...appState.experiments[5].measurement,
      period: 'Week 2',
      source: 'Manual',
      comparisonCredible: true,
      maturityConfirmed: true,
      controlSpend: 10_000,
      controlAttributedLeads: 100,
      testSpend: 10_000,
      testAttributedLeads: 108, // 8% uplift
    },
  };
  const eval6 = evaluateExperiment(exp6);
  const applied = applyConfirmedSimulatorUpdate({
    experiment: exp6,
    evaluation: eval6,
    ops: baseWorking.operationalAssumptions,
  });
  assert.equal(applied.applied, true);
  assert.equal(applied.nextOps.creativeRefresh.paidSocialUpliftPct, 8);
  const updatedCustom = saveNewCustomScenario({
    name: 'Base + Creative 8%',
    dataset: DEFAULT_BENCHMARK_DATASET,
    working: {
      channelBudgets: baseWorking.channelBudgets,
      budgetSettings: baseWorking.budgetSettings,
      operationalAssumptions: applied.nextOps,
    },
    existingScenarios: infeasible.nextScenarios,
  });
  assert.equal(updatedCustom.ok, true);
  assert.deepEqual(updatedCustom.scenario!.channelBudgets, baseWorking.channelBudgets);
});

test('R01, R02 & R03: Exact §3.1 historical channel table, 2,050 conservation, and §3.2 optimum (~2,302.84)', () => {
  // R01
  const hist = computeHistoricalOverviewAnalysis(PROTECTED_ORIGINAL_DATASET, '2025-04-20');
  const expectedRows: Record<
    string,
    { spend: number; leads: number; reg: number; conf: number; att: number; gate: number; wl: number }
  > = {
    'Paid Social': { spend: 93_000, leads: 960, reg: 680, conf: 580, att: 340, gate: 0, wl: 30 },
    'Creator Partners': { spend: 59_000, leads: 490, reg: 350, conf: 290, att: 175, gate: 0, wl: 18 },
    'Campus Ambassadors': { spend: 42_000, leads: 600, reg: 520, conf: 480, att: 390, gate: 60, wl: 13 },
    'College Partnerships': { spend: 31_000, leads: 500, reg: 450, conf: 420, att: 385, gate: 0, wl: 9 },
    'Student Referrals': { spend: 19_000, leads: 410, reg: 350, conf: 320, att: 275, gate: 0, wl: 9 },
    'Organic Search': { spend: 14_000, leads: 290, reg: 250, conf: 225, att: 195, gate: 0, wl: 6 },
    'Community Groups': { spend: 16_000, leads: 250, reg: 200, conf: 185, att: 165, gate: 0, wl: 3 },
  };
  for (const [chName, exp] of Object.entries(expectedRows)) {
    const row = hist.channels.find((c) => c.channelName === chName)!;
    assert.equal(row.spendInr, exp.spend, chName);
    assert.equal(row.identifiedLeads, exp.leads, chName);
    assert.equal(row.registeredPeople, exp.reg, chName);
    assert.equal(row.confirmedPeople, exp.conf, chName);
    assert.equal(row.verifiedAttendees, exp.att, chName);
    assert.equal(row.unresolvedAttempts, exp.gate, chName);
    assert.equal(row.waitlistedPeople, exp.wl, chName);
  }
  assert.equal(hist.supporting.walkInVerifiedAttendees, 125);
  assert.equal(hist.headline.verifiedExternalAttendance, 2_050);

  // R02: Historical spend with all interventions off = 2,050 across valid halo
  const histSpends = Object.fromEntries(CHANNEL_BENCHMARKS.map((c) => [c.id, c.histSpend]));
  const offOps = createOperationalPreset('base');
  offOps.creativeRefresh.enabled = false;
  offOps.earlyLaunch.enabled = false;
  offOps.volunteers.enabled = false;
  offOps.gateRecovery.enabled = false;
  offOps.waitlistRecovery.enabled = false;
  offOps.enforceLeadCaps = false;
  for (const h of [0, 10, 25]) {
    const res = computeOperationalFunnel({
      dataset: DEFAULT_BENCHMARK_DATASET,
      allocations: histSpends,
      haloPct: h,
      elasticities: {},
      ops: offOps,
    });
    approxEqual(res.deliverableAttendees, 2_050, 1e-6, `R02 halo=${h}`);
  }

  // R03: Default constrained optimum = 295,000, non-binding caps, ~2,302.84
  const opt = solveOptimalAllocation({
    dataset: DEFAULT_BENCHMARK_DATASET,
    marketingBudget: 295_000,
    haloPct: 10,
    leadCaps: createOperationalPreset('base').channelLeadCaps,
    enforceLeadCaps: true,
    roundToRupees: true,
  });
  assert.equal(opt.allocatedSpend, 295_000);
  approxEqual(opt.totalModelCredit, 2_302.8376, 0.1, 'R03 optimum');
  for (const ch of CHANNEL_BENCHMARKS) {
    approxEqual(opt.allocations[ch.id], REFERENCE_OPTIMAL_BUDGETS[ch.id], 10, ch.id);
  }
});

test('R04, R05, R06, R07 & R08: Reconciled §3.3-3.4 Base & Stretch funnels, waterfall, lever edits, caps, and data independence', () => {
  const opt = solveOptimalAllocation({
    dataset: DEFAULT_BENCHMARK_DATASET,
    marketingBudget: 295_000,
    haloPct: 10,
    leadCaps: createOperationalPreset('base').channelLeadCaps,
    enforceLeadCaps: true,
    roundToRupees: true,
  });

  // R04 Base
  const baseOps = createOperationalPreset('base');
  const baseFunnel = computeOperationalFunnel({
    dataset: DEFAULT_BENCHMARK_DATASET,
    allocations: opt.allocations,
    haloPct: 10,
    elasticities: {},
    ops: baseOps,
  });
  const baseWaterfall = computeSequentialWaterfall({
    dataset: DEFAULT_BENCHMARK_DATASET,
    allocations: opt.allocations,
    haloPct: 10,
    elasticities: {},
    ops: baseOps,
  });
  approxEqual(baseFunnel.totalLeads, 4_109.71, 0.1, 'Base leads');
  approxEqual(baseFunnel.totalRegistrations, 3_413.80, 0.1, 'Base regs');
  approxEqual(baseFunnel.totalConfirmations, 3_143.94, 0.1, 'Base conf');
  approxEqual(baseFunnel.registeredVerifiedAttendees, 2_573.06, 0.1, 'Base reg att');
  assert.equal(baseFunnel.walkIns, 125);
  approxEqual(baseFunnel.deliverableAttendees, 2_698.06, 0.1, 'Base total');
  approxEqual(300_000 / baseFunnel.deliverableAttendees, 111.19, 0.05, 'Base CPA');

  const getDriver = (wf: typeof baseWaterfall, id: string) =>
    wf.find((d) => d.id === id)!.attendees;
  approxEqual(getDriver(baseWaterfall, 'LIFT-01'), 377.84, 0.1, 'Base budget delta');
  approxEqual(getDriver(baseWaterfall, 'LIFT-05'), 14.30, 0.1, 'Base creative delta');
  approxEqual(getDriver(baseWaterfall, 'LIFT-02'), 150.22, 0.1, 'Base early+vol');
  approxEqual(getDriver(baseWaterfall, 'LIFT-03'), 54.71, 0.1, 'Base gate delta');
  approxEqual(getDriver(baseWaterfall, 'LIFT-04'), 50.99, 0.1, 'Base waitlist delta');
  approxEqual(getDriver(baseWaterfall, 'LIFT-06'), 0, 0.01, 'Base walk-in delta');

  // R04 Stretch
  const stretchOps = createOperationalPreset('stretch');
  const stretchFunnel = computeOperationalFunnel({
    dataset: DEFAULT_BENCHMARK_DATASET,
    allocations: opt.allocations,
    haloPct: 10,
    elasticities: {},
    ops: stretchOps,
  });
  const stretchWaterfall = computeSequentialWaterfall({
    dataset: DEFAULT_BENCHMARK_DATASET,
    allocations: opt.allocations,
    haloPct: 10,
    elasticities: {},
    ops: stretchOps,
  });
  approxEqual(stretchFunnel.totalLeads, 4_454.60, 0.1, 'Stretch leads');
  approxEqual(stretchFunnel.totalRegistrations, 3_709.91, 0.1, 'Stretch regs');
  approxEqual(stretchFunnel.totalConfirmations, 3_440.84, 0.1, 'Stretch conf');
  approxEqual(stretchFunnel.registeredVerifiedAttendees, 2_831.80, 0.1, 'Stretch reg att');
  assert.equal(stretchFunnel.walkIns, 175);
  approxEqual(stretchFunnel.deliverableAttendees, 3_006.80, 0.1, 'Stretch total');
  approxEqual(300_000 / stretchFunnel.deliverableAttendees, 99.77, 0.05, 'Stretch CPA');

  approxEqual(getDriver(stretchWaterfall, 'LIFT-01'), 377.84, 0.1, 'Stretch budget delta');
  approxEqual(getDriver(stretchWaterfall, 'LIFT-05'), 28.61, 0.1, 'Stretch creative delta');
  approxEqual(getDriver(stretchWaterfall, 'LIFT-02'), 357.23, 0.1, 'Stretch early+vol');
  approxEqual(getDriver(stretchWaterfall, 'LIFT-03'), 68.38, 0.1, 'Stretch gate delta');
  approxEqual(getDriver(stretchWaterfall, 'LIFT-04'), 74.74, 0.1, 'Stretch waitlist delta');
  approxEqual(getDriver(stretchWaterfall, 'LIFT-06'), 50, 0.01, 'Stretch walk-in delta');

  // R07: Waterfall & nested cohort checks
  const baseSum = baseWaterfall.reduce((s, d) => s + d.attendees, 0);
  approxEqual(2_050 + baseSum, baseFunnel.deliverableAttendees, 1e-6, 'Base waterfall sum');
  const stretchSum = stretchWaterfall.reduce((s, d) => s + d.attendees, 0);
  approxEqual(2_050 + stretchSum, stretchFunnel.deliverableAttendees, 1e-6, 'Stretch waterfall sum');
  assert.ok(baseFunnel.registeredVerifiedAttendees <= baseFunnel.totalConfirmations);
  assert.ok(baseFunnel.totalConfirmations <= baseFunnel.totalRegistrations);
  assert.ok(baseFunnel.totalRegistrations <= baseFunnel.totalLeads);

  // R05: Disable a lever leaves allocations untouched (waitlist also drops slightly due to a' interaction)
  const noGateOps = { ...baseOps, gateRecovery: { enabled: false, preventionRatePct: 80 } };
  const noGateDash = computeScenarioDashboard({
    mode: 'plan_2026',
    dataset: DEFAULT_BENCHMARK_DATASET,
    channelBudgets: opt.allocations,
    operationalAssumptions: noGateOps,
    tasks: [],
  });
  assert.ok(noGateDash.summary.attendees < baseFunnel.deliverableAttendees - 54.7);
  approxEqual(
    noGateDash.summary.attendees,
    2_050 + noGateDash.liftBreakdown.reduce((s, d) => s + d.attendees, 0),
    1e-6,
    'R05 no-gate waterfall exact'
  );
  assert.deepEqual(
    Object.fromEntries(noGateDash.channels.map((c) => [c.id, c.currentSpend])),
    opt.allocations
  );

  // R06: Tight lead cap + venue capacity cap
  const cappedOps = createOperationalPreset('base');
  cappedOps.channelLeadCaps.C04 = 750;
  cappedOps.venueCapacity = 2_450;
  const capOpt = solveOptimalAllocation({
    dataset: DEFAULT_BENCHMARK_DATASET,
    marketingBudget: 295_000,
    haloPct: 10,
    leadCaps: cappedOps.channelLeadCaps,
    enforceLeadCaps: true,
  });
  assert.ok(capOpt.allocations.C04 < opt.allocations.C04);
  const capDash = computeScenarioDashboard({
    mode: 'plan_2026',
    dataset: DEFAULT_BENCHMARK_DATASET,
    channelBudgets: capOpt.allocations,
    operationalAssumptions: cappedOps,
    tasks: [],
  });
  assert.ok(capDash.summary.demandAttendees > 2_450);
  assert.equal(capDash.summary.attendees, 2_450);

  // R08: Unsupported dataset missing spend flags clearly without NaN
  const missingBench: BenchmarkDataset = {
    ...DEFAULT_BENCHMARK_DATASET,
    id: 'bad_bench',
    channels: [{ ...CHANNEL_BENCHMARKS[0], histSpend: 0 }, CHANNEL_BENCHMARKS[1]],
  };
  const badDash = computeScenarioDashboard({
    mode: 'plan_2026',
    dataset: missingBench,
    channelBudgets: { C01: 10_000, C02: 50_000 },
    tasks: [],
  });
  assert.ok(badDash.summary.unsupportedReasons.length > 0);
  assert.equal(Number.isNaN(badDash.summary.attendees), false);
});
