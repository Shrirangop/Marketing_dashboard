import assert from 'node:assert/strict';
import test from 'node:test';
import { PROTECTED_ORIGINAL_DATASET } from '../data/originalWorkbookFixture';
import { DEFAULT_BENCHMARK_DATASET } from '../data/seedData';
import type { NormalizedWorkbookDataset } from '../types/dataFoundation';
import { computeScenarioDashboard, createSolvedInitialState } from './calculations';
import { deriveBenchmarkDataset } from './dataAnalytics';
import {
  computeHistoricalInsights,
  computeHistoricalOverviewAnalysis,
  computeHistoricalTrendSeries,
  sortHistoricalChannels,
} from './historicalAnalytics';

function makeAlternateDataset(options?: {
  withWaitlistAndAdmissionIssues?: boolean;
  withNonNestedAndOtherStatus?: boolean;
  withZeroSpendChannel?: boolean;
  withCreditOnDate?: string;
}): NormalizedWorkbookDataset {
  const tz = '+05:30';
  const campaigns = [
    {
      campaign_id: 'ALT-C1',
      campaign_name: 'Search Brand A',
      channel: 'Search Engine',
      target_audience: 'Developers',
      objective: 'Registrations',
      owner_name: 'Mira',
      created_at: `2025-05-01T09:00:00${tz}`,
      planned_start_at: `2025-05-01T00:00:00${tz}`,
      planned_end_at: `2025-05-25T23:59:59${tz}`,
      owner_id: 'O1',
    },
    {
      campaign_id: 'ALT-C2',
      campaign_name: 'Search Brand B',
      channel: 'Search Engine',
      target_audience: 'Developers',
      objective: 'Registrations',
      owner_name: 'Mira',
      created_at: `2025-05-05T09:00:00${tz}`,
      planned_start_at: `2025-05-05T00:00:00${tz}`,
      planned_end_at: `2025-05-25T23:59:59${tz}`,
      owner_id: 'O1',
    },
    {
      campaign_id: 'ALT-C3',
      campaign_name: 'University Newsletter',
      channel: 'Campus Media',
      target_audience: 'Students',
      objective: 'Registrations',
      owner_name: 'Kabir',
      created_at: `2025-05-01T09:00:00${tz}`,
      planned_start_at: `2025-05-01T00:00:00${tz}`,
      planned_end_at: `2025-05-25T23:59:59${tz}`,
      owner_id: 'O2',
    },
  ];

  if (options?.withZeroSpendChannel) {
    campaigns.push({
      campaign_id: 'ALT-C4',
      campaign_name: 'Organic Partner',
      channel: 'Partner Unpaid',
      target_audience: 'Alumni',
      objective: 'Referrals',
      owner_name: 'Dev',
      created_at: `2025-05-01T09:00:00${tz}`,
      planned_start_at: `2025-05-01T00:00:00${tz}`,
      planned_end_at: `2025-05-25T23:59:59${tz}`,
      owner_id: 'O3',
    });
  }

  const dailyMarketing = [
    // Skewed impressions & clicks to verify CTR = sum(clicks)/sum(impressions), not unweighted mean
    // Row 1: 10,000 imp, 100 clicks (1.0%)
    {
      activity_id: 'AD-1',
      campaign_id: 'ALT-C1',
      campaign_name: 'Search Brand A',
      owner_name: 'Mira',
      activity_date: '2025-05-05',
      impressions: 10_000,
      clicks: 100,
      reported_reach: 8_000,
      landing_page_sessions: 90,
      registration_starts: 40,
      marketing_spend_inr: 20_000,
      platform: 'Google',
      owner_id: 'O1',
    },
    // Row 2: 100 imp, 50 clicks (50.0%) -> unweighted mean would be 25.5%, true aggregate CTR is 150/10100 = 1.485%
    {
      activity_id: 'AD-2',
      campaign_id: 'ALT-C2',
      campaign_name: 'Search Brand B',
      owner_name: 'Mira',
      activity_date: '2025-05-06',
      impressions: 100,
      clicks: 50,
      reported_reach: 90,
      landing_page_sessions: 40,
      registration_starts: 20,
      marketing_spend_inr: 10_000,
      platform: 'Google',
      owner_id: 'O1',
    },
    {
      activity_id: 'AD-3',
      campaign_id: 'ALT-C3',
      campaign_name: 'University Newsletter',
      owner_name: 'Kabir',
      activity_date: '2025-05-12',
      impressions: 5_000,
      clicks: 250,
      reported_reach: 4_000,
      landing_page_sessions: 200,
      registration_starts: 60,
      marketing_spend_inr: 15_000,
      platform: 'Email',
      owner_id: 'O2',
    },
  ];

  if (options?.withCreditOnDate) {
    dailyMarketing.push({
      activity_id: 'AD-CREDIT',
      campaign_id: 'ALT-C1',
      campaign_name: 'Search Brand A',
      owner_name: 'Mira',
      activity_date: options.withCreditOnDate,
      impressions: 0,
      clicks: 0,
      reported_reach: 0,
      landing_page_sessions: 0,
      registration_starts: 0,
      marketing_spend_inr: -5_000,
      platform: 'Google',
      owner_id: 'O1',
    });
  }

  const people = [
    {
      person_id: 'AP-1',
      person_name: 'Person 1',
      person_type: 'external',
      first_seen_at: `2025-05-05T10:00:00${tz}`,
      first_touch_source: 'Google',
      first_campaign_name: 'Search Brand A',
      first_campaign_id: 'ALT-C1',
      owner_name: 'Mira',
      owner_id: 'O1',
    },
    {
      person_id: 'AP-2',
      person_name: 'Person 2',
      person_type: 'external',
      first_seen_at: `2025-05-06T10:00:00${tz}`,
      first_touch_source: 'Google',
      first_campaign_name: 'Search Brand B',
      first_campaign_id: 'ALT-C2',
      owner_name: 'Mira',
      owner_id: 'O1',
    },
    {
      person_id: 'AP-3',
      person_name: 'Person 3',
      person_type: 'external',
      first_seen_at: `2025-05-12T10:00:00${tz}`,
      first_touch_source: 'Email',
      first_campaign_name: 'University Newsletter',
      first_campaign_id: 'ALT-C3',
      owner_name: 'Kabir',
      owner_id: 'O2',
    },
  ];

  const registrations = [
    {
      registration_id: 'AR-1',
      person_id: 'AP-1',
      campaign_id: 'ALT-C1',
      person_name: 'Person 1',
      campaign_name: 'Search Brand A',
      owner_name: 'Mira',
      registered_at: `2025-05-05T12:00:00${tz}`,
      owner_id: 'O1',
    },
    {
      registration_id: 'AR-2',
      person_id: 'AP-2',
      campaign_id: 'ALT-C2',
      person_name: 'Person 2',
      campaign_name: 'Search Brand B',
      owner_name: 'Mira',
      registered_at: `2025-05-06T12:00:00${tz}`,
      owner_id: 'O1',
    },
    {
      registration_id: 'AR-3',
      person_id: 'AP-3',
      campaign_id: 'ALT-C3',
      person_name: 'Person 3',
      campaign_name: 'University Newsletter',
      owner_name: 'Kabir',
      registered_at: `2025-05-12T12:00:00${tz}`,
      owner_id: 'O2',
    },
  ];

  const registrationHistory = [
    {
      history_id: 'AH-1',
      registration_id: 'AR-1',
      person_id: 'AP-1',
      campaign_id: 'ALT-C1',
      person_name: 'Person 1',
      campaign_name: 'Search Brand A',
      owner_name: 'Mira',
      effective_at: `2025-05-05T14:00:00${tz}`,
      status: 'confirmed',
      owner_id: 'O1',
    },
    {
      history_id: 'AH-2',
      registration_id: 'AR-2',
      person_id: 'AP-2',
      campaign_id: 'ALT-C2',
      person_name: 'Person 2',
      campaign_name: 'Search Brand B',
      owner_name: 'Mira',
      effective_at: `2025-05-06T14:00:00${tz}`,
      status: options?.withWaitlistAndAdmissionIssues
        ? 'waitlisted'
        : options?.withNonNestedAndOtherStatus
        ? 'deferred'
        : 'confirmed',
      owner_id: 'O1',
    },
    {
      history_id: 'AH-3',
      registration_id: 'AR-3',
      person_id: 'AP-3',
      campaign_id: 'ALT-C3',
      person_name: 'Person 3',
      campaign_name: 'University Newsletter',
      owner_name: 'Kabir',
      effective_at: `2025-05-12T14:00:00${tz}`,
      status: 'confirmed',
      owner_id: 'O2',
    },
  ];

  const checkIns = [
    {
      event_id: 'AC-1',
      person_id: 'AP-1',
      registration_id: 'AR-1',
      campaign_id: 'ALT-C1',
      person_name: 'Person 1',
      campaign_name: 'Search Brand A',
      owner_name: 'Mira',
      occurred_at: `2025-05-24T10:00:00${tz}`,
      result: 'admitted',
      verification: 'verified',
      source: 'gate',
      owner_id: 'O1',
    },
    {
      event_id: 'AC-3',
      person_id: 'AP-3',
      registration_id: 'AR-3',
      campaign_id: 'ALT-C3',
      person_name: 'Person 3',
      campaign_name: 'University Newsletter',
      owner_name: 'Kabir',
      occurred_at: `2025-05-24T11:00:00${tz}`,
      result: options?.withWaitlistAndAdmissionIssues ? 'denied' : 'admitted',
      verification: options?.withWaitlistAndAdmissionIssues ? 'unverified' : 'verified',
      source: 'gate',
      owner_id: 'O2',
    },
  ];

  if (options?.withNonNestedAndOtherStatus) {
    // AP-1 attended, then later cancelled (non-nested status after attendance)
    registrationHistory.push({
      history_id: 'AH-1B',
      registration_id: 'AR-1',
      person_id: 'AP-1',
      campaign_id: 'ALT-C1',
      person_name: 'Person 1',
      campaign_name: 'Search Brand A',
      owner_name: 'Mira',
      effective_at: `2025-05-25T09:00:00${tz}`,
      status: 'cancelled',
      owner_id: 'O1',
    });
    // AP-NONCAMP registered without first_campaign_id
    people.push({
      person_id: 'AP-NC',
      person_name: 'Direct Walk',
      person_type: 'external',
      first_seen_at: `2025-05-10T10:00:00${tz}`,
      first_touch_source: 'direct',
      first_campaign_name: '',
      first_campaign_id: null as unknown as string,
      owner_name: 'Desk',
      owner_id: 'O9',
    });
    registrations.push({
      registration_id: 'AR-NC',
      person_id: 'AP-NC',
      campaign_id: null as unknown as string,
      person_name: 'Direct Walk',
      campaign_name: '',
      owner_name: 'Desk',
      registered_at: `2025-05-10T12:00:00${tz}`,
      owner_id: 'O9',
    });
  }

  return {
    datasetId: 'alt_blr_2025',
    eventId: 'hist_blr_2025',
    sourceLabel: 'blr_summit_2025.xlsx',
    isProtectedOriginal: false,
    isReadOnly: true,
    provenance: 'imported_workbook',
    importedAt: `2025-05-28T12:00:00${tz}`,
    event: {
      event_name: 'BLR DevSummit 2025',
      history_start: `2025-05-01T00:00:00${tz}`,
      history_end: `2025-05-30T23:59:59${tz}`,
      event_starts_at: `2025-05-24T09:00:00${tz}`,
      event_ends_at: `2025-05-25T18:00:00${tz}`,
      timezone: 'Asia/Kolkata',
      currency: 'INR',
      fictional: true,
    },
    targets: [
      {
        effective_at: `2025-05-01T00:00:00${tz}`,
        identified_external_people_goal: 10,
        registration_goal: 8,
        unique_external_visitors_goal: 5,
        marketing_budget_inr: 60_000,
        target_version: 'v1_blr',
      },
    ],
    campaigns,
    dailyMarketing,
    people,
    engagement: [],
    registrations,
    registrationHistory,
    checkIns,
    deduplicationReport: [],
    warnings: [],
    extraSheets: [],
  };
}

