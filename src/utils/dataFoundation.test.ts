import assert from 'node:assert/strict';
import test from 'node:test';
import * as XLSX from 'xlsx';
import {
  PROTECTED_ORIGINAL_DATASET,
  createSimulatedActiveCampaign,
} from '../data/originalWorkbookFixture';
import { DEFAULT_BENCHMARK_DATASET } from '../data/seedData';
import type { NormalizedWorkbookDataset } from '../types/dataFoundation';
import {
  computeScenarioDashboard,
  createSolvedInitialState,
} from './calculations';
import {
  computeActiveCampaignSummary,
  computeHistoricalSnapshot,
  deriveBenchmarkDataset,
  invalidateAnalyticsCache,
  mutateActiveCampaign,
  queryGranularRecords,
} from './dataAnalytics';
import {
  createInitialDataFoundationSnapshot,
  createMemorySerializedBackend,
  loadDataFoundationSnapshot,
  persistAndActivateImportedDataset,
} from './persistence';
import { switchDatasetWorkspace } from './storage';
import {
  REQUIRED_SHEETS,
  exportDatasetToXlsxBuffer,
  parseAndValidateWorkbook,
} from './workbookParser';

function makeCustomWorkbookDataset(options?: {
  eventName?: string;
  currency?: string;
  includeZeroSpendChannel?: boolean;
  includeNegativeCredit?: boolean;
}): NormalizedWorkbookDataset {
  const tz = '+05:30';
  const eventName = options?.eventName ?? 'PuneTech Fest 2025';
  const campaigns = [
    {
      campaign_id: 'PC-01',
      campaign_name: 'Meta Burst A',
      channel: 'Paid Social',
      target_audience: 'Students',
      objective: 'Registrations',
      owner_name: 'Nisha',
      created_at: `2025-02-01T09:00:00${tz}`,
      planned_start_at: `2025-02-02T00:00:00${tz}`,
      planned_end_at: `2025-03-10T23:59:59${tz}`,
      owner_id: 'O-1',
    },
    {
      campaign_id: 'PC-02',
      campaign_name: 'Meta Burst B',
      channel: 'Paid Social',
      target_audience: 'Students',
      objective: 'Registrations',
      owner_name: 'Nisha',
      created_at: `2025-02-05T09:00:00${tz}`,
      planned_start_at: `2025-02-05T00:00:00${tz}`,
      planned_end_at: `2025-03-10T23:59:59${tz}`,
      owner_id: 'O-1',
    },
    {
      campaign_id: 'PC-03',
      campaign_name: 'Podcast Host Reads',
      channel: 'Campus Radio & Podcasts',
      target_audience: 'Engineering',
      objective: 'Awareness & Regs',
      owner_name: 'Riya',
      created_at: `2025-02-01T09:00:00${tz}`,
      planned_start_at: `2025-02-02T00:00:00${tz}`,
      planned_end_at: `2025-03-10T23:59:59${tz}`,
      owner_id: 'O-2',
    },
  ];

  if (options?.includeZeroSpendChannel) {
    campaigns.push({
      campaign_id: 'PC-04',
      campaign_name: 'Zero Spend Partner',
      channel: 'Faculty Mailer',
      target_audience: 'Faculty',
      objective: 'Referral',
      owner_name: 'Dev',
      created_at: `2025-02-01T09:00:00${tz}`,
      planned_start_at: `2025-02-02T00:00:00${tz}`,
      planned_end_at: `2025-03-10T23:59:59${tz}`,
      owner_id: 'O-3',
    });
  }

  const dailyMarketing = [
    {
      activity_id: 'DA-1',
      campaign_id: 'PC-01',
      campaign_name: 'Meta Burst A',
      owner_name: 'Nisha',
      activity_date: '2025-02-10',
      impressions: 10000,
      clicks: 400,
      reported_reach: 7000,
      landing_page_sessions: 300,
      registration_starts: 80,
      marketing_spend_inr: 25000,
      platform: 'Instagram',
      owner_id: 'O-1',
    },
    {
      activity_id: 'DA-2',
      campaign_id: 'PC-02',
      campaign_name: 'Meta Burst B',
      owner_name: 'Nisha',
      activity_date: '2025-02-12',
      impressions: 8000,
      clicks: 300,
      reported_reach: 5500,
      landing_page_sessions: 210,
      registration_starts: 60,
      marketing_spend_inr: 15000,
      platform: 'Instagram',
      owner_id: 'O-1',
    },
    {
      activity_id: 'DA-3',
      campaign_id: 'PC-03',
      campaign_name: 'Podcast Host Reads',
      owner_name: 'Riya',
      activity_date: '2025-02-14',
      impressions: 6000,
      clicks: 250,
      reported_reach: 4500,
      landing_page_sessions: 180,
      registration_starts: 50,
      marketing_spend_inr: 20000,
      platform: 'Spotify',
      owner_id: 'O-2',
    },
  ];

  if (options?.includeNegativeCredit) {
    dailyMarketing.push({
      activity_id: 'DA-4',
      campaign_id: 'PC-01',
      campaign_name: 'Meta Burst A',
      owner_name: 'Nisha',
      activity_date: '2025-02-20',
      impressions: 0,
      clicks: 0,
      reported_reach: 0,
      landing_page_sessions: 0,
      registration_starts: 0,
      marketing_spend_inr: -3000,
      platform: 'Instagram',
      owner_id: 'O-1',
    });
  }

  return {
    datasetId: 'custom_pune',
    eventId: 'hist_pune_2025',
    sourceLabel: 'pune.xlsx',
    isProtectedOriginal: false,
    isReadOnly: true,
    provenance: 'imported_workbook',
    importedAt: '2025-03-15T10:00:00+05:30',
    event: {
      event_name: eventName,
      history_start: `2025-02-01T00:00:00${tz}`,
      history_end: `2025-03-15T23:59:59${tz}`,
      event_starts_at: `2025-03-08T09:00:00${tz}`,
      event_ends_at: `2025-03-09T21:00:00${tz}`,
      timezone: 'Asia/Kolkata',
      currency: options?.currency ?? 'INR',
      fictional: true,
    },
    targets: [
      {
        effective_at: `2025-02-01T00:00:00${tz}`,
        identified_external_people_goal: 500,
        registration_goal: 400,
        unique_external_visitors_goal: 300,
        marketing_budget_inr: 80000,
        target_version: 'v1',
      },
    ],
    campaigns,
    dailyMarketing,
    people: [
      {
        person_id: 'P-1',
        person_name: 'Asha',
        person_type: 'external',
        first_seen_at: `2025-02-10T10:00:00${tz}`,
        first_touch_source: 'Instagram',
        first_campaign_name: 'Meta Burst A',
        first_campaign_id: 'PC-01',
        owner_name: 'Nisha',
        owner_id: 'O-1',
      },
      {
        person_id: 'P-2',
        person_name: 'Vikram',
        person_type: 'external',
        first_seen_at: `2025-02-12T10:00:00${tz}`,
        first_touch_source: 'Instagram',
        first_campaign_name: 'Meta Burst B',
        first_campaign_id: 'PC-02',
        owner_name: 'Nisha',
        owner_id: 'O-1',
      },
      {
        person_id: 'P-3',
        person_name: 'Kabir',
        person_type: 'external',
        first_seen_at: `2025-02-14T10:00:00${tz}`,
        first_touch_source: 'Spotify',
        first_campaign_name: 'Podcast Host Reads',
        first_campaign_id: 'PC-03',
        owner_name: 'Riya',
        owner_id: 'O-2',
      },
      {
        person_id: 'P-WK',
        person_name: 'Walkin Guest',
        person_type: 'external',
        first_seen_at: `2025-03-08T11:00:00${tz}`,
        first_touch_source: 'walk-in',
        first_campaign_name: '',
        first_campaign_id: null,
        owner_name: 'Gate',
        owner_id: 'O-9',
      },
    ],
    engagement: [
      {
        interaction_id: 'E-1',
        person_id: 'P-1',
        campaign_id: 'PC-01',
        person_name: 'Asha',
        campaign_name: 'Meta Burst A',
        owner_name: 'Nisha',
        occurred_at: `2025-02-10T12:00:00${tz}`,
        event_type: 'syllabus_download',
        detail: 'Downloaded schedule',
        owner_id: 'O-1',
      },
    ],
    registrations: [
      {
        registration_id: 'R-1',
        person_id: 'P-1',
        campaign_id: 'PC-01',
        person_name: 'Asha',
        campaign_name: 'Meta Burst A',
        owner_name: 'Nisha',
        registered_at: `2025-02-11T10:00:00${tz}`,
        owner_id: 'O-1',
      },
      {
        registration_id: 'R-2',
        person_id: 'P-2',
        campaign_id: 'PC-02',
        person_name: 'Vikram',
        campaign_name: 'Meta Burst B',
        owner_name: 'Nisha',
        registered_at: `2025-02-13T10:00:00${tz}`,
        owner_id: 'O-1',
      },
      {
        registration_id: 'R-3',
        person_id: 'P-3',
        campaign_id: 'PC-03',
        person_name: 'Kabir',
        campaign_name: 'Podcast Host Reads',
        owner_name: 'Riya',
        registered_at: `2025-02-15T10:00:00${tz}`,
        owner_id: 'O-2',
      },
    ],
    registrationHistory: [
      {
        history_id: 'H-1',
        registration_id: 'R-1',
        person_id: 'P-1',
        campaign_id: 'PC-01',
        person_name: 'Asha',
        campaign_name: 'Meta Burst A',
        owner_name: 'Nisha',
        effective_at: `2025-02-11T10:00:00${tz}`,
        status: 'confirmed',
        owner_id: 'O-1',
      },
      {
        history_id: 'H-2',
        registration_id: 'R-2',
        person_id: 'P-2',
        campaign_id: 'PC-02',
        person_name: 'Vikram',
        campaign_name: 'Meta Burst B',
        owner_name: 'Nisha',
        effective_at: `2025-02-13T10:00:00${tz}`,
        status: 'confirmed',
        owner_id: 'O-1',
      },
      {
        history_id: 'H-3',
        registration_id: 'R-3',
        person_id: 'P-3',
        campaign_id: 'PC-03',
        person_name: 'Kabir',
        campaign_name: 'Podcast Host Reads',
        owner_name: 'Riya',
        effective_at: `2025-02-15T10:00:00${tz}`,
        status: 'confirmed',
        owner_id: 'O-2',
      },
    ],
    checkIns: [
      {
        event_id: 'C-1',
        person_id: 'P-1',
        registration_id: 'R-1',
        campaign_id: 'PC-01',
        person_name: 'Asha',
        campaign_name: 'Meta Burst A',
        owner_name: 'Nisha',
        occurred_at: `2025-03-08T10:00:00${tz}`,
        result: 'admitted',
        verification: 'verified',
        source: 'gate',
        owner_id: 'O-1',
      },
      {
        event_id: 'C-2',
        person_id: 'P-2',
        registration_id: 'R-2',
        campaign_id: 'PC-02',
        person_name: 'Vikram',
        campaign_name: 'Meta Burst B',
        owner_name: 'Nisha',
        occurred_at: `2025-03-08T10:05:00${tz}`,
        result: 'admitted',
        verification: 'verified',
        source: 'gate',
        owner_id: 'O-1',
      },
      {
        event_id: 'C-3',
        person_id: 'P-3',
        registration_id: 'R-3',
        campaign_id: 'PC-03',
        person_name: 'Kabir',
        campaign_name: 'Podcast Host Reads',
        owner_name: 'Riya',
        occurred_at: `2025-03-09T10:00:00${tz}`,
        result: 'admitted',
        verification: 'verified',
        source: 'gate',
        owner_id: 'O-2',
      },
      {
        event_id: 'C-WK',
        person_id: 'P-WK',
        registration_id: null,
        campaign_id: null,
        person_name: 'Walkin Guest',
        campaign_name: '',
        owner_name: 'Gate',
        occurred_at: `2025-03-08T11:05:00${tz}`,
        result: 'admitted',
        verification: 'verified',
        source: 'walk-in',
        owner_id: 'O-9',
      },
    ],
    deduplicationReport: [],
    warnings: [],
    extraSheets: [],
  };
}

