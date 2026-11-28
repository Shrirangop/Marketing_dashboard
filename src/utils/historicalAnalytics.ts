import type {
  CampaignRecord,
  EventStage,
  HistoricalChannelRow,
  HistoricalFunnelStage,
  HistoricalInsight,
  HistoricalLeakageBreakdown,
  HistoricalOverviewAnalysis,
  HistoricalTrendPoint,
  HistoricalTrendSeries,
  MetricAvailability,
  NormalizedWorkbookDataset,
  PersonRecord,
  RateMetric,
  TargetComparisonRow,
  TargetRecord,
  TrendGranularity,
  TrendMetricKey,
  TrendSeriesMode,
} from '../types/dataFoundation';
import { CHANNEL_BENCHMARKS } from '../data/seedData';
import {
  extractLocalDateInTimeZone,
  parseTimestampInTimeZone,
  slugifyKey,
} from './workbookParser';

const DAY_MS = 86_400_000;

function toMs(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : Number.NaN;
}

function getEndOfDayMs(dateStr: string, timeZone: string): number {
  const iso = parseTimestampInTimeZone(dateStr, timeZone, true);
  if (!iso) return Number.NaN;
  return Date.parse(iso);
}

function isExternalPerson(personType: string): boolean {
  return personType.trim().toLowerCase() === 'external';
}

export function makeRateMetric(
  numerator: number,
  denominator: number,
  scale = 1,
  unavailableReason: string
): RateMetric {
  if (!Number.isFinite(denominator) || denominator <= 0) {
    return {
      numerator,
      denominator: Number.isFinite(denominator) ? denominator : 0,
      value: null,
      status: 'unavailable',
      reason: unavailableReason,
    };
  }
  return {
    numerator,
    denominator,
    value: (numerator / denominator) * scale,
    status: 'ok',
    reason: null,
  };
}

function makeAvailability(
  numerator: number,
  denominator: number,
  scale = 1,
  unavailableReason: string
): MetricAvailability<number> {
  if (!Number.isFinite(denominator) || denominator <= 0) {
    return { value: null, status: 'unavailable', reason: unavailableReason };
  }
  return {
    value: (numerator / denominator) * scale,
    status: 'ok',
    reason: null,
  };
}

export function detectEventStage(
  asOfDate: string,
  eventStartDate: string,
  eventEndDate: string
): EventStage {
  if (asOfDate < eventStartDate) return 'pre_event';
  if (asOfDate <= eventEndDate) return 'during_event';
  return 'post_event';
}

function resolveLatestTarget(
  targets: TargetRecord[],
  cutoffMs: number
): { target: TargetRecord | null; reason: string | null } {
  const eligible = targets
    .filter((t) => {
      const ms = toMs(t.effective_at);
      return Number.isFinite(ms) && ms <= cutoffMs;
    })
    .sort((a, b) => toMs(a.effective_at) - toMs(b.effective_at));

  if (eligible.length === 0) {
    return {
      target: null,
      reason: 'No target version effective on or before selected as-of date.',
    };
  }
  return { target: eligible[eligible.length - 1], reason: null };
}

function resolvePersonStatusMap(params: {
  dataset: NormalizedWorkbookDataset;
  externalPeopleById: Map<string, PersonRecord>;
  cutoffMs: number;
}) {
  const { dataset, externalPeopleById, cutoffMs } = params;

  const eligibleRegs = dataset.registrations.filter((r) => {
    const ms = toMs(r.registered_at);
    return Number.isFinite(ms) && ms <= cutoffMs && externalPeopleById.has(r.person_id);
  });
  const eligibleRegById = new Map(eligibleRegs.map((r) => [r.registration_id, r]));

  const latestStatusByRegId = new Map<
    string,
    { status: string; rawStatus: string; effectiveMs: number; seq: number }
  >();
  const everConfirmedPeople = new Set<string>();

  dataset.registrationHistory.forEach((h, idx) => {
    const ms = toMs(h.effective_at);
    if (!Number.isFinite(ms) || ms > cutoffMs) return;
    if (!eligibleRegById.has(h.registration_id)) return;
    const rawStatus = h.status.trim();
    const status = rawStatus.toLowerCase();
    if (status === 'confirmed') {
      everConfirmedPeople.add(h.person_id);
    }
    const prev = latestStatusByRegId.get(h.registration_id);
    if (!prev || ms > prev.effectiveMs || (ms === prev.effectiveMs && idx > prev.seq)) {
      latestStatusByRegId.set(h.registration_id, {
        status,
        rawStatus,
        effectiveMs: ms,
        seq: idx,
      });
    }
  });

  const entriesPerPerson = new Map<
    string,
    { status: string; rawStatus: string; effectiveMs: number }[]
  >();
  for (const reg of eligibleRegs) {
    const resolved = latestStatusByRegId.get(reg.registration_id) ?? {
      status: 'interested',
      rawStatus: 'interested',
      effectiveMs: toMs(reg.registered_at),
    };
    if (!entriesPerPerson.has(reg.person_id)) entriesPerPerson.set(reg.person_id, []);
    entriesPerPerson.get(reg.person_id)!.push({
      status: resolved.status,
      rawStatus: resolved.rawStatus,
      effectiveMs: resolved.effectiveMs,
    });
  }

  const resolvedStatusByPerson = new Map<
    string,
    { status: 'confirmed' | 'waitlisted' | 'interested' | 'cancelled' | 'other'; rawStatus: string; effectiveMs: number }
  >();

  for (const [pid, list] of entriesPerPerson.entries()) {
    const pick = (target: string) =>
      list
        .filter((item) => item.status === target)
        .sort((a, b) => b.effectiveMs - a.effectiveMs)[0];

    const conf = pick('confirmed');
    const wait = pick('waitlisted');
    const inter = pick('interested');
    const canc = pick('cancelled');
    const other = list
      .filter(
        (item) =>
          item.status !== 'confirmed' &&
          item.status !== 'waitlisted' &&
          item.status !== 'interested' &&
          item.status !== 'cancelled'
      )
      .sort((a, b) => b.effectiveMs - a.effectiveMs)[0];

    if (conf) {
      resolvedStatusByPerson.set(pid, {
        status: 'confirmed',
        rawStatus: conf.rawStatus,
        effectiveMs: conf.effectiveMs,
      });
    } else if (wait) {
      resolvedStatusByPerson.set(pid, {
        status: 'waitlisted',
        rawStatus: wait.rawStatus,
        effectiveMs: wait.effectiveMs,
      });
    } else if (inter) {
      resolvedStatusByPerson.set(pid, {
        status: 'interested',
        rawStatus: inter.rawStatus,
        effectiveMs: inter.effectiveMs,
      });
    } else if (other) {
      resolvedStatusByPerson.set(pid, {
        status: 'other',
        rawStatus: other.rawStatus || 'other',
        effectiveMs: other.effectiveMs,
      });
    } else if (canc) {
      resolvedStatusByPerson.set(pid, {
        status: 'cancelled',
        rawStatus: canc.rawStatus,
        effectiveMs: canc.effectiveMs,
      });
    }
  }

  return {
    eligibleRegs,
    everConfirmedPeople,
    resolvedStatusByPerson,
  };
}

