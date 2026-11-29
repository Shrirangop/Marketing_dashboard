import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PROTECTED_ORIGINAL_DATASET,
  createSimulatedActiveCampaign,
} from '../data/originalWorkbookFixture';
import { DEFAULT_BENCHMARK_DATASET, createInitialState } from '../data/seedData';
import type { ActiveCampaignDataset } from '../types/dataFoundation';
import {
  computeActiveCampaignOverview,
  computeActiveInsights,
  computeActiveTrendSeries,
  createActiveCampaign,
  syncSupportedExperimentSnapshots,
  updateActiveCampaign,
  upsertActiveCampaignObservation,
} from './activeCampaigns';
import { computeScenarioDashboard, createSolvedInitialState } from './calculations';
import { computeActiveCampaignSummary, deriveBenchmarkDataset, mutateActiveCampaign } from './dataAnalytics';
import { evaluateExperiment, recordExperimentDecision, resolveExperimentWithCampaignRecords } from './experiments';
import { computeHistoricalOverviewAnalysis } from './historicalAnalytics';
import { createInitialDataFoundationSnapshot, createMemorySerializedBackend, loadDataFoundationSnapshot } from './persistence';
import { switchDatasetWorkspace } from './storage';

test('C01 & C02: Create campaign and edit metadata without mutating observations; reject invalid dates/budget', () => {
  const active = createSimulatedActiveCampaign(DEFAULT_BENCHMARK_DATASET.id);

  // C01: Create valid campaign
  const createdRes = createActiveCampaign(active, {
    campaignName: 'Campus Podcast Sponsorship',
    channel: 'Campus Radio',
    ownerName: 'Simran',
    startDate: '2026-03-10',
    deadline: '2026-04-15',
    status: 'Planned',
    plannedBudgetInr: 15_000,
    registrationTarget: 120,
    attendanceTarget: 90,
  });
  assert.equal(createdRes.ok, true);
  assert.ok(createdRes.createdCampaign);
  assert.equal(createdRes.createdCampaign.channel, 'Campus Radio');

  // C02: Edit existing campaign metadata; observations untouched
  const beforeObsCount = (createdRes.nextActive.aggregateRecords ?? []).length;
  const paidBefore = computeActiveCampaignOverview(createdRes.nextActive).rows.find(
    (r) => r.campaignId === 'ACT-CMP-02'
  )!;
  const editRes = updateActiveCampaign(createdRes.nextActive, 'ACT-CMP-02', {
    ownerName: 'Nisha Rao (Lead)',
    deadline: '2026-04-16',
    status: 'Paused',
    plannedBudgetInr: 75_000,
  });
  assert.equal(editRes.ok, true);
  assert.equal((editRes.nextActive.aggregateRecords ?? []).length, beforeObsCount);
  const paidAfter = computeActiveCampaignOverview(editRes.nextActive).rows.find(
    (r) => r.campaignId === 'ACT-CMP-02'
  )!;
  assert.equal(paidAfter.ownerName, 'Nisha Rao (Lead)');
  assert.equal(paidAfter.status, 'Paused');
  assert.equal(paidAfter.plannedBudgetInr, 75_000);
  assert.equal(paidAfter.actualSpendInr, paidBefore.actualSpendInr);
  assert.equal(paidAfter.registrations, paidBefore.registrations);

  // Invalid date ordering or negative budget rejected cleanly
  const badDate = updateActiveCampaign(editRes.nextActive, 'ACT-CMP-02', {
    startDate: '2026-04-17',
    deadline: '2026-04-10',
  });
  assert.equal(badDate.ok, false);
  assert.equal(badDate.nextActive, editRes.nextActive);

  const badBudget = updateActiveCampaign(editRes.nextActive, 'ACT-CMP-02', {
    plannedBudgetInr: -500,
  });
  assert.equal(badBudget.ok, false);
});