test('D01 & D02: Protected original workbook loads 9 operational sheets and reproduces exact end-of-history baseline', () => {
  invalidateAnalyticsCache();
  assert.equal(Object.keys(REQUIRED_SHEETS).length, 9);
  assert.equal(PROTECTED_ORIGINAL_DATASET.campaigns.length, 7);
  assert.equal(PROTECTED_ORIGINAL_DATASET.isProtectedOriginal, true);
  assert.equal(PROTECTED_ORIGINAL_DATASET.isReadOnly, true);

  const baseline = computeHistoricalSnapshot(PROTECTED_ORIGINAL_DATASET, '2025-04-20');
  assert.equal(baseline.campaignIdentifiedExternalPeople, 3_500);
  assert.equal(baseline.uniqueRegisteredExternalPeople, 2_800);
  assert.equal(baseline.currentlyConfirmedExternalPeople, 2_500);
  assert.equal(baseline.registeredVerifiedAttendees, 1_925);
  assert.equal(baseline.walkInVerifiedAttendees, 125);
  assert.equal(baseline.totalUniqueExternalAttendees, 2_050);
  assert.equal(baseline.netMarketingSpendInr, 274_000);
  assert.equal(baseline.currentlyWaitlistedExternalPeople, 88);
  assert.equal(baseline.currentlyCancelledExternalPeople, 183);
  assert.equal(baseline.currentlyInterestedExternalPeople, 29);
});

