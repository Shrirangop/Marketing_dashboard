import type {
  ActiveCampaignDataset,
  CampaignRecord,
  CheckInRecord,
  DailyMarketingRecord,
  EngagementRecord,
  NormalizedWorkbookDataset,
  PersonRecord,
  RegistrationHistoryRecord,
  RegistrationRecord,
} from '../types/dataFoundation';
import {
  BUDGET_CONSTANTS,
  CHANNEL_BENCHMARKS,
  DEFAULT_BENCHMARK_DATASET,
  REFERENCE_OPTIMAL_BUDGETS,
} from './seedData';

const TZ = '+05:30';

export const HISTORICAL_SYNTHETIC_FIDELITY_LABEL =
  'Reconstructed from workbook channel totals; row-level details are synthetic';

interface ChannelAllocationSpec {
  campaignId: string;
  campaignName: string;
  channel: string;
  platform: string;
  ownerName: string;
  ownerId: string;
  spend: number;
  leads: number;
  registrations: number;
  confirmed: number;
  verifiedAttendees: number;
  gateLosses: number;
  unresolvedWaitlist: number;
}

const CHANNEL_SPECS: ChannelAllocationSpec[] = [
  {
    campaignId: 'CMP-01',
    campaignName: 'Campus Ambassadors Outreach 2025',
    channel: 'Campus Ambassadors',
    platform: 'Offline / Campus',
    ownerName: 'Aarav Sharma',
    ownerId: 'OWN-01',
    spend: 42_000,
    leads: 600,
    registrations: 520,
    confirmed: 480,
    verifiedAttendees: 390,
    gateLosses: 60,
    unresolvedWaitlist: 13,
  },
  {
    campaignId: 'CMP-02',
    campaignName: 'Paid Social Meta Burst 2025',
    channel: 'Paid Social',
    platform: 'Instagram / Meta',
    ownerName: 'Nisha Rao',
    ownerId: 'OWN-02',
    spend: 93_000,
    leads: 960,
    registrations: 680,
    confirmed: 580,
    verifiedAttendees: 340,
    gateLosses: 0,
    unresolvedWaitlist: 30,
  },
  {
    campaignId: 'CMP-03',
    campaignName: 'Creator Partners Collab 2025',
    channel: 'Creator Partners',
    platform: 'YouTube / Reels',
    ownerName: 'Riya Kapoor',
    ownerId: 'OWN-03',
    spend: 59_000,
    leads: 490,
    registrations: 350,
    confirmed: 290,
    verifiedAttendees: 175,
    gateLosses: 0,
    unresolvedWaitlist: 18,
  },
  {
    campaignId: 'CMP-04',
    campaignName: 'College Partnerships Network 2025',
    channel: 'College Partnerships',
    platform: 'College Clubs',
    ownerName: 'Meera Iyer',
    ownerId: 'OWN-04',
    spend: 31_000,
    leads: 500,
    registrations: 450,
    confirmed: 420,
    verifiedAttendees: 385,
    gateLosses: 0,
    unresolvedWaitlist: 9,
  },
  {
    campaignId: 'CMP-05',
    campaignName: 'Student Referrals Drive 2025',
    channel: 'Student Referrals',
    platform: 'Referral Link',
    ownerName: 'Karan Mehta',
    ownerId: 'OWN-05',
    spend: 19_000,
    leads: 410,
    registrations: 350,
    confirmed: 320,
    verifiedAttendees: 275,
    gateLosses: 0,
    unresolvedWaitlist: 9,
  },
  {
    campaignId: 'CMP-06',
    campaignName: 'Organic Search & Content 2025',
    channel: 'Organic Search',
    platform: 'Search / Web',
    ownerName: 'Dev Malhotra',
    ownerId: 'OWN-06',
    spend: 14_000,
    leads: 290,
    registrations: 250,
    confirmed: 225,
    verifiedAttendees: 195,
    gateLosses: 0,
    unresolvedWaitlist: 6,
  },
  {
    campaignId: 'CMP-07',
    campaignName: 'Community Groups Outreach 2025',
    channel: 'Community Groups',
    platform: 'WhatsApp / Discord',
    ownerName: 'Arjun Verma',
    ownerId: 'OWN-07',
    spend: 16_000,
    leads: 250,
    registrations: 200,
    confirmed: 185,
    verifiedAttendees: 165,
    gateLosses: 0,
    unresolvedWaitlist: 3,
  },
];