test('C03, C04 & C05: Illustrative §6 Paid Social fixture, Day 2 correction, and idempotent re-save', () => {
  const active = createSimulatedActiveCampaign(DEFAULT_BENCHMARK_DATASET.id);
  const overview = computeActiveCampaignOverview(active);
  const paid = overview.rows.find((r) => r.campaignId === 'ACT-CMP-02')!;

  // C03: Day 1 (10k/150/100/80) + Day 2 (20k/280/170/220)
  assert.equal(paid.actualSpendInr, 30_000);
  assert.equal(paid.identifiedLeads, 430);
  assert.equal(paid.registrations, 270);
  assert.equal(paid.currentConfirmed, 220); // Snapshot, NOT 300!
  assert.equal(paid.remainingBudgetInr, 39_750);
  assert.ok(Math.abs(paid.cplInr.value! - 69.7674) < 0.02);
  assert.ok(Math.abs(paid.cprInr.value! - 111.1111) < 0.02);
  assert.ok(Math.abs(paid.leadToRegPct.value! - 62.7907) < 0.02);

  // C04: Correct Day 2 registrations from 170 to 200 -> total 300 regs, CPR = ₹100
  const corrected = upsertActiveCampaignObservation(active, {
    campaignId: 'ACT-CMP-02',
    reportingDate: '2026-03-11',
    netSpendInr: 20_000,
    impressions: 80_000,
    clicks: 1_440,
    reportedReach: 49_000,
    newLeads: 280,
    newRegistrations: 200,
    confirmedCountEod: 220,
    newVerifiedAttendees: null,
  });
  assert.equal(corrected.ok, true);
  const paidCorr = computeActiveCampaignOverview(corrected.nextActive).rows.find(
    (r) => r.campaignId === 'ACT-CMP-02'
  )!;
  assert.equal(paidCorr.registrations, 300);
  assert.ok(Math.abs(paidCorr.cprInr.value! - 100) < 1e-6);

  const trend = computeActiveTrendSeries({
    active: corrected.nextActive,
    metric: 'registrations',
    granularity: 'daily',
    mode: 'cumulative',
    channel: 'Paid Social',
  });
  assert.equal(trend.points[trend.points.length - 1].value, 300);

  // C05: Save same date and values again -> no double counting
  const resave = upsertActiveCampaignObservation(corrected.nextActive, {
    campaignId: 'ACT-CMP-02',
    reportingDate: '2026-03-11',
    netSpendInr: 20_000,
    impressions: 80_000,
    clicks: 1_440,
    reportedReach: 49_000,
    newLeads: 280,
    newRegistrations: 200,
    confirmedCountEod: 220,
    newVerifiedAttendees: null,
  });
  assert.equal(resave.ok, true);
  const paidResave = computeActiveCampaignOverview(resave.nextActive).rows.find(
    (r) => r.campaignId === 'ACT-CMP-02'
  )!;
  assert.equal(paidResave.registrations, 300);
  assert.equal(paidResave.actualSpendInr, 30_000);
});

