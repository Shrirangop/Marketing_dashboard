import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BENCHMARK_DATASET,
  createEmptyMeasurement,
  createExperimentsForDataset,
  createInitialState,
} from '../data/seedData';
import type {
  BenchmarkDataset,
  CampaignRecordSnapshot,
  Experiment,
  ExperimentMeasurement,
} from '../types/growth';
import { computeScenarioDashboard, createSolvedInitialState } from './calculations';
import {
  applyConfirmedSimulatorUpdate,
  buildPrefilledTaskDraft,
  evaluateExperiment,
  proposeSimulatorUpdate,
  recordExperimentDecision,
  resolveExperimentWithCampaignRecords,
  validateThresholds,
} from './experiments';
import { loadDashboardState, saveDashboardState, switchDatasetWorkspace } from './storage';

function withMeasurement(exp: Experiment, patch: Partial<ExperimentMeasurement>): Experiment {
  return {
    ...exp,
    measurement: {
      ...exp.measurement,
      period: 'Week 1–2',
      source: 'Manual entry',
      comparisonCredible: true,
      maturityConfirmed: true,
      ...patch,
    },
  };
}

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

test('E01: Load original project has six defaults, exact approved thresholds, and no fake observed results', () => {
  const initial = createInitialState();
  assert.equal(initial.experiments.length, 6);

  const expectedThresholds = [
    { id: 'EXP-01', kind: 'budget_optimisation', scale: 90, stop: 70 },
    { id: 'EXP-02', kind: 'early_launch', scale: 5, stop: 0 },
    { id: 'EXP-03', kind: 'volunteers', scale: 12, stop: 6 },
    { id: 'EXP-04', kind: 'gate_verification', scale: 80, stop: 60 },
    { id: 'EXP-05', kind: 'waitlist_hygiene', scale: 70, stop: 50 },
    { id: 'EXP-06', kind: 'creative_refresh', scale: 5, stop: 0 },
  ];

  for (const spec of expectedThresholds) {
    const exp = initial.experiments.find((e) => e.id === spec.id);
    assert.ok(exp, `Missing ${spec.id}`);
    assert.equal(exp.kind, spec.kind);
    assert.equal(exp.scaleThreshold, spec.scale);
    assert.equal(exp.stopBoundary, spec.stop);
    assert.equal(exp.direction, 'higher_is_better');
    const evalRes = evaluateExperiment(exp);
    assert.equal(evalRes.kpiValue, null);
    assert.equal(evalRes.recommendation, 'Not evaluated');
  }
});

test('E02: Budget optimisation modelled return 8, observed 6.4 => KPI 80%, Modify, no elasticity change', () => {
  const initial = createSolvedInitialState();
  const exp = withMeasurement(initial.experiments[0], {
    budgetInputMode: 'direct_return',
    observedMarginalReturnPer1k: 6.4,
    modelledMarginalReturnPer1k: 8,
  });

  const evalRes = evaluateExperiment(exp);
  assert.equal(evalRes.kpiValue, 80);
  assert.equal(evalRes.recommendation, 'Modify');

  const proposal = proposeSimulatorUpdate(exp, evalRes, initial.operationalAssumptions);
  assert.equal(proposal.supported, false);
  assert.deepEqual(initial.budgetSettings.elasticities, createSolvedInitialState().budgetSettings.elasticities);
});

test('E03: Early launch control 80/100, test 84/100 => exact 5% relative uplift and Scale', () => {
  const initial = createInitialState();
  const exp = withMeasurement(initial.experiments[1], {
    controlLeads: 100,
    controlRegistrations: 80,
    testLeads: 100,
    testRegistrations: 84,
  });

  const evalRes = evaluateExperiment(exp);
  assert.equal(evalRes.kpiValue, 5);
  assert.equal(evalRes.recommendation, 'Scale');
});