export function computeHistoricalOverviewAnalysis(
  dataset: NormalizedWorkbookDataset,
  asOfDate?: string,
  selectedChannel?: string | null
): HistoricalOverviewAnalysis {
  const tz = dataset.event.timezone || 'Asia/Kolkata';
  const historyStart = extractLocalDateInTimeZone(dataset.event.history_start, tz);
  const historyEnd = extractLocalDateInTimeZone(dataset.event.history_end, tz);
  const eventStartDate = extractLocalDateInTimeZone(dataset.event.event_starts_at, tz);
  const eventEndDate = extractLocalDateInTimeZone(dataset.event.event_ends_at, tz);

  const resolvedAsOf = asOfDate
    ? extractLocalDateInTimeZone(asOfDate, tz)
    : historyEnd;
  const cutoffMs = getEndOfDayMs(resolvedAsOf, tz);
  const eventStage = detectEventStage(resolvedAsOf, eventStartDate, eventEndDate);

  const campaignById = new Map<string, CampaignRecord>(
    dataset.campaigns.map((c) => [c.campaign_id, c])
  );
  const channelNamesOrdered: string[] = [];
  const channelCampaigns = new Map<string, CampaignRecord[]>();
  for (const c of dataset.campaigns) {
    if (!channelCampaigns.has(c.channel)) {
      channelCampaigns.set(c.channel, []);
      channelNamesOrdered.push(c.channel);
    }
    channelCampaigns.get(c.channel)!.push(c);
  }

  const normalizedSelectedChannel =
    selectedChannel &&
    selectedChannel !== 'ALL' &&
    channelCampaigns.has(selectedChannel)
      ? selectedChannel
      : null;

  const { target: activeTarget, reason: targetAvailabilityReason } = resolveLatestTarget(
    dataset.targets,
    cutoffMs
  );

  // Daily marketing aggregates up to resolvedAsOf
  const dailyFiltered = dataset.dailyMarketing.filter(
    (d) => d.activity_date <= resolvedAsOf
  );
  let eventNetSpendInr = 0;
  let eventImpressions = 0;
  let eventClicks = 0;
  const spendByChannel = new Map<string, number>();
  const impByChannel = new Map<string, number>();
  const clicksByChannel = new Map<string, number>();

  for (const row of dailyFiltered) {
    eventNetSpendInr += row.marketing_spend_inr;
    eventImpressions += row.impressions;
    eventClicks += row.clicks;
    const ch = campaignById.get(row.campaign_id)?.channel;
    if (ch) {
      spendByChannel.set(ch, (spendByChannel.get(ch) ?? 0) + row.marketing_spend_inr);
      impByChannel.set(ch, (impByChannel.get(ch) ?? 0) + row.impressions);
      clicksByChannel.set(ch, (clicksByChannel.get(ch) ?? 0) + row.clicks);
    }
  }

  // External people up to cutoff (first-campaign attribution via People.first_campaign_id)
  const externalPeopleById = new Map<string, PersonRecord>();
  const personChannel = new Map<string, string>();
  let internalOrStaffExcluded = 0;
  const leadsByChannel = new Map<string, Set<string>>();
  const campaignIdentifiedPeople = new Set<string>();

  for (const p of dataset.people) {
    const ms = toMs(p.first_seen_at);
    if (!Number.isFinite(ms) || ms > cutoffMs) continue;
    if (!isExternalPerson(p.person_type)) {
      internalOrStaffExcluded += 1;
      continue;
    }
    externalPeopleById.set(p.person_id, p);
    if (p.first_campaign_id && campaignById.has(p.first_campaign_id)) {
      const ch = campaignById.get(p.first_campaign_id)!.channel;
      campaignIdentifiedPeople.add(p.person_id);
      personChannel.set(p.person_id, ch);
      if (!leadsByChannel.has(ch)) leadsByChannel.set(ch, new Set());
      leadsByChannel.get(ch)!.add(p.person_id);
    }
  }

  const { eligibleRegs, everConfirmedPeople, resolvedStatusByPerson } =
    resolvePersonStatusMap({
      dataset,
      externalPeopleById,
      cutoffMs,
    });

  const uniqueRegisteredPeople = new Set(eligibleRegs.map((r) => r.person_id));
  const campaignAttributedRegistered = new Set<string>();
  const nonCampaignRegistered = new Set<string>();
  for (const pid of uniqueRegisteredPeople) {
    if (personChannel.has(pid)) {
      campaignAttributedRegistered.add(pid);
    } else {
      nonCampaignRegistered.add(pid);
    }
  }

  // Check-ins up to cutoff
  const checkInsFiltered = dataset.checkIns.filter((c) => {
    const ms = toMs(c.occurred_at);
    return Number.isFinite(ms) && ms <= cutoffMs && externalPeopleById.has(c.person_id);
  });

  const verifiedAdmittedPeople = new Set<string>();
  const attemptedPeople = new Set<string>();
  const deniedPeople = new Set<string>();

  for (const c of checkInsFiltered) {
    attemptedPeople.add(c.person_id);
    const res = c.result.trim().toLowerCase();
    const ver = c.verification.trim().toLowerCase();
    if (res === 'admitted' && ver === 'verified') {
      verifiedAdmittedPeople.add(c.person_id);
    } else if (res === 'denied') {
      deniedPeople.add(c.person_id);
    }
  }

  let resolvedDeniedThenAdmitted = 0;
  for (const pid of deniedPeople) {
    if (verifiedAdmittedPeople.has(pid)) {
      resolvedDeniedThenAdmitted += 1;
    }
  }

  const registeredVerifiedAll = new Set<string>();
  const walkInVerifiedAll = new Set<string>();
  const campaignAttributedVerifiedAll = new Set<string>();

  for (const pid of verifiedAdmittedPeople) {
    if (uniqueRegisteredPeople.has(pid)) {
      registeredVerifiedAll.add(pid);
      if (personChannel.has(pid)) {
        campaignAttributedVerifiedAll.add(pid);
      }
    } else {
      walkInVerifiedAll.add(pid);
    }
  }

  const totalEventVerifiedAttendance = verifiedAdmittedPeople.size;
  const campaignAttributedVerifiedAttendance = campaignAttributedVerifiedAll.size;

  // Build channel-level rows using strict first-campaign attribution
  const computeCohortMetrics = (personIds: Set<string> | null) => {
    const inScope = (pid: string) => (personIds === null ? true : personIds.has(pid));

    const leadsCount =
      personIds === null
        ? campaignIdentifiedPeople.size
        : Array.from(personIds).filter((pid) => campaignIdentifiedPeople.has(pid)).length;

    const regSet = new Set<string>();
    const regCampaignSet = new Set<string>();
    const regNonCampaignSet = new Set<string>();
    for (const pid of uniqueRegisteredPeople) {
      if (!inScope(pid)) continue;
      regSet.add(pid);
      if (personChannel.has(pid)) regCampaignSet.add(pid);
      else regNonCampaignSet.add(pid);
    }

    const confirmedSet = new Set<string>();
    const cancelledSet = new Set<string>();
    const waitlistedSet = new Set<string>();
    const interestedSet = new Set<string>();
    const otherSet = new Set<string>();
    const otherStatusLabels: Record<string, number> = {};
    let waitlistedOlderThan7Days = 0;

    for (const pid of regSet) {
      const resolved = resolvedStatusByPerson.get(pid);
      if (!resolved) continue;
      if (resolved.status === 'confirmed') {
        confirmedSet.add(pid);
      } else if (resolved.status === 'waitlisted') {
        waitlistedSet.add(pid);
        if (
          Number.isFinite(resolved.effectiveMs) &&
          cutoffMs - resolved.effectiveMs > 7 * DAY_MS
        ) {
          waitlistedOlderThan7Days += 1;
        }
      } else if (resolved.status === 'interested') {
        interestedSet.add(pid);
      } else if (resolved.status === 'cancelled') {
        cancelledSet.add(pid);
      } else {
        otherSet.add(pid);
        const key = resolved.rawStatus || 'other';
        otherStatusLabels[key] = (otherStatusLabels[key] ?? 0) + 1;
      }
    }

    const everConfirmedCount = Array.from(everConfirmedPeople).filter(
      (pid) => regSet.has(pid)
    ).length;

    // Campaign-attributed subset for nested funnel stages
    const confirmedCampaignCount = Array.from(confirmedSet).filter((pid) =>
      personChannel.has(pid)
    ).length;

    // Verified registered attendees in scope
    const regVerifiedSet = new Set<string>();
    const confirmedAndVerifiedSet = new Set<string>();
    for (const pid of registeredVerifiedAll) {
      if (!inScope(pid)) continue;
      regVerifiedSet.add(pid);
      if (confirmedSet.has(pid)) {
        confirmedAndVerifiedSet.add(pid);
      }
    }
    const nonConfirmedVerifiedAttendees =
      regVerifiedSet.size - confirmedAndVerifiedSet.size;

    const regVerifiedCampaignCount = Array.from(regVerifiedSet).filter((pid) =>
      personChannel.has(pid)
    ).length;
    const confirmedAndVerifiedCampaignCount = Array.from(confirmedAndVerifiedSet).filter(
      (pid) => personChannel.has(pid)
    ).length;

    let noRecordedAttempt = 0;
    let unresolvedAttempts = 0;
    let unresolvedDeniedAttempts = 0;
    let unresolvedPendingOrOtherAttempts = 0;

    for (const pid of confirmedSet) {
      if (verifiedAdmittedPeople.has(pid)) continue;
      if (!attemptedPeople.has(pid)) {
        noRecordedAttempt += 1;
      } else {
        unresolvedAttempts += 1;
        if (deniedPeople.has(pid)) {
          unresolvedDeniedAttempts += 1;
        } else {
          unresolvedPendingOrOtherAttempts += 1;
        }
      }
    }

    return {
      leadsCount,
      regSet,
      regCampaignSet,
      regNonCampaignSet,
      confirmedSet,
      cancelledSet,
      waitlistedSet,
      waitlistedOlderThan7Days,
      interestedSet,
      otherSet,
      otherStatusLabels,
      everConfirmedCount,
      confirmedCampaignCount,
      regVerifiedSet,
      confirmedAndVerifiedSet,
      nonConfirmedVerifiedAttendees,
      regVerifiedCampaignCount,
      confirmedAndVerifiedCampaignCount,
      noRecordedAttempt,
      unresolvedAttempts,
      unresolvedDeniedAttempts,
      unresolvedPendingOrOtherAttempts,
    };
  };

  const channels: HistoricalChannelRow[] = channelNamesOrdered.map((channelName, idx) => {
    const camps = channelCampaigns.get(channelName) ?? [];
    const matchedSeed = CHANNEL_BENCHMARKS.find(
      (b) => b.name.toLowerCase() === channelName.toLowerCase()
    );
    const channelPeople = leadsByChannel.get(channelName) ?? new Set<string>();
    // Include any external person attributed via first_campaign_id even if seen after? (Already filtered <= cutoffMs)
    const cohort = computeCohortMetrics(channelPeople);
    const spendInr = spendByChannel.get(channelName) ?? 0;
    const impressions = impByChannel.get(channelName) ?? 0;
    const clicks = clicksByChannel.get(channelName) ?? 0;
    const att = cohort.regVerifiedSet.size;

    const attReason =
      eventStage === 'pre_event' && att === 0
        ? 'Not yet measurable before event start.'
        : 'No verified channel-attributed attendees by cutoff.';

    return {
      channelId: matchedSeed?.id ?? `C${String(idx + 1).padStart(2, '0')}`,
      channelName,
      campaignCount: camps.length,
      campaignNames: camps.map((c) => c.campaign_name),
      spendInr,
      spendSharePct: makeAvailability(
        spendInr,
        eventNetSpendInr,
        100,
        'Event net spend is zero or negative; spend share unavailable.'
      ),
      impressions,
      clicks,
      ctrPct: makeRateMetric(
        clicks,
        impressions,
        100,
        'Zero impressions in period; CTR unavailable.'
      ),
      identifiedLeads: cohort.leadsCount,
      registeredPeople: cohort.regSet.size,
      confirmedPeople: cohort.confirmedSet.size,
      cancelledPeople: cohort.cancelledSet.size,
      waitlistedPeople: cohort.waitlistedSet.size,
      waitlistedOlderThan7Days: cohort.waitlistedOlderThan7Days,
      interestedPeople: cohort.interestedSet.size,
      otherStatusPeople: cohort.otherSet.size,
      verifiedAttendees: att,
      confirmedAndVerifiedAttendees: cohort.confirmedAndVerifiedSet.size,
      nonConfirmedVerifiedAttendees: cohort.nonConfirmedVerifiedAttendees,
      attendanceShareOfTotalPct: makeRateMetric(
        att,
        totalEventVerifiedAttendance,
        100,
        eventStage === 'pre_event'
          ? 'Not yet measurable before event start.'
          : 'Zero total verified external attendance by cutoff.'
      ),
      attendanceShareOfCampaignPct: makeRateMetric(
        att,
        campaignAttributedVerifiedAttendance,
        100,
        eventStage === 'pre_event'
          ? 'Not yet measurable before event start.'
          : 'Zero campaign-attributed verified attendance by cutoff.'
      ),
      cpaInr: makeRateMetric(spendInr, att, 1, attReason),
      cplInr: makeRateMetric(
        spendInr,
        cohort.leadsCount,
        1,
        'No identified campaign leads in channel.'
      ),
      cprInr: makeRateMetric(
        spendInr,
        cohort.regSet.size,
        1,
        'No registered people in channel.'
      ),
      leadToRegPct: makeRateMetric(
        cohort.regCampaignSet.size,
        cohort.leadsCount,
        100,
        'No identified campaign leads in channel.'
      ),
      regToConfirmPct: makeRateMetric(
        cohort.confirmedSet.size,
        cohort.regSet.size,
        100,
        'No registered people in channel.'
      ),
      confirmToAttendPct: makeRateMetric(
        cohort.confirmedAndVerifiedSet.size,
        cohort.confirmedSet.size,
        100,
        cohort.confirmedSet.size <= 0
          ? 'No confirmed people in channel.'
          : 'Not measurable.'
      ),
      leadToAttendPct: makeRateMetric(
        att,
        cohort.leadsCount,
        100,
        'No identified campaign leads in channel.'
      ),
      noRecordedAttempt: cohort.noRecordedAttempt,
      unresolvedAttempts: cohort.unresolvedAttempts,
    };
  });

  // Scoped metrics (All Channels vs selected channel)
  const scopedPeopleSet = normalizedSelectedChannel
    ? leadsByChannel.get(normalizedSelectedChannel) ?? new Set<string>()
    : null;
  const scopedCohort = computeCohortMetrics(scopedPeopleSet);
  const scopedSpend = normalizedSelectedChannel
    ? spendByChannel.get(normalizedSelectedChannel) ?? 0
    : eventNetSpendInr;
  const scopedImpressions = normalizedSelectedChannel
    ? impByChannel.get(normalizedSelectedChannel) ?? 0
    : eventImpressions;
  const scopedClicks = normalizedSelectedChannel
    ? clicksByChannel.get(normalizedSelectedChannel) ?? 0
    : eventClicks;

  const scopedVerifiedAttendance = normalizedSelectedChannel
    ? scopedCohort.regVerifiedSet.size
    : totalEventVerifiedAttendance;

  const cpaUnavailableReason =
    eventStage === 'pre_event' && scopedVerifiedAttendance === 0
      ? 'Not yet measurable before event start.'
      : 'Zero verified attendance in scope by cutoff.';

  const funnelLeadCount = scopedCohort.leadsCount;
  const funnelRegCount = scopedCohort.regCampaignSet.size;
  const funnelConfCount =
    normalizedSelectedChannel === null && scopedCohort.regNonCampaignSet.size === 0
      ? scopedCohort.confirmedSet.size
      : scopedCohort.confirmedCampaignCount;
  const funnelAttCount =
    normalizedSelectedChannel === null && scopedCohort.regNonCampaignSet.size === 0
      ? scopedCohort.confirmedAndVerifiedSet.size
      : scopedCohort.confirmedAndVerifiedCampaignCount;

  const funnelStages: HistoricalFunnelStage[] = [
    {
      id: 'leads',
      label: 'Identified Campaign Leads',
      shortLabel: 'Leads',
      count: funnelLeadCount,
      conversionFromLeadsPct: makeRateMetric(
        funnelLeadCount,
        funnelLeadCount,
        100,
        'No identified campaign leads in scope.'
      ),
      stepConversionPct: makeRateMetric(
        funnelLeadCount,
        funnelLeadCount,
        100,
        'No identified campaign leads in scope.'
      ),
      dropOffFromPrevious: null,
      note:
        normalizedSelectedChannel === null
          ? `${externalPeopleById.size.toLocaleString('en-US')} total identified external people (${(
              externalPeopleById.size - campaignIdentifiedPeople.size
            ).toLocaleString('en-US')} non-campaign / walk-in)`
          : `First-campaign attributed leads for ${normalizedSelectedChannel}`,
    },
    {
      id: 'registered',
      label: 'Campaign-Attributed Registered',
      shortLabel: 'Registered',
      count: funnelRegCount,
      conversionFromLeadsPct: makeRateMetric(
        funnelRegCount,
        funnelLeadCount,
        100,
        'No identified campaign leads in scope.'
      ),
      stepConversionPct: makeRateMetric(
        funnelRegCount,
        funnelLeadCount,
        100,
        'No identified campaign leads in scope.'
      ),
      dropOffFromPrevious: Math.max(0, funnelLeadCount - funnelRegCount),
      note:
        scopedCohort.regNonCampaignSet.size > 0
          ? `+${scopedCohort.regNonCampaignSet.size} registered outside campaign attribution disclosed separately`
          : null,
    },
    {
      id: 'confirmed',
      label: 'Current Confirmations (as of cutoff)',
      shortLabel: 'Confirmed',
      count: funnelConfCount,
      conversionFromLeadsPct: makeRateMetric(
        funnelConfCount,
        funnelLeadCount,
        100,
        'No identified campaign leads in scope.'
      ),
      stepConversionPct: makeRateMetric(
        funnelConfCount,
        funnelRegCount,
        100,
        'No campaign-attributed registrations in scope.'
      ),
      dropOffFromPrevious: Math.max(0, funnelRegCount - funnelConfCount),
      note: `Current confirmed count (ever-confirmed: ${scopedCohort.everConfirmedCount.toLocaleString('en-US')})`,
    },
    {
      id: 'attended',
      label: 'Confirmed & Verified Attendees',
      shortLabel: 'Verified Reg.',
      count: funnelAttCount,
      conversionFromLeadsPct: makeRateMetric(
        funnelAttCount,
        funnelLeadCount,
        100,
        'No identified campaign leads in scope.'
      ),
      stepConversionPct:
        eventStage === 'pre_event' && funnelAttCount === 0
          ? {
              numerator: 0,
              denominator: funnelConfCount,
              value: null,
              status: 'unavailable',
              reason: 'Attendance outcome not yet measurable before event start.',
            }
          : makeRateMetric(
              funnelAttCount,
              funnelConfCount,
              100,
              'No currently confirmed people in scope.'
            ),
      dropOffFromPrevious:
        eventStage === 'pre_event' && funnelAttCount === 0
          ? null
          : Math.max(0, funnelConfCount - funnelAttCount),
      note:
        eventStage === 'pre_event' && funnelAttCount === 0
          ? 'Pre-event snapshot: attendance not yet measurable'
          : scopedCohort.nonConfirmedVerifiedAttendees > 0
          ? `+${scopedCohort.nonConfirmedVerifiedAttendees} verified attendees whose latest status is no longer confirmed`
          : normalizedSelectedChannel === null
          ? `+${walkInVerifiedAll.size.toLocaleString('en-US')} separate walk-ins = ${totalEventVerifiedAttendance.toLocaleString('en-US')} total`
          : 'Excludes unlinked event walk-ins',
    },
  ];

  const attendanceOutcomeMeasurable = eventStage !== 'pre_event' || scopedCohort.regVerifiedSet.size > 0;
  const attendanceOutcomeLabel =
    eventStage === 'pre_event'
      ? 'Not yet measurable (before event start)'
      : eventStage === 'during_event'
      ? 'Not yet admitted / unresolved as of cutoff (event in progress)'
      : 'Confirmed without verified admission (post-event)';

  const leakage: HistoricalLeakageBreakdown = {
    totalRegisteredInScope: scopedCohort.regSet.size,
    campaignAttributedRegistered: scopedCohort.regCampaignSet.size,
    nonCampaignRegistered: scopedCohort.regNonCampaignSet.size,
    notConfirmedTotal:
      scopedCohort.cancelledSet.size +
      scopedCohort.waitlistedSet.size +
      scopedCohort.interestedSet.size +
      scopedCohort.otherSet.size,
    cancelled: scopedCohort.cancelledSet.size,
    waitlisted: scopedCohort.waitlistedSet.size,
    waitlistedOlderThan7Days: scopedCohort.waitlistedOlderThan7Days,
    interested: scopedCohort.interestedSet.size,
    otherStatus: scopedCohort.otherSet.size,
    otherStatusLabels: scopedCohort.otherStatusLabels,
    currentlyConfirmed: scopedCohort.confirmedSet.size,
    confirmedAndVerified: scopedCohort.confirmedAndVerifiedSet.size,
    nonConfirmedVerifiedAttendees: scopedCohort.nonConfirmedVerifiedAttendees,
    confirmedWithoutAttendance: Math.max(
      0,
      scopedCohort.confirmedSet.size - scopedCohort.confirmedAndVerifiedSet.size
    ),
    noRecordedAttempt: scopedCohort.noRecordedAttempt,
    unresolvedAttempts: scopedCohort.unresolvedAttempts,
    unresolvedDeniedAttempts: scopedCohort.unresolvedDeniedAttempts,
    unresolvedPendingOrOtherAttempts: scopedCohort.unresolvedPendingOrOtherAttempts,
    resolvedDeniedThenAdmitted:
      normalizedSelectedChannel === null
        ? resolvedDeniedThenAdmitted
        : Array.from(deniedPeople).filter(
            (pid) => verifiedAdmittedPeople.has(pid) && scopedPeopleSet!.has(pid)
          ).length,
    attendanceOutcomeMeasurable,
    attendanceOutcomeLabel,
  };

  // Event-wide Target Comparisons (always event-wide even if a channel is selected)
  const targetComparisons: TargetComparisonRow[] = [];
  if (activeTarget) {
    const identifiedActual = externalPeopleById.size;
    const regActual = uniqueRegisteredPeople.size;
    const attActual = totalEventVerifiedAttendance;
    const budgetActual = eventNetSpendInr;

    targetComparisons.push(
      {
        key: 'identified_people',
        label: 'Identified External People (incl. walk-ins)',
        target: activeTarget.identified_external_people_goal,
        actual: identifiedActual,
        gap: identifiedActual - activeTarget.identified_external_people_goal,
        remaining: null,
        attainmentPct: makeAvailability(
          identifiedActual,
          activeTarget.identified_external_people_goal,
          100,
          'Target goal is zero.'
        ),
        measurable: true,
        note: null,
      },
      {
        key: 'registrations',
        label: 'Unique Registrations',
        target: activeTarget.registration_goal,
        actual: regActual,
        gap: regActual - activeTarget.registration_goal,
        remaining: null,
        attainmentPct: makeAvailability(
          regActual,
          activeTarget.registration_goal,
          100,
          'Target goal is zero.'
        ),
        measurable: true,
        note: null,
      },
      {
        key: 'attendance',
        label: 'Verified External Attendance',
        target: activeTarget.unique_external_visitors_goal,
        actual: attActual,
        gap: attActual - activeTarget.unique_external_visitors_goal,
        remaining: null,
        attainmentPct:
          eventStage === 'pre_event' && attActual === 0
            ? {
                value: null,
                status: 'unavailable',
                reason: 'Attendance is not yet measurable before event start.',
              }
            : makeAvailability(
                attActual,
                activeTarget.unique_external_visitors_goal,
                100,
                'Target goal is zero.'
              ),
        measurable: eventStage !== 'pre_event' || attActual > 0,
        note:
          eventStage === 'pre_event' && attActual === 0
            ? 'Not yet measurable before event start'
            : null,
      },
      {
        key: 'budget',
        label: 'Marketing Budget Utilisation',
        target: activeTarget.marketing_budget_inr,
        actual: budgetActual,
        gap: budgetActual - activeTarget.marketing_budget_inr,
        remaining: activeTarget.marketing_budget_inr - budgetActual,
        attainmentPct: makeAvailability(
          budgetActual,
          activeTarget.marketing_budget_inr,
          100,
          'Approved budget is zero.'
        ),
        measurable: true,
        note: null,
      }
    );
  }

  const reconciliationNotes: string[] = [];
  if (scopedCohort.regNonCampaignSet.size > 0) {
    reconciliationNotes.push(
      `${scopedCohort.regNonCampaignSet.size} registered external person(s) lack first-campaign attribution and are disclosed separately from the campaign-acquired funnel.`
    );
  }
  if (scopedCohort.nonConfirmedVerifiedAttendees > 0) {
    reconciliationNotes.push(
      `${scopedCohort.nonConfirmedVerifiedAttendees} verified registered attendee(s) have a latest registration status that is no longer confirmed (non-nested state); cohort intersection is used for Confirmed → Attended rate.`
    );
  }
  if (scopedCohort.otherSet.size > 0) {
    const labelSummary = Object.entries(scopedCohort.otherStatusLabels)
      .map(([k, v]) => `${v} ${k}`)
      .join(', ');
    reconciliationNotes.push(
      `Retained non-standard registration statuses outside cancelled/waitlisted/interested: ${labelSummary}.`
    );
  }
  if (internalOrStaffExcluded > 0) {
    reconciliationNotes.push(
      `${internalOrStaffExcluded} internal/staff/test person record(s) excluded from external metrics.`
    );
  }

  return {
    datasetId: dataset.datasetId,
    eventName: dataset.event.event_name,
    provenance: dataset.provenance,
    timezone: tz,
    currency: dataset.event.currency,
    historyStart,
    historyEnd,
    eventStartDate,
    eventEndDate,
    asOfDate: resolvedAsOf,
    eventStage,
    selectedChannel: normalizedSelectedChannel,
    availableChannels: channelNamesOrdered,
    headline: {
      verifiedExternalAttendance: scopedVerifiedAttendance,
      netMarketingSpendInr: scopedSpend,
      uniqueRegistrations: scopedCohort.regSet.size,
      cpaInr: makeRateMetric(
        scopedSpend,
        scopedVerifiedAttendance,
        1,
        cpaUnavailableReason
      ),
    },
    supporting: {
      identifiedExternalPeople: externalPeopleById.size,
      identifiedCampaignLeads: scopedCohort.leadsCount,
      unlinkedIdentifiedPeople: Math.max(
        0,
        externalPeopleById.size - campaignIdentifiedPeople.size
      ),
      currentlyConfirmed: scopedCohort.confirmedSet.size,
      everConfirmed: scopedCohort.everConfirmedCount,
      registeredVerifiedAttendees: scopedCohort.regVerifiedSet.size,
      walkInVerifiedAttendees: walkInVerifiedAll.size,
      totalEventVerifiedAttendance,
      campaignAttributedVerifiedAttendance,
      eventNetSpendInr,
      spendSharePct: makeRateMetric(
        scopedSpend,
        eventNetSpendInr,
        100,
        'Event net spend is zero or negative.'
      ),
      attendanceShareOfTotalPct: makeRateMetric(
        scopedCohort.regVerifiedSet.size,
        totalEventVerifiedAttendance,
        100,
        eventStage === 'pre_event'
          ? 'Not yet measurable before event start.'
          : 'Zero total verified external attendance.'
      ),
      attendanceShareOfCampaignPct: makeRateMetric(
        scopedCohort.regVerifiedSet.size,
        campaignAttributedVerifiedAttendance,
        100,
        eventStage === 'pre_event'
          ? 'Not yet measurable before event start.'
          : 'Zero campaign-attributed verified attendance.'
      ),
      cplInr: makeRateMetric(
        scopedSpend,
        scopedCohort.leadsCount,
        1,
        'No identified campaign leads in scope.'
      ),
      cprInr: makeRateMetric(
        scopedSpend,
        scopedCohort.regSet.size,
        1,
        'No unique registrations in scope.'
      ),
      impressions: scopedImpressions,
      clicks: scopedClicks,
      ctrPct: makeRateMetric(
        scopedClicks,
        scopedImpressions,
        100,
        'Zero impressions in scope; CTR unavailable.'
      ),
      leadToRegPct: makeRateMetric(
        scopedCohort.regCampaignSet.size,
        scopedCohort.leadsCount,
        100,
        'No identified campaign leads in scope.'
      ),
      regToConfirmPct: makeRateMetric(
        scopedCohort.confirmedSet.size,
        scopedCohort.regSet.size,
        100,
        'No unique registrations in scope.'
      ),
      confirmToAttendPct:
        eventStage === 'pre_event' && scopedCohort.confirmedAndVerifiedSet.size === 0
          ? {
              numerator: 0,
              denominator: scopedCohort.confirmedSet.size,
              value: null,
              status: 'unavailable',
              reason: 'Attendance outcome not yet measurable before event start.',
            }
          : makeRateMetric(
              scopedCohort.confirmedAndVerifiedSet.size,
              scopedCohort.confirmedSet.size,
              100,
              'No currently confirmed external people in scope.'
            ),
      leadToAttendPct:
        eventStage === 'pre_event' && scopedCohort.regVerifiedCampaignCount === 0
          ? {
              numerator: 0,
              denominator: scopedCohort.leadsCount,
              value: null,
              status: 'unavailable',
              reason: 'Attendance outcome not yet measurable before event start.',
            }
          : makeRateMetric(
              scopedCohort.regVerifiedCampaignCount,
              scopedCohort.leadsCount,
              100,
              'No identified campaign leads in scope.'
            ),
      internalOrStaffExcluded,
    },
    targets: {
      activeTarget,
      targetAvailabilityReason,
      budgetUtilisationPct: activeTarget
        ? makeRateMetric(
            eventNetSpendInr,
            activeTarget.marketing_budget_inr,
            100,
            'Approved marketing budget is zero.'
          )
        : {
            numerator: eventNetSpendInr,
            denominator: 0,
            value: null,
            status: 'unavailable',
            reason: targetAvailabilityReason ?? 'No active target.',
          },
      budgetRemainingInr: activeTarget
        ? activeTarget.marketing_budget_inr - eventNetSpendInr
        : null,
      comparisons: targetComparisons,
    },
    funnelStages,
    leakage,
    channels,
    reconciliationNotes,
  };
}