test('H01 & H02: Original workbook final snapshot headline KPIs and target attainment', () => {
  const analysis = computeHistoricalOverviewAnalysis(PROTECTED_ORIGINAL_DATASET, '2025-04-20');

  assert.equal(analysis.headline.verifiedExternalAttendance, 2_050);
  assert.equal(analysis.headline.netMarketingSpendInr, 274_000);
  assert.equal(analysis.headline.uniqueRegistrations, 2_800);
  assert.equal(analysis.headline.cpaInr.status, 'ok');
  assert.ok(Math.abs(analysis.headline.cpaInr.value! - 133.6585) < 0.01);

  assert.equal(analysis.targets.activeTarget?.target_version, 'Attendee revised plan');
  const idRow = analysis.targets.comparisons.find((c) => c.key === 'identified_people')!;
  const regRow = analysis.targets.comparisons.find((c) => c.key === 'registrations')!;
  const attRow = analysis.targets.comparisons.find((c) => c.key === 'attendance')!;
  const budRow = analysis.targets.comparisons.find((c) => c.key === 'budget')!;

  assert.equal(idRow.target, 3_600);
  assert.equal(idRow.actual, 3_625);
  assert.equal(idRow.gap, 25);
  assert.ok(Math.abs(idRow.attainmentPct.value! - 100.6944) < 0.01);

  assert.equal(regRow.target, 3_200);
  assert.equal(regRow.actual, 2_800);
  assert.equal(regRow.gap, -400);
  assert.ok(Math.abs(regRow.attainmentPct.value! - 87.5) < 0.01);

  assert.equal(attRow.target, 2_200);
  assert.equal(attRow.actual, 2_050);
  assert.equal(attRow.gap, -150);
  assert.ok(Math.abs(attRow.attainmentPct.value! - 93.1818) < 0.01);

  assert.equal(budRow.target, 300_000);
  assert.equal(budRow.remaining, 26_000);
  assert.ok(Math.abs(budRow.attainmentPct.value! - 91.3333) < 0.01);
});