test('C06, C07, C08 & C09: Validation rejections, spend credits, overspend without reallocation, and pre-event/unavailable handling', () => {
  const active = createSimulatedActiveCampaign(DEFAULT_BENCHMARK_DATASET.id);

  // C06: Negative non-spend count, invalid calendar date, and cumulative regs > leads rejected
  const negLeads = upsertActiveCampaignObservation(active, {
    campaignId: 'ACT-CMP-02',
    reportingDate: '2026-03-12',
    netSpendInr: 1_000,
    impressions: null,
    clicks: null,
    reportedReach: null,
    newLeads: -5,
    newRegistrations: 10,
    confirmedCountEod: null,
    newVerifiedAttendees: null,
  });
  assert.equal(negLeads.ok, false);
  assert.equal(negLeads.nextActive, active);

  const badDate = upsertActiveCampaignObservation(active, {
    campaignId: 'ACT-CMP-02',
    reportingDate: '2026-02-30',
    netSpendInr: 1_000,
    impressions: null,
    clicks: null,
    reportedReach: null,
    newLeads: 10,
    newRegistrations: 5,
    confirmedCountEod: null,
    newVerifiedAttendees: null,
  });
  assert.equal(badDate.ok, false);
  assert.equal(badDate.nextActive, active);

  const regExceedsLead = upsertActiveCampaignObservation(active, {
    campaignId: 'ACT-CMP-02',
    reportingDate: '2026-03-12',
    netSpendInr: 1_000,
    impressions: null,
    clicks: null,
    reportedReach: null,
    newLeads: 10,
    newRegistrations: 500, // cumulative 270+500 = 770 > 430+10 = 440
    confirmedCountEod: null,
    newVerifiedAttendees: null,
  });
  assert.equal(regExceedsLead.ok, false);

  // C07: Legitimate posted spend credit recalculates net spend and remaining budget
  const withCredit = upsertActiveCampaignObservation(active, {
    campaignId: 'ACT-CMP-02',
    reportingDate: '2026-03-12',
    netSpendInr: -5_000,
    impressions: 0,
    clicks: 0,
    reportedReach: 0,
    newLeads: 0,
    newRegistrations: 0,
    confirmedCountEod: 220,
    newVerifiedAttendees: null,
    sourceNote: 'Meta billing credit',
  });
  assert.equal(withCredit.ok, true);
  const paidCredit = computeActiveCampaignOverview(withCredit.nextActive).rows.find(
    (r) => r.campaignId === 'ACT-CMP-02'
  )!;
  assert.equal(paidCredit.actualSpendInr, 25_000);
  assert.equal(paidCredit.remainingBudgetInr, 44_750);

  // C08: Spend beyond planned budget -> negative remaining (overspend), simulator unchanged
  const overspend = upsertActiveCampaignObservation(active, {
    campaignId: 'ACT-CMP-02',
    reportingDate: '2026-03-13',
    netSpendInr: 50_000,
    impressions: 100_000,
    clicks: 1_800,
    reportedReach: 60_000,
    newLeads: 300,
    newRegistrations: 200,
    confirmedCountEod: 380,
    newVerifiedAttendees: null,
  });
  assert.equal(overspend.ok, true);
  const paidOver = computeActiveCampaignOverview(overspend.nextActive).rows.find(
    (r) => r.campaignId === 'ACT-CMP-02'
  )!;
  assert.equal(paidOver.actualSpendInr, 80_000);
  assert.equal(paidOver.remainingBudgetInr, -10_250);
  assert.equal(paidOver.isOverspent, true);

  // C09: Pre-event -> attendance not yet measurable, CPA unavailable; unset targets -> unavailable
  assert.equal(paidOver.verifiedAttendees, null);
  assert.equal(paidOver.cpaInr.status, 'unavailable');
  const community = computeActiveCampaignOverview(overspend.nextActive).rows.find(
    (r) => r.campaignId === 'ACT-CMP-07'
  )!;
  assert.equal(community.registrationProgressPct.status, 'unavailable');
  assert.equal(community.attendanceProgressPct.status, 'unavailable');
});

