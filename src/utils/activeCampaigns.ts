import type {
  ActiveCampaignAggregateRecord,
  ActiveCampaignDataset,
  ActiveCampaignMeta,
  ActiveCampaignStatus,
  DataProvenance,
  EventStage,
  HistoricalInsight,
  HistoricalTrendPoint,
  HistoricalTrendSeries,
  RateMetric,
  TrendGranularity,
  TrendMetricKey,
  TrendSeriesMode,
} from '../types/dataFoundation';
import type {
  CampaignRecordSnapshot,
  ChannelBenchmark,
  Experiment,
} from '../types/growth';
import { invalidateAnalyticsCache } from './dataAnalytics';
import { detectEventStage, makeRateMetric } from './historicalAnalytics';
import { extractLocalDateInTimeZone } from './workbookParser';

/**
 * Computes a rate metric while keeping missing (`null`) inputs distinct from explicit `0`.
 */
function makeNullableRateMetric(
  numerator: number | null,
  denominator: number | null,
  scale: number,
  missingNumeratorReason: string,
  invalidDenominatorReason: string
): RateMetric {
  if (numerator === null) {
    return {
      numerator: 0,
      denominator: denominator !== null && Number.isFinite(denominator) ? denominator : 0,
      value: null,
      status: 'unavailable',
      reason: missingNumeratorReason,
    };
  }
  if (denominator === null || !Number.isFinite(denominator) || denominator <= 0) {
    return {
      numerator,
      denominator: denominator !== null && Number.isFinite(denominator) ? denominator : 0,
      value: null,
      status: 'unavailable',
      reason: invalidDenominatorReason,
    };
  }
  return makeRateMetric(numerator, denominator, scale, invalidDenominatorReason);
}

export interface ActiveCampaignRow {
  campaignId: string;
  campaignName: string;
  channel: string;
  ownerName: string;
  ownerId: string;
  startDate: string;
  deadline: string;
  status: ActiveCampaignStatus;
  audience: string;
  objective: string;
  plannedBudgetInr: number;
  actualSpendInr: number;
  remainingBudgetInr: number;
  isOverspent: boolean;
  impressions: number | null;
  clicks: number | null;
  reportedReachSum: number | null;
  ctrPct: RateMetric;
  identifiedLeads: number | null;
  registrations: number | null;
  currentConfirmed: number | null;
  confirmedSnapshotDate: string | null;
  confirmedSnapshotStale: boolean;
  verifiedAttendees: number | null;
  cplInr: RateMetric;
  cprInr: RateMetric;
  cpaInr: RateMetric;
  leadToRegPct: RateMetric;
  regToConfirmPct: RateMetric;
  confirmToAttendPct: RateMetric;
  registrationTarget: number | null;
  registrationProgressPct: RateMetric;
  attendanceTarget: number | null;
  attendanceProgressPct: RateMetric;
  sourceGrain: 'aggregate_only' | 'granular' | 'mixed' | 'none';
  provenanceLabel: string;
  observationsCount: number;
  limitations: string[];
}

export interface ActiveChannelRollupRow {
  channelName: string;
  campaignCount: number;
  plannedBudgetInr: number;
  actualSpendInr: number;
  remainingBudgetInr: number;
  identifiedLeads: number;
  registrations: number;
  currentConfirmed: number;
  verifiedAttendees: number | null;
  impressions: number;
  clicks: number;
  ctrPct: RateMetric;
  cplInr: RateMetric;
  cprInr: RateMetric;
  cpaInr: RateMetric;
}

export interface ActiveCampaignOverviewResult {
  projectId: string;
  eventName: string;
  timezone: string;
  asOfDate: string;
  eventStartDate: string;
  eventEndDate: string;
  eventStage: EventStage;
  provenance: Extract<DataProvenance, 'simulated_active' | 'user_observed'>;
  isSimulated: boolean;
  rows: ActiveCampaignRow[];
  channels: ActiveChannelRollupRow[];
  totals: {
    plannedBudgetInr: number;
    actualSpendInr: number;
    remainingBudgetInr: number;
    isOverspent: boolean;
    identifiedLeads: number;
    registrations: number;
    currentConfirmed: number;
    verifiedAttendees: number | null;
    impressions: number;
    clicks: number;
    reportedReachSum: number;
    ctrPct: RateMetric;
    cplInr: RateMetric;
    cprInr: RateMetric;
    cpaInr: RateMetric;
    leadToRegPct: RateMetric;
    registrationTargetTotal: number | null;
    registrationProgressPct: RateMetric;
    attendanceTargetTotal: number | null;
    attendanceProgressPct: RateMetric;
  };
  planVsActiveBudgetDiffs: {
    channelName: string;
    simulatorPlannedInr: number;
    activeCampaignPlannedInr: number;
    diffInr: number;
  }[];
  warnings: string[];
}

const VALID_STATUSES: ActiveCampaignStatus[] = [
  'Planned',
  'Running',
  'Paused',
  'Completed',
];