test('H03 & H04: As-of 14 Mar vs 15 Mar target versioning and pre-event snapshot suppression', () => {
  const mar14 = computeHistoricalOverviewAnalysis(PROTECTED_ORIGINAL_DATASET, '2025-03-14');
  assert.equal(mar14.targets.activeTarget?.marketing_budget_inr, 240_000);
  assert.equal(mar14.targets.activeTarget?.unique_external_visitors_goal, 1_800);
  assert.equal(mar14.targets.activeTarget?.registration_goal, 2_800);
  assert.equal(mar14.targets.activeTarget?.identified_external_people_goal, 3_200);
  assert.equal(mar14.headline.verifiedExternalAttendance, 0);

  const mar15 = computeHistoricalOverviewAnalysis(PROTECTED_ORIGINAL_DATASET, '2025-03-15');
  assert.equal(mar15.targets.activeTarget?.marketing_budget_inr, 300_000);
  assert.equal(mar15.targets.activeTarget?.unique_external_visitors_goal, 2_200);
  assert.equal(mar15.targets.activeTarget?.registration_goal, 3_200);

  // H04: Pre-event snapshot (11 Apr 2025)
  const preEvent = computeHistoricalOverviewAnalysis(PROTECTED_ORIGINAL_DATASET, '2025-04-11');
  assert.equal(preEvent.eventStage, 'pre_event');
  assert.equal(preEvent.headline.cpaInr.status, 'unavailable');
  assert.equal(preEvent.leakage.attendanceOutcomeMeasurable, false);
  const attComp = preEvent.targets.comparisons.find((c) => c.key === 'attendance')!;
  assert.equal(attComp.measurable, false);
  assert.equal(attComp.attainmentPct.status, 'unavailable');

  const preInsights = computeHistoricalInsights({
    dataset: PROTECTED_ORIGINAL_DATASET,
    analysis: preEvent,
  });
  assert.equal(
    preInsights.some((i) => i.category === 'admission_issue'),
    false,
    'Pre-event snapshot must not flag admission failures'
  );
  assert.equal(
    preInsights.some((i) => i.title.toLowerCase().includes('shortfall')),
    false,
    'Pre-event snapshot must not flag zero attendance as target failure'
  );
});