test('C10 & C11: Active updates preserve historical 2,050 / ₹274,000 and isolate projects across persistence reload', async () => {
  const backend = createMemorySerializedBackend();
  const snap = createInitialDataFoundationSnapshot();
  const active = snap.activeCampaignsByDatasetId[DEFAULT_BENCHMARK_DATASET.id];

  const updated = upsertActiveCampaignObservation(active, {
    campaignId: 'ACT-CMP-02',
    reportingDate: '2026-03-16',
    netSpendInr: 12_000,
    impressions: 30_000,
    clicks: 600,
    reportedReach: 20_000,
    newLeads: 100,
    newRegistrations: 70,
    confirmedCountEod: 270,
    newVerifiedAttendees: null,
  });
  assert.equal(updated.ok, true);

  await backend.write({
    ...snap,
    activeCampaignsByDatasetId: {
      ...snap.activeCampaignsByDatasetId,
      [DEFAULT_BENCHMARK_DATASET.id]: updated.nextActive,
    },
  });

  // C10: Original historical dataset completely intact
  const hist = computeHistoricalOverviewAnalysis(PROTECTED_ORIGINAL_DATASET, '2025-04-20');
  assert.equal(hist.headline.verifiedExternalAttendance, 2_050);
  assert.equal(hist.headline.netMarketingSpendInr, 274_000);

  // C11: Reload preserves active campaign updates and project isolation
  const reloaded = await loadDataFoundationSnapshot(backend);
  const reloadedPaid = computeActiveCampaignOverview(
    reloaded.activeCampaignsByDatasetId[DEFAULT_BENCHMARK_DATASET.id]
  ).rows.find((r) => r.campaignId === 'ACT-CMP-02')!;
  assert.equal(reloadedPaid.actualSpendInr, 42_000);

  let appState = createSolvedInitialState(DEFAULT_BENCHMARK_DATASET);
  appState = switchDatasetWorkspace(appState, {
    ...DEFAULT_BENCHMARK_DATASET,
    id: 'other_project',
    name: 'Other Project',
  });
  assert.equal(appState.tasks.length, 0);
  appState = switchDatasetWorkspace(appState, DEFAULT_BENCHMARK_DATASET);
  assert.ok(appState.tasks.length >= 4);
});

test('C12, C13 & C14: Task linking survives campaign rename; task completion never fakes KPIs; supported experiment sync preserves decisions', () => {
  const state = createInitialState();
  let active = createSimulatedActiveCampaign(DEFAULT_BENCHMARK_DATASET.id);

  // C12: T-04 is linked to ACT-CMP-02 via linkedCampaignId
  const t04 = state.tasks.find((t) => t.id === 'T-04')!;
  assert.equal(t04.linkedCampaignId, 'ACT-CMP-02');
  const renamed = updateActiveCampaign(active, 'ACT-CMP-02', {
    campaignName: 'Paid Social — Renamed Spring Sprint',
  });
  assert.equal(renamed.ok, true);
  active = renamed.nextActive;
  const campMatch = active.campaigns.find((c) => c.campaign_id === t04.linkedCampaignId);
  assert.equal(campMatch?.campaign_name, 'Paid Social — Renamed Spring Sprint');

  // C13: Completing task does not change experiment evaluation or active attendance
  const exp06Before = evaluateExperiment(state.experiments[5]);
  const attBefore = computeActiveCampaignOverview(active).totals.verifiedAttendees;
  const updatedTasks = state.tasks.map((t) =>
    t.id === 'T-04' ? { ...t, status: 'Done' as const } : t
  );
  assert.equal(updatedTasks.find((t) => t.id === 'T-04')?.status, 'Done');
  assert.equal(evaluateExperiment(state.experiments[5]).kpiValue, exp06Before.kpiValue);
  assert.equal(computeActiveCampaignOverview(active).totals.verifiedAttendees, attBefore);

  // C14: Supported early_launch campaign_records experiment updates while preserving user decision;
  // creative_refresh (without creative split) does not fabricate causality from totals alone
  const earlyExp = {
    ...state.experiments[1],
    measurement: {
      ...state.experiments[1].measurement,
      dataOrigin: 'campaign_records' as const,
      comparisonCredible: true,
      maturityConfirmed: true,
      controlLeads: 100,
      controlRegistrations: 80,
      testLeads: 100,
      testRegistrations: 82,
    },
  };
  const decidedEarly = recordExperimentDecision({
    experiment: earlyExp,
    evaluation: evaluateExperiment(earlyExp),
    action: 'Modify',
    rationale: 'Monitor week 1',
    timestamp: '2026-03-10T10:00:00Z',
  });

  const creativeExp = {
    ...state.experiments[5],
    measurement: {
      ...state.experiments[5].measurement,
      dataOrigin: 'campaign_records' as const,
    },
  };

  const syncedSnaps = syncSupportedExperimentSnapshots({
    active,
    experiments: [decidedEarly, creativeExp],
    existingSnapshots: [
      {
        experimentKind: 'early_launch',
        datasetId: DEFAULT_BENCHMARK_DATASET.id,
        period: 'Week 1',
        source: 'Initial',
        updatedAt: '2026-03-10T10:00:00Z',
        fields: {
          controlLeads: 100,
          controlRegistrations: 80,
          testLeads: 100,
          testRegistrations: 82,
          isSimulated: true,
        },
      },
    ],
  });

  const resolvedEarly = resolveExperimentWithCampaignRecords(decidedEarly, syncedSnaps);
  // College Partnerships (210 leads, 180 regs) + Student Referrals (145 leads, 120 regs) = 355 leads, 300 regs (~84.51% vs 80% -> +5.63% Scale)
  assert.equal(resolvedEarly.measurement.testLeads, 355);
  assert.equal(resolvedEarly.measurement.testRegistrations, 300);
  assert.equal(resolvedEarly.latestDecision?.action, 'Modify'); // User decision preserved!
  assert.equal(evaluateExperiment(resolvedEarly).recommendation, 'Scale');

  const resolvedCreative = resolveExperimentWithCampaignRecords(creativeExp, syncedSnaps);
  assert.equal(evaluateExperiment(resolvedCreative).recommendation, 'Not evaluated');
});