export type ChannelSortKey =
  | 'channelName'
  | 'spendInr'
  | 'spendSharePct'
  | 'identifiedLeads'
  | 'registeredPeople'
  | 'confirmedPeople'
  | 'verifiedAttendees'
  | 'attendanceShareOfTotalPct'
  | 'cpaInr'
  | 'cplInr'
  | 'cprInr'
  | 'ctrPct'
  | 'leadToAttendPct';

function extractChannelNumericSortVal(
  row: HistoricalChannelRow,
  key: Exclude<ChannelSortKey, 'channelName'>
): number | null {
  switch (key) {
    case 'spendInr':
      return row.spendInr;
    case 'spendSharePct':
      return row.spendSharePct.value;
    case 'identifiedLeads':
      return row.identifiedLeads;
    case 'registeredPeople':
      return row.registeredPeople;
    case 'confirmedPeople':
      return row.confirmedPeople;
    case 'verifiedAttendees':
      return row.verifiedAttendees;
    case 'attendanceShareOfTotalPct':
      return row.attendanceShareOfTotalPct.value;
    case 'cpaInr':
      return row.cpaInr.value;
    case 'cplInr':
      return row.cplInr.value;
    case 'cprInr':
      return row.cprInr.value;
    case 'ctrPct':
      return row.ctrPct.value;
    case 'leadToAttendPct':
      return row.leadToAttendPct.value;
  }
}