test('H05, H06 & H07: Final funnel, registration leakage, and confirmed-without-attendance breakdown', () => {
  const analysis = computeHistoricalOverviewAnalysis(PROTECTED_ORIGINAL_DATASET, '2025-04-20');

  // H05
  assert.deepEqual(
    analysis.funnelStages.map((s) => s.count),
    [3_500, 2_800, 2_500, 1_925]
  );
  assert.equal(analysis.supporting.walkInVerifiedAttendees, 125);
  assert.equal(analysis.supporting.totalEventVerifiedAttendance, 2_050);
  assert.equal(analysis.funnelStages[1].dropOffFromPrevious, 700);
  assert.equal(analysis.funnelStages[2].dropOffFromPrevious, 300);
  assert.equal(analysis.funnelStages[3].dropOffFromPrevious, 575);
  assert.ok(Math.abs(analysis.supporting.leadToRegPct.value! - 80) < 0.01);
  assert.ok(Math.abs(analysis.supporting.regToConfirmPct.value! - 89.2857) < 0.01);
  assert.ok(Math.abs(analysis.supporting.confirmToAttendPct.value! - 77) < 0.01);

  // H06
  assert.equal(analysis.leakage.cancelled, 183);
  assert.equal(analysis.leakage.waitlisted, 88);
  assert.equal(analysis.leakage.waitlistedOlderThan7Days, 88);
  assert.equal(analysis.leakage.interested, 29);
  assert.equal(analysis.leakage.notConfirmedTotal, 300);

  // H07
  assert.equal(analysis.leakage.confirmedWithoutAttendance, 575);
  assert.equal(analysis.leakage.noRecordedAttempt, 515);
  assert.equal(analysis.leakage.unresolvedAttempts, 60);
  assert.ok(analysis.leakage.resolvedDeniedThenAdmitted > 0);
});