test('E04: Volunteers 20 active => 168 net yields 8.4 (Modify), 240 yields 12 (Scale), 120 yields 6 (Modify)', () => {
  const initial = createInitialState();
  const baseVol = initial.experiments[2];

  const e168 = evaluateExperiment(
    withMeasurement(baseVol, { activeVolunteers: 20, volunteerInputMode: 'net', netIncrementalLeads: 168 })
  );
  assert.equal(e168.kpiValue, 8.4);
  assert.equal(e168.recommendation, 'Modify');

  const e240 = evaluateExperiment(
    withMeasurement(baseVol, { activeVolunteers: 20, volunteerInputMode: 'net', netIncrementalLeads: 240 })
  );
  assert.equal(e240.kpiValue, 12);
  assert.equal(e240.recommendation, 'Scale');

  const e120 = evaluateExperiment(
    withMeasurement(baseVol, { activeVolunteers: 20, volunteerInputMode: 'net', netIncrementalLeads: 120 })
  );
  assert.equal(e120.kpiValue, 6);
  assert.equal(e120.recommendation, 'Modify');

  // Also test Update 03 §3.3 rule: net leads alone cannot propose simulator gross/dup assumptions
  const netOnlyProposal = proposeSimulatorUpdate(
    withMeasurement(baseVol, { activeVolunteers: 20, volunteerInputMode: 'net', netIncrementalLeads: 168 }),
    e168,
    initial.operationalAssumptions
  );
  assert.equal(netOnlyProposal.supported, false);

  // Matching gross & net allows simulator proposal
  const grossNetExp = withMeasurement(baseVol, {
    activeVolunteers: 20,
    volunteerInputMode: 'gross_and_duplicates',
    grossVolunteerLeads: 240,
    duplicateVolunteerLeads: 72,
  });
  const grossNetEval = evaluateExperiment(grossNetExp);
  assert.equal(grossNetEval.kpiValue, 8.4);
  const grossNetProposal = proposeSimulatorUpdate(grossNetExp, grossNetEval, initial.operationalAssumptions);
  assert.equal(grossNetProposal.supported, true);
});

test('E05: Gate verification baseline 60/2,500, test 12/2,500 => 80% reduction, Scale', () => {
  const initial = createInitialState();
  const exp = withMeasurement(initial.experiments[3], {
    baselineConfirmedPop: 2500,
    baselineFinalFailed: 60,
    testConfirmedPop: 2500,
    testFinalFailed: 12,
  });

  const evalRes = evaluateExperiment(exp);
  assert.equal(evalRes.kpiValue, 80);
  assert.equal(evalRes.recommendation, 'Scale');
});

test('E06: Waitlist hygiene 70 recovered of 100 eligible => 70%, Scale; attendance not inferred as 70', () => {
  const initial = createInitialState();
  const exp = withMeasurement(initial.experiments[4], {
    eligibleWaitlisted: 100,
    recoveredConfirmed: 70,
    eligibilityKnown: true,
  });

  const evalRes = evaluateExperiment(exp);
  assert.equal(evalRes.kpiValue, 70);
  assert.equal(evalRes.recommendation, 'Scale');

  const applied = applyConfirmedSimulatorUpdate({
    experiment: exp,
    evaluation: evalRes,
    ops: initial.operationalAssumptions,
  });
  assert.equal(applied.applied, true);
  assert.equal(applied.nextOps.waitlistRecovery.recoveryRatePct, 70);
  // Attendance conversion rate is never modified to 70
  assert.equal(
    applied.nextOps.volunteers.verifiedAttendanceRatePct,
    initial.operationalAssumptions.volunteers.verifiedAttendanceRatePct
  );
});

test('E07: Creative refresh 100 leads/₹10k vs 105 leads/₹10k => exact 5% Scale; CTR secondary does not override', () => {
  const initial = createInitialState();
  const exp = withMeasurement(initial.experiments[5], {
    controlSpend: 10_000,
    controlAttributedLeads: 100,
    testSpend: 10_000,
    testAttributedLeads: 105,
    secondaryIndicators: { ctrPct: 0.5 },
  });

  const evalRes = evaluateExperiment(exp);
  assert.equal(evalRes.kpiValue, 5);
  assert.equal(evalRes.recommendation, 'Scale');
  assert.ok(evalRes.secondaryMetrics.some((s) => s.label.includes('CTR')));
});