test('D03: Duplicate activity/history/check-in rows deduplicate cleanly (483->481, 5911->5907, 3390->3370)', () => {
  const wbBuffer = exportDatasetToXlsxBuffer(PROTECTED_ORIGINAL_DATASET, { includeReadMe: true });
  const wb = XLSX.read(wbBuffer, { type: 'array' });

  // Inject exact duplicate rows matching original workbook counts: +2 Daily Marketing, +4 History, +20 Check-ins
  const injectDuplicates = (sheetName: string, count: number) => {
    const ws = wb.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: null });
    for (let i = 0; i < count; i++) {
      rows.push({ ...rows[i] });
    }
    wb.Sheets[sheetName] = XLSX.utils.json_to_sheet(rows);
  };

  injectDuplicates('Daily Marketing', 2);
  injectDuplicates('Registration History', 4);
  injectDuplicates('Check-ins', 20);

  const out = new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
  const staged = parseAndValidateWorkbook(out, 'Attendee Dataset.xlsx');

  assert.equal(staged.valid, true, JSON.stringify(staged.criticalErrors));
  const dailyStat = staged.deduplicationReport.find((s) => s.sheet === 'Daily Marketing')!;
  const histStat = staged.deduplicationReport.find((s) => s.sheet === 'Registration History')!;
  const chkStat = staged.deduplicationReport.find((s) => s.sheet === 'Check-ins')!;

  assert.equal(dailyStat.rawCount, 483);
  assert.equal(dailyStat.uniqueCount, 481);
  assert.equal(dailyStat.duplicatesRemoved, 2);

  assert.equal(histStat.rawCount, 5_911);
  assert.equal(histStat.uniqueCount, 5_907);
  assert.equal(histStat.duplicatesRemoved, 4);

  assert.equal(chkStat.rawCount, 3_390);
  assert.equal(chkStat.uniqueCount, 3_370);
  assert.equal(chkStat.duplicatesRemoved, 20);

  const parsedMetrics = computeHistoricalSnapshot(staged.stagedDataset!, '2025-04-20');
  assert.equal(parsedMetrics.totalUniqueExternalAttendees, 2_050);
  assert.equal(parsedMetrics.netMarketingSpendInr, 274_000);
});