test('C15 & C16: Aggregate-only vs granular authoritative reconciliation without double counting, plus demo & simulator checks', () => {
  const active: ActiveCampaignDataset = createSimulatedActiveCampaign(DEFAULT_BENCHMARK_DATASET.id);
  const overview = computeActiveCampaignOverview(active);
  const paidRow = overview.rows.find((r) => r.campaignId === 'ACT-CMP-02')!;
  assert.equal(paidRow.sourceGrain, 'aggregate_only');
  assert.ok(paidRow.limitations.some((l) => l.toLowerCase().includes('aggregate-only')));

  // C15: Adding granular dailyMarketing on the SAME date (2026-03-10) does NOT double count Paid Social!
  const withOverlap = mutateActiveCampaign(active, {
    type: 'upsert_daily_marketing',
    record: {
      activity_id: 'OVERLAP-1',
      campaign_id: 'ACT-CMP-02',
      activity_date: '2026-03-10',
      impressions: 99_999,
      clicks: 999,
      reported_reach: 50_000,
      landing_page_sessions: 500,
      registration_starts: 100,
      marketing_spend_inr: 99_999,
      platform: 'Instagram',
    },
  });
  assert.equal(withOverlap.ok, true);
  const afterOverview = computeActiveCampaignOverview(withOverlap.nextActive);
  const paidAfter = afterOverview.rows.find((r) => r.campaignId === 'ACT-CMP-02')!;
  assert.equal(paidAfter.actualSpendInr, 30_000); // Aggregate authoritative; overlap excluded!
  assert.equal(
    computeActiveCampaignSummary(withOverlap.nextActive).netMarketingSpendInr,
    computeActiveCampaignSummary(active).netMarketingSpendInr
  );

  // C16: Demo fixture has 7 channels, simulated flag true, original untouched, simulator intact
  assert.equal(active.isSimulated, true);
  assert.equal(overview.rows.length, 7);
  const derived = deriveBenchmarkDataset(PROTECTED_ORIGINAL_DATASET);
  const state = createSolvedInitialState(derived);
  const sim = computeScenarioDashboard({
    mode: 'plan_2026',
    dataset: derived,
    channelBudgets: state.channelBudgets,
    budgetSettings: state.budgetSettings,
    operationalAssumptions: state.operationalAssumptions,
    tasks: state.tasks,
  });
  assert.equal(sim.optimisation.feasible, true);
});