test('E08 & E18: Missing data, zero denominator, immature comparison, and unmet minimum sample => Insufficient evidence', () => {
  const initial = createInitialState();

  // Zero denominator
  const zeroDenom = withMeasurement(initial.experiments[4], {
    eligibleWaitlisted: 0,
    recoveredConfirmed: 0,
  });
  const evalZero = evaluateExperiment(zeroDenom);
  assert.equal(evalZero.recommendation, 'Insufficient evidence');
  assert.equal(proposeSimulatorUpdate(zeroDenom, evalZero, initial.operationalAssumptions).supported, false);

  // Immature comparison
  const immature = withMeasurement(initial.experiments[1], {
    controlLeads: 100,
    controlRegistrations: 80,
    testLeads: 100,
    testRegistrations: 90,
    maturityConfirmed: false,
  });
  const evalImmature = evaluateExperiment(immature);
  assert.equal(evalImmature.recommendation, 'Insufficient evidence');
  assert.equal(evalImmature.provisionalKpiValue, 12.5);

  // E18: Minimum sample 15 volunteers, only 10 observed even if KPI >= 12
  const minSampleExp: Experiment = {
    ...withMeasurement(initial.experiments[2], {
      activeVolunteers: 10,
      volunteerInputMode: 'net',
      netIncrementalLeads: 150, // KPI = 15 >= 12
    }),
    minSampleSize: 15,
  };
  const evalMinSample = evaluateExperiment(minSampleExp);
  assert.equal(evalMinSample.provisionalKpiValue, 15);
  assert.equal(evalMinSample.recommendation, 'Insufficient evidence');
  assert.match(evalMinSample.reason, /below configured minimum/i);
});

test('E09: Genuine 0 recovered of 100 eligible with valid evidence => 0% Stop, not Insufficient evidence', () => {
  const initial = createInitialState();
  const exp = withMeasurement(initial.experiments[4], {
    eligibleWaitlisted: 100,
    recoveredConfirmed: 0,
    eligibilityKnown: true,
  });

  const evalRes = evaluateExperiment(exp);
  assert.equal(evalRes.kpiValue, 0);
  assert.equal(evalRes.recommendation, 'Stop');
});

test('E10 & E16: Threshold edits persist across reload, recalculate recommendation, preserve decisions, and isolate datasets', () => {
  (globalThis as { window?: unknown }).window = { localStorage: createMemoryStorage() };
  try {
    let state = createSolvedInitialState();
    const exp = withMeasurement(state.experiments[2], {
      activeVolunteers: 20,
      volunteerInputMode: 'net',
      netIncrementalLeads: 200, // KPI = 10
    });
    const evalBefore = evaluateExperiment(exp);
    assert.equal(evalBefore.recommendation, 'Modify');

    // Save a decision
    const decided = recordExperimentDecision({
      experiment: exp,
      evaluation: evalBefore,
      action: 'Modify',
      rationale: 'Keep at 20 volunteers and coach duplicates',
      timestamp: '2026-02-10T10:00:00.000Z',
    });

    // Lower scale threshold to 9 -> now KPI 10 recommends Scale, while past decision remains Modify
    const editedThresholdExp: Experiment = { ...decided, scaleThreshold: 9 };
    state = {
      ...state,
      experiments: state.experiments.map((e) => (e.id === editedThresholdExp.id ? editedThresholdExp : e)),
    };
    saveDashboardState(state);

    const reloaded = loadDashboardState();
    const reloadedExp = reloaded.experiments.find((e) => e.id === 'EXP-03')!;
    assert.equal(reloadedExp.scaleThreshold, 9);
    assert.equal(reloadedExp.latestDecision?.action, 'Modify');
    assert.equal(evaluateExperiment(reloadedExp).recommendation, 'Scale');

    // E16: Switch to an alternate dataset without leaking experiments or tasks
    const altDataset: BenchmarkDataset = {
      ...DEFAULT_BENCHMARK_DATASET,
      id: 'delhi_fest_2027',
      name: 'Delhi Fest',
      channels: [
        {
          ...DEFAULT_BENCHMARK_DATASET.channels[0],
          id: 'D01',
          sourceKey: 'organic',
          name: 'Organic Search',
          histGateLosses: 0,
          histUnresolvedWaitlist: 0,
        },
      ],
    };

    const switched = switchDatasetWorkspace(reloaded, altDataset);
    assert.equal(switched.activeDatasetId, 'delhi_fest_2027');
    assert.equal(switched.tasks.length, 0);
    // Unmatched default experiments marked unavailable on alternate dataset
    const altCreative = switched.experiments.find((e) => e.kind === 'creative_refresh')!;
    assert.ok(altCreative.unavailableReason);

    // Switch back preserves Mumbai records
    const back = switchDatasetWorkspace(switched, DEFAULT_BENCHMARK_DATASET);
    assert.equal(back.experiments.find((e) => e.id === 'EXP-03')!.latestDecision?.action, 'Modify');
    assert.equal(back.tasks.length, reloaded.tasks.length);
  } finally {
    delete (globalThis as { window?: unknown }).window;
  }
});