test('D04 & D05: As-of dates 14 Mar vs 15 Mar resolve target versions and pre-event snapshot excludes future attendance/status', () => {
  const mar14 = computeHistoricalSnapshot(PROTECTED_ORIGINAL_DATASET, '2025-03-14');
  assert.ok(mar14.activeTarget);
  assert.equal(mar14.activeTarget.marketing_budget_inr, 240_000);
  assert.equal(mar14.activeTarget.unique_external_visitors_goal, 1_800);
  assert.equal(mar14.totalUniqueExternalAttendees, 0);

  const mar15 = computeHistoricalSnapshot(PROTECTED_ORIGINAL_DATASET, '2025-03-15');
  assert.ok(mar15.activeTarget);
  assert.equal(mar15.activeTarget.marketing_budget_inr, 300_000);
  assert.equal(mar15.activeTarget.unique_external_visitors_goal, 2_200);
  assert.equal(mar15.totalUniqueExternalAttendees, 0);

  // Pre-event snapshot (11 Apr 2025) includes registrations/spend up to Apr 11, zero event attendance yet
  const preEvent = computeHistoricalSnapshot(PROTECTED_ORIGINAL_DATASET, '2025-04-11');
  assert.equal(preEvent.totalUniqueExternalAttendees, 0);
  assert.equal(preEvent.registeredVerifiedAttendees, 0);
  assert.equal(preEvent.walkInVerifiedAttendees, 0);
  assert.equal(preEvent.currentlyConfirmedExternalPeople, 2_500);
  // Pre-target date (14 Jan 2025) returns unavailable target rather than leaking later version
  const beforeStart = computeHistoricalSnapshot(PROTECTED_ORIGINAL_DATASET, '2025-01-14');
  assert.equal(beforeStart.activeTarget, null);
  assert.ok(beforeStart.targetAvailabilityReason);
});