test('H08, H09, H10 & H11: Paid Social drill-down, sorting with unavailable last, totals reconciliation, and spend/attendance shares', () => {
  // H08: Paid Social channel filter
  const paid = computeHistoricalOverviewAnalysis(
    PROTECTED_ORIGINAL_DATASET,
    '2025-04-20',
    'Paid Social'
  );
  assert.equal(paid.selectedChannel, 'Paid Social');
  assert.equal(paid.supporting.identifiedCampaignLeads, 960);
  assert.equal(paid.headline.uniqueRegistrations, 680);
  assert.equal(paid.supporting.currentlyConfirmed, 580);
  assert.equal(paid.headline.verifiedExternalAttendance, 340);
  assert.equal(paid.headline.netMarketingSpendInr, 93_000);
  assert.ok(Math.abs(paid.headline.cpaInr.value! - 273.5294) < 0.01);

  // H10 & H11: All channels reconciliation & shares
  const all = computeHistoricalOverviewAnalysis(PROTECTED_ORIGINAL_DATASET, '2025-04-20');
  const sumSpend = all.channels.reduce((s, c) => s + c.spendInr, 0);
  const sumLeads = all.channels.reduce((s, c) => s + c.identifiedLeads, 0);
  const sumReg = all.channels.reduce((s, c) => s + c.registeredPeople, 0);
  const sumConf = all.channels.reduce((s, c) => s + c.confirmedPeople, 0);
  const sumAtt = all.channels.reduce((s, c) => s + c.verifiedAttendees, 0);

  assert.equal(sumSpend, 274_000);
  assert.equal(sumLeads, 3_500);
  assert.equal(sumReg, 2_800);
  assert.equal(sumConf, 2_500);
  assert.equal(sumAtt, 1_925);
  assert.equal(sumAtt + all.supporting.walkInVerifiedAttendees, 2_050);

  const psRow = all.channels.find((c) => c.channelName === 'Paid Social')!;
  const crRow = all.channels.find((c) => c.channelName === 'Creator Partners')!;
  const cpRow = all.channels.find((c) => c.channelName === 'College Partnerships')!;
  assert.ok(Math.abs(cpRow.cpaInr.value! - 80.5195) < 0.01);

  const combinedSpendShare = psRow.spendSharePct.value! + crRow.spendSharePct.value!;
  const combinedTotalAttShare =
    psRow.attendanceShareOfTotalPct.value! + crRow.attendanceShareOfTotalPct.value!;
  const combinedCampAttShare =
    psRow.attendanceShareOfCampaignPct.value! + crRow.attendanceShareOfCampaignPct.value!;
  assert.ok(Math.abs(combinedSpendShare - 55.4744) < 0.02);
  assert.ok(Math.abs(combinedTotalAttShare - 25.1219) < 0.02);
  assert.ok(Math.abs(combinedCampAttShare - 26.7532) < 0.02);

  // H09: Sorting puts zero-denominator unavailable rows at bottom in both asc & desc
  const altZero = makeAlternateDataset({ withZeroSpendChannel: true });
  const altAnalysis = computeHistoricalOverviewAnalysis(altZero, '2025-05-30');
  const ascSorted = sortHistoricalChannels(altAnalysis.channels, 'cpaInr', true);
  const descSorted = sortHistoricalChannels(altAnalysis.channels, 'cpaInr', false);
  assert.equal(ascSorted[ascSorted.length - 1].channelName, 'Partner Unpaid');
  assert.equal(descSorted[descSorted.length - 1].channelName, 'Partner Unpaid');
  assert.ok(ascSorted[0].cpaInr.value! <= ascSorted[1].cpaInr.value!);
  assert.ok(descSorted[0].cpaInr.value! >= descSorted[1].cpaInr.value!);
});