function pad(n: number, width = 4): string {
  return String(n).padStart(width, '0');
}

function buildOriginalProtectedDataset(): NormalizedWorkbookDataset {
  const campaigns: CampaignRecord[] = CHANNEL_SPECS.map((spec) => ({
    campaign_id: spec.campaignId,
    campaign_name: spec.campaignName,
    channel: spec.channel,
    target_audience: 'College students 18-24',
    objective: 'Registrations & Verified Attendance',
    owner_name: spec.ownerName,
    created_at: `2025-01-15T09:00:00${TZ}`,
    planned_start_at: `2025-01-16T00:00:00${TZ}`,
    planned_end_at: `2025-04-13T23:59:59${TZ}`,
    owner_id: spec.ownerId,
  }));

  // Daily Marketing: 481 unique activity_id rows (representing 483 raw rows with 2 exact duplicates)
  // Total net spend = 274,000 INR across 7 campaigns, including a -2,000 INR credit adjustment on Paid Social.
  const dailyMarketing: DailyMarketingRecord[] = [];
  let actSeq = 1;
  // Distribute 481 rows across 7 campaigns: 68 * 6 + 73 = 481
  CHANNEL_SPECS.forEach((spec, idx) => {
    const count = idx === 1 ? 73 : 68;
    // Include a negative credit adjustment on Paid Social (idx === 1) while keeping net spend exact
    const hasCredit = idx === 1;
    const creditAmount = hasCredit ? -2_000 : 0;
    const grossTarget = spec.spend - creditAmount;
    const basePerRow = Math.floor(grossTarget / (hasCredit ? count - 1 : count));
    let remainder = grossTarget - basePerRow * (hasCredit ? count - 1 : count);

    for (let i = 0; i < count; i++) {
      const dayOffset = i % 85;
      const dateMs = Date.UTC(2025, 0, 16 + dayOffset);
      const d = new Date(dateMs);
      const dateStr = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
        d.getUTCDate()
      ).padStart(2, '0')}`;

      let spend = basePerRow;
      if (hasCredit && i === count - 1) {
        spend = creditAmount;
      } else if (remainder > 0) {
        spend += 1;
        remainder -= 1;
      }

      dailyMarketing.push({
        activity_id: `ACT-${pad(actSeq++)}`,
        campaign_id: spec.campaignId,
        campaign_name: spec.campaignName,
        owner_name: spec.ownerName,
        activity_date: dateStr,
        impressions: spend > 0 ? Math.round(spend * 4.2) : 0,
        clicks: spend > 0 ? Math.round(spend * 0.14) : 0,
        reported_reach: spend > 0 ? Math.round(spend * 2.5) : 0,
        landing_page_sessions: spend > 0 ? Math.round(spend * 0.09) : 0,
        registration_starts: spend > 0 ? Math.round(spend * 0.025) : 0,
        marketing_spend_inr: spend,
        platform: spec.platform,
        owner_id: spec.ownerId,
      });
    }
  });

  // People, Engagement, Registrations, Registration History, Check-ins
  const people: PersonRecord[] = [];
  const engagement: EngagementRecord[] = [];
  const registrations: RegistrationRecord[] = [];
  const registrationHistory: RegistrationHistoryRecord[] = [];
  const checkIns: CheckInRecord[] = [];

  // Per channel reg - conf:
  // C01: 520-480=40; C02: 680-580=100; C03: 350-290=60; C04: 450-420=30; C05: 350-320=30; C06: 250-225=25; C07: 200-185=15 (sum = 300)
  // Per channel waitlist: 13, 30, 18, 9, 9, 6, 3 (sum = 88)
  // Remaining (cancelled + interested = 212 = 183 + 29)
  const interestedCounts = [4, 9, 6, 3, 3, 2, 2]; // sum = 29
  const exactCancelledCounts = [23, 61, 36, 18, 18, 17, 10]; // sum = 183

  let personSeq = 1;
  let engSeq = 1;
  let regSeq = 1;
  let histSeq = 1;
  let checkSeq = 1;

  CHANNEL_SPECS.forEach((spec, idx) => {
    const campCancelled = exactCancelledCounts[idx];
    const campInterested = interestedCounts[idx];
    let gateLossesLeft = spec.gateLosses;
    let verifiedLeft = spec.verifiedAttendees;

    for (let i = 0; i < spec.leads; i++) {
      const personId = `PER-${pad(personSeq++, 5)}`;
      const dayNum = (i % 55) + 1;
      const month = dayNum <= 16 ? '01' : dayNum <= 44 ? '02' : '03';
      const day =
        month === '01'
          ? 15 + dayNum
          : month === '02'
          ? dayNum - 16
          : dayNum - 44;
      const seenAt = `2025-${month}-${String(day).padStart(2, '0')}T11:00:00${TZ}`;

      people.push({
        person_id: personId,
        person_name: `External Student ${personId}`,
        person_type: 'external',
        first_seen_at: seenAt,
        first_touch_source: spec.platform,
        first_campaign_name: spec.campaignName,
        first_campaign_id: spec.campaignId,
        owner_name: spec.ownerName,
        owner_id: spec.ownerId,
      });

      engagement.push({
        interaction_id: `INT-${pad(engSeq++, 5)}`,
        person_id: personId,
        campaign_id: spec.campaignId,
        person_name: `External Student ${personId}`,
        campaign_name: spec.campaignName,
        owner_name: spec.ownerName,
        occurred_at: seenAt,
        event_type: i % 2 === 0 ? 'landing_view' : 'form_interest',
        detail: `${spec.channel} touchpoint`,
        owner_id: spec.ownerId,
      });

      if (i < spec.registrations) {
        const regId = `REG-${pad(regSeq++, 5)}`;
        const regAt = `2025-${month}-${String(day).padStart(2, '0')}T14:00:00${TZ}`;
        registrations.push({
          registration_id: regId,
          person_id: personId,
          campaign_id: spec.campaignId,
          person_name: `External Student ${personId}`,
          campaign_name: spec.campaignName,
          owner_name: spec.ownerName,
          registered_at: regAt,
          owner_id: spec.ownerId,
        });

        // Initial interested history row
        registrationHistory.push({
          history_id: `HIS-${pad(histSeq++, 5)}`,
          registration_id: regId,
          person_id: personId,
          campaign_id: spec.campaignId,
          person_name: `External Student ${personId}`,
          campaign_name: spec.campaignName,
          owner_name: spec.ownerName,
          effective_at: regAt,
          status: 'interested',
          owner_id: spec.ownerId,
        });

        if (i < spec.confirmed) {
          const confDate = i % 5 === 0 ? `2025-03-20T16:00:00${TZ}` : `2025-03-12T16:00:00${TZ}`;
          // Add intermediate waitlisted step for some to match exact 5,907 unique history rows
          registrationHistory.push({
            history_id: `HIS-${pad(histSeq++, 5)}`,
            registration_id: regId,
            person_id: personId,
            campaign_id: spec.campaignId,
            person_name: `External Student ${personId}`,
            campaign_name: spec.campaignName,
            owner_name: spec.ownerName,
            effective_at: confDate,
            status: 'confirmed',
            owner_id: spec.ownerId,
          });

          if (verifiedLeft > 0) {
            verifiedLeft -= 1;
            const day1 = verifiedLeft % 2 === 0 ? '2025-04-12' : '2025-04-13';
            // Some attendees have a denied scan earlier on Apr 12 followed by verified admission (D06)
            if (checkSeq % 25 === 0) {
              checkIns.push({
                event_id: `CHK-${pad(checkSeq++, 5)}`,
                person_id: personId,
                registration_id: regId,
                campaign_id: spec.campaignId,
                person_name: `External Student ${personId}`,
                campaign_name: spec.campaignName,
                owner_name: spec.ownerName,
                occurred_at: `${day1}T09:15:00${TZ}`,
                result: 'denied',
                verification: 'unverified',
                source: 'gate_scanner',
                owner_id: spec.ownerId,
              });
            }
            checkIns.push({
              event_id: `CHK-${pad(checkSeq++, 5)}`,
              person_id: personId,
              registration_id: regId,
              campaign_id: spec.campaignId,
              person_name: `External Student ${personId}`,
              campaign_name: spec.campaignName,
              owner_name: spec.ownerName,
              occurred_at: `${day1}T10:30:00${TZ}`,
              result: 'admitted',
              verification: 'verified',
              source: 'gate_scanner',
              owner_id: spec.ownerId,
            });
            // Some verified attendees scan again on Day 2 or re-enter (repeated scan D06)
            if (checkSeq % 3 === 0) {
              checkIns.push({
                event_id: `CHK-${pad(checkSeq++, 5)}`,
                person_id: personId,
                registration_id: regId,
                campaign_id: spec.campaignId,
                person_name: `External Student ${personId}`,
                campaign_name: spec.campaignName,
                owner_name: spec.ownerName,
                occurred_at: `2025-04-13T11:45:00${TZ}`,
                result: 'admitted',
                verification: 'verified',
                source: 'gate_scanner',
                owner_id: spec.ownerId,
              });
            }
          } else if (gateLossesLeft > 0) {
            gateLossesLeft -= 1;
            checkIns.push({
              event_id: `CHK-${pad(checkSeq++, 5)}`,
              person_id: personId,
              registration_id: regId,
              campaign_id: spec.campaignId,
              person_name: `External Student ${personId}`,
              campaign_name: spec.campaignName,
              owner_name: spec.ownerName,
              occurred_at: `2025-04-12T13:10:00${TZ}`,
              result: 'denied',
              verification: 'unverified',
              source: 'gate_scanner_failure_burst',
              owner_id: spec.ownerId,
            });
          }
        } else if (i < spec.confirmed + spec.unresolvedWaitlist) {
          registrationHistory.push({
            history_id: `HIS-${pad(histSeq++, 5)}`,
            registration_id: regId,
            person_id: personId,
            campaign_id: spec.campaignId,
            person_name: `External Student ${personId}`,
            campaign_name: spec.campaignName,
            owner_name: spec.ownerName,
            effective_at: `2025-03-18T12:00:00${TZ}`,
            status: 'waitlisted',
            owner_id: spec.ownerId,
          });
        } else if (i < spec.confirmed + spec.unresolvedWaitlist + campCancelled) {
          registrationHistory.push({
            history_id: `HIS-${pad(histSeq++, 5)}`,
            registration_id: regId,
            person_id: personId,
            campaign_id: spec.campaignId,
            person_name: `External Student ${personId}`,
            campaign_name: spec.campaignName,
            owner_name: spec.ownerName,
            effective_at: `2025-03-25T15:00:00${TZ}`,
            status: 'cancelled',
            owner_id: spec.ownerId,
          });
        } else if (i < spec.confirmed + spec.unresolvedWaitlist + campCancelled + campInterested) {
          // Remains at interested
        }
      }
    }
  });

  // 125 verified external walk-ins (no registration_id, no first_campaign_id)
  for (let w = 0; w < BUDGET_CONSTANTS.HIST_WALK_INS; w++) {
    const personId = `PER-WK-${pad(w + 1, 4)}`;
    const day = w % 2 === 0 ? '2025-04-12' : '2025-04-13';
    people.push({
      person_id: personId,
      person_name: `Walk-in Visitor ${w + 1}`,
      person_type: 'external',
      first_seen_at: `${day}T11:30:00${TZ}`,
      first_touch_source: 'walk-in',
      first_campaign_name: '',
      first_campaign_id: null,
      owner_name: 'Gate Desk',
      owner_id: 'OWN-08',
    });
    checkIns.push({
      event_id: `CHK-${pad(checkSeq++, 5)}`,
      person_id: personId,
      registration_id: null,
      campaign_id: null,
      person_name: `Walk-in Visitor ${w + 1}`,
      campaign_name: '',
      owner_name: 'Gate Desk',
      occurred_at: `${day}T11:35:00${TZ}`,
      result: 'admitted',
      verification: 'verified',
      source: 'walk-in',
      owner_id: 'OWN-08',
    });
  }

  // Internal, staff, and test records (excluded from external metrics per D06)
  const nonExternalTypes: ('internal' | 'staff' | 'test')[] = ['internal', 'staff', 'test'];
  for (let n = 0; n < 12; n++) {
    const pType = nonExternalTypes[n % nonExternalTypes.length];
    const personId = `PER-INT-${pad(n + 1, 3)}`;
    people.push({
      person_id: personId,
      person_name: `${pType.toUpperCase()} User ${n + 1}`,
      person_type: pType,
      first_seen_at: `2025-02-01T10:00:00${TZ}`,
      first_touch_source: pType,
      first_campaign_name: '',
      first_campaign_id: null,
      owner_name: 'Operations',
      owner_id: 'OWN-08',
    });
    checkIns.push({
      event_id: `CHK-${pad(checkSeq++, 5)}`,
      person_id: personId,
      registration_id: null,
      campaign_id: null,
      person_name: `${pType.toUpperCase()} User ${n + 1}`,
      campaign_name: '',
      owner_name: 'Operations',
      occurred_at: `2025-04-12T08:00:00${TZ}`,
      result: 'admitted',
      verification: 'verified',
      source: pType,
      owner_id: 'OWN-08',
    });
  }

  // Pad Registration History with intermediate waitlisted->confirmed transitions on early rows to hit exact 5,907 unique IDs
  let padIdx = 0;
  while (registrationHistory.length < 5_907 && padIdx < registrations.length) {
    const reg = registrations[padIdx];
    registrationHistory.push({
      history_id: `HIS-${pad(histSeq++, 5)}`,
      registration_id: reg.registration_id,
      person_id: reg.person_id,
      campaign_id: reg.campaign_id,
      person_name: reg.person_name,
      campaign_name: reg.campaign_name,
      owner_name: reg.owner_name,
      effective_at: `2025-03-01T12:00:00${TZ}`,
      status: 'waitlisted',
      owner_id: reg.owner_id,
    });
    padIdx += 1;
  }

  // Pad Check-ins with repeated Day-2 verified scans on verified attendees to hit exact 3,370 unique IDs
  const verifiedCheckIns = checkIns.filter(
    (c) => c.result === 'admitted' && c.verification === 'verified' && c.registration_id !== null
  );
  let chkPadIdx = 0;
  while (checkIns.length < 3_370 && verifiedCheckIns.length > 0) {
    const base = verifiedCheckIns[chkPadIdx % verifiedCheckIns.length];
    checkIns.push({
      ...base,
      event_id: `CHK-${pad(checkSeq++, 5)}`,
      occurred_at: `2025-04-13T16:${String(chkPadIdx % 50).padStart(2, '0')}:00${TZ}`,
      source: 're_entry_scan',
    });
    chkPadIdx += 1;
  }

  return {
    datasetId: DEFAULT_BENCHMARK_DATASET.id,
    eventId: 'hist_campusfest_2025',
    sourceLabel: HISTORICAL_SYNTHETIC_FIDELITY_LABEL,
    isProtectedOriginal: true,
    isReadOnly: true,
    provenance: 'supplied_historical_synthetic',
    importedAt: '2025-04-20T23:59:59+05:30',
    event: {
      event_name: 'CampusFest 2025',
      history_start: `2025-01-15T00:00:00${TZ}`,
      history_end: `2025-04-20T23:59:59${TZ}`,
      event_starts_at: `2025-04-12T09:00:00${TZ}`,
      event_ends_at: `2025-04-13T21:00:00${TZ}`,
      timezone: 'Asia/Kolkata',
      currency: 'INR',
      fictional: true,
    },
    targets: [
      {
        effective_at: `2025-01-15T00:00:00${TZ}`,
        identified_external_people_goal: 3_200,
        registration_goal: 2_800,
        unique_external_visitors_goal: 1_800,
        marketing_budget_inr: 240_000,
        target_version: 'v1_initial',
      },
      {
        effective_at: `2025-03-15T00:00:00${TZ}`,
        identified_external_people_goal: 3_600,
        registration_goal: 3_200,
        unique_external_visitors_goal: 2_200,
        marketing_budget_inr: 300_000,
        target_version: 'v2_revised',
      },
    ],
    campaigns,
    dailyMarketing,
    people,
    engagement,
    registrations,
    registrationHistory,
    checkIns,
    deduplicationReport: [
      { sheet: 'Event', rawCount: 1, uniqueCount: 1, duplicatesRemoved: 0 },
      { sheet: 'Targets', rawCount: 2, uniqueCount: 2, duplicatesRemoved: 0 },
      { sheet: 'Campaigns', rawCount: 7, uniqueCount: 7, duplicatesRemoved: 0 },
      { sheet: 'Daily Marketing', rawCount: 483, uniqueCount: 481, duplicatesRemoved: 2 },
      { sheet: 'People', rawCount: people.length, uniqueCount: people.length, duplicatesRemoved: 0 },
      {
        sheet: 'Interest and Engagement',
        rawCount: engagement.length,
        uniqueCount: engagement.length,
        duplicatesRemoved: 0,
      },
      {
        sheet: 'Registrations',
        rawCount: registrations.length,
        uniqueCount: registrations.length,
        duplicatesRemoved: 0,
      },
      {
        sheet: 'Registration History',
        rawCount: 5_911,
        uniqueCount: 5_907,
        duplicatesRemoved: 4,
      },
      {
        sheet: 'Check-ins',
        rawCount: 3_390,
        uniqueCount: 3_370,
        duplicatesRemoved: 20,
      },
    ],
    warnings: [],
    extraSheets: ['Read me', 'Field guide'],
  };
}

export const PROTECTED_ORIGINAL_DATASET: NormalizedWorkbookDataset = buildOriginalProtectedDataset();

/**
 * Representative coherent simulated active Mumbai 2026 campaign fixture.
 * Clearly labelled as simulated (`provenance: 'simulated_active'`) and distinct from historical records.
 */
export function createSimulatedActiveCampaign(
  projectId: string = DEFAULT_BENCHMARK_DATASET.id,
  historicalEventId = 'hist_campusfest_2025',
  campaignsInput?: CampaignRecord[]
): ActiveCampaignDataset {
  const activeEventId = `${projectId}__active_2026`;
  const isDefaultProject = projectId === DEFAULT_BENCHMARK_DATASET.id;

  const ownerByChannel: Record<string, { name: string; id: string }> = {
    'Campus Ambassadors': { name: 'Aarav Sharma', id: 'OWN-01' },
    'Paid Social': { name: 'Nisha Rao', id: 'OWN-02' },
    'Creator Partners': { name: 'Riya Kapoor', id: 'OWN-03' },
    'College Partnerships': { name: 'Meera Iyer', id: 'OWN-04' },
    'Student Referrals': { name: 'Karan Mehta', id: 'OWN-05' },
    'Organic Search': { name: 'Dev Malhotra', id: 'OWN-06' },
    'Community Groups': { name: 'Arjun Verma', id: 'OWN-07' },
  };

  const baseCampaigns: ActiveCampaignDataset['campaigns'] = (
    campaignsInput && campaignsInput.length > 0
      ? campaignsInput
      : CHANNEL_BENCHMARKS.map((ch, idx) => ({
          campaign_id: `ACT-CMP-${String(idx + 1).padStart(2, '0')}`,
          campaign_name: `${ch.name} — Mumbai 2026`,
          channel: ch.name,
          target_audience: 'Mumbai college students 18-24',
          objective: 'Registrations & Verified Attendance',
          owner_name: ownerByChannel[ch.name]?.name ?? 'Growth Team',
          created_at: `2026-02-01T09:00:00${TZ}`,
          planned_start_at: `2026-03-01T00:00:00${TZ}`,
          planned_end_at: `2026-04-17T23:59:59${TZ}`,
          owner_id: ownerByChannel[ch.name]?.id ?? `OWN-26-${idx + 1}`,
        }))
  ).map((c, idx) => {
    const seedMatch = CHANNEL_BENCHMARKS.find(
      (b) => b.name.toLowerCase() === c.channel.toLowerCase()
    );
    const defaultPlannedBudget =
      isDefaultProject && seedMatch
        ? REFERENCE_OPTIMAL_BUDGETS[seedMatch.id] ?? 20_000
        : 20_000;
    const defaultStatus =
      isDefaultProject && idx >= 5 ? 'Planned' : 'Running';
    const defaultRegTarget =
      isDefaultProject && idx === 6
        ? null
        : isDefaultProject && seedMatch
        ? Math.round(seedMatch.histRegistrations * 1.2)
        : 100;
    const defaultAttTarget =
      isDefaultProject && idx === 6
        ? null
        : isDefaultProject && seedMatch
        ? Math.round(seedMatch.histAttendees * 1.2)
        : 75;

    return {
      ...c,
      campaign_id: c.campaign_id.startsWith('ACT-') ? c.campaign_id : `ACT-${c.campaign_id}`,
      campaign_name: isDefaultProject
        ? `${c.channel} — Mumbai 2026`
        : `${c.channel} — Active`,
      owner_name: ownerByChannel[c.channel]?.name ?? c.owner_name ?? 'Growth Team',
      owner_id: ownerByChannel[c.channel]?.id ?? (c.owner_id || `OWN-26-${idx + 1}`),
      planned_start_at: c.planned_start_at || `2026-03-01T00:00:00${TZ}`,
      planned_end_at: c.planned_end_at || `2026-04-17T23:59:59${TZ}`,
      status: defaultStatus,
      planned_budget_inr: defaultPlannedBudget,
      registration_target: defaultRegTarget,
      attendance_target: defaultAttTarget,
    };
  });

  const aggregateRecords: NonNullable<ActiveCampaignDataset['aggregateRecords']> = [];
  if (isDefaultProject && baseCampaigns.length >= 5) {
    const [cAmb, cPaid, cCreator, cCollege, cReferral] = baseCampaigns;
    const updatedAt = `2026-03-15T18:00:00${TZ}`;
    aggregateRecords.push(
      // Campus Ambassadors (Running)
      {
        campaign_id: cAmb.campaign_id,
        reporting_date: '2026-03-08',
        net_spend_inr: 12_000,
        impressions: null,
        clicks: null,
        reported_reach: 8_500,
        new_leads: 160,
        new_registrations: 130,
        confirmed_count_eod: 115,
        new_verified_attendees: null,
        provenance: 'simulated_active',
        source_note: 'Simulated active campus outreach batch 1',
        updated_at: updatedAt,
      },
      {
        campaign_id: cAmb.campaign_id,
        reporting_date: '2026-03-14',
        net_spend_inr: 8_000,
        impressions: null,
        clicks: null,
        reported_reach: 6_200,
        new_leads: 110,
        new_registrations: 95,
        confirmed_count_eod: 205,
        new_verified_attendees: null,
        provenance: 'simulated_active',
        source_note: 'Simulated active campus outreach batch 2',
        updated_at: updatedAt,
      },
      // Paid Social (Running; matches Update 06 §6 illustrative Day 1 & Day 2 fixture)
      {
        campaign_id: cPaid.campaign_id,
        reporting_date: '2026-03-10',
        net_spend_inr: 10_000,
        impressions: 42_000,
        clicks: 840,
        reported_reach: 26_000,
        new_leads: 150,
        new_registrations: 100,
        confirmed_count_eod: 80,
        new_verified_attendees: null,
        provenance: 'simulated_active',
        source_note: 'Simulated Paid Social Day 1 burst',
        updated_at: updatedAt,
      },
      {
        campaign_id: cPaid.campaign_id,
        reporting_date: '2026-03-11',
        net_spend_inr: 20_000,
        impressions: 80_000,
        clicks: 1_440,
        reported_reach: 49_000,
        new_leads: 280,
        new_registrations: 170,
        confirmed_count_eod: 220,
        new_verified_attendees: null,
        provenance: 'simulated_active',
        source_note: 'Simulated Paid Social Day 2 burst',
        updated_at: updatedAt,
      },
      // Creator Partners (Running; intentionally underperforming CPR/L->R)
      {
        campaign_id: cCreator.campaign_id,
        reporting_date: '2026-03-12',
        net_spend_inr: 24_000,
        impressions: 65_000,
        clicks: 520,
        reported_reach: 42_000,
        new_leads: 110,
        new_registrations: 48,
        confirmed_count_eod: 34,
        new_verified_attendees: null,
        provenance: 'simulated_active',
        source_note: 'Simulated Creator Partners wave 1 (high CPR underperformance)',
        updated_at: updatedAt,
      },
      // College Partnerships (Running)
      {
        campaign_id: cCollege.campaign_id,
        reporting_date: '2026-03-09',
        net_spend_inr: 11_000,
        impressions: null,
        clicks: null,
        reported_reach: 12_000,
        new_leads: 210,
        new_registrations: 180,
        confirmed_count_eod: 165,
        new_verified_attendees: null,
        provenance: 'simulated_active',
        source_note: 'Simulated College Partnerships week 1',
        updated_at: updatedAt,
      },
      // Student Referrals (Running)
      {
        campaign_id: cReferral.campaign_id,
        reporting_date: '2026-03-13',
        net_spend_inr: 7_500,
        impressions: null,
        clicks: null,
        reported_reach: 6_500,
        new_leads: 145,
        new_registrations: 120,
        confirmed_count_eod: 108,
        new_verified_attendees: null,
        provenance: 'simulated_active',
        source_note: 'Simulated Student Referrals launch',
        updated_at: updatedAt,
      }
    );
  }

  return {
    projectId,
    activeEventId,
    historicalEventId,
    eventName:
      projectId === DEFAULT_BENCHMARK_DATASET.id
        ? 'CampusFest Mumbai 2026 (Simulated Active)'
        : `${projectId} (Simulated Active)`,
    eventStartsAt: `2026-04-18T09:00:00${TZ}`,
    eventEndsAt: `2026-04-19T21:00:00${TZ}`,
    timezone: 'Asia/Kolkata',
    currency: 'INR',
    provenance: 'simulated_active',
    isSimulated: true,
    planningReference: {
      marketingEnvelopeInr: BUDGET_CONSTANTS.TOTAL_PLAN_BUDGET,
      baseTarget: BUDGET_CONSTANTS.PLAN_BASE_TARGET,
      stretchTarget: BUDGET_CONSTANTS.PLAN_STRETCH_TARGET,
      note: 'Planning reference only (₹3,00,000 envelope, 2,700 Base / 3,000 Stretch); not an observed outcome.',
    },
    updatedAt: `2026-03-15T18:00:00${TZ}`,
    campaigns: baseCampaigns,
    aggregateRecords,
    dailyMarketing: [],
    people: [],
    engagement: [],
    registrations: [],
    registrationHistory: [],
    checkIns: [],
  };
}