test('D06: Repeated scans, denied-then-admitted, internal/staff/test exclusion, and verified walk-ins work accurately', () => {
  const baseline = computeHistoricalSnapshot(PROTECTED_ORIGINAL_DATASET, '2025-04-20');
  assert.equal(baseline.internalOrStaffPeopleExcluded, 60);
  assert.ok(baseline.resolvedDeniedThenAdmittedCount > 0);
  assert.equal(baseline.finalDeniedWithoutAdmittedCount, 30);
  const c01 = baseline.channels.find((c) => c.channelId === 'C01')!;
  assert.equal(c01.gateLosses, 60);
  assert.equal(baseline.registeredVerifiedAttendees, 1_925);
  assert.equal(baseline.walkInVerifiedAttendees, 125);
  assert.equal(baseline.totalUniqueExternalAttendees, 2_050);
});

test('D07, D08 & D09: Alternative workbook, multiple campaigns in one channel, new channel, zero-spend guard, reordered columns & blank rows', () => {
  const custom = makeCustomWorkbookDataset({ includeZeroSpendChannel: true });
  const buf = exportDatasetToXlsxBuffer(custom, {
    includeReadMe: true,
    extraSheets: { 'Sponsor Notes': [{ sponsor: 'Acme', tier: 'Gold' }] },
    reverseColumns: true,
    insertBlankRows: true,
  });

  const staged = parseAndValidateWorkbook(buf, 'pune_reordered.xlsx');
  assert.equal(staged.valid, true, JSON.stringify(staged.criticalErrors));
  assert.equal(staged.campaignCount, 4);
  assert.equal(staged.channelCount, 3); // Paid Social (2 campaigns), Campus Radio & Podcasts (new), Faculty Mailer (zero-spend)
  assert.ok(staged.extraSheets.includes('Sponsor Notes'));

  const metrics = computeHistoricalSnapshot(staged.stagedDataset!);
  assert.equal(metrics.netMarketingSpendInr, 60_000);
  assert.equal(metrics.registeredVerifiedAttendees, 3);
  assert.equal(metrics.walkInVerifiedAttendees, 1);
  assert.equal(metrics.totalUniqueExternalAttendees, 4);

  const paidSocial = metrics.channels.find((c) => c.channelName === 'Paid Social')!;
  assert.equal(paidSocial.campaignIds.length, 2);
  assert.equal(paidSocial.spendInr, 40_000);
  assert.equal(paidSocial.identifiedExternalPeople, 2);
  assert.equal(paidSocial.verifiedRegisteredAttendees, 2);

  // Zero-spend channel surfaces unsupported reason in simulator without fabricating curve
  const derived = deriveBenchmarkDataset(staged.stagedDataset!);
  assert.equal(derived.channels.length, 3);
  const simCheck = computeScenarioDashboard({
    mode: 'plan_2026',
    dataset: derived,
    channelBudgets: Object.fromEntries(derived.channels.map((c) => [c.id, c.histSpend])),
    tasks: [],
  });
  assert.ok(simCheck.summary.unsupportedReasons.some((r) => r.includes('Faculty Mailer')));

  // When all channels have positive spend, simulator optimises dynamically for arbitrary channel count
  const customPositive = makeCustomWorkbookDataset({ includeZeroSpendChannel: false });
  const derivedPos = deriveBenchmarkDataset(customPositive);
  const initialPos = createSolvedInitialState(derivedPos);
  const simPos = computeScenarioDashboard({
    mode: 'plan_2026',
    dataset: derivedPos,
    channelBudgets: initialPos.channelBudgets,
    budgetSettings: initialPos.budgetSettings,
    operationalAssumptions: initialPos.operationalAssumptions,
    tasks: [],
  });
  assert.equal(simPos.channels.length, 2);
  assert.equal(simPos.optimisation.feasible, true);
});