test('H12, H13 & H14: Time-series filtering, weekly vs daily reconciliation, confirmation snapshots, and aggregate CTR', () => {
  // H12 & H13: Original dataset weekly vs daily reconciliation & cutoff bound
  const cutoff = '2025-04-12';
  const dailyReg = computeHistoricalTrendSeries({
    dataset: PROTECTED_ORIGINAL_DATASET,
    asOfDate: cutoff,
    metric: 'registrations',
    granularity: 'daily',
    mode: 'period',
  });
  const weeklyReg = computeHistoricalTrendSeries({
    dataset: PROTECTED_ORIGINAL_DATASET,
    asOfDate: cutoff,
    metric: 'registrations',
    granularity: 'weekly',
    mode: 'period',
  });
  assert.ok(dailyReg.points.every((p) => p.endDate <= cutoff));
  assert.ok(weeklyReg.points.some((p) => p.isPartial));
  const sumDailyReg = dailyReg.points.reduce((s, p) => s + (p.value ?? 0), 0);
  const sumWeeklyReg = weeklyReg.points.reduce((s, p) => s + (p.value ?? 0), 0);
  assert.equal(sumDailyReg, 2_800);
  assert.equal(sumWeeklyReg, 2_800);

  // Attendance: repeated admissions never double counted across days/weeks
  const weeklyAtt = computeHistoricalTrendSeries({
    dataset: PROTECTED_ORIGINAL_DATASET,
    asOfDate: '2025-04-20',
    metric: 'attendance',
    granularity: 'weekly',
    mode: 'period',
  });
  const sumAtt = weeklyAtt.points.reduce((s, p) => s + (p.value ?? 0), 0);
  assert.equal(sumAtt, 2_050);

  // Confirmations: snapshot series equals exact snapshot on cutoff, never summed across days
  const confSnap = computeHistoricalTrendSeries({
    dataset: PROTECTED_ORIGINAL_DATASET,
    asOfDate: '2025-04-20',
    metric: 'confirmations',
    granularity: 'weekly',
    mode: 'cumulative', // ignored -> snapshot
  });
  assert.equal(confSnap.mode, 'period');
  assert.equal(confSnap.points[confSnap.points.length - 1].value, 2_500);

  // Paid Social trend filter
  const psSpend = computeHistoricalTrendSeries({
    dataset: PROTECTED_ORIGINAL_DATASET,
    asOfDate: '2025-04-20',
    metric: 'spend',
    granularity: 'weekly',
    mode: 'cumulative',
    channel: 'Paid Social',
  });
  assert.equal(psSpend.points[psSpend.points.length - 1].value, 93_000);
  assert.equal(psSpend.finalTargetGoal, null); // No channel target invented

  // H14: CTR aggregation = sum(clicks) / sum(impressions), not unweighted average
  const altCtr = makeAlternateDataset();
  const cumCtr = computeHistoricalTrendSeries({
    dataset: altCtr,
    asOfDate: '2025-05-06',
    metric: 'ctr',
    granularity: 'weekly',
    mode: 'cumulative',
    channel: 'Search Engine',
  });
  // Total clicks = 100 + 50 = 150, total imp = 10,000 + 100 = 10,100 -> 1.4851%
  const pt = cumCtr.points[cumCtr.points.length - 1];
  assert.equal(pt.numerator, 150);
  assert.equal(pt.denominator, 10_100);
  assert.ok(Math.abs(pt.value! - (150 / 10_100) * 100) < 0.001);
});

