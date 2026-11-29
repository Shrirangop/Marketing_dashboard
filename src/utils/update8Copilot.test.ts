import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PROTECTED_ORIGINAL_DATASET,
  createSimulatedActiveCampaign,
} from '../data/originalWorkbookFixture';
import { DEFAULT_BENCHMARK_DATASET } from '../data/seedData';
import { handleCopilotTurn, getCopilotServerStatus, buildCopilotSystemPrompt } from '../server/copilotEndpoint';
import type { CopilotTaskDraft, CopilotTurnRequest } from '../types/copilot';
import type { NormalizedWorkbookDataset } from '../types/dataFoundation';
import type { ExecutionTask } from '../types/growth';
import { upsertActiveCampaignObservation } from './activeCampaigns';
import {
  computeScenarioDashboard,
  createSolvedInitialState,
  solveOptimalAllocation,
} from './calculations';
import { runCopilotQuestion } from './copilotClient';
import {
  buildCopilotClientContext,
  executeCopilotTool,
  validateAndCommitTaskDraft,
  type CopilotWorkspaceSnapshot,
} from './copilotTools';
import { PRESET_BASE_ID, PRESET_STRETCH_ID } from './scenarios';
import { extractLocalDateInTimeZone } from './workbookParser';

function approxEqual(actual: number, expected: number, tol = 0.05, label = '') {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${label}: expected ${expected} ± ${tol}, got ${actual}`
  );
}

function makeTestSnapshot(overrides?: Partial<CopilotWorkspaceSnapshot>): CopilotWorkspaceSnapshot {
  const state = createSolvedInitialState(DEFAULT_BENCHMARK_DATASET);
  const activeCamp = createSimulatedActiveCampaign(DEFAULT_BENCHMARK_DATASET.id);
  return {
    snapshotId: 'TEST-SNAP-1',
    capturedAt: '2026-11-29T00:00:00Z',
    datasetsById: { [PROTECTED_ORIGINAL_DATASET.datasetId]: PROTECTED_ORIGINAL_DATASET },
    activeCampaignsByDatasetId: { [PROTECTED_ORIGINAL_DATASET.datasetId]: activeCamp },
    asOfDateByDatasetId: { [PROTECTED_ORIGINAL_DATASET.datasetId]: '2025-04-20' },
    activeDatasetId: PROTECTED_ORIGINAL_DATASET.datasetId,
    datasetMode: 'historical_2025',
    activeScenarioId: PRESET_BASE_ID,
    savedScenarios: state.savedScenarios ?? [],
    channelBudgets: state.channelBudgets,
    budgetSettings: state.budgetSettings,
    operationalAssumptions: state.operationalAssumptions,
    experiments: state.experiments,
    campaignRecords: state.campaignRecords,
    tasks: state.tasks,
    ...overrides,
  };
}

test('AI01–AI05: Exact historical KPIs, channel CPA ratio, funnel/loss stages, gate concentration, and waitlist count', () => {
  const snap = makeTestSnapshot();

  // AI01
  const kpiRes = executeCopilotTool('calculate_kpi_funnel', { scope: 'historical' }, snap);
  assert.equal(kpiRes.ok, true);
  const headline = kpiRes.data.headline as Record<string, unknown>;
  const supporting = kpiRes.data.supporting as Record<string, unknown>;
  assert.equal(headline.verifiedExternalAttendance, 2_050);
  assert.equal(headline.netMarketingSpendInr, 274_000);
  assert.equal(supporting.registeredVerifiedAttendees, 1_925);
  assert.equal(supporting.walkInVerifiedAttendees, 125);
  approxEqual(headline.cpaInr as number, 133.66, 0.01, 'AI01 blended CPA');

  // AI02: Paid Social vs College Partnerships
  const cmpRes = executeCopilotTool(
    'compare_performance',
    {
      compareType: 'channels',
      channels: ['Paid Social', 'College Partnerships'],
    },
    snap
  );
  assert.equal(cmpRes.ok, true);
  const pairwise = cmpRes.data.pairwiseCpaComparison as Record<string, unknown>;
  assert.equal(pairwise.higherCpaChannel, 'Paid Social');
  approxEqual(pairwise.higherCpaInr as number, 273.53, 0.01, 'AI02 Paid Social CPA');
  assert.equal(pairwise.lowerCpaChannel, 'College Partnerships');
  approxEqual(pairwise.lowerCpaInr as number, 80.52, 0.01, 'AI02 College Partnerships CPA');
  approxEqual(pairwise.cpaRatio as number, 3.4, 0.02, 'AI02 CPA ratio');
  assert.match(String(pairwise.caveat), /first-campaign attribution/i);

  // AI03: Funnel & loss stages
  const funnel = kpiRes.data.funnelStages as { id: string; count: number }[];
  assert.equal(funnel.find((f) => f.id === 'leads')!.count, 3_500);
  assert.equal(funnel.find((f) => f.id === 'registered')!.count, 2_800);
  assert.equal(funnel.find((f) => f.id === 'confirmed')!.count, 2_500);
  assert.equal(funnel.find((f) => f.id === 'attended')!.count, 1_925);

  const leakage = kpiRes.data.leakage as Record<string, unknown>;
  assert.equal(leakage.cancelled, 183);
  assert.equal(leakage.waitlisted, 88);
  assert.equal(leakage.interested, 29);
  assert.equal(leakage.unresolvedAttempts, 60);
  assert.equal(leakage.noRecordedAttempt, 515);

  // AI04: Unresolved admission failures concentrated in Campus Ambassadors (60)
  const channels = kpiRes.data.channels as { channelName: string; unresolvedAttempts: number }[];
  const amb = channels.find((c) => c.channelName === 'Campus Ambassadors')!;
  assert.equal(amb.unresolvedAttempts, 60);
  assert.equal(
    channels.filter((c) => c.channelName !== 'Campus Ambassadors').every((c) => c.unresolvedAttempts === 0),
    true
  );

  // AI05: Waitlist count = 88
  assert.equal(leakage.waitlisted, 88);
  assert.equal(leakage.waitlistedOlderThan7Days, 88);
});

test('AI06–AI08: Unseen multi-filter composable queries, dated target versioning (14 Mar vs 20 Apr), and lowest CPA channel', () => {
  const snap = makeTestSnapshot();
  const tz = PROTECTED_ORIGINAL_DATASET.event.timezone;

  // Prepare two independent oracle counts directly from PROTECTED_ORIGINAL_DATASET
  // Combo 1: External people first-attributed to Paid Social (C02 / legacy CMP-02), registered in Feb 2025, verified admitted by 2025-04-12
  const paidPeopleFeb = new Set(
    PROTECTED_ORIGINAL_DATASET.people
      .filter((p) => p.person_type === 'external' && p.first_campaign_id === 'C02')
      .map((p) => p.person_id)
  );
  const regFebPeople = new Set(
    PROTECTED_ORIGINAL_DATASET.registrations
      .filter((r) => {
        const d = extractLocalDateInTimeZone(r.registered_at, tz);
        return paidPeopleFeb.has(r.person_id) && d >= '2025-02-01' && d <= '2025-02-28';
      })
      .map((r) => r.person_id)
  );
  const oracle1 = new Set(
    PROTECTED_ORIGINAL_DATASET.checkIns
      .filter((c) => {
        const d = extractLocalDateInTimeZone(c.occurred_at, tz);
        return (
          regFebPeople.has(c.person_id) &&
          d <= '2025-04-12' &&
          c.result === 'admitted' &&
          c.verification === 'verified'
        );
      })
      .map((c) => c.person_id)
  ).size;

  const q1 = executeCopilotTool(
    'query_records',
    {
      scope: 'historical',
      channel: 'Paid Social',
      registeredStartDate: '2025-02-01',
      registeredEndDate: '2025-02-28',
      asOfDate: '2025-04-12',
      verifiedAdmitted: true,
    },
    snap
  );
  assert.equal(q1.ok, true);
  assert.equal((q1.data.aggregates as Record<string, unknown>).distinctMatchedPeople, oracle1);
  assert.ok(oracle1 > 0);

  // Combo 2: College Partnerships (C04 / legacy CMP-04), registered 2025-01-16..2025-02-15, latest status confirmed as of 2025-03-14
  const collegePeople = new Set(
    PROTECTED_ORIGINAL_DATASET.people
      .filter((p) => p.person_type === 'external' && p.first_campaign_id === 'C04')
      .map((p) => p.person_id)
  );
  const regJanFeb = PROTECTED_ORIGINAL_DATASET.registrations.filter((r) => {
    const d = extractLocalDateInTimeZone(r.registered_at, tz);
    return collegePeople.has(r.person_id) && d >= '2025-01-16' && d <= '2025-02-15';
  });
  const regJanFebIds = new Set(regJanFeb.map((r) => r.registration_id));
  const latestByReg = new Map<string, { status: string; ms: number; idx: number }>();
  PROTECTED_ORIGINAL_DATASET.registrationHistory.forEach((h, idx) => {
    const d = extractLocalDateInTimeZone(h.effective_at, tz);
    if (d > '2025-03-14' || !regJanFebIds.has(h.registration_id)) return;
    const ms = Date.parse(h.effective_at);
    const prev = latestByReg.get(h.registration_id);
    if (!prev || ms > prev.ms || (ms === prev.ms && idx > prev.idx)) {
      latestByReg.set(h.registration_id, { status: h.status, ms, idx });
    }
  });
  const oracle2 = new Set(
    regJanFeb
      .filter((r) => latestByReg.get(r.registration_id)?.status === 'confirmed')
      .map((r) => r.person_id)
  ).size;

  const q2 = executeCopilotTool(
    'query_records',
    {
      scope: 'historical',
      channel: 'College Partnerships',
      registeredStartDate: '2025-01-16',
      registeredEndDate: '2025-02-15',
      asOfDate: '2025-03-14',
      latestStatus: 'confirmed',
    },
    snap
  );
  assert.equal(q2.ok, true);
  assert.equal((q2.data.aggregates as Record<string, unknown>).distinctMatchedPeople, oracle2);
  assert.equal((q2.data.aggregates as Record<string, unknown>).verifiedAttendees, 0);

  // AI07: Historical spend & target as of 14 March vs 20 April
  const cmpPeriods = executeCopilotTool(
    'compare_performance',
    {
      compareType: 'periods',
      asOfDateA: '2025-03-14',
      asOfDateB: '2025-04-20',
    },
    snap
  );
  assert.equal(cmpPeriods.ok, true);
  const pA = cmpPeriods.data.periodA as Record<string, unknown>;
  const pB = cmpPeriods.data.periodB as Record<string, unknown>;
  assert.equal(pA.targetVersion, 'Attendee launch plan');
  assert.equal((pA.target as Record<string, unknown>).unique_external_visitors_goal, 1_800);
  assert.equal(pA.verifiedExternalAttendance, 0);
  assert.ok((pA.netMarketingSpendInr as number) < 274_000);
  assert.equal(pB.targetVersion, 'Attendee revised plan');
  assert.equal((pB.target as Record<string, unknown>).unique_external_visitors_goal, 2_200);
  assert.equal(pB.verifiedExternalAttendance, 2_050);
  assert.equal(pB.netMarketingSpendInr, 274_000);

  // AI08: Lowest CPA channel = Student Referrals (₹69.09), lead-to-attend = 275/410 = 67.1%
  const kpi = executeCopilotTool('calculate_kpi_funnel', { scope: 'historical' }, snap);
  const chans = (kpi.data.channels as Record<string, unknown>[]).sort(
    (a, b) => Number(a.cpaInr) - Number(b.cpaInr)
  );
  assert.equal(chans[0].channelName, 'Student Referrals');
  approxEqual(chans[0].cpaInr as number, 69.09, 0.01, 'AI08 lowest CPA');
  approxEqual(chans[0].leadToAttendPct as number, 67.07, 0.05, 'AI08 Student Referrals L->A');
});

test('AI09–AI11: Live active record edit reflects immediately, project isolation on workbook switch, and aggregate-only limitation', () => {
  const snap = makeTestSnapshot({ datasetMode: 'plan_2026' });

  // Before edit: Paid Social Day 1 (100) + Day 2 (170) = 270 regs, ₹30,000 spend => CPR ₹111.11
  const before = executeCopilotTool(
    'query_records',
    { scope: 'active', channel: 'Paid Social' },
    snap
  );
  assert.equal(before.ok, true);
  assert.equal((before.data.aggregates as Record<string, unknown>).registrations, 270);
  assert.equal((before.data.aggregates as Record<string, unknown>).netSpendInr, 30_000);
  approxEqual((before.data.aggregates as Record<string, unknown>).cprInr as number, 111.11, 0.02);

  // AI09: Edit Day 2 registrations 170 -> 200
  const baseActive = snap.activeCampaignsByDatasetId[PROTECTED_ORIGINAL_DATASET.datasetId];
  const edited = upsertActiveCampaignObservation(baseActive, {
    campaignId: 'ACT-CMP-02',
    reportingDate: '2026-03-11',
    netSpendInr: 20_000,
    impressions: 80_000,
    clicks: 1_440,
    reportedReach: 49_000,
    newLeads: 280,
    newRegistrations: 200,
    confirmedCountEod: 240,
    newVerifiedAttendees: null,
  });
  assert.equal(edited.ok, true);
  const editedSnap = makeTestSnapshot({
    datasetMode: 'plan_2026',
    activeCampaignsByDatasetId: { [PROTECTED_ORIGINAL_DATASET.datasetId]: edited.nextActive },
  });

  const after = executeCopilotTool(
    'query_records',
    { scope: 'active', channel: 'Paid Social' },
    editedSnap
  );
  assert.equal(after.ok, true);
  assert.equal((after.data.aggregates as Record<string, unknown>).registrations, 300);
  assert.equal((after.data.aggregates as Record<string, unknown>).netSpendInr, 30_000);
  approxEqual((after.data.aggregates as Record<string, unknown>).cprInr as number, 100.0, 0.01);

  // Original historical dataset unaffected
  const origHist = executeCopilotTool('calculate_kpi_funnel', { scope: 'historical' }, editedSnap);
  assert.equal((origHist.data.headline as Record<string, unknown>).verifiedExternalAttendance, 2_050);

  // AI11: Aggregate-only active record queried for person-level details
  const personLevelReq = executeCopilotTool(
    'query_records',
    { scope: 'active', channel: 'Paid Social', requirePersonLevel: true },
    editedSnap
  );
  assert.equal(personLevelReq.ok, true);
  assert.equal(personLevelReq.data.personLevelSupported, false);
  assert.equal(personLevelReq.data.granularity, 'aggregate_only');
  assert.match(String(personLevelReq.data.limitation), /aggregate/i);

  // AI10: Alternate imported workbook selected -> uses new dataset, no cross-project leakage
  const altWorkbook: NormalizedWorkbookDataset = {
    ...PROTECTED_ORIGINAL_DATASET,
    datasetId: 'delhi_tech_2026',
    isProtectedOriginal: false,
    isReadOnly: false,
    provenance: 'imported_workbook',
    event: {
      ...PROTECTED_ORIGINAL_DATASET.event,
      event_name: 'Delhi Tech Fest 2026',
    },
    dailyMarketing: PROTECTED_ORIGINAL_DATASET.dailyMarketing.slice(0, 10),
    people: PROTECTED_ORIGINAL_DATASET.people.slice(0, 50),
    registrations: PROTECTED_ORIGINAL_DATASET.registrations.slice(0, 30),
    registrationHistory: PROTECTED_ORIGINAL_DATASET.registrationHistory.filter((h) =>
      PROTECTED_ORIGINAL_DATASET.registrations.slice(0, 30).some((r) => r.registration_id === h.registration_id)
    ),
    checkIns: PROTECTED_ORIGINAL_DATASET.checkIns.filter((c) =>
      PROTECTED_ORIGINAL_DATASET.people.slice(0, 50).some((p) => p.person_id === c.person_id)
    ),
  };
  const multiSnap = makeTestSnapshot({
    datasetsById: {
      [PROTECTED_ORIGINAL_DATASET.datasetId]: PROTECTED_ORIGINAL_DATASET,
      [altWorkbook.datasetId]: altWorkbook,
    },
    activeCampaignsByDatasetId: {
      [PROTECTED_ORIGINAL_DATASET.datasetId]: edited.nextActive,
      [altWorkbook.datasetId]: createSimulatedActiveCampaign(altWorkbook.datasetId),
    },
    asOfDateByDatasetId: {
      [PROTECTED_ORIGINAL_DATASET.datasetId]: '2025-04-20',
      [altWorkbook.datasetId]: '2025-04-20',
    },
    activeDatasetId: altWorkbook.datasetId,
  });

  const altKpi = executeCopilotTool('calculate_kpi_funnel', { scope: 'historical' }, multiSnap);
  assert.equal(altKpi.ok, true);
  assert.equal(altKpi.data.eventName, 'Delhi Tech Fest 2026');
  assert.ok((altKpi.data.headline as Record<string, unknown>).verifiedExternalAttendance !== 2_050);

  // Original workbook remains independently queryable by datasetId
  const origStillIntact = executeCopilotTool(
    'calculate_kpi_funnel',
    { scope: 'historical', datasetId: PROTECTED_ORIGINAL_DATASET.datasetId },
    multiSnap
  );
  assert.equal(
    (origStillIntact.data.headline as Record<string, unknown>).verifiedExternalAttendance,
    2_050
  );
});

test('AI12–AI16: Scenario comparisons, read-only what-if simulations matching shared engine, feasibility guards, experiments, and unsupported fields', () => {
  const snap = makeTestSnapshot({ datasetMode: 'plan_2026' });

  // AI12: Compare default Base & Stretch
  const comp = executeCopilotTool(
    'run_what_if_model',
    { action: 'compare_scenarios', scenarioIds: ['Base', 'Stretch'] },
    snap
  );
  assert.equal(comp.ok, true);
  const scenarios = comp.data.scenarios as Record<string, unknown>[];
  const base = scenarios.find((s) => s.id === PRESET_BASE_ID)!;
  const stretch = scenarios.find((s) => s.id === PRESET_STRETCH_ID)!;
  approxEqual(base.deliverableAttendees as number, 2_698.06, 0.1, 'AI12 Base forecast');
  approxEqual(stretch.deliverableAttendees as number, 3_006.8, 0.1, 'AI12 Stretch forecast');
  assert.equal(comp.data.baseTarget, 2_700);
  assert.equal(comp.data.stretchTarget, 3_000);
  approxEqual(base.totalBudgetCpa as number, 111.19, 0.02, 'AI12 Base Total CPA');
  approxEqual(stretch.totalBudgetCpa as number, 99.77, 0.02, 'AI12 Stretch Total CPA');

  // AI13: Hypothetical 20% halo + 30 volunteers matches shared simulator identically without mutating saved state
  const simRes = executeCopilotTool(
    'run_what_if_model',
    {
      action: 'simulate',
      baseScenarioId: PRESET_BASE_ID,
      overrides: {
        haloPct: 20,
        volunteers: { enabled: true, activeCount: 30 },
      },
    },
    snap
  );
  assert.equal(simRes.ok, true);
  assert.equal(simRes.data.readOnly, true);
  assert.equal(simRes.data.savedStateUnchanged, true);

  const expectedOpt = solveOptimalAllocation({
    dataset: DEFAULT_BENCHMARK_DATASET,
    marketingBudget: 295_000,
    haloPct: 20,
    leadCaps: snap.operationalAssumptions.channelLeadCaps,
    enforceLeadCaps: true,
    roundToRupees: true,
  });
  const expectedDash = computeScenarioDashboard({
    mode: 'plan_2026',
    dataset: DEFAULT_BENCHMARK_DATASET,
    channelBudgets: expectedOpt.allocations,
    budgetSettings: { ...snap.budgetSettings, haloPct: 20 },
    operationalAssumptions: {
      ...snap.operationalAssumptions,
      volunteers: { ...snap.operationalAssumptions.volunteers, activeCount: 30 },
    },
    tasks: snap.tasks,
  });
  approxEqual(
    (simRes.data.outputs as Record<string, unknown>).deliverableAttendees as number,
    expectedDash.summary.attendees,
    0.05,
    'AI13 matches shared simulator'
  );
  assert.equal(snap.budgetSettings.haloPct, 10);
  assert.equal(snap.operationalAssumptions.volunteers.activeCount, 20);

  // AI14: Infeasible budget & infeasible target
  const infBudget = executeCopilotTool(
    'run_what_if_model',
    { action: 'simulate', overrides: { totalBudget: 150_000 } },
    snap
  );
  assert.equal(infBudget.ok, true);
  assert.equal(infBudget.data.feasible, false);
  assert.match(String(infBudget.data.limitingConstraint), /minimum|below|205,500/i);

  const infTarget = executeCopilotTool(
    'run_what_if_model',
    { action: 'simulate', overrides: { mode: 'target_led', targetAttendance: 5_000 } },
    snap
  );
  assert.equal(infTarget.ok, true);
  assert.equal(infTarget.data.feasible, false);
  assert.ok((infTarget.data.maxAttainableAttendance as number) < 5_000);

  // AI15: Experiments (measured vs insufficient evidence)
  const expSnap = makeTestSnapshot();
  expSnap.experiments = expSnap.experiments.map((e) =>
    e.id === 'EXP-06'
      ? {
          ...e,
          status: 'Running',
          measurement: {
            ...e.measurement,
            period: 'Week 2',
            source: 'Manual',
            comparisonCredible: true,
            maturityConfirmed: true,
            controlSpend: 10_000,
            controlAttributedLeads: 100,
            testSpend: 10_000,
            testAttributedLeads: 108,
          },
        }
      : e
  );
  const expsRes = executeCopilotTool('retrieve_experiments', {}, expSnap);
  assert.equal(expsRes.ok, true);
  const expList = expsRes.data.experiments as Record<string, unknown>[];
  assert.equal(expList.find((e) => e.id === 'EXP-06')!.recommendation, 'Scale');
  assert.equal(expList.find((e) => e.id === 'EXP-03')!.recommendation, 'Not evaluated');

  // AI16: Unsupported field requested -> explicit rejection, no fabricated value
  const badField = executeCopilotTool(
    'query_records',
    { scope: 'historical', requestedFields: ['channel', 'socioeconomic_rank', 'denial_reason'] },
    snap
  );
  assert.equal(badField.ok, false);
  assert.equal(badField.data.errorCode, 'UNSUPPORTED_FIELD');
  assert.deepEqual(badField.data.unsupportedFields, ['socioeconomic_rank', 'denial_reason']);
});

test('AI17–AI21: Task draft review, cancel, idempotent confirm, unpermitted mutation block, and stale draft protection on dataset switch', () => {
  const snap = makeTestSnapshot();
  const tasks: ExecutionTask[] = [...snap.tasks];
  const committedIds = new Set<string>();
  const addTask = (t: Omit<ExecutionTask, 'id'>): string => {
    const nextId = `T-${String(tasks.length + 1).padStart(2, '0')}`;
    tasks.push({ id: nextId, ...t });
    return nextId;
  };

  // AI17: Propose task -> draft returned, NOT saved yet
  const prop = executeCopilotTool(
    'propose_task',
    {
      title: 'Audit Campus Ambassadors gate scanner logs',
      evidenceSummary: '60 confirmed Campus Ambassadors registrants had unresolved denied check-ins.',
      expectedOutcome: 'Identify whether scanner bursts caused unresolved failures.',
      owner: 'Arjun Verma',
      dueDate: '2026-04-05',
      linkedCampaignId: 'ACT-CMP-01',
      linkedExperimentId: 'EXP-04',
    },
    snap
  );
  assert.equal(prop.ok, true);
  assert.equal(prop.data.persistedToTracker, false);
  assert.equal(tasks.length, snap.tasks.length);
  const draft = prop.taskDraft!;

  // AI18: Cancelled draft cannot be committed and makes zero changes
  const cancelledDraft: CopilotTaskDraft = { ...draft, status: 'cancelled' };
  const cancelAttempt = validateAndCommitTaskDraft({
    draft: cancelledDraft,
    currentDatasetId: snap.activeDatasetId,
    activeCampaigns: snap.activeCampaignsByDatasetId[snap.activeDatasetId].campaigns,
    committedDraftIds: committedIds,
    onAddTask: addTask,
  });
  assert.equal(cancelAttempt.ok, false);
  assert.equal(tasks.length, snap.tasks.length);

  // AI21: Switching dataset blocks committing stale draft into wrong project
  const staleAttempt = validateAndCommitTaskDraft({
    draft,
    currentDatasetId: 'other_project_2027',
    activeCampaigns: [],
    committedDraftIds: committedIds,
    onAddTask: addTask,
  });
  assert.equal(staleAttempt.ok, false);
  assert.match(String(staleAttempt.error), /changed/i);

  // AI19: Confirm creates exactly one task; retry confirmation is idempotent
  const confirm1 = validateAndCommitTaskDraft({
    draft,
    currentDatasetId: snap.activeDatasetId,
    activeCampaigns: snap.activeCampaignsByDatasetId[snap.activeDatasetId].campaigns,
    committedDraftIds: committedIds,
    onAddTask: addTask,
  });
  assert.equal(confirm1.ok, true);
  assert.equal(confirm1.createdTaskId, 'T-05');
  assert.equal(tasks.length, snap.tasks.length + 1);

  const confirmRetry = validateAndCommitTaskDraft({
    draft: { ...draft, status: 'confirmed', createdTaskId: confirm1.createdTaskId },
    currentDatasetId: snap.activeDatasetId,
    activeCampaigns: snap.activeCampaignsByDatasetId[snap.activeDatasetId].campaigns,
    committedDraftIds: committedIds,
    onAddTask: addTask,
  });
  assert.equal(confirmRetry.ok, true);
  assert.equal(confirmRetry.alreadyCommitted, true);
  assert.equal(tasks.length, snap.tasks.length + 1);

  // Follow-up retrieve_tasks finds the newly persisted task
  const snapWithTask = makeTestSnapshot({ tasks });
  const retrieved = executeCopilotTool('retrieve_tasks', { experimentId: 'EXP-04' }, snapWithTask);
  assert.equal(
    (retrieved.data.tasks as ExecutionTask[]).some((t) => t.id === 'T-05'),
    true
  );

  // AI20: Any unpermitted mutation tool is rejected
  const blocked = executeCopilotTool('update_budget', { totalBudget: 500_000 }, snap);
  assert.equal(blocked.ok, false);
  assert.match(blocked.summary, /blocked unpermitted tool/i);
});

test('AI22–AI24: Server endpoint security, no PII in context, Gemini & Groq sequential tool loop, and quota/error recovery', async () => {
  const snap = makeTestSnapshot();

  // AI24: Context contains zero PII (person_name absent) & status never returns API keys
  const ctx = buildCopilotClientContext(snap);
  const ctxStr = JSON.stringify(ctx);
  assert.equal(ctxStr.includes('External Student'), false);
  assert.equal(ctxStr.includes('Walk-in Visitor'), false);

  const status = getCopilotServerStatus({
    geminiApiKey: 'secret-gemini-test-key',
    groqApiKey: 'secret-groq-test-key',
  });
  assert.equal(status.available, true);
  assert.equal(JSON.stringify(status).includes('secret-gemini-test-key'), false);
  assert.equal(JSON.stringify(status).includes('secret-groq-test-key'), false);

  // Verify system prompt instructs read-only & uncertainty boundaries
  const sysPrompt = buildCopilotSystemPrompt(ctx);
  assert.match(sysPrompt, /CANNOT directly modify budgets/i);

  // AI23: Live tool-loop integration with mocked Gemini endpoint (starter prompt -> tool call -> final answer)
  let geminiRound = 0;
  const mockGeminiFetch: typeof fetch = async (url, init) => {
    const path = String(url);
    assert.equal(path, '/api/copilot/turn');
    const body = JSON.parse(String(init?.body)) as CopilotTurnRequest;
    const res = await handleCopilotTurn(body, {
      config: { geminiApiKey: 'test-gemini-key' },
      callGemini: async () => {
        geminiRound += 1;
        if (geminiRound === 1) {
          return {
            functionCalls: [
              { id: 'fc1', name: 'calculate_kpi_funnel', args: { scope: 'historical' } },
            ],
            candidateContent: {
              role: 'model',
              parts: [
                {
                  functionCall: {
                    id: 'fc1',
                    name: 'calculate_kpi_funnel',
                    args: { scope: 'historical' },
                  },
                },
              ],
            },
          };
        }
        return {
          text: 'Verified external attendance is 2,050 on ₹274,000 net spend.',
        };
      },
    });
    return new Response(JSON.stringify(res), { status: 200 });
  };

  const gemResult = await runCopilotQuestion({
    userMessage: 'Identify our biggest funnel bottleneck.',
    history: [],
    getSnapshot: () => snap,
    provider: 'gemini',
    model: 'gemini-3.8-flash',
    fetcher: mockGeminiFetch,
  });
  assert.equal(gemResult.ok, true);
  assert.equal(gemResult.toolTraces.length, 1);
  assert.equal(gemResult.toolTraces[0].name, 'calculate_kpi_funnel');
  assert.match(gemResult.answer!, /2,050/);

  // Groq sequential tool calling integration test
  let groqRound = 0;
  const groqRes = await handleCopilotTurn(
    {
      provider: 'groq',
      model: 'openai/gpt-oss-120b',
      clientContext: ctx,
      history: [],
      userMessage: 'Compare Base and Stretch scenarios.',
      turnSteps: [],
    },
    {
      config: { groqApiKey: 'test-groq-key' },
      callGroq: async () => {
        groqRound += 1;
        return {
          toolCalls: [
            {
              id: 'tc_1',
              name: 'run_what_if_model',
              argumentsJson: JSON.stringify({
                action: 'compare_scenarios',
                scenarioIds: ['Base', 'Stretch'],
              }),
            },
          ],
        };
      },
    }
  );
  assert.equal(groqRes.kind, 'tool_calls');
  assert.equal(groqRound, 1);

  // AI22: Quota exhaustion returns clean retryable error with zero paid fallback
  const quotaErr = await handleCopilotTurn(
    {
      provider: 'gemini',
      model: 'gemini-3.8-flash',
      clientContext: ctx,
      history: [],
      userMessage: 'How did we do?',
      turnSteps: [],
    },
    {
      config: { geminiApiKey: 'test-gemini-key' },
      cooldownStore: new Map(),
      callGemini: async () => {
        throw new Error('429 RESOURCE_EXHAUSTED: free tier quota exceeded');
      },
    }
  );
  assert.equal(quotaErr.kind, 'error');
  if (quotaErr.kind === 'error') {
    assert.equal(quotaErr.code, 'ALL_KEYS_EXHAUSTED');
    assert.equal(quotaErr.retryable, true);
    assert.match(quotaErr.message, /AI providers are busy, please retry in a moment/i);
  }
});

test('Waterfall fallback: Gemini Flash priority -> Gemini keys 1..3 -> Groq keys 1..2, timeout fallback, mid-turn continuation, and cooldown skipping', async () => {
  const snap = makeTestSnapshot();
  const ctx = buildCopilotClientContext(snap);

  // Status prioritizes Gemini Flash (3 keys) then Groq (2 keys)
  const wfStatus = getCopilotServerStatus({
    groqApiKeys: ['groq-k1', 'groq-k2'],
    geminiApiKeys: ['gem-k1', 'gem-k2', 'gem-k3'],
  });
  assert.equal(wfStatus.available, true);
  assert.equal(wfStatus.defaultProvider, 'gemini');
  assert.equal(wfStatus.defaultModel, 'gemini-3.8-flash');
  assert.deepEqual(wfStatus.fallbackOrder, ['gemini', 'groq']);
  assert.deepEqual(wfStatus.keyCounts, { groq: 2, gemini: 3 });
  assert.deepEqual(
    wfStatus.models.map((m) => m.id),
    ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'openai/gpt-oss-120b']
  );

  // 1. Gemini #1 exhausts -> Gemini #2 succeeds
  const triedKeys1: string[] = [];
  const cooldowns = new Map<string, number>();
  let now = 1_000_000;
  const res1 = await handleCopilotTurn(
    {
      provider: 'auto',
      clientContext: ctx,
      history: [],
      userMessage: 'Summarize attendance.',
      turnSteps: [],
    },
    {
      config: {
        groqApiKeys: ['groq-k1', 'groq-k2'],
        geminiApiKeys: ['gem-k1', 'gem-k2', 'gem-k3'],
      },
      nowMs: () => now,
      cooldownStore: cooldowns,
      callGemini: async ({ apiKey }) => {
        triedKeys1.push(apiKey);
        if (apiKey === 'gem-k1') {
          throw new Error('429 rate limit exceeded');
        }
        return { text: 'Handled by Gemini key 2' };
      },
    }
  );
  assert.deepEqual(triedKeys1, ['gem-k1', 'gem-k2']);
  assert.equal(res1.kind, 'final');
  if (res1.kind === 'final') {
    assert.equal(res1.provider, 'gemini');
    assert.equal(res1.keySlot, 2);
    assert.equal(res1.fallbackUsed, true);
  }

  // Subsequent request within cooldown skips gem-k1 and starts directly on gem-k2
  const triedKeysCooldown: string[] = [];
  await handleCopilotTurn(
    {
      provider: 'auto',
      clientContext: ctx,
      history: [],
      userMessage: 'Follow up.',
      turnSteps: [],
    },
    {
      config: {
        groqApiKeys: ['groq-k1', 'groq-k2'],
        geminiApiKeys: ['gem-k1', 'gem-k2', 'gem-k3'],
      },
      nowMs: () => now + 5_000,
      cooldownStore: cooldowns,
      callGemini: async ({ apiKey }) => {
        triedKeysCooldown.push(apiKey);
        return { text: 'Directly used Gemini key 2 during cooldown' };
      },
    }
  );
  assert.deepEqual(triedKeysCooldown, ['gem-k2']);

  // 2. All Gemini models/keys + Groq #1 exhaust -> Groq #2 succeeds, even mid-turn after a Gemini tool call!
  const midTurnOrder: string[] = [];
  let sawToolResultInGroq = false;
  const resMidTurn = await handleCopilotTurn(
    {
      provider: 'auto',
      clientContext: ctx,
      history: [],
      userMessage: 'Check historical totals.',
      turnSteps: [
        {
          provider: 'gemini',
          modelTurnPayload: {
            role: 'model',
            parts: [
              {
                functionCall: {
                  id: 'tc_prev',
                  name: 'calculate_kpi_funnel',
                  args: { scope: 'historical' },
                },
              },
            ],
          },
          calls: [{ id: 'tc_prev', name: 'calculate_kpi_funnel', args: { scope: 'historical' } }],
          results: [
            {
              id: 'tc_prev',
              name: 'calculate_kpi_funnel',
              response: { verifiedExternalAttendance: 2_050 },
            },
          ],
        },
      ],
    },
    {
      config: {
        groqApiKeys: ['groq-k1', 'groq-k2'],
        geminiApiKeys: ['gem-k1', 'gem-k2', 'gem-k3'],
      },
      nowMs: () => now + 120_000, // after cooldown expiry
      cooldownStore: new Map(),
      callGemini: async ({ apiKey, model }) => {
        midTurnOrder.push(`${model}:${apiKey}`);
        throw new Error('429 RESOURCE_EXHAUSTED');
      },
      callGroq: async ({ apiKey, model, messages }) => {
        midTurnOrder.push(`${model}:${apiKey}`);
        if (apiKey !== 'groq-k2') {
          throw new Error('429 Too Many Requests');
        }
        sawToolResultInGroq = messages.some((m) => m.role === 'tool');
        return { content: 'Continued seamlessly on Groq key 2: 2,050 attendees.' };
      },
    }
  );
  assert.deepEqual(midTurnOrder, [
    'gemini-3.8-flash:gem-k1',
    'gemini-3.8-flash:gem-k2',
    'gemini-3.8-flash:gem-k3',
    'gemini-3.6-flash:gem-k1',
    'gemini-3.6-flash:gem-k2',
    'gemini-3.6-flash:gem-k3',
    'gemini-3.5-flash-lite:gem-k1',
    'gemini-3.5-flash-lite:gem-k2',
    'gemini-3.5-flash-lite:gem-k3',
    'openai/gpt-oss-120b:groq-k1',
    'openai/gpt-oss-120b:groq-k2',
  ]);
  assert.equal(sawToolResultInGroq, true);
  assert.equal(resMidTurn.kind, 'final');
  if (resMidTurn.kind === 'final') {
    assert.equal(resMidTurn.provider, 'groq');
    assert.equal(resMidTurn.keySlot, 2);
    assert.equal(resMidTurn.fallbackUsed, true);
  }

  // 3. Hung provider times out via AbortController and falls through to next provider
  let geminiAborted = false;
  const timeoutRes = await handleCopilotTurn(
    {
      provider: 'auto',
      clientContext: ctx,
      history: [],
      userMessage: 'Test timeout fallback.',
      turnSteps: [],
    },
    {
      config: {
        geminiApiKeys: ['gem-hung'],
        groqApiKeys: ['groq-fast'],
      },
      cooldownStore: new Map(),
      requestTimeoutMs: 40,
      callGemini: async ({ signal }) => {
        signal?.addEventListener('abort', () => {
          geminiAborted = true;
        });
        return new Promise(() => {});
      },
      callGroq: async () => ({ content: 'Recovered via Groq after Gemini timeout' }),
    }
  );
  assert.equal(geminiAborted, true);
  assert.equal(timeoutRes.kind, 'final');
  if (timeoutRes.kind === 'final') {
    assert.equal(timeoutRes.provider, 'groq');
    assert.equal(timeoutRes.fallbackUsed, true);
  }

  // 4. All 5 keys fail -> returns clear user-facing error without leaking any raw key string
  const allFail = await handleCopilotTurn(
    {
      provider: 'auto',
      clientContext: ctx,
      history: [],
      userMessage: 'Test all exhausted.',
      turnSteps: [],
    },
    {
      config: {
        groqApiKeys: ['secret-groq-1', 'secret-groq-2'],
        geminiApiKeys: ['secret-gem-1', 'secret-gem-2', 'secret-gem-3'],
      },
      cooldownStore: new Map(),
      callGroq: async () => {
        throw new Error('429 quota exhausted');
      },
      callGemini: async () => {
        throw new Error('429 quota exhausted');
      },
    }
  );
  assert.equal(allFail.kind, 'error');
  if (allFail.kind === 'error') {
    assert.equal(allFail.message, 'AI providers are busy, please retry in a moment.');
  }
  const failStr = JSON.stringify(allFail);
  for (const k of ['secret-groq-1', 'secret-groq-2', 'secret-gem-1', 'secret-gem-2', 'secret-gem-3']) {
    assert.equal(failStr.includes(k), false);
  }

  // 5. Gemini model waterfall: 3.8-flash -> 3.6-flash -> 3.5-flash-lite with per-model cooldowns
  const modelWaterfallAttempts: string[] = [];
  const resLiteFallback = await handleCopilotTurn(
    {
      provider: 'auto',
      clientContext: ctx,
      history: [],
      userMessage: 'Test fallback to Gemini 3.5 Flash-Lite.',
      turnSteps: [],
    },
    {
      config: {
        geminiApiKeys: ['gem-k1', 'gem-k2'],
        groqApiKeys: ['groq-k1'],
      },
      cooldownStore: new Map(),
      callGemini: async ({ apiKey, model }) => {
        modelWaterfallAttempts.push(`${model}:${apiKey}`);
        if (model !== 'gemini-3.5-flash-lite') {
          throw new Error('429 RESOURCE_EXHAUSTED');
        }
        return { text: 'Answered by gemini-3.5-flash-lite on key 1' };
      },
    }
  );
  assert.deepEqual(modelWaterfallAttempts, [
    'gemini-3.8-flash:gem-k1',
    'gemini-3.8-flash:gem-k2',
    'gemini-3.6-flash:gem-k1',
    'gemini-3.6-flash:gem-k2',
    'gemini-3.5-flash-lite:gem-k1',
  ]);
  assert.equal(resLiteFallback.kind, 'final');
  if (resLiteFallback.kind === 'final') {
    assert.equal(resLiteFallback.model, 'gemini-3.5-flash-lite');
    assert.equal(resLiteFallback.keySlot, 1);
    assert.equal(resLiteFallback.fallbackUsed, true);
  }

  // 6. Explicit gemini-3.5-flash-lite selection tries 3.5-flash-lite first and falls back to other Gemini models & Groq
  const explicitLiteOrder: string[] = [];
  const resExplicitLite = await handleCopilotTurn(
    {
      provider: 'gemini',
      model: 'gemini-3.5-flash-lite',
      clientContext: ctx,
      history: [],
      userMessage: 'Use 3.5 flash lite with waterfall.',
      turnSteps: [],
    },
    {
      config: {
        geminiApiKeys: ['gem-k1', 'gem-k2'],
        groqApiKeys: ['groq-k1'],
      },
      cooldownStore: new Map(),
      callGemini: async ({ apiKey, model }) => {
        explicitLiteOrder.push(`${model}:${apiKey}`);
        throw new Error('429 RESOURCE_EXHAUSTED');
      },
      callGroq: async ({ apiKey, model }) => {
        explicitLiteOrder.push(`${model}:${apiKey}`);
        return { content: 'Recovered via Groq after explicit 3.5-flash-lite waterfall' };
      },
    }
  );
  assert.deepEqual(explicitLiteOrder, [
    'gemini-3.5-flash-lite:gem-k1',
    'gemini-3.5-flash-lite:gem-k2',
    'gemini-3.8-flash:gem-k1',
    'gemini-3.8-flash:gem-k2',
    'gemini-3.6-flash:gem-k1',
    'gemini-3.6-flash:gem-k2',
    'openai/gpt-oss-120b:groq-k1',
  ]);
  assert.equal(resExplicitLite.kind, 'final');
  if (resExplicitLite.kind === 'final') {
    assert.equal(resExplicitLite.provider, 'groq');
    assert.equal(resExplicitLite.fallbackUsed, true);
  }

  // 7. Cross-provider mid-turn continuation (Groq tool call -> Gemini 3.6 Flash fallback) preserves skip_thought_signature_validator
  const crossProviderAttempts: string[] = [];
  let sawThoughtSignatureBypass = false;
  const crossRes = await handleCopilotTurn(
    {
      provider: 'auto',
      clientContext: ctx,
      history: [],
      userMessage: 'Identify our biggest funnel bottleneck.',
      turnSteps: [
        {
          provider: 'groq',
          modelTurnPayload: {
            role: 'assistant',
            content: null,
            tool_calls: [
              {
                id: 'tc_groq_1',
                type: 'function',
                function: { name: 'calculate_kpi_funnel', arguments: '{"scope":"historical"}' },
              },
            ],
          },
          calls: [{ id: 'tc_groq_1', name: 'calculate_kpi_funnel', args: { scope: 'historical' } }],
          results: [
            {
              id: 'tc_groq_1',
              name: 'calculate_kpi_funnel',
              response: { verifiedExternalAttendance: 2_050 },
            },
          ],
        },
      ],
    },
    {
      config: {
        geminiApiKeys: ['gem-k1'],
        groqApiKeys: ['groq-k1'],
      },
      cooldownStore: new Map(),
      callGemini: async ({ model, contents }) => {
        crossProviderAttempts.push(`gemini:${model}`);
        if (model === 'gemini-3.8-flash') {
          throw new Error('503 UNAVAILABLE');
        }
        const modelTurn = contents.find((c) => c.role === 'model');
        const firstPart = modelTurn?.parts?.[0] as { thoughtSignature?: string } | undefined;
        sawThoughtSignatureBypass = firstPart?.thoughtSignature === 'skip_thought_signature_validator';
        return { text: 'Completed via Gemini 3.6 Flash after Groq tool call.' };
      },
    }
  );
  assert.deepEqual(crossProviderAttempts, [
    'gemini:gemini-3.8-flash',
    'gemini:gemini-3.6-flash',
  ]);
  assert.equal(sawThoughtSignatureBypass, true);
  assert.equal(crossRes.kind, 'final');
  if (crossRes.kind === 'final') {
    assert.equal(crossRes.provider, 'gemini');
    assert.equal(crossRes.model, 'gemini-3.6-flash');
    assert.equal(crossRes.fallbackUsed, true);
  }
});

test('AI-04 & AI-06: client request timeout aborts cleanly and tool error returns recoverable failure without committing drafts', async () => {
  const snap = makeTestSnapshot();

  // AI-04: stalled /api/copilot/turn aborts via AbortController and returns REQUEST_TIMEOUT
  let clientAborted = false;
  const timedOut = await runCopilotQuestion({
    userMessage: 'Summarize leads.',
    history: [],
    getSnapshot: () => snap,
    requestTimeoutMs: 40,
    fetcher: async (_url, init) => {
      init?.signal?.addEventListener('abort', () => {
        clientAborted = true;
      });
      return new Promise(() => {});
    },
  });
  assert.equal(clientAborted, true);
  assert.equal(timedOut.ok, false);
  assert.equal(timedOut.error?.code, 'REQUEST_TIMEOUT');
  assert.equal(timedOut.taskDrafts.length, 0);

  // AI-06: unexpected tool error is caught, returns clear error, drops drafts, and allows next prompt
  let roundCount = 0;
  const toolFailed = await runCopilotQuestion({
    userMessage: 'Propose task and calculate.',
    history: [],
    getSnapshot: () => snap,
    toolExecutor: () => {
      throw new Error('Simulated tool crash');
    },
    fetcher: async () => {
      roundCount++;
      return new Response(
        JSON.stringify({
          kind: 'tool_calls',
          provider: 'gemini',
          model: 'gemini-3.8-flash',
          keySlot: 1,
          fallbackUsed: false,
          calls: [{ id: 'c1', name: 'propose_task', args: { title: 'Should not commit' } }],
          modelTurnPayload: {},
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });
  assert.equal(roundCount, 1);
  assert.equal(toolFailed.ok, false);
  assert.equal(toolFailed.error?.code, 'TOOL_EXECUTION_ERROR');
  assert.match(toolFailed.error?.message ?? '', /Simulated tool crash/);
  assert.equal(toolFailed.taskDrafts.length, 0);

  // Subsequent prompt works normally
  const nextPrompt = await runCopilotQuestion({
    userMessage: 'Follow up question.',
    history: [],
    getSnapshot: () => snap,
    fetcher: async () =>
      new Response(
        JSON.stringify({
          kind: 'final',
          provider: 'gemini',
          model: 'gemini-3.8-flash',
          keySlot: 1,
          fallbackUsed: false,
          answer: 'Next prompt succeeded.',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      ),
  });
  assert.equal(nextPrompt.ok, true);
  assert.equal(nextPrompt.answer, 'Next prompt succeeded.');
});

test('Waterfall fallback: Gemini and Groq both return 429 -> OpenRouter answers', async () => {
  const snap = makeTestSnapshot();
  const ctx = buildCopilotClientContext(snap);

  const status = getCopilotServerStatus({
    geminiApiKey: 'gem-k1',
    groqApiKey: 'groq-k1',
    openrouterApiKey: 'or-k1',
  });
  assert.equal(status.available, true);
  assert.deepEqual(status.fallbackOrder, ['gemini', 'groq', 'openrouter']);

  const fetchCalls: { url: string; model: string; auth: string | null }[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body ?? '{}')) as { model?: string };
    const headers = new Headers(init?.headers);
    fetchCalls.push({
      url,
      model: body.model ?? '',
      auth: headers.get('Authorization'),
    });

    if (url === 'https://api.groq.com/openai/v1/chat/completions') {
      return new Response('Too Many Requests', { status: 429 });
    }
    if (url === 'https://openrouter.ai/api/v1/chat/completions') {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                content: 'Answered via OpenRouter fallback.',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  }) as typeof fetch;

  try {
    const res = await handleCopilotTurn(
      {
        provider: 'auto',
        clientContext: ctx,
        history: [],
        userMessage: 'Summarize leads.',
        turnSteps: [],
      },
      {
        config: {
          geminiApiKey: 'gem-k1',
          groqApiKey: 'groq-k1',
          openrouterApiKey: 'or-k1',
        },
        cooldownStore: new Map(),
        callGemini: async () => {
          throw new Error('429 RESOURCE_EXHAUSTED');
        },
      }
    );

    assert.deepEqual(fetchCalls, [
      {
        url: 'https://api.groq.com/openai/v1/chat/completions',
        model: 'openai/gpt-oss-120b',
        auth: 'Bearer groq-k1',
      },
      {
        url: 'https://openrouter.ai/api/v1/chat/completions',
        model: 'openai/gpt-oss-120b:free',
        auth: 'Bearer or-k1',
      },
    ]);
    assert.equal(res.kind, 'final');
    if (res.kind === 'final') {
      assert.equal(res.provider, 'openrouter');
      assert.equal(res.model, 'openai/gpt-oss-120b:free');
      assert.equal(res.fallbackUsed, true);
      assert.equal(res.answer, 'Answered via OpenRouter fallback.');
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});