test('D10, D11, D12 & D13: Validation errors, conflicting duplicates, broken references, unsupported currency, and negative spend credit', () => {
  // D10: Missing required column
  const custom = makeCustomWorkbookDataset({ includeNegativeCredit: true });
  const validBuf = exportDatasetToXlsxBuffer(custom);
  const wbMissingCol = XLSX.read(validBuf, { type: 'array' });
  const campRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wbMissingCol.Sheets.Campaigns);
  for (const r of campRows) delete r.channel;
  wbMissingCol.Sheets.Campaigns = XLSX.utils.json_to_sheet(campRows);
  const stagedMissing = parseAndValidateWorkbook(
    new Uint8Array(XLSX.write(wbMissingCol, { type: 'array', bookType: 'xlsx' })),
    'missing_col.xlsx'
  );
  assert.equal(stagedMissing.valid, false);
  assert.ok(stagedMissing.criticalErrors.some((e) => e.sheet === 'Campaigns' && e.column === 'channel'));

  // Unsupported non-INR currency rejected explicitly
  const usdDataset = makeCustomWorkbookDataset({ currency: 'USD' });
  const stagedUsd = parseAndValidateWorkbook(exportDatasetToXlsxBuffer(usdDataset), 'usd.xlsx');
  assert.equal(stagedUsd.valid, false);
  assert.ok(stagedUsd.criticalErrors.some((e) => e.column === 'currency'));

  // D11: Conflicting duplicate stable ID rejected (never silently overwritten)
  const wbConflict = XLSX.read(validBuf, { type: 'array' });
  const dmRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
    wbConflict.Sheets['Daily Marketing']
  );
  dmRows.push({ ...dmRows[0], marketing_spend_inr: 999_999 });
  wbConflict.Sheets['Daily Marketing'] = XLSX.utils.json_to_sheet(dmRows);
  const stagedConflict = parseAndValidateWorkbook(
    new Uint8Array(XLSX.write(wbConflict, { type: 'array', bookType: 'xlsx' })),
    'conflict.xlsx'
  );
  assert.equal(stagedConflict.valid, false);
  assert.ok(
    stagedConflict.criticalErrors.some(
      (e) => e.sheet === 'Daily Marketing' && e.recordId === 'DA-1'
    )
  );

  // D12: Broken required reference rejected while valid walk-in null accepted
  const wbBrokenRef = XLSX.read(validBuf, { type: 'array' });
  const chkRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wbBrokenRef.Sheets['Check-ins']);
  chkRows.push({
    ...chkRows[0],
    event_id: 'C-BAD',
    registration_id: 'REG-NONEXISTENT',
  });
  wbBrokenRef.Sheets['Check-ins'] = XLSX.utils.json_to_sheet(chkRows);
  const stagedBroken = parseAndValidateWorkbook(
    new Uint8Array(XLSX.write(wbBrokenRef, { type: 'array', bookType: 'xlsx' })),
    'broken_ref.xlsx'
  );
  assert.equal(stagedBroken.valid, false);
  assert.ok(
    stagedBroken.criticalErrors.some(
      (e) => e.sheet === 'Check-ins' && e.column === 'registration_id'
    )
  );

  // D13: Negative spend credit accepted and reflected on its posting date
  const stagedCredit = parseAndValidateWorkbook(validBuf, 'credit.xlsx');
  assert.equal(stagedCredit.valid, true, JSON.stringify(stagedCredit.criticalErrors));
  const beforeCredit = computeHistoricalSnapshot(stagedCredit.stagedDataset!, '2025-02-19');
  assert.equal(beforeCredit.netMarketingSpendInr, 60_000);
  const afterCredit = computeHistoricalSnapshot(stagedCredit.stagedDataset!, '2025-02-20');
  assert.equal(afterCredit.netMarketingSpendInr, 57_000);
});

