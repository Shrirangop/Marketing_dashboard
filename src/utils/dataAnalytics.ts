import type {
  ActiveCampaignDataset,
  ActiveCampaignSummaryMetrics,
  CampaignRecord,
  ChannelAnalyticsBreakdown,
  CheckInRecord,
  DailyMarketingRecord,
  DataProvenance,
  EngagementRecord,
  GranularQueryFilter,
  GranularQueryResult,
  HistoricalSnapshotMetrics,
  MetricAvailability,
  NormalizedWorkbookDataset,
  PersonRecord,
  RegistrationHistoryRecord,
  RegistrationRecord,
  TargetRecord,
} from '../types/dataFoundation';
import type { BenchmarkDataset, ChannelBenchmark } from '../types/growth';
import { BUDGET_CONSTANTS, CHANNEL_BENCHMARKS } from '../data/seedData';
import {
  extractLocalDateInTimeZone,
  parseTimestampInTimeZone,
  slugifyKey,
} from './workbookParser';

export function makeAvailability(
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

function toMs(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : Number.NaN;
}

function getEndOfDayMs(dateStr: string, timeZone: string): number {
  const iso = parseTimestampInTimeZone(dateStr, timeZone, true);
  if (!iso) return Number.NaN;
  return Date.parse(iso);
}

function isExternalPersonType(personType: string): boolean {
  return personType.trim().toLowerCase() === 'external';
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

interface CoreMetricsInput {
  eventName: string;
  timezone: string;
  currency: string;
  campaigns: CampaignRecord[];
  dailyMarketing: DailyMarketingRecord[];
  people: PersonRecord[];
  engagement: EngagementRecord[];
  registrations: RegistrationRecord[];
  registrationHistory: RegistrationHistoryRecord[];
  checkIns: CheckInRecord[];
  targets: TargetRecord[];
  asOfDate: string;
}

function computeCoreMetrics(input: CoreMetricsInput) {
  const tz = input.timezone || 'Asia/Kolkata';
  const asOfLocalDate = extractLocalDateInTimeZone(input.asOfDate, tz);
  const cutoffMs = getEndOfDayMs(asOfLocalDate, tz);
  const warnings: string[] = [];

  const campaignById = new Map(input.campaigns.map((c) => [c.campaign_id, c]));
  const channelNamesOrdered: string[] = [];
  const channelCampaigns = new Map<string, CampaignRecord[]>();
  for (const c of input.campaigns) {
    if (!channelCampaigns.has(c.channel)) {
      channelCampaigns.set(c.channel, []);
      channelNamesOrdered.push(c.channel);
    }
    channelCampaigns.get(c.channel)!.push(c);
  }

  const { target: activeTarget, reason: targetAvailabilityReason } = resolveLatestTarget(
    input.targets,
    cutoffMs
  );

  // Filter Daily Marketing by activity_date <= asOfLocalDate
  const dailyFiltered = input.dailyMarketing.filter(
    (d) => d.activity_date <= asOfLocalDate
  );

  let netMarketingSpendInr = 0;
  let reportedImpressions = 0;
  let reportedClicks = 0;
  let reportedReachSum = 0;
  let landingPageSessions = 0;
  let registrationStarts = 0;

  const spendByChannel = new Map<string, number>();
  const impByChannel = new Map<string, number>();
  const clicksByChannel = new Map<string, number>();
  const reachByChannel = new Map<string, number>();
  const sessionsByChannel = new Map<string, number>();
  const regStartsByChannel = new Map<string, number>();

  for (const row of dailyFiltered) {
    netMarketingSpendInr += row.marketing_spend_inr;
    reportedImpressions += row.impressions;
    reportedClicks += row.clicks;
    reportedReachSum += row.reported_reach;
    landingPageSessions += row.landing_page_sessions;
    registrationStarts += row.registration_starts;

    const ch = campaignById.get(row.campaign_id)?.channel;
    if (ch) {
      spendByChannel.set(ch, (spendByChannel.get(ch) ?? 0) + row.marketing_spend_inr);
      impByChannel.set(ch, (impByChannel.get(ch) ?? 0) + row.impressions);
      clicksByChannel.set(ch, (clicksByChannel.get(ch) ?? 0) + row.clicks);
      reachByChannel.set(ch, (reachByChannel.get(ch) ?? 0) + row.reported_reach);
      sessionsByChannel.set(ch, (sessionsByChannel.get(ch) ?? 0) + row.landing_page_sessions);
      regStartsByChannel.set(ch, (regStartsByChannel.get(ch) ?? 0) + row.registration_starts);
    }
  }

  // Filter People by first_seen_at <= cutoffMs
  const peopleById = new Map<string, PersonRecord>();
  const externalPeopleById = new Map<string, PersonRecord>();
  let internalOrStaffPeopleExcluded = 0;
  let campaignIdentifiedExternalPeople = 0;
  const leadsByChannel = new Map<string, number>();

  for (const p of input.people) {
    const ms = toMs(p.first_seen_at);
    if (!Number.isFinite(ms) || ms > cutoffMs) continue;
    peopleById.set(p.person_id, p);
    if (!isExternalPersonType(p.person_type)) {
      internalOrStaffPeopleExcluded += 1;
      continue;
    }
    externalPeopleById.set(p.person_id, p);
    if (p.first_campaign_id) {
      campaignIdentifiedExternalPeople += 1;
      const ch = campaignById.get(p.first_campaign_id)?.channel;
      if (ch) {
        leadsByChannel.set(ch, (leadsByChannel.get(ch) ?? 0) + 1);
      }
    }
  }

  const engagementFiltered = input.engagement.filter((e) => {
    const ms = toMs(e.occurred_at);
    return Number.isFinite(ms) && ms <= cutoffMs && externalPeopleById.has(e.person_id);
  });

  // Registrations by cutoff for external people
  const eligibleRegs = input.registrations.filter((r) => {
    const ms = toMs(r.registered_at);
    return Number.isFinite(ms) && ms <= cutoffMs && externalPeopleById.has(r.person_id);
  });
  const eligibleRegById = new Map(eligibleRegs.map((r) => [r.registration_id, r]));

  const uniqueRegExternalPeople = new Set<string>();
  const regPeopleByChannel = new Map<string, Set<string>>();

  for (const reg of eligibleRegs) {
    uniqueRegExternalPeople.add(reg.person_id);
    const person = externalPeopleById.get(reg.person_id);
    const attrCampaignId = person?.first_campaign_id ?? reg.campaign_id;
    const ch = attrCampaignId ? campaignById.get(attrCampaignId)?.channel : undefined;
    if (ch) {
      if (!regPeopleByChannel.has(ch)) regPeopleByChannel.set(ch, new Set());
      regPeopleByChannel.get(ch)!.add(reg.person_id);
    }
  }

  // Resolve latest registration history per eligible registration_id by cutoff
  const latestStatusByRegId = new Map<string, { status: string; effectiveMs: number; seq: number }>();
  const everConfirmedPeople = new Set<string>();

  input.registrationHistory.forEach((h, idx) => {
    const ms = toMs(h.effective_at);
    if (!Number.isFinite(ms) || ms > cutoffMs) return;
    if (!eligibleRegById.has(h.registration_id)) return;
    const status = h.status.trim().toLowerCase();
    if (status === 'confirmed') {
      everConfirmedPeople.add(h.person_id);
    }
    const prev = latestStatusByRegId.get(h.registration_id);
    if (!prev || ms > prev.effectiveMs || (ms === prev.effectiveMs && idx > prev.seq)) {
      latestStatusByRegId.set(h.registration_id, { status, effectiveMs: ms, seq: idx });
    }
  });

  const confirmedPeople = new Set<string>();
  const cancelledPeople = new Set<string>();
  const waitlistedPeople = new Set<string>();
  const interestedPeople = new Set<string>();

  const confirmedByChannel = new Map<string, Set<string>>();
  const cancelledByChannel = new Map<string, Set<string>>();
  const waitlistByChannel = new Map<string, Set<string>>();
  const interestedByChannel = new Map<string, Set<string>>();

  // Assign each unique registered external person's resolved status (priority: confirmed > waitlisted > interested > cancelled)
  const statusesPerPerson = new Map<string, Set<string>>();
  for (const reg of eligibleRegs) {
    const resolved = latestStatusByRegId.get(reg.registration_id)?.status ?? 'interested';
    if (!statusesPerPerson.has(reg.person_id)) statusesPerPerson.set(reg.person_id, new Set());
    statusesPerPerson.get(reg.person_id)!.add(resolved);
  }

  for (const [personId, statuses] of statusesPerPerson.entries()) {
    const person = externalPeopleById.get(personId);
    const ch = person?.first_campaign_id
      ? campaignById.get(person.first_campaign_id)?.channel
      : undefined;

    let finalStatus = 'interested';
    if (statuses.has('confirmed')) {
      finalStatus = 'confirmed';
      confirmedPeople.add(personId);
    } else if (statuses.has('waitlisted')) {
      finalStatus = 'waitlisted';
      waitlistedPeople.add(personId);
    } else if (statuses.has('interested')) {
      finalStatus = 'interested';
      interestedPeople.add(personId);
    } else if (statuses.has('cancelled')) {
      finalStatus = 'cancelled';
      cancelledPeople.add(personId);
    } else {
      interestedPeople.add(personId);
    }

    if (ch) {
      const targetMap =
        finalStatus === 'confirmed'
          ? confirmedByChannel
          : finalStatus === 'waitlisted'
          ? waitlistByChannel
          : finalStatus === 'cancelled'
          ? cancelledByChannel
          : interestedByChannel;
      if (!targetMap.has(ch)) targetMap.set(ch, new Set());
      targetMap.get(ch)!.add(personId);
    }
  }

  // Check-ins by cutoff for external people
  const checkInsFiltered = input.checkIns.filter((c) => {
    const ms = toMs(c.occurred_at);
    return Number.isFinite(ms) && ms <= cutoffMs && externalPeopleById.has(c.person_id);
  });

  const verifiedAdmittedPeople = new Set<string>();
  const attemptedPeople = new Set<string>();
  const deniedAttemptPeople = new Set<string>();
  const walkInSourceLabeledPeople = new Set<string>();

  for (const c of checkInsFiltered) {
    attemptedPeople.add(c.person_id);
    const isVerifiedAdmit =
      c.result.trim().toLowerCase() === 'admitted' &&
      c.verification.trim().toLowerCase() === 'verified';

    if (isVerifiedAdmit) {
      verifiedAdmittedPeople.add(c.person_id);
      if (c.source.trim().toLowerCase().includes('walk')) {
        walkInSourceLabeledPeople.add(c.person_id);
      }
    } else if (c.result.trim().toLowerCase() === 'denied') {
      deniedAttemptPeople.add(c.person_id);
    }
  }

  let resolvedDeniedThenAdmittedCount = 0;
  let finalDeniedWithoutAdmittedCount = 0;
  for (const pid of deniedAttemptPeople) {
    if (verifiedAdmittedPeople.has(pid)) {
      resolvedDeniedThenAdmittedCount += 1;
    } else {
      finalDeniedWithoutAdmittedCount += 1;
    }
  }

  const registeredVerifiedPeople = new Set<string>();
  const walkInVerifiedPeople = new Set<string>();
  const verifiedAttendeesByChannel = new Map<string, Set<string>>();
  const gateLossesByChannel = new Map<string, Set<string>>();
  let inconsistentWalkInCases = 0;

  for (const pid of verifiedAdmittedPeople) {
    if (uniqueRegExternalPeople.has(pid)) {
      registeredVerifiedPeople.add(pid);
      if (walkInSourceLabeledPeople.has(pid)) {
        inconsistentWalkInCases += 1;
      }
      const person = externalPeopleById.get(pid);
      const ch = person?.first_campaign_id
        ? campaignById.get(person.first_campaign_id)?.channel
        : undefined;
      if (ch) {
        if (!verifiedAttendeesByChannel.has(ch)) verifiedAttendeesByChannel.set(ch, new Set());
        verifiedAttendeesByChannel.get(ch)!.add(pid);
      }
    } else {
      walkInVerifiedPeople.add(pid);
    }
  }

  // Gate losses: confirmed external people who attempted entry (denied or unverified/pending) and were never verified admitted
  for (const pid of attemptedPeople) {
    if (!verifiedAdmittedPeople.has(pid) && confirmedPeople.has(pid)) {
      const person = externalPeopleById.get(pid);
      const ch = person?.first_campaign_id
        ? campaignById.get(person.first_campaign_id)?.channel
        : undefined;
      if (ch) {
        if (!gateLossesByChannel.has(ch)) gateLossesByChannel.set(ch, new Set());
        gateLossesByChannel.get(ch)!.add(pid);
      }
    }
  }

  if (inconsistentWalkInCases > 0) {
    warnings.push(
      `${inconsistentWalkInCases} verified attendee(s) had a walk-in source label alongside a qualifying registration; counted once under registered verified attendees.`
    );
  }

  const channels: ChannelAnalyticsBreakdown[] = channelNamesOrdered.map((channelName, idx) => {
    const camps = channelCampaigns.get(channelName) ?? [];
    const spendInr = spendByChannel.get(channelName) ?? 0;
    const impressions = impByChannel.get(channelName) ?? 0;
    const clicks = clicksByChannel.get(channelName) ?? 0;
    const reportedReach = reachByChannel.get(channelName) ?? 0;
    const sessions = sessionsByChannel.get(channelName) ?? 0;
    const regStarts = regStartsByChannel.get(channelName) ?? 0;

    const leads = leadsByChannel.get(channelName) ?? 0;
    const regs = regPeopleByChannel.get(channelName)?.size ?? 0;
    const conf = confirmedByChannel.get(channelName)?.size ?? 0;
    const canc = cancelledByChannel.get(channelName)?.size ?? 0;
    const wait = waitlistByChannel.get(channelName)?.size ?? 0;
    const inter = interestedByChannel.get(channelName)?.size ?? 0;
    const att = verifiedAttendeesByChannel.get(channelName)?.size ?? 0;
    const gateLosses = gateLossesByChannel.get(channelName)?.size ?? 0;

    const matchedSeed = CHANNEL_BENCHMARKS.find(
      (b) => b.name.toLowerCase() === channelName.toLowerCase()
    );

    return {
      channelId: matchedSeed?.id ?? `C${String(idx + 1).padStart(2, '0')}`,
      channelName,
      sourceKey: matchedSeed?.sourceKey ?? slugifyKey(channelName),
      campaignIds: camps.map((c) => c.campaign_id),
      campaignNames: camps.map((c) => c.campaign_name),
      spendInr,
      impressions,
      clicks,
      reportedReach,
      landingPageSessions: sessions,
      registrationStarts: regStarts,
      identifiedExternalPeople: leads,
      uniqueRegisteredExternalPeople: regs,
      confirmedExternalPeople: conf,
      cancelledExternalPeople: canc,
      waitlistedExternalPeople: wait,
      interestedExternalPeople: inter,
      verifiedRegisteredAttendees: att,
      gateLosses,
      unresolvedWaitlist: wait,
      cpaInr: makeAvailability(
        spendInr,
        att,
        1,
        'No verified registered attendees in channel to compute CPA.'
      ),
      leadToRegPct: makeAvailability(
        regs,
        leads,
        100,
        'No campaign-attributed external leads to compute lead-to-registration rate.'
      ),
      regToConfirmPct: makeAvailability(
        conf,
        regs,
        100,
        'No registered external people to compute confirmation rate.'
      ),
      confirmToAttendPct: makeAvailability(
        att,
        conf,
        100,
        'No confirmed external people to compute attendance rate.'
      ),
    };
  });

  const totalUniqueExternalAttendees = verifiedAdmittedPeople.size;

  return {
    asOfLocalDate,
    activeTarget,
    targetAvailabilityReason,
    campaignsCount: input.campaigns.length,
    channelsCount: channelNamesOrdered.length,
    campaignIdentifiedExternalPeople,
    totalExternalPeople: externalPeopleById.size,
    internalOrStaffPeopleExcluded,
    uniqueRegisteredExternalPeople: uniqueRegExternalPeople.size,
    distinctRegistrationIds: eligibleRegs.length,
    currentlyConfirmedExternalPeople: confirmedPeople.size,
    currentlyCancelledExternalPeople: cancelledPeople.size,
    currentlyWaitlistedExternalPeople: waitlistedPeople.size,
    currentlyInterestedExternalPeople: interestedPeople.size,
    everConfirmedExternalPeople: everConfirmedPeople.size,
    registeredVerifiedAttendees: registeredVerifiedPeople.size,
    walkInVerifiedAttendees: walkInVerifiedPeople.size,
    totalUniqueExternalAttendees,
    reconciledWalkInLabelCount: walkInSourceLabeledPeople.size,
    inconsistentWalkInCases,
    resolvedDeniedThenAdmittedCount,
    finalDeniedWithoutAdmittedCount,
    netMarketingSpendInr,
    reportedImpressions,
    reportedClicks,
    reportedReachSum,
    landingPageSessions,
    registrationStarts,
    engagementEventsCount: engagementFiltered.length,
    blendedCpaInr: makeAvailability(
      netMarketingSpendInr,
      totalUniqueExternalAttendees,
      1,
      'No verified external attendees by cutoff to compute blended CPA.'
    ),
    leadToRegistrationRatePct: makeAvailability(
      uniqueRegExternalPeople.size,
      campaignIdentifiedExternalPeople,
      100,
      'No campaign-identified external leads by cutoff.'
    ),
    registrationToConfirmationRatePct: makeAvailability(
      confirmedPeople.size,
      uniqueRegExternalPeople.size,
      100,
      'No unique registered external people by cutoff.'
    ),
    confirmationToVerifiedAttendanceRatePct: makeAvailability(
      registeredVerifiedPeople.size,
      confirmedPeople.size,
      100,
      'No confirmed external people by cutoff.'
    ),
    channels,
    warnings,
  };
}

// Cache keyed by datasetId + updatedAt/importedAt + asOfDate
const historicalCache = new Map<string, HistoricalSnapshotMetrics>();
const activeCache = new Map<string, ActiveCampaignSummaryMetrics>();

export function invalidateAnalyticsCache(datasetId?: string): void {
  if (!datasetId) {
    historicalCache.clear();
    activeCache.clear();
    return;
  }
  for (const key of historicalCache.keys()) {
    if (key.startsWith(`${datasetId}::`)) historicalCache.delete(key);
  }
  for (const key of activeCache.keys()) {
    if (key.startsWith(`${datasetId}::`)) activeCache.delete(key);
  }
}

export function computeHistoricalSnapshot(
  dataset: NormalizedWorkbookDataset,
  asOfDate?: string
): HistoricalSnapshotMetrics {
  const tz = dataset.event.timezone || 'Asia/Kolkata';
  const resolvedDate = asOfDate
    ? extractLocalDateInTimeZone(asOfDate, tz)
    : extractLocalDateInTimeZone(dataset.event.history_end, tz);
  const cacheKey = `${dataset.datasetId}::${dataset.importedAt}::${resolvedDate}`;
  const cached = historicalCache.get(cacheKey);
  if (cached) return cached;

  const core = computeCoreMetrics({
    eventName: dataset.event.event_name,
    timezone: tz,
    currency: dataset.event.currency,
    campaigns: dataset.campaigns,
    dailyMarketing: dataset.dailyMarketing,
    people: dataset.people,
    engagement: dataset.engagement,
    registrations: dataset.registrations,
    registrationHistory: dataset.registrationHistory,
    checkIns: dataset.checkIns,
    targets: dataset.targets,
    asOfDate: resolvedDate,
  });

  const result: HistoricalSnapshotMetrics = {
    datasetId: dataset.datasetId,
    eventId: dataset.eventId,
    eventName: dataset.event.event_name,
    timezone: tz,
    currency: dataset.event.currency,
    provenance: dataset.provenance,
    asOfDate: core.asOfLocalDate,
    activeTarget: core.activeTarget,
    targetAvailabilityReason: core.targetAvailabilityReason,
    campaignsCount: core.campaignsCount,
    channelsCount: core.channelsCount,
    campaignIdentifiedExternalPeople: core.campaignIdentifiedExternalPeople,
    totalExternalPeople: core.totalExternalPeople,
    internalOrStaffPeopleExcluded: core.internalOrStaffPeopleExcluded,
    uniqueRegisteredExternalPeople: core.uniqueRegisteredExternalPeople,
    distinctRegistrationIds: core.distinctRegistrationIds,
    currentlyConfirmedExternalPeople: core.currentlyConfirmedExternalPeople,
    currentlyCancelledExternalPeople: core.currentlyCancelledExternalPeople,
    currentlyWaitlistedExternalPeople: core.currentlyWaitlistedExternalPeople,
    currentlyInterestedExternalPeople: core.currentlyInterestedExternalPeople,
    everConfirmedExternalPeople: core.everConfirmedExternalPeople,
    registeredVerifiedAttendees: core.registeredVerifiedAttendees,
    walkInVerifiedAttendees: core.walkInVerifiedAttendees,
    totalUniqueExternalAttendees: core.totalUniqueExternalAttendees,
    reconciledWalkInLabelCount: core.reconciledWalkInLabelCount,
    inconsistentWalkInCases: core.inconsistentWalkInCases,
    resolvedDeniedThenAdmittedCount: core.resolvedDeniedThenAdmittedCount,
    finalDeniedWithoutAdmittedCount: core.finalDeniedWithoutAdmittedCount,
    netMarketingSpendInr: core.netMarketingSpendInr,
    reportedImpressions: core.reportedImpressions,
    reportedClicks: core.reportedClicks,
    reportedReachSum: core.reportedReachSum,
    reportedReachNote:
      'Reported platform reach sum (non-deduplicated aggregate activity, not unique audience size).',
    landingPageSessions: core.landingPageSessions,
    registrationStarts: core.registrationStarts,
    engagementEventsCount: core.engagementEventsCount,
    blendedCpaInr: core.blendedCpaInr,
    leadToRegistrationRatePct: core.leadToRegistrationRatePct,
    registrationToConfirmationRatePct: core.registrationToConfirmationRatePct,
    confirmationToVerifiedAttendanceRatePct: core.confirmationToVerifiedAttendanceRatePct,
    channels: core.channels,
    warnings: core.warnings,
  };

  historicalCache.set(cacheKey, result);
  return result;
}

export function computeActiveCampaignSummary(
  active: ActiveCampaignDataset,
  asOfDate?: string
): ActiveCampaignSummaryMetrics {
  const tz = active.timezone || 'Asia/Kolkata';
  const aggDates = (active.aggregateRecords ?? []).map((r) => r.reporting_date);
  const dailyDates = active.dailyMarketing.map((r) => r.activity_date);
  const allDates = [...aggDates, ...dailyDates];
  const latestActivityDate =
    allDates.reduce((max, d) => (d > max ? d : max), '') || '2026-03-31';
  const resolvedDate = asOfDate
    ? extractLocalDateInTimeZone(asOfDate, tz)
    : latestActivityDate;
  const cacheKey = `${active.projectId}::${active.updatedAt}::${resolvedDate}`;
  const cached = activeCache.get(cacheKey);
  if (cached) return cached;

  // Authoritative reconciliation: aggregateRecords override at the individual metric level for matching (campaign_id, date)
  const aggList = (active.aggregateRecords ?? []).filter(
    (r) => r.reporting_date <= resolvedDate
  );
  const aggSpendKeys = new Set(
    aggList.filter((r) => r.net_spend_inr !== null).map((r) => `${r.campaign_id}::${r.reporting_date}`)
  );
  const aggImpKeys = new Set(
    aggList.filter((r) => r.impressions !== null).map((r) => `${r.campaign_id}::${r.reporting_date}`)
  );
  const aggClicksKeys = new Set(
    aggList.filter((r) => r.clicks !== null).map((r) => `${r.campaign_id}::${r.reporting_date}`)
  );
  const aggReachKeys = new Set(
    aggList.filter((r) => r.reported_reach !== null).map((r) => `${r.campaign_id}::${r.reporting_date}`)
  );
  const aggLeadsKeys = new Set(
    aggList.filter((r) => r.new_leads !== null).map((r) => `${r.campaign_id}::${r.reporting_date}`)
  );
  const aggRegsKeys = new Set(
    aggList.filter((r) => r.new_registrations !== null).map((r) => `${r.campaign_id}::${r.reporting_date}`)
  );
  const aggAttKeys = new Set(
    aggList
      .filter((r) => r.new_verified_attendees !== null)
      .map((r) => `${r.campaign_id}::${r.reporting_date}`)
  );

  const nonOverlappingDaily = active.dailyMarketing
    .filter((d) => d.activity_date <= resolvedDate)
    .map((d) => {
      const k = `${d.campaign_id}::${d.activity_date}`;
      return {
        ...d,
        marketing_spend_inr: aggSpendKeys.has(k) ? 0 : d.marketing_spend_inr,
        impressions: aggImpKeys.has(k) ? 0 : d.impressions,
        clicks: aggClicksKeys.has(k) ? 0 : d.clicks,
        reported_reach: aggReachKeys.has(k) ? 0 : d.reported_reach,
      };
    });

  const nonOverlappingPeople = active.people.filter((p) => {
    const d = extractLocalDateInTimeZone(p.first_seen_at, tz);
    return !aggLeadsKeys.has(`${p.first_campaign_id}::${d}`);
  });
  const personCampById = new Map(active.people.map((p) => [p.person_id, p.first_campaign_id]));
  const nonOverlappingRegs = active.registrations.filter((r) => {
    const cid = personCampById.get(r.person_id);
    if (!cid) return true;
    const d = extractLocalDateInTimeZone(r.registered_at, tz);
    return !aggRegsKeys.has(`${cid}::${d}`);
  });
  const nonOverlappingCheckIns = active.checkIns.filter((c) => {
    const cid = personCampById.get(c.person_id);
    if (!cid) return true;
    const d = extractLocalDateInTimeZone(c.occurred_at, tz);
    return !aggAttKeys.has(`${cid}::${d}`);
  });

  const core = computeCoreMetrics({
    eventName: active.eventName,
    timezone: tz,
    currency: active.currency,
    campaigns: active.campaigns,
    dailyMarketing: nonOverlappingDaily,
    people: nonOverlappingPeople,
    engagement: active.engagement,
    registrations: nonOverlappingRegs,
    registrationHistory: active.registrationHistory,
    checkIns: nonOverlappingCheckIns,
    targets: [],
    asOfDate: resolvedDate,
  });

  // Add aggregateRecords flows & latest snapshots per campaign
  const campaignById = new Map(active.campaigns.map((c) => [c.campaign_id, c]));
  let aggSpend = 0;
  let aggLeads = 0;
  let aggRegs = 0;
  let aggAtt = 0;
  let aggReach = 0;
  const latestConfByCamp = new Map<string, { date: string; count: number }>();

  const channelAggAdd = new Map<
    string,
    { spend: number; imp: number; clicks: number; reach: number; leads: number; regs: number; conf: number; att: number }
  >();

  for (const r of aggList) {
    const ch = campaignById.get(r.campaign_id)?.channel;
    const spend = r.net_spend_inr ?? 0;
    const imp = r.impressions ?? 0;
    const clicks = r.clicks ?? 0;
    const reach = r.reported_reach ?? 0;
    const leads = r.new_leads ?? 0;
    const regs = r.new_registrations ?? 0;
    const att = r.new_verified_attendees ?? 0;

    aggSpend += spend;
    aggLeads += leads;
    aggRegs += regs;
    aggAtt += att;
    aggReach += reach;

    if (r.confirmed_count_eod !== null) {
      const prev = latestConfByCamp.get(r.campaign_id);
      if (!prev || r.reporting_date >= prev.date) {
        latestConfByCamp.set(r.campaign_id, {
          date: r.reporting_date,
          count: r.confirmed_count_eod,
        });
      }
    }

    if (ch) {
      const cur = channelAggAdd.get(ch) ?? {
        spend: 0,
        imp: 0,
        clicks: 0,
        reach: 0,
        leads: 0,
        regs: 0,
        conf: 0,
        att: 0,
      };
      cur.spend += spend;
      cur.imp += imp;
      cur.clicks += clicks;
      cur.reach += reach;
      cur.leads += leads;
      cur.regs += regs;
      cur.att += att;
      channelAggAdd.set(ch, cur);
    }
  }

  let aggConfTotal = 0;
  for (const [cid, snap] of latestConfByCamp.entries()) {
    aggConfTotal += snap.count;
    const ch = campaignById.get(cid)?.channel;
    if (ch && channelAggAdd.has(ch)) {
      channelAggAdd.get(ch)!.conf += snap.count;
    }
  }

  const mergedChannels = core.channels.map((c) => {
    const add = channelAggAdd.get(c.channelName);
    if (!add) return c;
    const spendInr = c.spendInr + add.spend;
    const leads = c.identifiedExternalPeople + add.leads;
    const regs = c.uniqueRegisteredExternalPeople + add.regs;
    const conf = c.confirmedExternalPeople + add.conf;
    const att = c.verifiedRegisteredAttendees + add.att;
    return {
      ...c,
      spendInr,
      impressions: c.impressions + add.imp,
      clicks: c.clicks + add.clicks,
      reportedReach: c.reportedReach + add.reach,
      identifiedExternalPeople: leads,
      uniqueRegisteredExternalPeople: regs,
      confirmedExternalPeople: conf,
      verifiedRegisteredAttendees: att,
      cpaInr: makeAvailability(spendInr, att, 1, 'No verified registered attendees in channel to compute CPA.'),
      leadToRegPct: makeAvailability(regs, leads, 100, 'No campaign-attributed external leads to compute lead-to-registration rate.'),
      regToConfirmPct: makeAvailability(conf, regs, 100, 'No registered external people to compute confirmation rate.'),
      confirmToAttendPct: makeAvailability(att, conf, 100, 'No confirmed external people to compute attendance rate.'),
    };
  });

  const result: ActiveCampaignSummaryMetrics = {
    projectId: active.projectId,
    activeEventId: active.activeEventId,
    eventName: active.eventName,
    provenance: active.provenance,
    isSimulated: active.isSimulated,
    asOfDate: core.asOfLocalDate,
    netMarketingSpendInr: core.netMarketingSpendInr + aggSpend,
    campaignIdentifiedExternalPeople: core.campaignIdentifiedExternalPeople + aggLeads,
    uniqueRegisteredExternalPeople: core.uniqueRegisteredExternalPeople + aggRegs,
    currentlyConfirmedExternalPeople: core.currentlyConfirmedExternalPeople + aggConfTotal,
    registeredVerifiedAttendees: core.registeredVerifiedAttendees + aggAtt,
    walkInVerifiedAttendees: core.walkInVerifiedAttendees,
    totalUniqueExternalAttendees: core.totalUniqueExternalAttendees + aggAtt,
    reportedReachSum: core.reportedReachSum + aggReach,
    reportedReachNote:
      'Reported platform reach sum (non-deduplicated aggregate activity, not unique audience size).',
    engagementEventsCount: core.engagementEventsCount,
    planningEnvelopeInr: active.planningReference.marketingEnvelopeInr,
    baseTarget: active.planningReference.baseTarget,
    stretchTarget: active.planningReference.stretchTarget,
    channels: mergedChannels,
    warnings: core.warnings,
  };

  activeCache.set(cacheKey, result);
  return result;
}

/**
 * Derives a simulator BenchmarkDataset dynamically from any NormalizedWorkbookDataset.
 * Uses Update 01/02 model bounds and halo assumptions only as planning parameters without fabricating
 * historical curves for zero-spend channels.
 */
export function deriveBenchmarkDataset(
  dataset: NormalizedWorkbookDataset,
  asOfDate?: string
): BenchmarkDataset {
  const snap = computeHistoricalSnapshot(dataset, asOfDate);
  const startLocal = extractLocalDateInTimeZone(dataset.event.event_starts_at, snap.timezone);
  const endLocal = extractLocalDateInTimeZone(dataset.event.event_ends_at, snap.timezone);
  const eventDates = startLocal === endLocal ? startLocal : `${startLocal} – ${endLocal}`;

  const channels: ChannelBenchmark[] = snap.channels.map((ch) => {
    const seedMatch = CHANNEL_BENCHMARKS.find(
      (b) => b.name.toLowerCase() === ch.channelName.toLowerCase()
    );
    if (dataset.isProtectedOriginal && seedMatch) {
      return {
        ...seedMatch,
        histSpend: ch.spendInr,
        histLeads: ch.identifiedExternalPeople,
        histRegistrations: ch.uniqueRegisteredExternalPeople,
        histConfirmations: ch.confirmedExternalPeople,
        histAttendees: ch.verifiedRegisteredAttendees,
        histGateLosses: ch.gateLosses,
        histUnresolvedWaitlist: ch.unresolvedWaitlist,
      };
    }

    const isSource =
      ch.sourceKey.includes('paid') || ch.sourceKey.includes('creator');

    return {
      id: ch.channelId,
      sourceKey: ch.sourceKey,
      name: ch.channelName,
      histSpend: ch.spendInr,
      histLeads: ch.identifiedExternalPeople,
      histRegistrations: ch.uniqueRegisteredExternalPeople,
      histConfirmations: ch.confirmedExternalPeople,
      histAttendees: ch.verifiedRegisteredAttendees,
      histGateLosses: ch.gateLosses,
      histUnresolvedWaitlist: ch.unresolvedWaitlist,
      defaultElasticity: seedMatch?.defaultElasticity ?? 0.7,
      minMultiplier: seedMatch?.minMultiplier ?? 0.75,
      maxMultiplier: seedMatch?.maxMultiplier ?? 2.0,
      haloRole: seedMatch?.haloRole ?? (isSource ? 'source' : 'recipient'),
      defaultLeadCap:
        seedMatch?.defaultLeadCap ??
        (ch.identifiedExternalPeople > 0 ? Math.round(ch.identifiedExternalPeople * 2.0) : null),
      strategy: seedMatch?.strategy ?? 'optimize',
      guardrailLabel: seedMatch?.guardrailLabel ?? '0.75x–2.0x',
    };
  });

  if (dataset.isProtectedOriginal) {
    return {
      id: dataset.datasetId,
      name: 'CampusFest 2025 → Mumbai 2026',
      eventDates: 'Apr 12–13, 2025',
      channels,
      histWalkIns: snap.walkInVerifiedAttendees,
      histUnknownAttribution: 0,
      baseTarget: BUDGET_CONSTANTS.PLAN_BASE_TARGET,
      stretchTarget: BUDGET_CONSTANTS.PLAN_STRETCH_TARGET,
      defaultTotalBudget: BUDGET_CONSTANTS.TOTAL_PLAN_BUDGET,
      defaultReserve: BUDGET_CONSTANTS.OPERATIONAL_RESERVE,
      defaultHaloPct: BUDGET_CONSTANTS.DEFAULT_HALO_PCT,
    };
  }

  const latestTarget =
    snap.activeTarget ?? dataset.targets[dataset.targets.length - 1] ?? null;
  const totalBudget = latestTarget
    ? latestTarget.marketing_budget_inr + BUDGET_CONSTANTS.OPERATIONAL_RESERVE
    : Math.max(snap.netMarketingSpendInr + BUDGET_CONSTANTS.OPERATIONAL_RESERVE, 50_000);
  const baseTarget = latestTarget
    ? latestTarget.unique_external_visitors_goal
    : Math.max(snap.totalUniqueExternalAttendees, 100);

  return {
    id: dataset.datasetId,
    name: dataset.event.event_name,
    eventDates,
    channels,
    histWalkIns: snap.walkInVerifiedAttendees,
    histUnknownAttribution: 0,
    baseTarget,
    stretchTarget: Math.round(baseTarget * 1.15),
    defaultTotalBudget: totalBudget,
    defaultReserve: BUDGET_CONSTANTS.OPERATIONAL_RESERVE,
    defaultHaloPct: BUDGET_CONSTANTS.DEFAULT_HALO_PCT,
  };
}

/**
 * Structured granular query across historical or active dataset records (D19).
 */
export function queryGranularRecords(params: {
  historical: NormalizedWorkbookDataset;
  active: ActiveCampaignDataset;
  filter: GranularQueryFilter;
}): GranularQueryResult {
  const { filter } = params;
  const isHistorical = filter.scope === 'historical';
  const tz = isHistorical ? params.historical.event.timezone : params.active.timezone;
  const campaigns = isHistorical ? params.historical.campaigns : params.active.campaigns;
  const campaignById = new Map(campaigns.map((c) => [c.campaign_id, c]));

  const matchingCampaignIds = new Set<string>();
  for (const c of campaigns) {
    if (filter.campaignId && c.campaign_id !== filter.campaignId) continue;
    if (filter.channel && c.channel.toLowerCase() !== filter.channel.toLowerCase()) continue;
    matchingCampaignIds.add(c.campaign_id);
  }
  const hasCampaignFilter = Boolean(filter.campaignId || filter.channel);

  const inDateRange = (isoOrDate: string): boolean => {
    const localDate = extractLocalDateInTimeZone(isoOrDate, tz);
    if (filter.asOfDate && localDate > filter.asOfDate) return false;
    if (filter.startDate && localDate < filter.startDate) return false;
    if (filter.endDate && localDate > filter.endDate) return false;
    return true;
  };

  const dailySource = isHistorical
    ? params.historical.dailyMarketing
    : params.active.dailyMarketing;
  const peopleSource = isHistorical ? params.historical.people : params.active.people;
  const engagementSource = isHistorical
    ? params.historical.engagement
    : params.active.engagement;
  const regSource = isHistorical
    ? params.historical.registrations
    : params.active.registrations;
  const histSource = isHistorical
    ? params.historical.registrationHistory
    : params.active.registrationHistory;
  const checkInSource = isHistorical ? params.historical.checkIns : params.active.checkIns;

  const dailyMarketingRows = dailySource.filter((row) => {
    if (!inDateRange(row.activity_date)) return false;
    if (hasCampaignFilter && !matchingCampaignIds.has(row.campaign_id)) return false;
    return true;
  });

  const peopleRows = peopleSource.filter((p) => {
    if (!inDateRange(p.first_seen_at)) return false;
    if (
      filter.personType &&
      p.person_type.trim().toLowerCase() !== filter.personType.trim().toLowerCase()
    ) {
      return false;
    }
    if (hasCampaignFilter) {
      if (!p.first_campaign_id || !matchingCampaignIds.has(p.first_campaign_id)) return false;
    }
    return true;
  });
  const matchingPersonIds = new Set(peopleRows.map((p) => p.person_id));

  const engagementRows = engagementSource.filter((e) => {
    if (!inDateRange(e.occurred_at)) return false;
    if (filter.eventType && e.event_type.toLowerCase() !== filter.eventType.toLowerCase()) {
      return false;
    }
    if (filter.personType && !matchingPersonIds.has(e.person_id)) return false;
    if (hasCampaignFilter) {
      const cid = e.campaign_id ?? '';
      const campMatch = cid && matchingCampaignIds.has(cid);
      const personMatch = matchingPersonIds.has(e.person_id);
      if (!campMatch && !personMatch) return false;
    }
    return true;
  });

  const registrationRows = regSource.filter((r) => {
    if (!inDateRange(r.registered_at)) return false;
    if (filter.personType && !matchingPersonIds.has(r.person_id)) return false;
    if (hasCampaignFilter) {
      const cid = r.campaign_id ?? '';
      if (!matchingCampaignIds.has(cid) && !matchingPersonIds.has(r.person_id)) return false;
    }
    return true;
  });
  const matchingRegIds = new Set(registrationRows.map((r) => r.registration_id));

  const registrationHistoryRows = histSource.filter(
    (h) => inDateRange(h.effective_at) && matchingRegIds.has(h.registration_id)
  );

  const checkInRows = checkInSource.filter((c) => {
    if (!inDateRange(c.occurred_at)) return false;
    if (filter.personType && !matchingPersonIds.has(c.person_id)) return false;
    if (hasCampaignFilter) {
      const cid = c.campaign_id ?? '';
      if (!matchingCampaignIds.has(cid) && !matchingPersonIds.has(c.person_id)) return false;
    }
    return true;
  });

  const netSpendInr = dailyMarketingRows.reduce((s, r) => s + r.marketing_spend_inr, 0);
  const impressions = dailyMarketingRows.reduce((s, r) => s + r.impressions, 0);
  const clicks = dailyMarketingRows.reduce((s, r) => s + r.clicks, 0);
  const reportedReachSum = dailyMarketingRows.reduce((s, r) => s + r.reported_reach, 0);

  const engagedPeople = new Set(engagementRows.map((e) => e.person_id));
  const verifiedAdmittedPeople = new Set(
    checkInRows
      .filter(
        (c) =>
          c.result.trim().toLowerCase() === 'admitted' &&
          c.verification.trim().toLowerCase() === 'verified'
      )
      .map((c) => c.person_id)
  );

  // Ensure unused campaignById warning doesn't trigger
  void campaignById;

  return {
    scope: filter.scope,
    provenance: isHistorical ? params.historical.provenance : params.active.provenance,
    isSimulated: isHistorical ? false : params.active.isSimulated,
    filter,
    dailyMarketingRows,
    peopleRows,
    engagementRows,
    registrationRows,
    registrationHistoryRows,
    checkInRows,
    aggregates: {
      netSpendInr,
      impressions,
      clicks,
      reportedReachSum,
      uniquePeopleCount: peopleRows.length,
      uniqueRegistrationsCount: new Set(registrationRows.map((r) => r.person_id)).size,
      engagementCount: engagementRows.length,
      verifiedAdmittedPeopleCount: verifiedAdmittedPeople.size,
      leadToEngagementRatePct: makeAvailability(
        engagedPeople.size,
        peopleRows.length,
        100,
        'No matching people in filter window to compute engagement rate.'
      ),
    },
  };
}

export type ActiveCampaignMutation =
  | {
      type: 'upsert_daily_marketing';
      record: Omit<DailyMarketingRecord, 'campaign_name' | 'owner_name' | 'owner_id'> & {
        campaign_name?: string;
        owner_name?: string;
        owner_id?: string;
      };
      provenance?: Extract<DataProvenance, 'simulated_active' | 'user_observed'>;
    }
  | {
      type: 'add_registration';
      person: PersonRecord;
      registration: RegistrationRecord;
      initialStatus?: string;
      provenance?: Extract<DataProvenance, 'simulated_active' | 'user_observed'>;
    }
  | {
      type: 'add_check_in';
      record: CheckInRecord;
      provenance?: Extract<DataProvenance, 'simulated_active' | 'user_observed'>;
    };

export function mutateActiveCampaign(
  active: ActiveCampaignDataset,
  mutation: ActiveCampaignMutation
): { ok: boolean; error?: string; nextActive: ActiveCampaignDataset } {
  const provenance = mutation.provenance ?? active.provenance;
  const campaignById = new Map(active.campaigns.map((c) => [c.campaign_id, c]));

  if (mutation.type === 'upsert_daily_marketing') {
    const rec = mutation.record;
    if (!rec.activity_id.trim()) {
      return { ok: false, error: 'activity_id is required.', nextActive: active };
    }
    const camp = campaignById.get(rec.campaign_id);
    if (!camp) {
      return {
        ok: false,
        error: `Unknown active campaign_id "${rec.campaign_id}".`,
        nextActive: active,
      };
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rec.activity_date)) {
      return {
        ok: false,
        error: 'activity_date must be YYYY-MM-DD.',
        nextActive: active,
      };
    }
    if (!Number.isFinite(rec.marketing_spend_inr)) {
      return {
        ok: false,
        error: 'marketing_spend_inr must be a finite number.',
        nextActive: active,
      };
    }

    const fullRow: DailyMarketingRecord & { provenance: DataProvenance } = {
      activity_id: rec.activity_id.trim(),
      campaign_id: camp.campaign_id,
      campaign_name: rec.campaign_name ?? camp.campaign_name,
      owner_name: rec.owner_name ?? camp.owner_name,
      owner_id: rec.owner_id ?? camp.owner_id,
      activity_date: rec.activity_date,
      impressions: rec.impressions,
      clicks: rec.clicks,
      reported_reach: rec.reported_reach,
      landing_page_sessions: rec.landing_page_sessions,
      registration_starts: rec.registration_starts,
      marketing_spend_inr: rec.marketing_spend_inr,
      platform: rec.platform || camp.channel,
      provenance,
    };

    const exists = active.dailyMarketing.some((d) => d.activity_id === fullRow.activity_id);
    const nextDaily = exists
      ? active.dailyMarketing.map((d) => (d.activity_id === fullRow.activity_id ? fullRow : d))
      : [...active.dailyMarketing, fullRow];

    const nextActive: ActiveCampaignDataset = {
      ...active,
      provenance,
      isSimulated: provenance === 'simulated_active',
      updatedAt: new Date().toISOString(),
      dailyMarketing: nextDaily,
    };
    invalidateAnalyticsCache(active.projectId);
    return { ok: true, nextActive };
  }

  if (mutation.type === 'add_registration') {
    const { person, registration } = mutation;
    if (!person.person_id.trim() || !registration.registration_id.trim()) {
      return {
        ok: false,
        error: 'person_id and registration_id are required.',
        nextActive: active,
      };
    }
    if (registration.person_id !== person.person_id) {
      return {
        ok: false,
        error: 'Registration person_id must match person.person_id.',
        nextActive: active,
      };
    }
    if (person.first_campaign_id && !campaignById.has(person.first_campaign_id)) {
      return {
        ok: false,
        error: `Unknown first_campaign_id "${person.first_campaign_id}".`,
        nextActive: active,
      };
    }
    if (registration.campaign_id && !campaignById.has(registration.campaign_id)) {
      return {
        ok: false,
        error: `Unknown registration campaign_id "${registration.campaign_id}".`,
        nextActive: active,
      };
    }

    const nextPeople = active.people.some((p) => p.person_id === person.person_id)
      ? active.people
      : [...active.people, { ...person, provenance }];
    const nextRegs = [
      ...active.registrations.filter((r) => r.registration_id !== registration.registration_id),
      { ...registration, provenance },
    ];
    const nextHist = [
      ...active.registrationHistory,
      {
        history_id: `HIS-${registration.registration_id}-${Date.now()}`,
        registration_id: registration.registration_id,
        person_id: person.person_id,
        campaign_id: registration.campaign_id,
        person_name: person.person_name,
        campaign_name: registration.campaign_name,
        owner_name: registration.owner_name,
        effective_at: registration.registered_at,
        status: mutation.initialStatus ?? 'confirmed',
        owner_id: registration.owner_id,
        provenance,
      },
    ];

    const nextActive: ActiveCampaignDataset = {
      ...active,
      provenance,
      isSimulated: provenance === 'simulated_active',
      updatedAt: new Date().toISOString(),
      people: nextPeople,
      registrations: nextRegs,
      registrationHistory: nextHist,
    };
    invalidateAnalyticsCache(active.projectId);
    return { ok: true, nextActive };
  }

  if (mutation.type === 'add_check_in') {
    const rec = mutation.record;
    if (!rec.event_id.trim() || !rec.person_id.trim()) {
      return { ok: false, error: 'event_id and person_id are required.', nextActive: active };
    }
    if (!active.people.some((p) => p.person_id === rec.person_id)) {
      return { ok: false, error: `Unknown person_id "${rec.person_id}".`, nextActive: active };
    }
    if (rec.registration_id) {
      const reg = active.registrations.find((r) => r.registration_id === rec.registration_id);
      if (!reg) {
        return {
          ok: false,
          error: `Unknown registration_id "${rec.registration_id}".`,
          nextActive: active,
        };
      }
      if (reg.person_id !== rec.person_id) {
        return {
          ok: false,
          error: 'Check-in person_id does not match registration owner.',
          nextActive: active,
        };
      }
    }
    if (rec.campaign_id && !campaignById.has(rec.campaign_id)) {
      return {
        ok: false,
        error: `Unknown campaign_id "${rec.campaign_id}".`,
        nextActive: active,
      };
    }

    const nextActive: ActiveCampaignDataset = {
      ...active,
      provenance,
      isSimulated: provenance === 'simulated_active',
      updatedAt: new Date().toISOString(),
      checkIns: [...active.checkIns, { ...rec, provenance }],
    };
    invalidateAnalyticsCache(active.projectId);
    return { ok: true, nextActive };
  }

  return { ok: false, error: 'Unsupported mutation.', nextActive: active };
}