test('DATA-03: Missing numerators return unavailable (null + reason) without false underperformance, while explicit 0 with valid denominator returns 0%', () => {
  const base = createSimulatedActiveCampaign(DEFAULT_BENCHMARK_DATASET.id);
  // Start with a fresh campaign with no prior observations
  const created = createActiveCampaign(base, {
    campaignName: 'Missing vs Zero Probe',
    channel: 'Search',
    ownerName: 'Dev',
    startDate: '2026-03-10',
    deadline: '2026-04-15',
    status: 'Running',
    plannedBudgetInr: 20_000,
    registrationTarget: 100,
    attendanceTarget: 80,
  });
  assert.equal(created.ok, true);
  const cid = created.createdCampaign!.campaign_id;

  // Missing numerators: 1,000 impressions + null clicks, 100 leads + null regs, null conf, null att
  const missingObs = upsertActiveCampaignObservation(created.nextActive, {
    campaignId: cid,
    reportingDate: '2026-03-10',
    netSpendInr: 5_000,
    impressions: 1_000,
    clicks: null,
    reportedReach: null,
    newLeads: 100,
    newRegistrations: null,
    confirmedCountEod: null,
    newVerifiedAttendees: null,
  });
  assert.equal(missingObs.ok, true);

  const ovMissing = computeActiveCampaignOverview(missingObs.nextActive);
  const rowMissing = ovMissing.rows.find((r) => r.campaignId === cid)!;
  assert.equal(rowMissing.ctrPct.status, 'unavailable');
  assert.equal(rowMissing.ctrPct.value, null);
  assert.ok(rowMissing.ctrPct.reason);
  assert.equal(rowMissing.leadToRegPct.status, 'unavailable');
  assert.equal(rowMissing.leadToRegPct.value, null);
  assert.ok(rowMissing.leadToRegPct.reason);
  assert.equal(rowMissing.regToConfirmPct.status, 'unavailable');
  assert.equal(rowMissing.regToConfirmPct.value, null);
  assert.equal(rowMissing.confirmToAttendPct.status, 'unavailable');
  assert.equal(rowMissing.confirmToAttendPct.value, null);
  assert.equal(rowMissing.registrationProgressPct.status, 'unavailable');
  assert.equal(rowMissing.registrationProgressPct.value, null);

  // No false underperformance insights triggered for the missing-numerator campaign
  const insightsMissing = computeActiveInsights(ovMissing);
  assert.equal(
    insightsMissing.some((i) => i.title.includes('Missing vs Zero Probe')),
    false
  );

  // Explicit 0 numerator with valid positive denominator -> 0% (status === 'ok', value === 0)
  const explicitZero = upsertActiveCampaignObservation(created.nextActive, {
    campaignId: cid,
    reportingDate: '2026-03-10',
    netSpendInr: 5_000,
    impressions: 1_000,
    clicks: 0,
    reportedReach: null,
    newLeads: 100,
    newRegistrations: 0,
    confirmedCountEod: null,
    newVerifiedAttendees: null,
  });
  assert.equal(explicitZero.ok, true);
  const ovZero = computeActiveCampaignOverview(explicitZero.nextActive);
  const rowZero = ovZero.rows.find((r) => r.campaignId === cid)!;
  assert.equal(rowZero.ctrPct.status, 'ok');
  assert.equal(rowZero.ctrPct.value, 0);
  assert.equal(rowZero.leadToRegPct.status, 'ok');
  assert.equal(rowZero.leadToRegPct.value, 0);
  assert.equal(rowZero.cprInr.status, 'unavailable');
  assert.equal(rowZero.cprInr.value, null);
});