/**
 * Sorts channels dynamically while always placing unavailable (null) values at the bottom (H09).
 */
export function sortHistoricalChannels(
  rows: HistoricalChannelRow[],
  sortKey: ChannelSortKey,
  sortAsc: boolean
): HistoricalChannelRow[] {
  const copy = [...rows];
  copy.sort((a, b) => {
    if (sortKey === 'channelName') {
      return sortAsc
        ? a.channelName.localeCompare(b.channelName)
        : b.channelName.localeCompare(a.channelName);
    }
    const valA = extractChannelNumericSortVal(a, sortKey);
    const valB = extractChannelNumericSortVal(b, sortKey);
    if (valA === null && valB === null) return a.channelName.localeCompare(b.channelName);
    if (valA === null) return 1;
    if (valB === null) return -1;
    const diff = sortAsc ? valA - valB : valB - valA;
    return diff !== 0 ? diff : a.channelName.localeCompare(b.channelName);
  });
  return copy;
}

// ---------- Calendar Date & Time-Series Helpers ----------

function parseYmd(ymd: string): { year: number; month: number; day: number } {
  const [y, m, d] = ymd.split('-').map(Number);
  return { year: y, month: m, day: d };
}

function formatYmd(dt: Date): string {
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

function addDaysYmd(ymd: string, deltaDays: number): string {
  const { year, month, day } = parseYmd(ymd);
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return formatYmd(dt);
}

function getMondayOfWeekYmd(ymd: string): string {
  const { year, month, day } = parseYmd(ymd);
  const dt = new Date(Date.UTC(year, month - 1, day));
  const dow = (dt.getUTCDay() + 6) % 7; // 0 = Monday, 6 = Sunday
  return addDaysYmd(ymd, -dow);
}

interface CalendarBucket {
  key: string;
  label: string;
  startDate: string;
  endDate: string;
  isPartial: boolean;
}

function buildCalendarBuckets(
  rangeStart: string,
  rangeEnd: string,
  granularity: TrendGranularity
): CalendarBucket[] {
  if (rangeStart > rangeEnd) return [];
  const buckets: CalendarBucket[] = [];

  if (granularity === 'daily') {
    let cursor = rangeStart;
    while (cursor <= rangeEnd) {
      buckets.push({
        key: cursor,
        label: cursor.slice(5), // MM-DD
        startDate: cursor,
        endDate: cursor,
        isPartial: false,
      });
      cursor = addDaysYmd(cursor, 1);
    }
    return buckets;
  }

  let weekMonday = getMondayOfWeekYmd(rangeStart);
  while (weekMonday <= rangeEnd) {
    const weekSunday = addDaysYmd(weekMonday, 6);
    const startDate = weekMonday < rangeStart ? rangeStart : weekMonday;
    const endDate = weekSunday > rangeEnd ? rangeEnd : weekSunday;
    const isPartial = startDate > weekMonday || endDate < weekSunday;
    buckets.push({
      key: weekMonday,
      label: isPartial ? `${startDate.slice(5)}*` : startDate.slice(5),
      startDate,
      endDate,
      isPartial,
    });
    weekMonday = addDaysYmd(weekMonday, 7);
  }
  return buckets;
}

export function computeHistoricalTrendSeries(params: {
  dataset: NormalizedWorkbookDataset;
  asOfDate?: string;
  metric: TrendMetricKey;
  granularity: TrendGranularity;
  mode: TrendSeriesMode;
  channel?: string | null;
  startDate?: string;
  endDate?: string;
}): HistoricalTrendSeries {
  const { dataset, metric, granularity } = params;
  const tz = dataset.event.timezone || 'Asia/Kolkata';
  const historyStart = extractLocalDateInTimeZone(dataset.event.history_start, tz);
  const historyEnd = extractLocalDateInTimeZone(dataset.event.history_end, tz);
  const globalAsOf = params.asOfDate
    ? extractLocalDateInTimeZone(params.asOfDate, tz)
    : historyEnd;

  const rawStart = params.startDate
    ? extractLocalDateInTimeZone(params.startDate, tz)
    : historyStart;
  const rawEnd = params.endDate
    ? extractLocalDateInTimeZone(params.endDate, tz)
    : globalAsOf;

  const startDate = rawStart < historyStart ? historyStart : rawStart;
  const endDate = rawEnd > globalAsOf ? globalAsOf : rawEnd;
  const effectiveEnd = endDate < startDate ? startDate : endDate;

  const channelSet = new Set(dataset.campaigns.map((c) => c.channel));
  const selectedChannel =
    params.channel && params.channel !== 'ALL' && channelSet.has(params.channel)
      ? params.channel
      : null;

  const campaignById = new Map(dataset.campaigns.map((c) => [c.campaign_id, c]));
  const matchesChannel = (campaignId: string | null): boolean => {
    if (!selectedChannel) return true;
    if (!campaignId) return false;
    return campaignById.get(campaignId)?.channel === selectedChannel;
  };

  // Confirmations is strictly a point-in-time snapshot series (never summed across days)
  const effectiveMode: TrendSeriesMode =
    metric === 'confirmations' ? 'period' : params.mode;

  const cutoffMs = getEndOfDayMs(globalAsOf, tz);

  // Pre-group daily marketing by local activity_date
  const spendByDate = new Map<string, number>();
  const impByDate = new Map<string, number>();
  const clicksByDate = new Map<string, number>();
  for (const row of dataset.dailyMarketing) {
    if (row.activity_date > globalAsOf) continue;
    if (!matchesChannel(row.campaign_id)) continue;
    spendByDate.set(
      row.activity_date,
      (spendByDate.get(row.activity_date) ?? 0) + row.marketing_spend_inr
    );
    impByDate.set(
      row.activity_date,
      (impByDate.get(row.activity_date) ?? 0) + row.impressions
    );
    clicksByDate.set(
      row.activity_date,
      (clicksByDate.get(row.activity_date) ?? 0) + row.clicks
    );
  }

  // External people in scope
  const externalPeopleById = new Map<string, PersonRecord>();
  const firstSeenLeadsByDate = new Map<string, number>();
  for (const p of dataset.people) {
    const ms = toMs(p.first_seen_at);
    if (!Number.isFinite(ms) || ms > cutoffMs) continue;
    if (!isExternalPerson(p.person_type)) continue;
    externalPeopleById.set(p.person_id, p);
    if (!p.first_campaign_id || !campaignById.has(p.first_campaign_id)) continue;
    if (!matchesChannel(p.first_campaign_id)) continue;
    const d = extractLocalDateInTimeZone(p.first_seen_at, tz);
    firstSeenLeadsByDate.set(d, (firstSeenLeadsByDate.get(d) ?? 0) + 1);
  }

  // First registration per unique external person in scope
  const firstRegDateByPerson = new Map<string, string>();
  for (const r of dataset.registrations) {
    const ms = toMs(r.registered_at);
    if (!Number.isFinite(ms) || ms > cutoffMs) continue;
    const person = externalPeopleById.get(r.person_id);
    if (!person) continue;
    if (selectedChannel && !matchesChannel(person.first_campaign_id)) continue;
    const d = extractLocalDateInTimeZone(r.registered_at, tz);
    const prev = firstRegDateByPerson.get(r.person_id);
    if (!prev || d < prev) {
      firstRegDateByPerson.set(r.person_id, d);
    }
  }
  const regsByDate = new Map<string, number>();
  for (const d of firstRegDateByPerson.values()) {
    regsByDate.set(d, (regsByDate.get(d) ?? 0) + 1);
  }

  // First qualifying verified admission per unique external person in scope
  const firstAdmitDateByPerson = new Map<string, string>();
  for (const c of dataset.checkIns) {
    const ms = toMs(c.occurred_at);
    if (!Number.isFinite(ms) || ms > cutoffMs) continue;
    if (
      c.result.trim().toLowerCase() !== 'admitted' ||
      c.verification.trim().toLowerCase() !== 'verified'
    ) {
      continue;
    }
    const person = externalPeopleById.get(c.person_id);
    if (!person) continue;
    if (selectedChannel) {
      // Only registered campaign-attributed attendees belong to a channel
      if (!firstRegDateByPerson.has(c.person_id) || !matchesChannel(person.first_campaign_id)) {
        continue;
      }
    }
    const d = extractLocalDateInTimeZone(c.occurred_at, tz);
    const prev = firstAdmitDateByPerson.get(c.person_id);
    if (!prev || d < prev) {
      firstAdmitDateByPerson.set(c.person_id, d);
    }
  }
  const admitsByDate = new Map<string, number>();
  for (const d of firstAdmitDateByPerson.values()) {
    admitsByDate.set(d, (admitsByDate.get(d) ?? 0) + 1);
  }

  // Scoped people set for confirmation snapshots
  const scopedPeopleForConf = selectedChannel
    ? new Set(
        Array.from(externalPeopleById.values())
          .filter((p) => matchesChannel(p.first_campaign_id))
          .map((p) => p.person_id)
      )
    : null;

  // Baseline cumulative before startDate (in case user narrowed startDate > historyStart)
  let priorSpend = 0;
  let priorImp = 0;
  let priorClicks = 0;
  let priorLeads = 0;
  let priorRegs = 0;
  let priorAdmits = 0;

  if (effectiveMode === 'cumulative' && startDate > historyStart) {
    for (const [d, v] of spendByDate.entries()) if (d < startDate) priorSpend += v;
    for (const [d, v] of impByDate.entries()) if (d < startDate) priorImp += v;
    for (const [d, v] of clicksByDate.entries()) if (d < startDate) priorClicks += v;
    for (const [d, v] of firstSeenLeadsByDate.entries()) if (d < startDate) priorLeads += v;
    for (const [d, v] of regsByDate.entries()) if (d < startDate) priorRegs += v;
    for (const [d, v] of admitsByDate.entries()) if (d < startDate) priorAdmits += v;
  }

  const buckets = buildCalendarBuckets(startDate, effectiveEnd, granularity);
  let cumSpend = priorSpend;
  let cumImp = priorImp;
  let cumClicks = priorClicks;
  let cumLeads = priorLeads;
  let cumRegs = priorRegs;
  let cumAdmits = priorAdmits;

  const points: HistoricalTrendPoint[] = buckets.map((b) => {
    let bSpend = 0;
    let bImp = 0;
    let bClicks = 0;
    let bLeads = 0;
    let bRegs = 0;
    let bAdmits = 0;

    let d = b.startDate;
    while (d <= b.endDate) {
      bSpend += spendByDate.get(d) ?? 0;
      bImp += impByDate.get(d) ?? 0;
      bClicks += clicksByDate.get(d) ?? 0;
      bLeads += firstSeenLeadsByDate.get(d) ?? 0;
      bRegs += regsByDate.get(d) ?? 0;
      bAdmits += admitsByDate.get(d) ?? 0;
      d = addDaysYmd(d, 1);
    }

    cumSpend += bSpend;
    cumImp += bImp;
    cumClicks += bClicks;
    cumLeads += bLeads;
    cumRegs += bRegs;
    cumAdmits += bAdmits;

    if (metric === 'confirmations') {
      const snapCutoffMs = getEndOfDayMs(b.endDate, tz);
      const { resolvedStatusByPerson } = resolvePersonStatusMap({
        dataset,
        externalPeopleById,
        cutoffMs: snapCutoffMs,
      });
      let confCount = 0;
      for (const [pid, st] of resolvedStatusByPerson.entries()) {
        if (st.status !== 'confirmed') continue;
        if (scopedPeopleForConf && !scopedPeopleForConf.has(pid)) continue;
        confCount += 1;
      }
      return {
        ...b,
        value: confCount,
        numerator: confCount,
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
      const val = useCum ? cumAdmits : bAdmits;
      return { ...b, value: val, numerator: val, denominator: 1, status: 'ok', reason: null };
    }
    if (metric === 'ctr') {
      const num = useCum ? cumClicks : bClicks;
      const den = useCum ? cumImp : bImp;
      if (den <= 0) {
        return {
          ...b,
          value: null,
          numerator: num,
          denominator: den,
          status: 'unavailable',
          reason: 'Zero impressions in period.',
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
    // metric === 'cpr'
    const num = useCum ? cumSpend : bSpend;
    const den = useCum ? cumRegs : bRegs;
    if (den <= 0) {
      return {
        ...b,
        value: null,
        numerator: num,
        denominator: den,
        status: 'unavailable',
        reason: 'Zero new registrations in period.',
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

  // Final campaign goal reference line (only for event-wide cumulative/snapshot volume metrics)
  const { target: activeTarget } = resolveLatestTarget(dataset.targets, cutoffMs);
  let finalTargetGoal: HistoricalTrendSeries['finalTargetGoal'] = null;
  if (!selectedChannel && activeTarget && (effectiveMode === 'cumulative' || metric === 'confirmations')) {
    if (metric === 'spend') {
      finalTargetGoal = {
        value: activeTarget.marketing_budget_inr,
        label: `Final campaign budget (${activeTarget.target_version})`,
        targetVersion: activeTarget.target_version,
      };
    } else if (metric === 'registrations') {
      finalTargetGoal = {
        value: activeTarget.registration_goal,
        label: `Final registration goal (${activeTarget.target_version})`,
        targetVersion: activeTarget.target_version,
      };
    } else if (metric === 'attendance') {
      finalTargetGoal = {
        value: activeTarget.unique_external_visitors_goal,
        label: `Final attendance goal (${activeTarget.target_version})`,
        targetVersion: activeTarget.target_version,
      };
    }
  }

  const unit: HistoricalTrendSeries['unit'] =
    metric === 'spend' || metric === 'cpr'
      ? 'INR'
      : metric === 'ctr'
      ? 'pct'
      : 'people';

  const note =
    metric === 'confirmations'
      ? 'Confirmations shown as point-in-time snapshot as of each period end (never summed across days).'
      : metric === 'ctr'
      ? 'CTR computed from summed clicks / summed impressions in each period (never unweighted mean row CTR).'
      : metric === 'cpr'
      ? 'CPR computed from net posted spend / unique first registrations in scope.'
      : metric === 'attendance'
      ? selectedChannel
        ? `First qualifying verified admission per distinct ${selectedChannel} registered attendee.`
        : 'First qualifying verified admission per distinct external person (incl. walk-ins).'
      : 'Derived from deduplicated historical records bounded by selected as-of date.';

  return {
    metric,
    granularity,
    mode: effectiveMode,
    channel: selectedChannel,
    startDate,
    endDate: effectiveEnd,
    points,
    finalTargetGoal,
    unit,
    note,
  };
}

// ---------- Deterministic Performance Diagnosis (No AI) ----------

function fmtInr(v: number): string {
  return `₹${Math.round(v).toLocaleString('en-US')}`;
}

function fmtInr2(v: number): string {
  return `₹${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtPct(v: number): string {
  return `${v.toFixed(2)}%`;
}

/**
 * Deterministic rule-based insights engine (Update 05 §7).
 * Documented thresholds:
 * 1. Acquisition cost: flags channels with measurable CPA >= 1.25x campaign-attributed CPA benchmark.
 * 2. Spend/contribution imbalance: flags channel or top-2 spend concentration where spend share exceeds total attendance share by >= 10 percentage points.
 * 3. Funnel bottleneck: flags stage conversions trailing overall benchmark by >= 8 percentage points (denominator >= 10) or largest overall post-event stage drop.
 * 4. Declining acquisition efficiency: compares latest two complete calendar weeks (<= asOfDate); flags CPR increase >= 15% or CTR drop >= 15% relative when both denominators are nonzero.
 * 5. Waitlist backlog: surfaces any currently waitlisted population and highlights > 7 days old per growth strategy rule.
 * 6. Admission issue: surfaces confirmed people with unresolved admission attempts during/after event; suppressed pre-event.
 * 7. Target gap: compares latest effective event-wide targets vs actuals, suppressing attendance failure before event start.
 */
export function computeHistoricalInsights(params: {
  dataset: NormalizedWorkbookDataset;
  analysis: HistoricalOverviewAnalysis;
}): HistoricalInsight[] {
  const { dataset, analysis } = params;
  const insights: HistoricalInsight[] = [];
  const scopeLabel = `${analysis.selectedChannel ?? 'All Channels'} · As of ${analysis.asOfDate}`;
  const isPostOrDuring = analysis.eventStage !== 'pre_event';

  // 1. Acquisition Cost (CPA vs benchmark)
  const measurableChannels = analysis.channels.filter(
    (c) => c.cpaInr.status === 'ok' && c.cpaInr.value !== null && c.verifiedAttendees > 0
  );
  const campaignCpaBenchmark =
    analysis.supporting.campaignAttributedVerifiedAttendance > 0
      ? analysis.supporting.eventNetSpendInr /
        analysis.supporting.campaignAttributedVerifiedAttendance
      : null;

  if (isPostOrDuring && measurableChannels.length >= 2 && campaignCpaBenchmark !== null) {
    const sortedByCpaDesc = [...measurableChannels].sort(
      (a, b) => (b.cpaInr.value ?? 0) - (a.cpaInr.value ?? 0)
    );
    const highest = sortedByCpaDesc[0];
    const lowest = sortedByCpaDesc[sortedByCpaDesc.length - 1];
    const relevantChannel = analysis.selectedChannel
      ? measurableChannels.find((c) => c.channelName === analysis.selectedChannel) ?? highest
      : highest;
    const cpaVal = relevantChannel.cpaInr.value!;
    if (cpaVal >= campaignCpaBenchmark * 1.25) {
      const highList = sortedByCpaDesc
        .filter((c) => (c.cpaInr.value ?? 0) >= campaignCpaBenchmark * 1.25)
        .slice(0, 2)
        .map((c) => `${c.channelName} (${fmtInr2(c.cpaInr.value!)})`)
        .join(' and ');
      insights.push({
        id: 'insight-acquisition-cost',
        category: 'acquisition_cost',
        severity: 'warning',
        title: `Elevated acquisition cost in ${analysis.selectedChannel ?? highest.channelName}`,
        scopeLabel,
        observation: analysis.selectedChannel
          ? `${relevantChannel.channelName} observed CPA is ${fmtInr2(cpaVal)} vs campaign-attributed benchmark of ${fmtInr2(campaignCpaBenchmark)}.`
          : `${highList} recorded the highest observed CPA above the ${fmtInr2(campaignCpaBenchmark)} campaign-attributed benchmark (overall CPA incl. walk-ins: ${
              analysis.headline.cpaInr.value !== null
                ? fmtInr2(analysis.headline.cpaInr.value)
                : 'N/A'
            }).`,
        evidence: `${relevantChannel.channelName}: ${fmtInr(relevantChannel.spendInr)} spend / ${relevantChannel.verifiedAttendees.toLocaleString('en-US')} attributed attendees; lowest observed CPA is ${lowest.channelName} at ${fmtInr2(lowest.cpaInr.value!)}.`,
        investigationSuggestion:
          'Review creative/targeting conversion drop-offs and lead quality before assuming spend cuts alone improve efficiency; historical attribution does not establish marginal return.',
      });
    }
  }

  // 2. Spend / Contribution Imbalance
  if (
    isPostOrDuring &&
    analysis.supporting.totalEventVerifiedAttendance > 0 &&
    analysis.supporting.eventNetSpendInr > 0 &&
    analysis.channels.length >= 2
  ) {
    const imbalanced = analysis.channels
      .filter(
        (c) =>
          c.spendSharePct.value !== null &&
          c.attendanceShareOfTotalPct.value !== null &&
          c.spendSharePct.value - c.attendanceShareOfTotalPct.value >= 10
      )
      .sort(
        (a, b) =>
          (b.spendSharePct.value! - b.attendanceShareOfTotalPct.value!) -
          (a.spendSharePct.value! - a.attendanceShareOfTotalPct.value!)
      );

    const focused = analysis.selectedChannel
      ? imbalanced.filter((c) => c.channelName === analysis.selectedChannel)
      : imbalanced;

    if (focused.length > 0) {
      const topGroup = focused.slice(0, 2);
      const groupSpend = topGroup.reduce((s, c) => s + c.spendInr, 0);
      const groupAtt = topGroup.reduce((s, c) => s + c.verifiedAttendees, 0);
      const groupSpendShare = (groupSpend / analysis.supporting.eventNetSpendInr) * 100;
      const groupAttTotalShare =
        (groupAtt / analysis.supporting.totalEventVerifiedAttendance) * 100;
      const groupAttCampShare =
        analysis.supporting.campaignAttributedVerifiedAttendance > 0
          ? (groupAtt / analysis.supporting.campaignAttributedVerifiedAttendance) * 100
          : null;

      insights.push({
        id: 'insight-spend-imbalance',
        category: 'spend_imbalance',
        severity: 'warning',
        title: `Spend share outpaces direct attendance share (${topGroup.map((c) => c.channelName).join(' + ')})`,
        scopeLabel,
        observation: `${topGroup.map((c) => c.channelName).join(' and ')} accounted for ${fmtPct(groupSpendShare)} of net marketing spend while delivering ${fmtPct(groupAttTotalShare)} of total verified external attendance.`,
        evidence: `Combined spend ${fmtInr(groupSpend)} of ${fmtInr(analysis.supporting.eventNetSpendInr)}; ${groupAtt.toLocaleString('en-US')} attributed attendees of ${analysis.supporting.totalEventVerifiedAttendance.toLocaleString('en-US')} total (incl. ${analysis.supporting.walkInVerifiedAttendees.toLocaleString('en-US')} walk-ins)${
          groupAttCampShare !== null
            ? ` / ${fmtPct(groupAttCampShare)} of ${analysis.supporting.campaignAttributedVerifiedAttendance.toLocaleString('en-US')} campaign-attributed attendance`
            : ''
        }.`,
        investigationSuggestion:
          'Hypothesis: upper-funnel paid/creator channels may have weaker registration/confirmation pull-through or indirect halo effects not captured by first-touch credit; inspect funnel conversion stages and overlap.',
      });
    }
  }

  // 3. Funnel Bottleneck
  const overallAll = computeHistoricalOverviewAnalysis(dataset, analysis.asOfDate, null);
  const stagePairs: {
    label: string;
    overallRate: RateMetric;
    getRate: (c: HistoricalChannelRow) => RateMetric;
    skipPreEvent?: boolean;
  }[] = [
    {
      label: 'Lead → Registration',
      overallRate: overallAll.supporting.leadToRegPct,
      getRate: (c) => c.leadToRegPct,
    },
    {
      label: 'Registration → Confirmation',
      overallRate: overallAll.supporting.regToConfirmPct,
      getRate: (c) => c.regToConfirmPct,
    },
    {
      label: 'Confirmation → Verified Attendance',
      overallRate: overallAll.supporting.confirmToAttendPct,
      getRate: (c) => c.confirmToAttendPct,
      skipPreEvent: true,
    },
  ];

  let worstChannelGap: {
    channel: HistoricalChannelRow;
    stageLabel: string;
    chRate: RateMetric;
    benchRate: RateMetric;
    gapPts: number;
  } | null = null;

  const targetChannels = analysis.selectedChannel
    ? analysis.channels.filter((c) => c.channelName === analysis.selectedChannel)
    : analysis.channels;

  for (const ch of targetChannels) {
    for (const sp of stagePairs) {
      if (sp.skipPreEvent && !isPostOrDuring) continue;
      const chRate = sp.getRate(ch);
      if (
        chRate.status === 'ok' &&
        chRate.value !== null &&
        chRate.denominator >= 10 &&
        sp.overallRate.status === 'ok' &&
        sp.overallRate.value !== null
      ) {
        const gapPts = sp.overallRate.value - chRate.value;
        if (gapPts >= 8 && (!worstChannelGap || gapPts > worstChannelGap.gapPts)) {
          worstChannelGap = {
            channel: ch,
            stageLabel: sp.label,
            chRate,
            benchRate: sp.overallRate,
            gapPts,
          };
        }
      }
    }
  }

  if (worstChannelGap) {
    insights.push({
      id: 'insight-funnel-bottleneck',
      category: 'funnel_bottleneck',
      severity: 'warning',
      title: `Funnel bottleneck at ${worstChannelGap.stageLabel} (${worstChannelGap.channel.channelName})`,
      scopeLabel,
      observation: `${worstChannelGap.channel.channelName} converts ${fmtPct(worstChannelGap.chRate.value!)} at ${worstChannelGap.stageLabel}, ${worstChannelGap.gapPts.toFixed(1)} percentage points below the overall ${fmtPct(worstChannelGap.benchRate.value!)} rate.`,
      evidence: `${worstChannelGap.channel.channelName}: ${worstChannelGap.chRate.numerator.toLocaleString('en-US')} / ${worstChannelGap.chRate.denominator.toLocaleString('en-US')} vs overall ${worstChannelGap.benchRate.numerator.toLocaleString('en-US')} / ${worstChannelGap.benchRate.denominator.toLocaleString('en-US')}.`,
      investigationSuggestion:
        'Check landing-page friction, follow-up cadence, or audience intent mismatch in this channel before scaling budget.',
    });
  } else {
    // Surface largest overall stage attrition if measurable
    const measurableDrops = analysis.funnelStages
      .slice(1)
      .filter((s) => s.dropOffFromPrevious !== null && s.dropOffFromPrevious > 0 && s.stepConversionPct.value !== null)
      .sort((a, b) => (b.dropOffFromPrevious ?? 0) - (a.dropOffFromPrevious ?? 0));
    if (measurableDrops.length > 0) {
      const biggest = measurableDrops[0];
      insights.push({
        id: 'insight-funnel-bottleneck',
        category: 'funnel_bottleneck',
        severity: 'info',
        title: `Largest funnel drop-off occurs at ${biggest.shortLabel}`,
        scopeLabel,
        observation: `${biggest.dropOffFromPrevious!.toLocaleString('en-US')} people exited before reaching ${biggest.label} (${fmtPct(biggest.stepConversionPct.value!)} step conversion).`,
        evidence: `${biggest.stepConversionPct.numerator.toLocaleString('en-US')} / ${biggest.stepConversionPct.denominator.toLocaleString('en-US')} retained in ${analysis.selectedChannel ?? 'All Channels'}.`,
        investigationSuggestion:
          'Inspect stage leakage counts (waitlisted, cancelled, or unattempted confirmations) to identify recoverable volume.',
      });
    }
  }

  // 4. Declining Acquisition Efficiency (last 2 complete calendar weeks)
  const weeklyCpr = computeHistoricalTrendSeries({
    dataset,
    asOfDate: analysis.asOfDate,
    metric: 'cpr',
    granularity: 'weekly',
    mode: 'period',
    channel: analysis.selectedChannel,
  });
  const weeklyCtr = computeHistoricalTrendSeries({
    dataset,
    asOfDate: analysis.asOfDate,
    metric: 'ctr',
    granularity: 'weekly',
    mode: 'period',
    channel: analysis.selectedChannel,
  });

  const completeCprWeeks = weeklyCpr.points.filter(
    (p) => !p.isPartial && p.status === 'ok' && p.value !== null && p.value > 0 && p.denominator > 0
  );
  const completeCtrWeeks = weeklyCtr.points.filter(
    (p) => !p.isPartial && p.status === 'ok' && p.value !== null && p.value > 0 && p.denominator > 0
  );

  let efficiencyFlagged = false;
  if (completeCprWeeks.length >= 2) {
    const prev = completeCprWeeks[completeCprWeeks.length - 2];
    const curr = completeCprWeeks[completeCprWeeks.length - 1];
    const relChangePct = ((curr.value! - prev.value!) / prev.value!) * 100;
    if (relChangePct >= 15) {
      efficiencyFlagged = true;
      insights.push({
        id: 'insight-efficiency-trend-cpr',
        category: 'efficiency_trend',
        severity: 'warning',
        title: `Cost per registration increased ${relChangePct.toFixed(1)}% in latest complete week`,
        scopeLabel,
        observation: `Weekly CPR rose from ${fmtInr2(prev.value!)} (${prev.startDate}–${prev.endDate}) to ${fmtInr2(curr.value!)} (${curr.startDate}–${curr.endDate}).`,
        evidence: `Prior week: ${fmtInr(prev.numerator)} / ${prev.denominator} regs; latest complete week: ${fmtInr(curr.numerator)} / ${curr.denominator} regs.`,
        investigationSuggestion:
          'Review whether late-campaign spend shifted into saturated audiences or reflects post-campaign billing/credit timing.',
      });
    }
  }
  if (!efficiencyFlagged && completeCtrWeeks.length >= 2) {
    const prev = completeCtrWeeks[completeCtrWeeks.length - 2];
    const curr = completeCtrWeeks[completeCtrWeeks.length - 1];
    const relDropPct = ((prev.value! - curr.value!) / prev.value!) * 100;
    if (relDropPct >= 15) {
      insights.push({
        id: 'insight-efficiency-trend-ctr',
        category: 'efficiency_trend',
        severity: 'warning',
        title: `CTR declined ${relDropPct.toFixed(1)}% in latest complete week`,
        scopeLabel,
        observation: `Aggregate weekly CTR moved from ${fmtPct(prev.value!)} (${prev.startDate}–${prev.endDate}) to ${fmtPct(curr.value!)} (${curr.startDate}–${curr.endDate}).`,
        evidence: `Prior week: ${prev.numerator.toLocaleString('en-US')} clicks / ${prev.denominator.toLocaleString('en-US')} impr.; latest complete week: ${curr.numerator.toLocaleString('en-US')} clicks / ${curr.denominator.toLocaleString('en-US')} impr.`,
        investigationSuggestion:
          'Check for creative fatigue or placement shifts across campaigns active during the latest week.',
      });
    }
  }

  // 5. Waitlist Backlog (current waitlisted & >7-day rule)
  if (analysis.leakage.waitlisted > 0) {
    insights.push({
      id: 'insight-waitlist-backlog',
      category: 'waitlist_backlog',
      severity: analysis.leakage.waitlistedOlderThan7Days > 0 ? 'warning' : 'info',
      title: `Waitlist backlog: ${analysis.leakage.waitlisted.toLocaleString('en-US')} currently waitlisted`,
      scopeLabel,
      observation:
        analysis.leakage.waitlistedOlderThan7Days > 0
          ? `${analysis.leakage.waitlisted.toLocaleString('en-US')} registered people remain waitlisted as of ${analysis.asOfDate}, including ${analysis.leakage.waitlistedOlderThan7Days.toLocaleString('en-US')} waitlisted for more than 7 days.`
          : `${analysis.leakage.waitlisted.toLocaleString('en-US')} registered people are currently waitlisted as of ${analysis.asOfDate} (none older than 7 days yet).`,
      evidence: `Current registration states in scope: ${analysis.leakage.currentlyConfirmed.toLocaleString('en-US')} confirmed, ${analysis.leakage.waitlisted.toLocaleString('en-US')} waitlisted (${analysis.leakage.waitlistedOlderThan7Days} > 7d), ${analysis.leakage.cancelled.toLocaleString('en-US')} cancelled.`,
      investigationSuggestion:
        'Audit waitlist clearance rules and eligible-seat outreach; eligibility for confirmation cannot be assumed at 100% from waitlist status alone.',
    });
  }

  // 6. Admission Issue (only during/post event; suppressed pre-event!)
  if (isPostOrDuring && analysis.leakage.unresolvedAttempts > 0) {
    const affectedChannels = [...analysis.channels]
      .filter((c) => c.unresolvedAttempts > 0)
      .sort((a, b) => b.unresolvedAttempts - a.unresolvedAttempts);
    const concentrationText =
      affectedChannels.length > 0
        ? affectedChannels
            .slice(0, 2)
            .map(
              (c) =>
                `${c.channelName}: ${c.unresolvedAttempts} of ${c.confirmedPeople} confirmed`
            )
            .join('; ')
        : 'concentrated in selected scope';

    const pctOfConfirmed =
      analysis.leakage.currentlyConfirmed > 0
        ? (analysis.leakage.unresolvedAttempts / analysis.leakage.currentlyConfirmed) * 100
        : 0;

    insights.push({
      id: 'insight-admission-issue',
      category: 'admission_issue',
      severity: 'warning',
      title:
        analysis.eventStage === 'during_event'
          ? `${analysis.leakage.unresolvedAttempts.toLocaleString('en-US')} confirmed registrants not yet admitted after attempt`
          : `${analysis.leakage.unresolvedAttempts.toLocaleString('en-US')} confirmed registrants had unresolved admission attempts`,
      scopeLabel,
      observation:
        analysis.eventStage === 'during_event'
          ? `${analysis.leakage.unresolvedAttempts.toLocaleString('en-US')} confirmed people (${fmtPct(pctOfConfirmed)}) have an unresolved admission attempt as of ${analysis.asOfDate}; event is still underway so these are not permanent losses.`
          : `${analysis.leakage.unresolvedAttempts.toLocaleString('en-US')} confirmed people (${fmtPct(pctOfConfirmed)} of confirmed) recorded an admission attempt without subsequent verified admission.`,
      evidence: `Channel concentration: ${concentrationText}. (${analysis.leakage.unresolvedDeniedAttempts} denied, ${analysis.leakage.unresolvedPendingOrOtherAttempts} pending/unverified; ${analysis.leakage.resolvedDeniedThenAdmitted} initially denied attempts were later resolved by verified admission.)`,
      investigationSuggestion:
        'Inspect gate check-in logs and scanner/verification timestamps for concentrated bursts or ticket-sync mismatches.',
    });
  }

  // 7. Target Gap (always event-wide)
  if (analysis.targets.activeTarget) {
    const t = analysis.targets.activeTarget;
    const budgetRem = analysis.targets.budgetRemainingInr ?? 0;
    if (analysis.eventStage === 'pre_event') {
      const regComp = analysis.targets.comparisons.find((c) => c.key === 'registrations');
      const regGap = regComp?.gap ?? 0;
      insights.push({
        id: 'insight-target-gap',
        category: 'target_gap',
        severity: 'info',
        title: `Pre-event target pacing (Target ${t.target_version})`,
        scopeLabel: `Event-wide targets · As of ${analysis.asOfDate}`,
        observation: `Before event start (${analysis.eventStartDate}), attendance is not yet measurable. Event-wide registrations stand at ${(
          regComp?.actual ?? 0
        ).toLocaleString('en-US')} vs ${t.registration_goal.toLocaleString('en-US')} goal (${regGap >= 0 ? `+${regGap}` : regGap}).`,
        evidence: `Net spend ${fmtInr(analysis.supporting.eventNetSpendInr)} of ${fmtInr(t.marketing_budget_inr)} approved budget (${fmtInr(budgetRem)} remaining).`,
        investigationSuggestion:
          'Monitor confirmation conversion and waitlist clearance ahead of check-in opening; pre-event zero attendance is expected.',
      });
    } else {
      const attComp = analysis.targets.comparisons.find((c) => c.key === 'attendance');
      const regComp = analysis.targets.comparisons.find((c) => c.key === 'registrations');
      const attGap = attComp?.gap ?? 0;
      const isFinal = analysis.eventStage === 'post_event';
      insights.push({
        id: 'insight-target-gap',
        category: 'target_gap',
        severity: attGap < 0 ? 'warning' : 'positive',
        title:
          attGap < 0
            ? `${isFinal ? 'Final' : 'Interim'} attendance shortfall of ${Math.abs(attGap).toLocaleString('en-US')} vs ${t.target_version}`
            : `${isFinal ? 'Final' : 'Interim'} attendance target met (+${attGap.toLocaleString('en-US')} vs ${t.target_version})`,
        scopeLabel: `Event-wide targets · As of ${analysis.asOfDate}`,
        observation: `${isFinal ? 'Final' : 'Interim'} verified external attendance is ${analysis.supporting.totalEventVerifiedAttendance.toLocaleString('en-US')} against the ${t.unique_external_visitors_goal.toLocaleString('en-US')} goal (${attComp?.attainmentPct.value !== null && attComp?.attainmentPct.value !== undefined ? fmtPct(attComp.attainmentPct.value) : 'N/A'}), while ${fmtInr(budgetRem)} of the ${fmtInr(t.marketing_budget_inr)} budget remained unspent.`,
        evidence: `Registrations: ${regComp?.actual.toLocaleString('en-US')} / ${t.registration_goal.toLocaleString('en-US')} (${regComp?.attainmentPct.value !== null && regComp?.attainmentPct.value !== undefined ? fmtPct(regComp.attainmentPct.value) : 'N/A'}); budget utilisation ${
          analysis.targets.budgetUtilisationPct.value !== null
            ? fmtPct(analysis.targets.budgetUtilisationPct.value)
            : 'N/A'
        }.`,
        investigationSuggestion:
          'Unspent budget is not proof that additional spend alone would have closed the target gap; examine funnel losses and channel marginal limits.',
      });
    }
  } else {
    insights.push({
      id: 'insight-target-gap',
      category: 'target_gap',
      severity: 'info',
      title: 'No effective event-wide target as of selected date',
      scopeLabel: `Event-wide targets · As of ${analysis.asOfDate}`,
      observation:
        analysis.targets.targetAvailabilityReason ??
        'No target version was effective on or before the selected cutoff.',
      evidence: `Net spend to date: ${fmtInr(analysis.supporting.eventNetSpendInr)}.`,
      investigationSuggestion:
        'Select an as-of date on or after the earliest target effective date to compare against planned goals.',
    });
  }

  return insights;
}