test('H15, H16, H17 & H18: Post-event credit, alternate non-nested dataset, zero-issue suppression, and unavailable handling', () => {
  // H15: Post-event credit reflected on exact posting date
  const withCredit = makeAlternateDataset({ withCreditOnDate: '2025-05-26' });
  const beforeCredit = computeHistoricalOverviewAnalysis(withCredit, '2025-05-25');
  const afterCredit = computeHistoricalOverviewAnalysis(withCredit, '2025-05-26');
  assert.equal(beforeCredit.headline.netMarketingSpendInr, 45_000);
  assert.equal(afterCredit.headline.netMarketingSpendInr, 40_000);
  assert.ok(afterCredit.headline.cpaInr.value! < beforeCredit.headline.cpaInr.value!);

  // H16: Alternate dataset with multiple campaigns per channel, non-nested cancellation after admission, other status, non-campaign registrant
  const altNonNested = makeAlternateDataset({ withNonNestedAndOtherStatus: true });
  const altAnalysis = computeHistoricalOverviewAnalysis(altNonNested, '2025-05-30');
  assert.equal(altAnalysis.eventName, 'BLR DevSummit 2025');
  assert.equal(altAnalysis.availableChannels.length, 2);
  assert.equal(altAnalysis.leakage.nonCampaignRegistered, 1);
  assert.equal(altAnalysis.leakage.otherStatus, 1);
  assert.equal(altAnalysis.leakage.otherStatusLabels.deferred, 1);
  assert.equal(altAnalysis.leakage.nonConfirmedVerifiedAttendees, 1);
  assert.ok(altAnalysis.supporting.confirmToAttendPct.value! <= 100);
  assert.ok(altAnalysis.reconciliationNotes.length >= 2);
  // Original untouched
  assert.equal(
    computeHistoricalOverviewAnalysis(PROTECTED_ORIGINAL_DATASET, '2025-04-20').headline
      .verifiedExternalAttendance,
    2_050
  );

  // H17: Clean fixture with zero waitlist and zero unresolved attempts suppresses those insights
  const cleanAlt = makeAlternateDataset({ withWaitlistAndAdmissionIssues: false });
  const cleanAnalysis = computeHistoricalOverviewAnalysis(cleanAlt, '2025-05-30');
  const cleanInsights = computeHistoricalInsights({
    dataset: cleanAlt,
    analysis: cleanAnalysis,
  });
  assert.equal(cleanInsights.some((i) => i.category === 'waitlist_backlog'), false);
  assert.equal(cleanInsights.some((i) => i.category === 'admission_issue'), false);

  // Changed fixture WITH waitlist + denied attempt surfaces both dynamically
  const issueAlt = makeAlternateDataset({ withWaitlistAndAdmissionIssues: true });
  const issueAnalysis = computeHistoricalOverviewAnalysis(issueAlt, '2025-05-30');
  const issueInsights = computeHistoricalInsights({
    dataset: issueAlt,
    analysis: issueAnalysis,
  });
  assert.equal(issueInsights.some((i) => i.category === 'waitlist_backlog'), true);
  assert.equal(issueInsights.some((i) => i.category === 'admission_issue'), true);

  // H18: Missing/zero-denominator period returns unavailable without NaN or Infinity
  const ctrZero = computeHistoricalTrendSeries({
    dataset: cleanAlt,
    asOfDate: '2025-05-30',
    metric: 'ctr',
    granularity: 'daily',
    mode: 'period',
  });
  const emptyDay = ctrZero.points.find((p) => p.key === '2025-05-01')!;
  assert.equal(emptyDay.status, 'unavailable');
  assert.equal(emptyDay.value, null);
  assert.ok(emptyDay.reason);
});

test('H19: Planning scenario edits do not affect historical analytics or project context', () => {
  const histBefore = computeHistoricalOverviewAnalysis(PROTECTED_ORIGINAL_DATASET, '2025-04-20');
  const derivedPlan = deriveBenchmarkDataset(PROTECTED_ORIGINAL_DATASET);
  assert.equal(derivedPlan.id, DEFAULT_BENCHMARK_DATASET.id);

  const state = createSolvedInitialState(derivedPlan);
  const sim = computeScenarioDashboard({
    mode: 'plan_2026',
    dataset: derivedPlan,
    channelBudgets: { ...state.channelBudgets, C04: 55_000 },
    budgetSettings: { ...state.budgetSettings, haloPct: 22 },
    operationalAssumptions: { ...state.operationalAssumptions, walkIns: 175 },
    tasks: state.tasks,
  });
  assert.ok(sim.summary.attendees > 2_050);

  const histAfter = computeHistoricalOverviewAnalysis(PROTECTED_ORIGINAL_DATASET, '2025-04-20');
  assert.deepEqual(histAfter.headline, histBefore.headline);
  assert.deepEqual(histAfter.leakage, histBefore.leakage);
});