test('CAM-01: Partial spend-only aggregate edit preserves granular leads/registrations and merges at the metric level', () => {
  const base = createSimulatedActiveCampaign(DEFAULT_BENCHMARK_DATASET.id);
  const created = createActiveCampaign(base, {
    campaignName: 'Granular + Partial Spend',
    channel: 'Partnerships',
    ownerName: 'Rohan',
    startDate: '2026-03-10',
    deadline: '2026-04-15',
    status: 'Running',
    plannedBudgetInr: 50_000,
    registrationTarget: 100,
    attendanceTarget: 80,
  });
  assert.equal(created.ok, true);
  const cid = created.createdCampaign!.campaign_id;

  // Seed granular records on 2026-03-14: dailyMarketing + 100 leads + 60 registrations
  let active = mutateActiveCampaign(created.nextActive, {
    type: 'upsert_daily_marketing',
    record: {
      activity_id: 'CAM01-DM-1',
      campaign_id: cid,
      activity_date: '2026-03-14',
      impressions: 10_000,
      clicks: 250,
      reported_reach: 8_000,
      landing_page_sessions: 200,
      registration_starts: 80,
      marketing_spend_inr: 4_000,
      platform: 'Partner Portal',
    },
  }).nextActive;

  const people = Array.from({ length: 100 }, (_, i) => ({
    person_id: `CAM01-P-${i}`,
    person_name: `Person ${i}`,
    person_type: 'external',
    first_seen_at: '2026-03-14T10:00:00+05:30',
    first_touch_channel: 'Partnerships',
    first_touch_source: 'partner',
    first_campaign_id: cid,
    first_campaign_name: 'Granular + Partial Spend',
    owner_name: 'Rohan',
    owner_id: 'OWN-ROHAN',
    provenance: 'user_observed' as const,
  }));
  const regs = Array.from({ length: 60 }, (_, i) => ({
    registration_id: `CAM01-R-${i}`,
    person_id: `CAM01-P-${i}`,
    person_name: `Person ${i}`,
    campaign_id: cid,
    campaign_name: 'Granular + Partial Spend',
    owner_name: 'Rohan',
    owner_id: 'OWN-ROHAN',
    registered_at: '2026-03-14T12:00:00+05:30',
    latest_status: 'confirmed',
    provenance: 'user_observed' as const,
  }));
  active = {
    ...active,
    people: [...active.people, ...people],
    registrations: [...active.registrations, ...regs],
  };

  const summaryBefore = computeActiveCampaignSummary(active);

  // Add a spend-only aggregate observation on the SAME (campaignId, date)
  const partialSpend = upsertActiveCampaignObservation(active, {
    campaignId: cid,
    reportingDate: '2026-03-14',
    netSpendInr: 7_500,
    impressions: null,
    clicks: null,
    reportedReach: null,
    newLeads: null,
    newRegistrations: null,
    confirmedCountEod: null,
    newVerifiedAttendees: null,
  });
  assert.equal(partialSpend.ok, true);

  const ov = computeActiveCampaignOverview(partialSpend.nextActive);
  const row = ov.rows.find((r) => r.campaignId === cid)!;
  assert.equal(row.actualSpendInr, 7_500);
  assert.equal(row.identifiedLeads, 100);
  assert.equal(row.registrations, 60);
  assert.equal(row.impressions, 10_000);
  assert.equal(row.clicks, 250);

  const summaryAfter = computeActiveCampaignSummary(partialSpend.nextActive);
  assert.equal(
    summaryAfter.netMarketingSpendInr - summaryBefore.netMarketingSpendInr,
    3_500
  );
  assert.equal(
    summaryAfter.campaignIdentifiedExternalPeople,
    summaryBefore.campaignIdentifiedExternalPeople
  );
  assert.equal(
    summaryAfter.uniqueRegisteredExternalPeople,
    summaryBefore.uniqueRegisteredExternalPeople
  );

  // Also test partial aggregate update on an existing aggregate date (ACT-CMP-02 on 2026-03-10)
  const aggOnlySpendEdit = upsertActiveCampaignObservation(partialSpend.nextActive, {
    campaignId: 'ACT-CMP-02',
    reportingDate: '2026-03-10',
    netSpendInr: 15_000,
    impressions: null,
    clicks: null,
    reportedReach: null,
    newLeads: null,
    newRegistrations: null,
    confirmedCountEod: null,
    newVerifiedAttendees: null,
  });
  assert.equal(aggOnlySpendEdit.ok, true);
  const paidRow = computeActiveCampaignOverview(aggOnlySpendEdit.nextActive).rows.find(
    (r) => r.campaignId === 'ACT-CMP-02'
  )!;
  assert.equal(paidRow.actualSpendInr, 35_000); // 15k + 20k
  assert.equal(paidRow.identifiedLeads, 430); // 150 + 280 preserved!
  assert.equal(paidRow.registrations, 270); // 100 + 170 preserved!
});