test('D14, D15 & D16: Failure-safe import, cross-project isolation on switch, and reload persistence', async () => {
  const backend = createMemorySerializedBackend();
  const initialFoundation = createInitialDataFoundationSnapshot();
  await backend.write(initialFoundation);

  // D14: Simulated persistence failure leaves prior dataset intact
  backend.setFailOnWrite(true);
  const custom = makeCustomWorkbookDataset();
  const failRes = await persistAndActivateImportedDataset({
    backend,
    current: initialFoundation,
    imported: custom,
  });
  assert.equal(failRes.ok, false);
  assert.equal(failRes.snapshot.activeDatasetId, DEFAULT_BENCHMARK_DATASET.id);
  const loadedAfterFail = await loadDataFoundationSnapshot(backend);
  assert.equal(loadedAfterFail.activeDatasetId, DEFAULT_BENCHMARK_DATASET.id);
  assert.equal(Object.keys(loadedAfterFail.datasetsById).length, 1);

  // Successful persistence & reload (D16)
  backend.setFailOnWrite(false);
  const okRes = await persistAndActivateImportedDataset({
    backend,
    current: initialFoundation,
    imported: custom,
  });
  assert.equal(okRes.ok, true);
  assert.ok(backend.rawSizeBytes() > 1000);

  const reloadedFoundation = await loadDataFoundationSnapshot(backend);
  assert.equal(reloadedFoundation.activeDatasetId, 'custom_pune');
  assert.ok(reloadedFoundation.datasetsById[DEFAULT_BENCHMARK_DATASET.id]);
  assert.ok(reloadedFoundation.datasetsById.custom_pune);

  // D15: Switching projects preserves independent plans, budgets, tasks, and experiments
  let appState = createSolvedInitialState(DEFAULT_BENCHMARK_DATASET);
  appState.tasks.push({
    id: 'T-99',
    title: 'Original project only task',
    owner: 'Ops',
    dueDate: '2026-04-01',
    campaign: 'C01',
    status: 'To Do',
    impactNotes: '',
  });
  appState.budgetSettings = { ...appState.budgetSettings, haloPct: 14 };

  const customBench = deriveBenchmarkDataset(custom);
  appState = switchDatasetWorkspace(appState, customBench);
  assert.equal(appState.activeDatasetId, 'custom_pune');
  assert.equal(appState.tasks.length, 0);
  assert.equal(appState.budgetSettings.haloPct, 10);

  // Modify custom project state
  appState.tasks.push({
    id: 'T-01',
    title: 'Pune project task',
    owner: 'Riya',
    dueDate: '2026-04-05',
    campaign: 'PC-03',
    status: 'In Progress',
    impactNotes: '',
  });

  // Switch back to original -> restores original tasks & haloPct=14
  appState = switchDatasetWorkspace(appState, DEFAULT_BENCHMARK_DATASET);
  assert.equal(appState.activeDatasetId, DEFAULT_BENCHMARK_DATASET.id);
  assert.ok(appState.tasks.some((t) => t.id === 'T-99'));
  assert.ok(!appState.tasks.some((t) => t.title === 'Pune project task'));
  assert.equal(appState.budgetSettings.haloPct, 14);
});

test('D17, D18 & D21: Active campaign mutations recalculate active analytics without mutating historical or planning assumptions', () => {
  const active = createSimulatedActiveCampaign(DEFAULT_BENCHMARK_DATASET.id);
  const beforeActive = computeActiveCampaignSummary(active);
  const beforeHist = computeHistoricalSnapshot(PROTECTED_ORIGINAL_DATASET, '2025-04-20');

  assert.equal(beforeActive.isSimulated, true);
  assert.equal(beforeActive.provenance, 'simulated_active');

  // Mutate active campaign spend and add a new registration
  const spendRes = mutateActiveCampaign(active, {
    type: 'upsert_daily_marketing',
    record: {
      activity_id: 'SIM-ACT-NEW',
      campaign_id: active.campaigns[0].campaign_id,
      activity_date: '2026-03-22',
      impressions: 5000,
      clicks: 200,
      reported_reach: 3000,
      landing_page_sessions: 150,
      registration_starts: 40,
      marketing_spend_inr: 10_000,
      platform: active.campaigns[0].channel,
    },
  });
  assert.equal(spendRes.ok, true);

  const regRes = mutateActiveCampaign(spendRes.nextActive, {
    type: 'add_registration',
    person: {
      person_id: 'SIM-PER-EXTRA',
      person_name: 'Extra Sim Student',
      person_type: 'external',
      first_seen_at: '2026-03-22T11:00:00+05:30',
      first_touch_source: active.campaigns[0].channel,
      first_campaign_name: active.campaigns[0].campaign_name,
      first_campaign_id: active.campaigns[0].campaign_id,
      owner_name: 'Growth Team',
      owner_id: 'OWN-26-1',
    },
    registration: {
      registration_id: 'SIM-REG-EXTRA',
      person_id: 'SIM-PER-EXTRA',
      campaign_id: active.campaigns[0].campaign_id,
      person_name: 'Extra Sim Student',
      campaign_name: active.campaigns[0].campaign_name,
      owner_name: 'Growth Team',
      registered_at: '2026-03-22T12:00:00+05:30',
      owner_id: 'OWN-26-1',
    },
    initialStatus: 'confirmed',
  });
  assert.equal(regRes.ok, true);

  // Rejected invalid mutation leaves prior active state untouched
  const badMut = mutateActiveCampaign(regRes.nextActive, {
    type: 'upsert_daily_marketing',
    record: {
      activity_id: 'BAD-1',
      campaign_id: 'DOES_NOT_EXIST',
      activity_date: '2026-03-22',
      impressions: 0,
      clicks: 0,
      reported_reach: 0,
      landing_page_sessions: 0,
      registration_starts: 0,
      marketing_spend_inr: 500,
      platform: 'Meta',
    },
  });
  assert.equal(badMut.ok, false);
  assert.equal(badMut.nextActive, regRes.nextActive);

  const afterActive = computeActiveCampaignSummary(regRes.nextActive);
  assert.equal(afterActive.netMarketingSpendInr, beforeActive.netMarketingSpendInr + 10_000);
  assert.equal(
    afterActive.uniqueRegisteredExternalPeople,
    beforeActive.uniqueRegisteredExternalPeople + 1
  );

  // Historical baseline remains completely untouched
  const afterHist = computeHistoricalSnapshot(PROTECTED_ORIGINAL_DATASET, '2025-04-20');
  assert.equal(afterHist.netMarketingSpendInr, beforeHist.netMarketingSpendInr);
  assert.equal(
    afterHist.uniqueRegisteredExternalPeople,
    beforeHist.uniqueRegisteredExternalPeople
  );

  // D18: Changing planning assumption changes forecast, leaves historical records/metrics unchanged
  const state = createSolvedInitialState(DEFAULT_BENCHMARK_DATASET);
  const baseForecast = computeScenarioDashboard({
    mode: 'plan_2026',
    dataset: DEFAULT_BENCHMARK_DATASET,
    channelBudgets: state.channelBudgets,
    budgetSettings: state.budgetSettings,
    operationalAssumptions: state.operationalAssumptions,
    tasks: state.tasks,
  });
  const changedForecast = computeScenarioDashboard({
    mode: 'plan_2026',
    dataset: DEFAULT_BENCHMARK_DATASET,
    channelBudgets: state.channelBudgets,
    budgetSettings: state.budgetSettings,
    operationalAssumptions: {
      ...state.operationalAssumptions,
      walkIns: 175,
    },
    tasks: state.tasks,
  });
  assert.equal(
    Math.round((changedForecast.summary.attendees - baseForecast.summary.attendees) * 10) / 10,
    50
  );
  assert.equal(
    computeHistoricalSnapshot(PROTECTED_ORIGINAL_DATASET, '2025-04-20').totalUniqueExternalAttendees,
    2_050
  );
});