test('E11: Custom KPI creation supports lower-is-better direction and rejects invalid threshold ordering', () => {
  assert.equal(validateThresholds('higher_is_better', 10, 10).valid, false);
  assert.equal(validateThresholds('lower_is_better', 15, 10).valid, false);
  assert.equal(validateThresholds('lower_is_better', 8, 12).valid, true);

  const customExp: Experiment = {
    id: 'EXP-07',
    datasetId: DEFAULT_BENCHMARK_DATASET.id,
    isDefault: false,
    kind: 'manual_numeric',
    name: 'Cost per verified check-in',
    hypothesis: 'Lower CPA below ₹90',
    strategyLabel: 'Custom',
    linkedChannels: 'C04',
    owner: 'Growth Lead',
    startDate: '',
    reviewDate: '',
    endDate: '',
    status: 'Running',
    kpi: 'Cost per verified check-in (₹)',
    kpiUnit: '₹',
    baselineDefinition: 'Target <= ₹90',
    direction: 'lower_is_better',
    scaleThreshold: 90,
    stopBoundary: 120,
    scaleCriteria: 'Scale <= 90 ₹',
    stopCriteria: 'Modify >90 to 120 ₹ · Stop > 120 ₹',
    minSampleSize: null,
    minSampleUnit: 'attendees',
    minObservationDays: null,
    measurement: {
      ...createEmptyMeasurement(),
      period: 'Week 2',
      source: 'Manual',
      comparisonCredible: true,
      maturityConfirmed: true,
      customNumericValue: 85,
    },
    decisionNotes: '',
    latestDecision: null,
    linkedTaskIds: [],
    decisionLog: [],
    unavailableReason: null,
  };

  const evalScale = evaluateExperiment(customExp);
  assert.equal(evalScale.recommendation, 'Scale');

  const evalStop = evaluateExperiment(withMeasurement(customExp, { customNumericValue: 130 }));
  assert.equal(evalStop.recommendation, 'Stop');
});

test('E12: Task integration prefills action, owner, deadline and links task cleanly', () => {
  const initial = createInitialState();
  const exp = withMeasurement(initial.experiments[3], {
    baselineConfirmedPop: 2500,
    baselineFinalFailed: 60,
    testConfirmedPop: 2500,
    testFinalFailed: 30, // 50% reduction -> Stop
  });
  const evalRes = evaluateExperiment(exp);
  assert.equal(evalRes.recommendation, 'Stop');

  const draft = buildPrefilledTaskDraft(exp, evalRes);
  assert.equal(draft.owner, exp.owner);
  assert.equal(draft.linkedExperimentId, exp.id);
  assert.match(draft.title, /gate/i);
});