export function isValidYmdDate(dateStr: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function parseNonNegInt(
  val: number | null | undefined,
  label: string
): { ok: true; value: number | null } | { ok: false; error: string } {
  if (val === null || val === undefined) return { ok: true, value: null };
  if (!Number.isFinite(val) || !Number.isInteger(val) || val < 0) {
    return { ok: false, error: `${label} must be a non-negative integer.` };
  }
  return { ok: true, value: val };
}

export interface ActiveCampaignInput {
  campaignName: string;
  channel: string;
  ownerName: string;
  startDate?: string;
  deadline?: string;
  status: ActiveCampaignStatus;
  plannedBudgetInr: number;
  registrationTarget: number | null;
  attendanceTarget: number | null;
  audience?: string;
  objective?: string;
}

export function createActiveCampaign(
  active: ActiveCampaignDataset,
  input: ActiveCampaignInput
): {
  ok: boolean;
  error?: string;
  nextActive: ActiveCampaignDataset;
  createdCampaign?: ActiveCampaignMeta;
} {
  const name = input.campaignName.trim();
  const channel = input.channel.trim();
  const owner = input.ownerName.trim();
  if (!name) return { ok: false, error: 'Campaign name is required.', nextActive: active };
  if (!channel) return { ok: false, error: 'Channel is required.', nextActive: active };
  if (!owner) return { ok: false, error: 'Owner is required.', nextActive: active };
  if (!VALID_STATUSES.includes(input.status)) {
    return { ok: false, error: 'Invalid campaign status.', nextActive: active };
  }
  if (!Number.isFinite(input.plannedBudgetInr) || input.plannedBudgetInr < 0) {
    return {
      ok: false,
      error: 'Planned budget must be a non-negative finite amount.',
      nextActive: active,
    };
  }
  const regTgt = parseNonNegInt(input.registrationTarget, 'Registration target');
  if (!regTgt.ok) return { ok: false, error: regTgt.error, nextActive: active };
  const attTgt = parseNonNegInt(input.attendanceTarget, 'Attendance target');
  if (!attTgt.ok) return { ok: false, error: attTgt.error, nextActive: active };

  const startStr = input.startDate?.trim() ?? '';
  const deadlineStr = input.deadline?.trim() ?? '';
  if (startStr && !isValidYmdDate(startStr)) {
    return { ok: false, error: 'Start date must be a valid YYYY-MM-DD date.', nextActive: active };
  }
  if (deadlineStr && !isValidYmdDate(deadlineStr)) {
    return { ok: false, error: 'Deadline must be a valid YYYY-MM-DD date.', nextActive: active };
  }
  if (startStr && deadlineStr && startStr > deadlineStr) {
    return {
      ok: false,
      error: 'Start date must be on or before deadline.',
      nextActive: active,
    };
  }

  const maxNum = active.campaigns.reduce((max, c) => {
    const match = /(\d+)$/.exec(c.campaign_id);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  const nextId = `ACT-CMP-${String(maxNum + 1).padStart(2, '0')}`;
  const tzOffset = '+05:30';
  const nowIso = new Date().toISOString();

  const created: ActiveCampaignMeta = {
    campaign_id: nextId,
    campaign_name: name,
    channel,
    target_audience: input.audience?.trim() || 'Target audience',
    objective: input.objective?.trim() || 'Registrations & Verified Attendance',
    owner_name: owner,
    created_at: nowIso,
    planned_start_at: startStr ? `${startStr}T00:00:00${tzOffset}` : '',
    planned_end_at: deadlineStr ? `${deadlineStr}T23:59:59${tzOffset}` : '',
    owner_id: `OWN-${String(maxNum + 1).padStart(2, '0')}`,
    status: input.status,
    planned_budget_inr: input.plannedBudgetInr,
    registration_target: regTgt.value,
    attendance_target: attTgt.value,
  };

  const nextActive: ActiveCampaignDataset = {
    ...active,
    updatedAt: nowIso,
    campaigns: [...active.campaigns, created],
  };
  invalidateAnalyticsCache(active.projectId);
  return { ok: true, nextActive, createdCampaign: created };
}

export function updateActiveCampaign(
  active: ActiveCampaignDataset,
  campaignId: string,
  patch: Partial<ActiveCampaignInput>
): { ok: boolean; error?: string; nextActive: ActiveCampaignDataset } {
  const existing = active.campaigns.find((c) => c.campaign_id === campaignId);
  if (!existing) {
    return { ok: false, error: `Campaign "${campaignId}" not found.`, nextActive: active };
  }

  const tz = active.timezone || 'Asia/Kolkata';
  const nextName =
    patch.campaignName !== undefined ? patch.campaignName.trim() : existing.campaign_name;
  const nextChannel =
    patch.channel !== undefined ? patch.channel.trim() : existing.channel;
  const nextOwner =
    patch.ownerName !== undefined ? patch.ownerName.trim() : existing.owner_name;
  const nextStatus = patch.status ?? existing.status ?? 'Planned';
  const nextBudget =
    patch.plannedBudgetInr !== undefined
      ? patch.plannedBudgetInr
      : existing.planned_budget_inr ?? 0;

  if (!nextName) return { ok: false, error: 'Campaign name is required.', nextActive: active };
  if (!nextChannel) return { ok: false, error: 'Channel is required.', nextActive: active };
  if (!nextOwner) return { ok: false, error: 'Owner is required.', nextActive: active };
  if (!VALID_STATUSES.includes(nextStatus)) {
    return { ok: false, error: 'Invalid campaign status.', nextActive: active };
  }
  if (!Number.isFinite(nextBudget) || nextBudget < 0) {
    return {
      ok: false,
      error: 'Planned budget must be a non-negative finite amount.',
      nextActive: active,
    };
  }

  const regTgt =
    patch.registrationTarget !== undefined
      ? parseNonNegInt(patch.registrationTarget, 'Registration target')
      : { ok: true as const, value: existing.registration_target ?? null };
  if (!regTgt.ok) return { ok: false, error: regTgt.error, nextActive: active };

  const attTgt =
    patch.attendanceTarget !== undefined
      ? parseNonNegInt(patch.attendanceTarget, 'Attendance target')
      : { ok: true as const, value: existing.attendance_target ?? null };
  if (!attTgt.ok) return { ok: false, error: attTgt.error, nextActive: active };

  const existingStart = existing.planned_start_at
    ? extractLocalDateInTimeZone(existing.planned_start_at, tz)
    : '';
  const existingDeadline = existing.planned_end_at
    ? extractLocalDateInTimeZone(existing.planned_end_at, tz)
    : '';
  const nextStart = patch.startDate !== undefined ? patch.startDate.trim() : existingStart;
  const nextDeadline = patch.deadline !== undefined ? patch.deadline.trim() : existingDeadline;

  if (nextStart && !isValidYmdDate(nextStart)) {
    return { ok: false, error: 'Start date must be a valid YYYY-MM-DD date.', nextActive: active };
  }
  if (nextDeadline && !isValidYmdDate(nextDeadline)) {
    return { ok: false, error: 'Deadline must be a valid YYYY-MM-DD date.', nextActive: active };
  }
  if (nextStart && nextDeadline && nextStart > nextDeadline) {
    return {
      ok: false,
      error: 'Start date must be on or before deadline.',
      nextActive: active,
    };
  }

  const tzOffset = '+05:30';
  const nowIso = new Date().toISOString();
  const nextCampaigns = active.campaigns.map((c) =>
    c.campaign_id === campaignId
      ? {
          ...c,
          campaign_name: nextName,
          channel: nextChannel,
          owner_name: nextOwner,
          status: nextStatus,
          planned_budget_inr: nextBudget,
          registration_target: regTgt.value,
          attendance_target: attTgt.value,
          target_audience:
            patch.audience !== undefined ? patch.audience.trim() : c.target_audience,
          objective:
            patch.objective !== undefined ? patch.objective.trim() : c.objective,
          planned_start_at: nextStart ? `${nextStart}T00:00:00${tzOffset}` : '',
          planned_end_at: nextDeadline ? `${nextDeadline}T23:59:59${tzOffset}` : '',
        }
      : c
  );

  const nextActive: ActiveCampaignDataset = {
    ...active,
    updatedAt: nowIso,
    campaigns: nextCampaigns,
  };
  invalidateAnalyticsCache(active.projectId);
  return { ok: true, nextActive };
}

export interface ActiveObservationInput {
  campaignId: string;
  reportingDate: string;
  netSpendInr: number | null;
  impressions: number | null;
  clicks: number | null;
  reportedReach: number | null;
  newLeads: number | null;
  newRegistrations: number | null;
  confirmedCountEod: number | null;
  newVerifiedAttendees: number | null;
  provenance?: Extract<DataProvenance, 'simulated_active' | 'user_observed'>;
  sourceNote?: string;
  mergeExisting?: boolean;
}

export function upsertActiveCampaignObservation(
  active: ActiveCampaignDataset,
  input: ActiveObservationInput
): { ok: boolean; error?: string; warning?: string; nextActive: ActiveCampaignDataset } {
  const campaign = active.campaigns.find((c) => c.campaign_id === input.campaignId);
  if (!campaign) {
    return {
      ok: false,
      error: `Campaign "${input.campaignId}" not found.`,
      nextActive: active,
    };
  }
  const reportingDate = input.reportingDate.trim();
  if (!isValidYmdDate(reportingDate)) {
    return {
      ok: false,
      error: 'Reporting date must be a valid YYYY-MM-DD date in event timezone.',
      nextActive: active,
    };
  }

  if (input.netSpendInr !== null && !Number.isFinite(input.netSpendInr)) {
    return {
      ok: false,
      error: 'Net spend must be a finite number (negative credits allowed).',
      nextActive: active,
    };
  }

  const impCheck = parseNonNegInt(input.impressions, 'Impressions');
  if (!impCheck.ok) return { ok: false, error: impCheck.error, nextActive: active };
  const clicksCheck = parseNonNegInt(input.clicks, 'Clicks');
  if (!clicksCheck.ok) return { ok: false, error: clicksCheck.error, nextActive: active };
  const reachCheck = parseNonNegInt(input.reportedReach, 'Reported reach');
  if (!reachCheck.ok) return { ok: false, error: reachCheck.error, nextActive: active };
  const leadsCheck = parseNonNegInt(input.newLeads, 'New identified leads');
  if (!leadsCheck.ok) return { ok: false, error: leadsCheck.error, nextActive: active };
  const regsCheck = parseNonNegInt(input.newRegistrations, 'New registrations');
  if (!regsCheck.ok) return { ok: false, error: regsCheck.error, nextActive: active };
  const confCheck = parseNonNegInt(input.confirmedCountEod, 'Confirmed count at end of day');
  if (!confCheck.ok) return { ok: false, error: confCheck.error, nextActive: active };
  const attCheck = parseNonNegInt(input.newVerifiedAttendees, 'New verified attendees');
  if (!attCheck.ok) return { ok: false, error: attCheck.error, nextActive: active };

  const hasAnyValue =
    input.netSpendInr !== null ||
    impCheck.value !== null ||
    clicksCheck.value !== null ||
    reachCheck.value !== null ||
    leadsCheck.value !== null ||
    regsCheck.value !== null ||
    confCheck.value !== null ||
    attCheck.value !== null;

  if (!hasAnyValue) {
    return {
      ok: false,
      error: 'Provide at least one observation value before saving.',
      nextActive: active,
    };
  }

  const nowIso = new Date().toISOString();
  const provenance = input.provenance ?? 'user_observed';
  const existingAgg = active.aggregateRecords ?? [];
  const prevRecord = existingAgg.find(
    (r) => r.campaign_id === input.campaignId && r.reporting_date === reportingDate
  );
  const shouldMerge = input.mergeExisting !== false && prevRecord !== undefined;

  const record: ActiveCampaignAggregateRecord = {
    campaign_id: input.campaignId,
    reporting_date: reportingDate,
    net_spend_inr:
      input.netSpendInr !== null
        ? input.netSpendInr
        : shouldMerge
        ? prevRecord.net_spend_inr
        : null,
    impressions:
      impCheck.value !== null ? impCheck.value : shouldMerge ? prevRecord.impressions : null,
    clicks: clicksCheck.value !== null ? clicksCheck.value : shouldMerge ? prevRecord.clicks : null,
    reported_reach:
      reachCheck.value !== null ? reachCheck.value : shouldMerge ? prevRecord.reported_reach : null,
    new_leads:
      leadsCheck.value !== null ? leadsCheck.value : shouldMerge ? prevRecord.new_leads : null,
    new_registrations:
      regsCheck.value !== null ? regsCheck.value : shouldMerge ? prevRecord.new_registrations : null,
    confirmed_count_eod:
      confCheck.value !== null
        ? confCheck.value
        : shouldMerge
        ? prevRecord.confirmed_count_eod
        : null,
    new_verified_attendees:
      attCheck.value !== null
        ? attCheck.value
        : shouldMerge
        ? prevRecord.new_verified_attendees
        : null,
    provenance,
    source_note: input.sourceNote?.trim() || (shouldMerge ? prevRecord.source_note : undefined),
    updated_at: nowIso,
  };

  const filteredAgg = existingAgg.filter(
    (r) => !(r.campaign_id === input.campaignId && r.reporting_date === reportingDate)
  );
  const nextAgg = [...filteredAgg, record].sort((a, b) =>
    a.reporting_date === b.reporting_date
      ? a.campaign_id.localeCompare(b.campaign_id)
      : a.reporting_date.localeCompare(b.reporting_date)
  );

  // Cumulative cohort consistency checks on consistently tracked campaigns (§3.2)
  const campRecords = nextAgg.filter((r) => r.campaign_id === input.campaignId);
  const allHaveLeadsAndRegs =
    campRecords.length > 0 &&
    campRecords.every((r) => r.new_leads !== null && r.new_registrations !== null);

  let warning: string | undefined;
  if (allHaveLeadsAndRegs) {
    let cumLeads = 0;
    let cumRegs = 0;
    for (const r of campRecords) {
      cumLeads += r.new_leads ?? 0;
      cumRegs += r.new_registrations ?? 0;
      if (cumRegs > cumLeads) {
        return {
          ok: false,
          error: `Cumulative unique registrations (${cumRegs}) exceed cumulative unique leads (${cumLeads}) as of ${r.reporting_date} for a consistently tracked cohort.`,
          nextActive: active,
        };
      }
      if (r.confirmed_count_eod !== null && r.confirmed_count_eod > cumRegs) {
        return {
          ok: false,
          error: `End-of-day confirmed count (${r.confirmed_count_eod}) exceeds cumulative registrations (${cumRegs}) as of ${r.reporting_date}.`,
          nextActive: active,
        };
      }
    }
  } else if (
    campRecords.some((r) => r.new_leads === null || r.new_registrations === null)
  ) {
    warning =
      'Lead or registration counts are partially missing across dates; cohort coverage differs so cumulative conversion should be interpreted with caution.';
  }

  const allSimulated =
    nextAgg.every((r) => r.provenance === 'simulated_active') &&
    active.dailyMarketing.every((r) => r.provenance === 'simulated_active');

  const nextActive: ActiveCampaignDataset = {
    ...active,
    provenance: allSimulated ? 'simulated_active' : 'user_observed',
    isSimulated: allSimulated,
    updatedAt: nowIso,
    aggregateRecords: nextAgg,
  };
  invalidateAnalyticsCache(active.projectId);
  return { ok: true, warning, nextActive };
}

export function computeActiveCampaignOverview(
  active: ActiveCampaignDataset,
  options?: {
    asOfDate?: string;
    selectedChannel?: string | null;
    simulatorChannelBudgets?: Record<string, number>;
    simulatorChannels?: ChannelBenchmark[];
  }
): ActiveCampaignOverviewResult {
  const tz = active.timezone || 'Asia/Kolkata';
  const aggAll = active.aggregateRecords ?? [];
  const allDates = [
    ...aggAll.map((r) => r.reporting_date),
    ...active.dailyMarketing.map((d) => d.activity_date),
  ];
  const maxDate = allDates.reduce((m, d) => (d > m ? d : m), '') || '2026-03-31';
  const asOfDate = options?.asOfDate
    ? extractLocalDateInTimeZone(options.asOfDate, tz)
    : maxDate;

  const eventStartDate = active.eventStartsAt
    ? extractLocalDateInTimeZone(active.eventStartsAt, tz)
    : '2026-04-18';
  const eventEndDate = active.eventEndsAt
    ? extractLocalDateInTimeZone(active.eventEndsAt, tz)
    : '2026-04-19';
  const eventStage = detectEventStage(asOfDate, eventStartDate, eventEndDate);

  const aggFiltered = aggAll.filter((r) => r.reporting_date <= asOfDate);
  const aggSpendKeys = new Set(
    aggFiltered.filter((r) => r.net_spend_inr !== null).map((r) => `${r.campaign_id}::${r.reporting_date}`)
  );
  const aggImpKeys = new Set(
    aggFiltered.filter((r) => r.impressions !== null).map((r) => `${r.campaign_id}::${r.reporting_date}`)
  );
  const aggClicksKeys = new Set(
    aggFiltered.filter((r) => r.clicks !== null).map((r) => `${r.campaign_id}::${r.reporting_date}`)
  );
  const aggReachKeys = new Set(
    aggFiltered.filter((r) => r.reported_reach !== null).map((r) => `${r.campaign_id}::${r.reporting_date}`)
  );
  const aggLeadsKeys = new Set(
    aggFiltered.filter((r) => r.new_leads !== null).map((r) => `${r.campaign_id}::${r.reporting_date}`)
  );
  const aggRegsKeys = new Set(
    aggFiltered.filter((r) => r.new_registrations !== null).map((r) => `${r.campaign_id}::${r.reporting_date}`)
  );
  const aggAttKeys = new Set(
    aggFiltered
      .filter((r) => r.new_verified_attendees !== null)
      .map((r) => `${r.campaign_id}::${r.reporting_date}`)
  );

  const externalPeople = new Set(
    active.people
      .filter((p) => p.person_type.trim().toLowerCase() === 'external')
      .map((p) => p.person_id)
  );

  const warnings: string[] = [];

  const rows: ActiveCampaignRow[] = active.campaigns.map((camp) => {
    const campAgg = aggFiltered
      .filter((r) => r.campaign_id === camp.campaign_id)
      .sort((a, b) => a.reporting_date.localeCompare(b.reporting_date));

    // Granular rows up to asOfDate; individual metrics overridden at (campaign_id, date) level
    const campDaily = active.dailyMarketing.filter(
      (d) => d.campaign_id === camp.campaign_id && d.activity_date <= asOfDate
    );

    const campPeople = active.people.filter((p) => {
      if (p.first_campaign_id !== camp.campaign_id || !externalPeople.has(p.person_id)) {
        return false;
      }
      const d = extractLocalDateInTimeZone(p.first_seen_at, tz);
      return d <= asOfDate && !aggLeadsKeys.has(`${camp.campaign_id}::${d}`);
    });
    const campPersonIds = new Set(campPeople.map((p) => p.person_id));

    // For registrations, check campaign membership across all external people of this campaign
    const allCampExternalPeople = new Set(
      active.people
        .filter((p) => p.first_campaign_id === camp.campaign_id && externalPeople.has(p.person_id))
        .map((p) => p.person_id)
    );
    const campRegs = active.registrations.filter((r) => {
      if (!allCampExternalPeople.has(r.person_id)) return false;
      const d = extractLocalDateInTimeZone(r.registered_at, tz);
      return d <= asOfDate && !aggRegsKeys.has(`${camp.campaign_id}::${d}`);
    });
    const campRegPersonIds = new Set(campRegs.map((r) => r.person_id));

    const latestRegStatus = new Map<string, { status: string; date: string }>();
    for (const h of active.registrationHistory) {
      if (!campRegPersonIds.has(h.person_id)) continue;
      const d = extractLocalDateInTimeZone(h.effective_at, tz);
      if (d > asOfDate) continue;
      const prev = latestRegStatus.get(h.registration_id);
      if (!prev || d >= prev.date) {
        latestRegStatus.set(h.registration_id, {
          status: h.status.trim().toLowerCase(),
          date: d,
        });
      }
    }
    const granularConfirmed = new Set<string>();
    for (const reg of campRegs) {
      const st = latestRegStatus.get(reg.registration_id)?.status ?? 'interested';
      if (st === 'confirmed') granularConfirmed.add(reg.person_id);
    }

    const campVerified = new Set(
      active.checkIns
        .filter((c) => {
          if (!allCampExternalPeople.has(c.person_id)) return false;
          const d = extractLocalDateInTimeZone(c.occurred_at, tz);
          return (
            d <= asOfDate &&
            !aggAttKeys.has(`${camp.campaign_id}::${d}`) &&
            c.result.trim().toLowerCase() === 'admitted' &&
            c.verification.trim().toLowerCase() === 'verified'
          );
        })
        .map((c) => c.person_id)
    );

    const hasAgg = campAgg.length > 0;
    const hasGranular = campDaily.length > 0 || campPeople.length > 0 || campRegs.length > 0;
    const sourceGrain: ActiveCampaignRow['sourceGrain'] =
      hasAgg && hasGranular
        ? 'mixed'
        : hasAgg
        ? 'aggregate_only'
        : hasGranular
        ? 'granular'
        : 'none';

    const overlapSkipped = campDaily.some((d) => {
      const k = `${d.campaign_id}::${d.activity_date}`;
      return (
        aggSpendKeys.has(k) ||
        aggImpKeys.has(k) ||
        aggClicksKeys.has(k) ||
        aggReachKeys.has(k)
      );
    });

    const limitations: string[] = [];
    if (sourceGrain === 'aggregate_only') {
      limitations.push(
        'Aggregate-only records: person-level deduplication and waitlist/gate breakdowns are unavailable.'
      );
    }
    if (overlapSkipped) {
      limitations.push(
        'Aggregate record selected as authoritative for overlapping date(s); granular rows excluded to avoid double counting.'
      );
    }

    let hasSpend = false;
    let spend = 0;
    let hasImp = false;
    let impressions = 0;
    let hasClicks = false;
    let clicks = 0;
    let hasReach = false;
    let reach = 0;
    let hasLeads = false;
    let leads = 0;
    let hasRegs = false;
    let regs = 0;
    let hasAtt = false;
    let att = 0;
    let latestAggConf: { date: string; count: number } | null = null;
    let latestAggDate: string | null = null;

    for (const r of campAgg) {
      latestAggDate = r.reporting_date;
      if (r.net_spend_inr !== null) {
        hasSpend = true;
        spend += r.net_spend_inr;
      }
      if (r.impressions !== null) {
        hasImp = true;
        impressions += r.impressions;
      }
      if (r.clicks !== null) {
        hasClicks = true;
        clicks += r.clicks;
      }
      if (r.reported_reach !== null) {
        hasReach = true;
        reach += r.reported_reach;
      }
      if (r.new_leads !== null) {
        hasLeads = true;
        leads += r.new_leads;
      }
      if (r.new_registrations !== null) {
        hasRegs = true;
        regs += r.new_registrations;
      }
      if (r.new_verified_attendees !== null) {
        hasAtt = true;
        att += r.new_verified_attendees;
      }
      if (r.confirmed_count_eod !== null) {
        latestAggConf = { date: r.reporting_date, count: r.confirmed_count_eod };
      }
    }

    for (const d of campDaily) {
      const k = `${d.campaign_id}::${d.activity_date}`;
      if (!aggSpendKeys.has(k)) {
        hasSpend = true;
        spend += d.marketing_spend_inr;
      }
      if (!aggImpKeys.has(k)) {
        hasImp = true;
        impressions += d.impressions;
      }
      if (!aggClicksKeys.has(k)) {
        hasClicks = true;
        clicks += d.clicks;
      }
      if (!aggReachKeys.has(k)) {
        hasReach = true;
        reach += d.reported_reach;
      }
    }
    if (campPeople.length > 0) {
      hasLeads = true;
      leads += campPeople.length;
    }
    if (campRegPersonIds.size > 0) {
      hasRegs = true;
      regs += campRegPersonIds.size;
    }
    if (campVerified.size > 0) {
      hasAtt = true;
      att += campVerified.size;
    }

    const currentConfirmed =
      latestAggConf !== null || granularConfirmed.size > 0
        ? (latestAggConf?.count ?? 0) + granularConfirmed.size
        : null;
    const confirmedSnapshotDate = latestAggConf?.date ?? (granularConfirmed.size > 0 ? asOfDate : null);
    const confirmedSnapshotStale = Boolean(
      latestAggDate && confirmedSnapshotDate && confirmedSnapshotDate < latestAggDate
    );
    if (confirmedSnapshotStale) {
      limitations.push(
        `Confirmed snapshot last reported on ${confirmedSnapshotDate} (earlier than latest observation ${latestAggDate}).`
      );
    }

    const plannedBudgetInr = camp.planned_budget_inr ?? 0;
    const remainingBudgetInr = plannedBudgetInr - spend;
    const isOverspent = remainingBudgetInr < 0;

    const leadsOut = hasLeads ? leads : null;
    const regsOut = hasRegs ? regs : null;
    const attOut = hasAtt ? att : null;

    const regTarget = camp.registration_target ?? null;
    const attTarget = camp.attendance_target ?? null;

    const attUnavailableReason =
      eventStage === 'pre_event' && attOut === null
        ? 'Not yet measurable before event start.'
        : 'No verified attendee count recorded.';

    const allSim = campAgg.every((r) => r.provenance === 'simulated_active') &&
      campDaily.every((d) => d.provenance === 'simulated_active');
    const provenanceLabel =
      sourceGrain === 'none'
        ? 'No observations'
        : allSim
        ? 'Simulated active'
        : 'User observed';

    const startDate = camp.planned_start_at
      ? extractLocalDateInTimeZone(camp.planned_start_at, tz)
      : '';
    const deadline = camp.planned_end_at
      ? extractLocalDateInTimeZone(camp.planned_end_at, tz)
      : '';

    return {
      campaignId: camp.campaign_id,
      campaignName: camp.campaign_name,
      channel: camp.channel,
      ownerName: camp.owner_name,
      ownerId: camp.owner_id,
      startDate,
      deadline,
      status: camp.status ?? 'Planned',
      audience: camp.target_audience,
      objective: camp.objective,
      plannedBudgetInr,
      actualSpendInr: spend,
      remainingBudgetInr,
      isOverspent,
      impressions: hasImp ? impressions : null,
      clicks: hasClicks ? clicks : null,
      reportedReachSum: hasReach ? reach : null,
      ctrPct: makeNullableRateMetric(
        hasClicks ? clicks : null,
        hasImp ? impressions : null,
        100,
        'Clicks not recorded.',
        hasImp ? 'Zero impressions; CTR unavailable.' : 'Impressions not recorded.'
      ),
      identifiedLeads: leadsOut,
      registrations: regsOut,
      currentConfirmed,
      confirmedSnapshotDate,
      confirmedSnapshotStale,
      verifiedAttendees: attOut,
      cplInr: makeNullableRateMetric(
        hasSpend ? spend : null,
        leadsOut,
        1,
        'Spend not recorded.',
        leadsOut === null ? 'Identified leads not recorded.' : 'Zero identified leads.'
      ),
      cprInr: makeNullableRateMetric(
        hasSpend ? spend : null,
        regsOut,
        1,
        'Spend not recorded.',
        regsOut === null ? 'Registrations not recorded.' : 'Zero registrations.'
      ),
      cpaInr: makeNullableRateMetric(
        hasSpend ? spend : null,
        attOut,
        1,
        'Spend not recorded.',
        attUnavailableReason
      ),
      leadToRegPct: makeNullableRateMetric(
        regsOut,
        leadsOut,
        100,
        'Registrations not recorded.',
        leadsOut === null ? 'Identified leads not recorded.' : 'Zero identified leads to compute conversion.'
      ),
      regToConfirmPct: makeNullableRateMetric(
        currentConfirmed,
        regsOut,
        100,
        'Confirmation snapshot not recorded.',
        regsOut === null ? 'Registrations not recorded.' : 'Zero registrations to compute confirmation rate.'
      ),
      confirmToAttendPct: makeNullableRateMetric(
        attOut,
        currentConfirmed,
        100,
        attUnavailableReason,
        currentConfirmed === null ? 'Confirmation snapshot not recorded.' : 'No current confirmations.'
      ),
      registrationTarget: regTarget,
      registrationProgressPct:
        regTarget === null
          ? {
              numerator: regsOut ?? 0,
              denominator: 0,
              value: null,
              status: 'unavailable',
              reason: 'Registration target not set.',
            }
          : makeNullableRateMetric(
              regsOut,
              regTarget,
              100,
              'No registrations recorded yet.',
              'Registration target is zero.'
            ),
      attendanceTarget: attTarget,
      attendanceProgressPct:
        attTarget === null
          ? {
              numerator: attOut ?? 0,
              denominator: 0,
              value: null,
              status: 'unavailable',
              reason: 'Attendance target not set.',
            }
          : makeNullableRateMetric(
              attOut,
              attTarget,
              100,
              attUnavailableReason,
              'Attendance target is zero.'
            ),
      sourceGrain,
      provenanceLabel,
      observationsCount: campAgg.length + campDaily.length,
      limitations,
    };
  });

  // Group by channel
  const channelMap = new Map<string, ActiveCampaignRow[]>();
  for (const r of rows) {
    if (!channelMap.has(r.channel)) channelMap.set(r.channel, []);
    channelMap.get(r.channel)!.push(r);
  }
  const channels: ActiveChannelRollupRow[] = Array.from(channelMap.entries()).map(
    ([channelName, list]) => {
      const planned = list.reduce((s, r) => s + r.plannedBudgetInr, 0);
      const actual = list.reduce((s, r) => s + r.actualSpendInr, 0);
      const leads = list.reduce((s, r) => s + (r.identifiedLeads ?? 0), 0);
      const regs = list.reduce((s, r) => s + (r.registrations ?? 0), 0);
      const conf = list.reduce((s, r) => s + (r.currentConfirmed ?? 0), 0);
      const anyAtt = list.some((r) => r.verifiedAttendees !== null);
      const att = anyAtt
        ? list.reduce((s, r) => s + (r.verifiedAttendees ?? 0), 0)
        : null;
      const imp = list.reduce((s, r) => s + (r.impressions ?? 0), 0);
      const clicks = list.reduce((s, r) => s + (r.clicks ?? 0), 0);
      const anyLeads = list.some((r) => r.identifiedLeads !== null);
      const anyRegs = list.some((r) => r.registrations !== null);
      const anyImp = list.some((r) => r.impressions !== null);
      const anyClicks = list.some((r) => r.clicks !== null);
      const anySpend = list.some((r) => r.observationsCount > 0);
      const ctrRows = list.filter((r) => r.clicks !== null && r.impressions !== null);
      const ctrNum = ctrRows.length > 0 ? ctrRows.reduce((s, r) => s + (r.clicks ?? 0), 0) : null;
      const ctrDen = ctrRows.length > 0 ? ctrRows.reduce((s, r) => s + (r.impressions ?? 0), 0) : null;
      return {
        channelName,
        campaignCount: list.length,
        plannedBudgetInr: planned,
        actualSpendInr: actual,
        remainingBudgetInr: planned - actual,
        identifiedLeads: leads,
        registrations: regs,
        currentConfirmed: conf,
        verifiedAttendees: att,
        impressions: imp,
        clicks,
        ctrPct: makeNullableRateMetric(
          anyClicks ? ctrNum : null,
          anyImp ? ctrDen : null,
          100,
          'Clicks not recorded.',
          anyImp ? 'Zero impressions.' : 'Impressions not recorded.'
        ),
        cplInr: makeNullableRateMetric(
          anySpend ? actual : null,
          anyLeads ? leads : null,
          1,
          'Spend not recorded.',
          anyLeads ? 'Zero leads.' : 'Identified leads not recorded.'
        ),
        cprInr: makeNullableRateMetric(
          anySpend ? actual : null,
          anyRegs ? regs : null,
          1,
          'Spend not recorded.',
          anyRegs ? 'Zero registrations.' : 'Registrations not recorded.'
        ),
        cpaInr: makeNullableRateMetric(
          anySpend ? actual : null,
          att,
          1,
          'Spend not recorded.',
          eventStage === 'pre_event' && att === null
            ? 'Not yet measurable before event start.'
            : 'No verified attendees.'
        ),
      };
    }
  );

  // Scoped totals (filtered by selectedChannel if provided)
  const scopedRows =
    options?.selectedChannel && options.selectedChannel !== 'ALL'
      ? rows.filter((r) => r.channel === options.selectedChannel)
      : rows;

  const totalPlanned = scopedRows.reduce((s, r) => s + r.plannedBudgetInr, 0);
  const totalActual = scopedRows.reduce((s, r) => s + r.actualSpendInr, 0);
  const totalRemaining = totalPlanned - totalActual;
  const totalLeads = scopedRows.reduce((s, r) => s + (r.identifiedLeads ?? 0), 0);
  const totalRegs = scopedRows.reduce((s, r) => s + (r.registrations ?? 0), 0);
  const totalConf = scopedRows.reduce((s, r) => s + (r.currentConfirmed ?? 0), 0);
  const anyAttTotal = scopedRows.some((r) => r.verifiedAttendees !== null);
  const totalAtt = anyAttTotal
    ? scopedRows.reduce((s, r) => s + (r.verifiedAttendees ?? 0), 0)
    : null;
  const totalImp = scopedRows.reduce((s, r) => s + (r.impressions ?? 0), 0);
  const totalClicks = scopedRows.reduce((s, r) => s + (r.clicks ?? 0), 0);
  const totalReach = scopedRows.reduce((s, r) => s + (r.reportedReachSum ?? 0), 0);
  const anyLeadsTotal = scopedRows.some((r) => r.identifiedLeads !== null);
  const anyRegsTotal = scopedRows.some((r) => r.registrations !== null);
  const anyImpTotal = scopedRows.some((r) => r.impressions !== null);
  const anyClicksTotal = scopedRows.some((r) => r.clicks !== null);
  const anySpendTotal = scopedRows.some((r) => r.observationsCount > 0);
  const ctrPairs = scopedRows.filter((r) => r.clicks !== null && r.impressions !== null);
  const ctrClicksScoped = ctrPairs.length > 0 ? ctrPairs.reduce((s, r) => s + (r.clicks ?? 0), 0) : null;
  const ctrImpScoped = ctrPairs.length > 0 ? ctrPairs.reduce((s, r) => s + (r.impressions ?? 0), 0) : null;
  const l2rPairs = scopedRows.filter((r) => r.registrations !== null && r.identifiedLeads !== null);
  const l2rRegsScoped = l2rPairs.length > 0 ? l2rPairs.reduce((s, r) => s + (r.registrations ?? 0), 0) : null;
  const l2rLeadsScoped = l2rPairs.length > 0 ? l2rPairs.reduce((s, r) => s + (r.identifiedLeads ?? 0), 0) : null;

  const regTargets = scopedRows
    .map((r) => r.registrationTarget)
    .filter((v): v is number => v !== null);
  const regTargetTotal =
    regTargets.length > 0 ? regTargets.reduce((s, v) => s + v, 0) : null;

  const attTargets = scopedRows
    .map((r) => r.attendanceTarget)
    .filter((v): v is number => v !== null);
  const attTargetTotal =
    attTargets.length > 0 ? attTargets.reduce((s, v) => s + v, 0) : null;

  const planVsActiveBudgetDiffs: ActiveCampaignOverviewResult['planVsActiveBudgetDiffs'] = [];
  if (options?.simulatorChannelBudgets && options?.simulatorChannels) {
    for (const simCh of options.simulatorChannels) {
      const simPlanned = options.simulatorChannelBudgets[simCh.id] ?? 0;
      const activePlanned = channels
        .filter((c) => c.channelName.toLowerCase() === simCh.name.toLowerCase())
        .reduce((s, c) => s + c.plannedBudgetInr, 0);
      if (Math.round(simPlanned) !== Math.round(activePlanned)) {
        planVsActiveBudgetDiffs.push({
          channelName: simCh.name,
          simulatorPlannedInr: simPlanned,
          activeCampaignPlannedInr: activePlanned,
          diffInr: activePlanned - simPlanned,
        });
      }
    }
  }

  return {
    projectId: active.projectId,
    eventName: active.eventName,
    timezone: tz,
    asOfDate,
    eventStartDate,
    eventEndDate,
    eventStage,
    provenance: active.provenance,
    isSimulated: active.isSimulated,
    rows,
    channels,
    totals: {
      plannedBudgetInr: totalPlanned,
      actualSpendInr: totalActual,
      remainingBudgetInr: totalRemaining,
      isOverspent: totalRemaining < 0,
      identifiedLeads: totalLeads,
      registrations: totalRegs,
      currentConfirmed: totalConf,
      verifiedAttendees: totalAtt,
      impressions: totalImp,
      clicks: totalClicks,
      reportedReachSum: totalReach,
      ctrPct: makeNullableRateMetric(
        anyClicksTotal ? ctrClicksScoped : null,
        anyImpTotal ? ctrImpScoped : null,
        100,
        'Clicks not recorded in scope.',
        anyImpTotal ? 'Zero impressions in scope.' : 'Impressions not recorded in scope.'
      ),
      cplInr: makeNullableRateMetric(
        anySpendTotal ? totalActual : null,
        anyLeadsTotal ? totalLeads : null,
        1,
        'Spend not recorded in scope.',
        anyLeadsTotal ? 'Zero identified leads in scope.' : 'Identified leads not recorded in scope.'
      ),
      cprInr: makeNullableRateMetric(
        anySpendTotal ? totalActual : null,
        anyRegsTotal ? totalRegs : null,
        1,
        'Spend not recorded in scope.',
        anyRegsTotal ? 'Zero registrations in scope.' : 'Registrations not recorded in scope.'
      ),
      cpaInr: makeNullableRateMetric(
        anySpendTotal ? totalActual : null,
        totalAtt,
        1,
        'Spend not recorded in scope.',
        eventStage === 'pre_event' && totalAtt === null
          ? 'Not yet measurable before event start.'
          : 'Zero verified attendees in scope.'
      ),
      leadToRegPct: makeNullableRateMetric(
        anyRegsTotal ? l2rRegsScoped : null,
        anyLeadsTotal ? l2rLeadsScoped : null,
        100,
        'Registrations not recorded in scope.',
        anyLeadsTotal ? 'Zero identified leads in scope.' : 'Identified leads not recorded in scope.'
      ),
      registrationTargetTotal: regTargetTotal,
      registrationProgressPct:
        regTargetTotal === null
          ? {
              numerator: totalRegs,
              denominator: 0,
              value: null,
              status: 'unavailable',
              reason: 'No registration targets configured.',
            }
          : makeNullableRateMetric(
              anyRegsTotal ? totalRegs : null,
              regTargetTotal,
              100,
              'No registrations recorded yet.',
              'No registration targets configured.'
            ),
      attendanceTargetTotal: attTargetTotal,
      attendanceProgressPct:
        totalAtt === null
          ? {
              numerator: 0,
              denominator: attTargetTotal ?? 0,
              value: null,
              status: 'unavailable',
              reason:
                eventStage === 'pre_event'
                  ? 'Not yet measurable before event start.'
                  : 'No attendance recorded.',
            }
          : makeRateMetric(totalAtt, attTargetTotal ?? 0, 100, 'No attendance targets configured.'),
    },
    planVsActiveBudgetDiffs,
    warnings,
  };
}

// ---------- Active Trend Series (reusing Update 05 daily/weekly & snapshot semantics) ----------

function addDays(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

function getMonday(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = (dt.getUTCDay() + 6) % 7;
  return addDays(ymd, -dow);
}

export function computeActiveTrendSeries(params: {
  active: ActiveCampaignDataset;
  asOfDate?: string;
  metric: TrendMetricKey;
  granularity: TrendGranularity;
  mode: TrendSeriesMode;
  channel?: string | null;
}): HistoricalTrendSeries {
  const { active, metric, granularity } = params;
  const tz = active.timezone || 'Asia/Kolkata';
  const aggAll = active.aggregateRecords ?? [];
  const allDates = [
    ...aggAll.map((r) => r.reporting_date),
    ...active.dailyMarketing.map((d) => d.activity_date),
  ].sort();

  const startDate = allDates[0] ?? '2026-03-08';
  const defaultEnd = allDates[allDates.length - 1] ?? startDate;
  const endDate = params.asOfDate
    ? extractLocalDateInTimeZone(params.asOfDate, tz)
    : defaultEnd;
  const effectiveEnd = endDate < startDate ? startDate : endDate;

  const selectedChannel =
    params.channel && params.channel !== 'ALL' ? params.channel : null;
  const campById = new Map(active.campaigns.map((c) => [c.campaign_id, c]));
  const matchingCids = new Set(
    active.campaigns
      .filter((c) => !selectedChannel || c.channel === selectedChannel)
      .map((c) => c.campaign_id)
  );

  const effectiveMode: TrendSeriesMode =
    metric === 'confirmations' ? 'period' : params.mode;

  const aggFiltered = aggAll.filter(
    (r) => r.reporting_date <= effectiveEnd && matchingCids.has(r.campaign_id)
  );
  const aggSpendKeys = new Set(
    aggFiltered.filter((r) => r.net_spend_inr !== null).map((r) => `${r.campaign_id}::${r.reporting_date}`)
  );
  const aggImpKeys = new Set(
    aggFiltered.filter((r) => r.impressions !== null).map((r) => `${r.campaign_id}::${r.reporting_date}`)
  );
  const aggClicksKeys = new Set(
    aggFiltered.filter((r) => r.clicks !== null).map((r) => `${r.campaign_id}::${r.reporting_date}`)
  );

  const spendByDate = new Map<string, number>();
  const impByDate = new Map<string, number>();
  const clicksByDate = new Map<string, number>();
  const hasClicksByDate = new Set<string>();
  const leadsByDate = new Map<string, number>();
  const regsByDate = new Map<string, number>();
  const attByDate = new Map<string, number>();

  for (const r of aggFiltered) {
    const d = r.reporting_date;
    spendByDate.set(d, (spendByDate.get(d) ?? 0) + (r.net_spend_inr ?? 0));
    impByDate.set(d, (impByDate.get(d) ?? 0) + (r.impressions ?? 0));
    if (r.clicks !== null) {
      hasClicksByDate.add(d);
      clicksByDate.set(d, (clicksByDate.get(d) ?? 0) + r.clicks);
    }
    leadsByDate.set(d, (leadsByDate.get(d) ?? 0) + (r.new_leads ?? 0));
    regsByDate.set(d, (regsByDate.get(d) ?? 0) + (r.new_registrations ?? 0));
    attByDate.set(d, (attByDate.get(d) ?? 0) + (r.new_verified_attendees ?? 0));
  }

  for (const row of active.dailyMarketing) {
    if (row.activity_date > effectiveEnd || !matchingCids.has(row.campaign_id)) continue;
    const k = `${row.campaign_id}::${row.activity_date}`;
    const d = row.activity_date;
    if (!aggSpendKeys.has(k)) {
      spendByDate.set(d, (spendByDate.get(d) ?? 0) + row.marketing_spend_inr);
    }
    if (!aggImpKeys.has(k)) {
      impByDate.set(d, (impByDate.get(d) ?? 0) + row.impressions);
    }
    if (!aggClicksKeys.has(k)) {
      hasClicksByDate.add(d);
      clicksByDate.set(d, (clicksByDate.get(d) ?? 0) + row.clicks);
    }
  }

  // Build buckets
  const buckets: {
    key: string;
    label: string;
    startDate: string;
    endDate: string;
    isPartial: boolean;
  }[] = [];

  if (granularity === 'daily') {
    let d = startDate;
    while (d <= effectiveEnd) {
      buckets.push({
        key: d,
        label: d.slice(5),
        startDate: d,
        endDate: d,
        isPartial: false,
      });
      d = addDays(d, 1);
    }
  } else {
    let mon = getMonday(startDate);
    while (mon <= effectiveEnd) {
      const sun = addDays(mon, 6);
      const bStart = mon < startDate ? startDate : mon;
      const bEnd = sun > effectiveEnd ? effectiveEnd : sun;
      const isPartial = bStart > mon || bEnd < sun;
      buckets.push({
        key: mon,
        label: isPartial ? `${bStart.slice(5)}*` : bStart.slice(5),
        startDate: bStart,
        endDate: bEnd,
        isPartial,
      });
      mon = addDays(mon, 7);
    }
  }

  let cumSpend = 0;
  let cumImp = 0;
  let cumClicks = 0;
  let cumHasClicks = false;
  let cumLeads = 0;
  let cumRegs = 0;
  let cumAtt = 0;

  const points: HistoricalTrendPoint[] = buckets.map((b) => {
    let bSpend = 0;
    let bImp = 0;
    let bClicks = 0;
    let bHasClicks = false;
    let bLeads = 0;
    let bRegs = 0;
    let bAtt = 0;

    let d = b.startDate;
    while (d <= b.endDate) {
      bSpend += spendByDate.get(d) ?? 0;
      bImp += impByDate.get(d) ?? 0;
      if (hasClicksByDate.has(d)) bHasClicks = true;
      bClicks += clicksByDate.get(d) ?? 0;
      bLeads += leadsByDate.get(d) ?? 0;
      bRegs += regsByDate.get(d) ?? 0;
      bAtt += attByDate.get(d) ?? 0;
      d = addDays(d, 1);
    }

    cumSpend += bSpend;
    cumImp += bImp;
    if (bHasClicks) cumHasClicks = true;
    cumClicks += bClicks;
    cumLeads += bLeads;
    cumRegs += bRegs;
    cumAtt += bAtt;

    if (metric === 'confirmations') {
      // Latest snapshot per matching campaign on or before b.endDate
      let confSum = 0;
      for (const cid of matchingCids) {
        const latest = aggAll
          .filter(
            (r) =>
              r.campaign_id === cid &&
              r.reporting_date <= b.endDate &&
              r.confirmed_count_eod !== null
          )
          .sort((a, b2) => a.reporting_date.localeCompare(b2.reporting_date));
        if (latest.length > 0) {
          confSum += latest[latest.length - 1].confirmed_count_eod ?? 0;
        }
      }
      return {
        ...b,
        value: confSum,
        numerator: confSum,
        denominator: 1,
        status: 'ok',
        reason: null,
      };
    }

    const useCum = effectiveMode === 'cumulative';
    if (metric === 'spend') {
      const val = useCum ? cumSpend : bSpend;
      return { ...b, value: val, numerator: val, denominator: 1, status: 'ok', reason: null };
    }
    if (metric === 'leads') {
      const val = useCum ? cumLeads : bLeads;
      return { ...b, value: val, numerator: val, denominator: 1, status: 'ok', reason: null };
    }
    if (metric === 'registrations') {
      const val = useCum ? cumRegs : bRegs;
      return { ...b, value: val, numerator: val, denominator: 1, status: 'ok', reason: null };
    }
    if (metric === 'attendance') {
      const val = useCum ? cumAtt : bAtt;
      return { ...b, value: val, numerator: val, denominator: 1, status: 'ok', reason: null };
    }
    if (metric === 'ctr') {
      const hasNum = useCum ? cumHasClicks : bHasClicks;
      const num = useCum ? cumClicks : bClicks;
      const den = useCum ? cumImp : bImp;
      if (!hasNum || den <= 0) {
        return {
          ...b,
          value: null,
          numerator: num,
          denominator: den,
          status: 'unavailable',
          reason: !hasNum ? 'Clicks not recorded in period.' : 'Zero impressions in period.',
        };
      }
      return {
        ...b,
        value: (num / den) * 100,
        numerator: num,
        denominator: den,
        status: 'ok',
        reason: null,
      };
    }

    const num = useCum ? cumSpend : bSpend;
    const den = useCum ? cumRegs : bRegs;
    if (den <= 0) {
      return {
        ...b,
        value: null,
        numerator: num,
        denominator: den,
        status: 'unavailable',
        reason: 'Zero registrations in period.',
      };
    }
    return {
      ...b,
      value: num / den,
      numerator: num,
      denominator: den,
      status: 'ok',
      reason: null,
    };
  });

  void campById;

  return {
    metric,
    granularity,
    mode: effectiveMode,
    channel: selectedChannel,
    startDate,
    endDate: effectiveEnd,
    points,
    finalTargetGoal: null,
    unit:
      metric === 'spend' || metric === 'cpr'
        ? 'INR'
        : metric === 'ctr'
        ? 'pct'
        : 'people',
    note:
      metric === 'confirmations'
        ? 'Confirmations shown as latest snapshot per campaign as of period end (never summed across days).'
        : 'Derived from authoritative active campaign observations.',
  };
}

export function computeActiveInsights(
  overview: ActiveCampaignOverviewResult
): HistoricalInsight[] {
  const insights: HistoricalInsight[] = [];
  const scope = `Active Campaigns · As of ${overview.asOfDate}`;

  const overspent = overview.rows.filter((r) => r.isOverspent);
  if (overspent.length > 0) {
    insights.push({
      id: 'active-overspend',
      category: 'target_gap',
      severity: 'warning',
      title: `Budget overspend in ${overspent.map((r) => r.channel).join(', ')}`,
      scopeLabel: scope,
      observation: `${overspent.length} campaign(s) exceeded planned budget (${overspent
        .map((r) => `${r.campaignName}: -₹${Math.abs(Math.round(r.remainingBudgetInr)).toLocaleString('en-US')}`)
        .join('; ')}).`,
      evidence: `Actual spend exceeded planned campaign allocation; simulator assumptions remain unchanged.`,
      investigationSuggestion:
        'Review recent spend postings or pause lower-efficiency ad sets before adding budget.',
    });
  }

  const cprRows = overview.rows.filter(
    (r) => r.cprInr.status === 'ok' && r.cprInr.value !== null && (r.registrations ?? 0) >= 10
  );
  const avgCpr = overview.totals.cprInr.value;
  if (avgCpr !== null && avgCpr > 0 && cprRows.length >= 2) {
    const worst = [...cprRows].sort((a, b) => (b.cprInr.value ?? 0) - (a.cprInr.value ?? 0))[0];
    if (worst.cprInr.value! >= avgCpr * 1.5) {
      insights.push({
        id: 'active-high-cpr',
        category: 'acquisition_cost',
        severity: 'warning',
        title: `Elevated Cost per Registration in ${worst.campaignName}`,
        scopeLabel: scope,
        observation: `${worst.campaignName} is recording ₹${worst.cprInr.value!.toFixed(2)} CPR vs ₹${avgCpr.toFixed(2)} active average.`,
        evidence: `${worst.actualSpendInr.toLocaleString('en-US')} INR spend / ${worst.registrations} registrations (${worst.leadToRegPct.value !== null ? `${worst.leadToRegPct.value.toFixed(1)}% L→R` : 'L→R N/A'}).`,
        investigationSuggestion:
          'Inspect campaign creative/CTA and landing-page friction, or link a corrective task/experiment.',
      });
    }
  }

  if (overview.eventStage === 'pre_event' && overview.totals.verifiedAttendees === null) {
    insights.push({
      id: 'active-pre-event',
      category: 'admission_issue',
      severity: 'info',
      title: 'Pre-event stage: attendance not yet measurable',
      scopeLabel: scope,
      observation: `Event check-ins open on ${overview.eventStartDate}. Active CPA and attendance progress remain unavailable until verified check-ins begin.`,
      evidence: `Current active progress: ${overview.totals.registrations.toLocaleString('en-US')} registrations, ${overview.totals.currentConfirmed.toLocaleString('en-US')} latest confirmations.`,
      investigationSuggestion:
        'Focus pre-event tracking on registration target pacing, confirmation hygiene, and spend discipline.',
    });
  }

  if (overview.planVsActiveBudgetDiffs.length > 0) {
    insights.push({
      id: 'active-plan-variance',
      category: 'spend_imbalance',
      severity: 'info',
      title: `Active campaign budgets differ from Simulator plan in ${overview.planVsActiveBudgetDiffs.length} channel(s)`,
      scopeLabel: scope,
      observation: `Campaign planned budgets differ from the active Simulator allocation (${overview.planVsActiveBudgetDiffs
        .slice(0, 2)
        .map(
          (d) =>
            `${d.channelName}: Active ₹${Math.round(d.activeCampaignPlannedInr).toLocaleString('en-US')} vs Plan ₹${Math.round(d.simulatorPlannedInr).toLocaleString('en-US')}`
        )
        .join('; ')}).`,
      evidence: 'Campaign planned budgets are explicit management values and are not auto-synced with Simulator.',
      investigationSuggestion:
        'Review whether Simulator allocations or campaign planned budgets should be aligned manually.',
    });
  }

  return insights;
}

/**
 * Updates only experiment snapshots whose genuine comparable cohorts exist in active records (C14).
 * Never fabricates creative-level attribution, volunteer productivity, gate prevention, or causal return
 * from generic campaign totals alone.
 */
export function syncSupportedExperimentSnapshots(params: {
  active: ActiveCampaignDataset;
  experiments: Experiment[];
  existingSnapshots: CampaignRecordSnapshot[];
}): CampaignRecordSnapshot[] {
  const { active, experiments, existingSnapshots } = params;
  const overview = computeActiveCampaignOverview(active);

  const next = [...existingSnapshots];
  for (const exp of experiments) {
    if (exp.measurement.dataOrigin !== 'campaign_records') continue;

    // Only early_launch has channel-cohort registration rate when matching channel observations exist
    if (exp.kind === 'early_launch') {
      const existingSnap = next.find(
        (s) => s.datasetId === active.projectId && s.experimentKind === 'early_launch'
      );
      const matchedChannels = overview.channels.filter(
        (c) =>
          c.channelName.toLowerCase().includes('college') ||
          c.channelName.toLowerCase().includes('referral')
      );
      const testLeads = matchedChannels.reduce((s, c) => s + c.identifiedLeads, 0);
      const testRegs = matchedChannels.reduce((s, c) => s + c.registrations, 0);

      // Genuine cohort comparison requires BOTH control baseline (from snapshot) and nonzero test leads
      if (
        existingSnap &&
        existingSnap.fields.controlLeads &&
        existingSnap.fields.controlRegistrations !== undefined &&
        testLeads > 0
      ) {
        const updated: CampaignRecordSnapshot = {
          ...existingSnap,
          period: `Through ${overview.asOfDate}`,
          source: active.isSimulated
            ? `${active.eventName} (Simulated Active)`
            : `${active.eventName} (User Observed)`,
          updatedAt: active.updatedAt,
          fields: {
            ...existingSnap.fields,
            testLeads,
            testRegistrations: testRegs,
            isSimulated: active.isSimulated,
          },
        };
        const idx = next.indexOf(existingSnap);
        next[idx] = updated;
      }
    }
  }
  return next;
}