test('D19 & D20: Unfamiliar granular query combinations work and zero denominators return unavailable rather than 0% or Infinity', () => {
  const active = createSimulatedActiveCampaign(DEFAULT_BENCHMARK_DATASET.id);
  const queryRes = queryGranularRecords({
    historical: PROTECTED_ORIGINAL_DATASET,
    active,
    filter: {
      scope: 'historical',
      startDate: '2025-02-01',
      endDate: '2025-02-28',
      channel: 'Paid Social',
      personType: 'external',
      eventType: 'registration_start',
    },
  });

  assert.equal(queryRes.scope, 'historical');
  assert.equal(queryRes.provenance, 'supplied_historical_synthetic');
  assert.equal(queryRes.isSimulated, false);
  assert.ok(queryRes.dailyMarketingRows.length > 0);
  assert.ok(queryRes.peopleRows.length > 0);
  assert.ok(queryRes.engagementRows.length > 0);
  assert.ok(queryRes.engagementRows.every((e) => e.event_type === 'registration_start'));

  // D20: Empty window / zero denominator yields unavailable with reason (not 0% or Infinity)
  const emptyWindow = queryGranularRecords({
    historical: PROTECTED_ORIGINAL_DATASET,
    active,
    filter: {
      scope: 'historical',
      startDate: '2024-01-01',
      endDate: '2024-01-31',
      channel: 'Paid Social',
    },
  });
  assert.equal(emptyWindow.aggregates.uniquePeopleCount, 0);
  assert.equal(emptyWindow.aggregates.leadToEngagementRatePct.status, 'unavailable');
  assert.equal(emptyWindow.aggregates.leadToEngagementRatePct.value, null);
  assert.ok(emptyWindow.aggregates.leadToEngagementRatePct.reason);

  const zeroAttSnapshot = computeHistoricalSnapshot(PROTECTED_ORIGINAL_DATASET, '2025-04-11');
  assert.equal(zeroAttSnapshot.blendedCpaInr.status, 'unavailable');
  assert.equal(zeroAttSnapshot.blendedCpaInr.value, null);
});