test('E13 & E14: Confirming creative uplift 5% -> 8% recalculates funnel without changing allocations; declining or negative makes no change', () => {
  const state = createSolvedInitialState();
  const beforeDash = computeScenarioDashboard({
    mode: 'plan_2026',
    channelBudgets: state.channelBudgets,
    budgetSettings: state.budgetSettings,
    operationalAssumptions: state.operationalAssumptions,
    tasks: state.tasks,
  });

  // 8% relative uplift: 108/10000 vs 100/10000
  const exp8 = withMeasurement(state.experiments[5], {
    controlSpend: 10_000,
    controlAttributedLeads: 100,
    testSpend: 10_000,
    testAttributedLeads: 108,
  });
  const eval8 = evaluateExperiment(exp8);
  assert.equal(eval8.kpiValue, 8);

  const applied = applyConfirmedSimulatorUpdate({
    experiment: exp8,
    evaluation: eval8,
    ops: state.operationalAssumptions,
  });
  assert.equal(applied.applied, true);
  assert.equal(applied.nextOps.creativeRefresh.paidSocialUpliftPct, 8);

  const afterDash = computeScenarioDashboard({
    mode: 'plan_2026',
    channelBudgets: state.channelBudgets,
    budgetSettings: state.budgetSettings,
    operationalAssumptions: applied.nextOps,
    tasks: state.tasks,
  });

  // Forecast recalculates upward; channel allocations untouched; halo untouched
  assert.ok(afterDash.summary.attendees > beforeDash.summary.attendees);
  assert.deepEqual(
    afterDash.channels.map((c) => c.currentSpend),
    beforeDash.channels.map((c) => c.currentSpend)
  );
  assert.equal(
    afterDash.channels.reduce((s, c) => s + c.haloCredit, 0),
    beforeDash.channels.reduce((s, c) => s + c.haloCredit, 0)
  );

  // E14: Unsupported negative value (-4%) cannot update simulator or clip to 0
  const negExp = withMeasurement(state.experiments[5], {
    controlSpend: 10_000,
    controlAttributedLeads: 100,
    testSpend: 10_000,
    testAttributedLeads: 96,
  });
  const negEval = evaluateExperiment(negExp);
  assert.equal(negEval.kpiValue, -4);
  const negApplied = applyConfirmedSimulatorUpdate({
    experiment: negExp,
    evaluation: negEval,
    ops: state.operationalAssumptions,
  });
  assert.equal(negApplied.applied, false);
  assert.equal(negApplied.nextOps.creativeRefresh.paidSocialUpliftPct, 5);
});

test('E15 & E17: Automatic campaign record update recomputes KPI while preserving user decision; simulated observations marked simulated', () => {
  const initial = createInitialState();
  const exp = withMeasurement(initial.experiments[1], {
    dataOrigin: 'campaign_records',
    controlLeads: 100,
    controlRegistrations: 80,
    testLeads: 100,
    testRegistrations: 82, // +2.5% Modify
  });
  const decided = recordExperimentDecision({
    experiment: exp,
    evaluation: evaluateExperiment(exp),
    action: 'Modify',
    rationale: 'Monitor week 1 partners',
    timestamp: '2026-02-08T09:00:00.000Z',
  });

  const updatedRecords: CampaignRecordSnapshot[] = [
    {
      experimentKind: 'early_launch',
      datasetId: DEFAULT_BENCHMARK_DATASET.id,
      period: 'Week 1–3',
      source: 'Campaign CRM Sync',
      updatedAt: '2026-02-15T12:00:00.000Z',
      fields: {
        controlLeads: 100,
        controlRegistrations: 80,
        testLeads: 100,
        testRegistrations: 88, // +10% Scale
        isSimulated: false,
      },
    },
  ];

  const synced = resolveExperimentWithCampaignRecords(decided, updatedRecords);
  const evalAfter = evaluateExperiment(synced);
  assert.equal(evalAfter.kpiValue, 10);
  assert.equal(evalAfter.recommendation, 'Scale');
  assert.equal(synced.measurement.source, 'Campaign CRM Sync');
  assert.equal(synced.measurement.recordedAt, '2026-02-15T12:00:00.000Z');
  // Historical user decision remains intact
  assert.equal(synced.latestDecision?.action, 'Modify');

  // E17: Simulated observation requires acknowledgement for simulator update and stays marked simulated
  const simExp = withMeasurement(initial.experiments[5], {
    dataOrigin: 'simulated',
    isSimulated: true,
    source: 'Simulated dry-run',
    controlSpend: 10_000,
    controlAttributedLeads: 100,
    testSpend: 10_000,
    testAttributedLeads: 108,
  });
  const simEval = evaluateExperiment(simExp);
  const blockedWithoutAck = applyConfirmedSimulatorUpdate({
    experiment: simExp,
    evaluation: simEval,
    ops: initial.operationalAssumptions,
    simulatedAcknowledged: false,
  });
  assert.equal(blockedWithoutAck.applied, false);

  const allowedWithAck = applyConfirmedSimulatorUpdate({
    experiment: simExp,
    evaluation: simEval,
    ops: initial.operationalAssumptions,
    simulatedAcknowledged: true,
  });
  assert.equal(allowedWithAck.applied, true);
  assert.equal(allowedWithAck.changeRecord?.isSimulated, true);
});
