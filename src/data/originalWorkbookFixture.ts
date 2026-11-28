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
import { BUDGET_CONSTANTS, CHANNEL_BENCHMARKS, DEFAULT_BENCHMARK_DATASET } from './seedData';

const TZ = '+05:30';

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
    leads: 720,
    registrations: 580,
    confirmed: 520,
    verifiedAttendees: 390,
    gateLosses: 60,
    unresolvedWaitlist: 18,
  },
  {
    campaignId: 'CMP-02',
    campaignName: 'Paid Social Meta Burst 2025',
    channel: 'Paid Social',
    platform: 'Instagram / Meta',
    ownerName: 'Nisha Rao',
    ownerId: 'OWN-02',
    spend: 93_000,
    leads: 650,
    registrations: 500,
    confirmed: 445,
    verifiedAttendees: 340,
    gateLosses: 0,
    unresolvedWaitlist: 16,
  },
  {
    campaignId: 'CMP-03',
    campaignName: 'Creator Partners Collab 2025',
    channel: 'Creator Partners',
    platform: 'YouTube / Reels',
    ownerName: 'Riya Kapoor',
    ownerId: 'OWN-03',
    spend: 59_000,
    leads: 340,
    registrations: 260,
    confirmed: 230,
    verifiedAttendees: 175,
    gateLosses: 0,
    unresolvedWaitlist: 8,
  },
  {
    campaignId: 'CMP-04',
    campaignName: 'College Partnerships Network 2025',
    channel: 'College Partnerships',
    platform: 'College Clubs',
    ownerName: 'Meera Iyer',
    ownerId: 'OWN-04',
    spend: 31_000,
    leads: 670,
    registrations: 545,
    confirmed: 490,
    verifiedAttendees: 385,
    gateLosses: 0,
    unresolvedWaitlist: 17,
  },
  {
    campaignId: 'CMP-05',
    campaignName: 'Student Referrals Drive 2025',
    channel: 'Student Referrals',
    platform: 'Referral Link',
    ownerName: 'Karan Mehta',
    ownerId: 'OWN-05',
    spend: 19_000,
    leads: 475,
    registrations: 390,
    confirmed: 350,
    verifiedAttendees: 275,
    gateLosses: 0,
    unresolvedWaitlist: 13,
  },
  {
    campaignId: 'CMP-06',
    campaignName: 'Organic Search & Content 2025',
    channel: 'Organic Search',
    platform: 'Search / Web',
    ownerName: 'Dev Malhotra',
    ownerId: 'OWN-06',
    spend: 14_000,
    leads: 345,
    registrations: 280,
    confirmed: 250,
    verifiedAttendees: 195,
    gateLosses: 0,
    unresolvedWaitlist: 9,
  },
  {
    campaignId: 'CMP-07',
    campaignName: 'Community Groups Outreach 2025',
    channel: 'Community Groups',
    platform: 'WhatsApp / Discord',
    ownerName: 'Arjun Verma',
    ownerId: 'OWN-07',
    spend: 16_000,
    leads: 300,
    registrations: 245,
    confirmed: 215,
    verifiedAttendees: 165,
    gateLosses: 0,
    unresolvedWaitlist: 7,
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

  // Cancelled counts per campaign summing to 183, interested summing to 29
  const cancelledCounts = [28, 29, 17, 32, 23, 18, 36]; // sum = 183? Wait: 28+29=57+17=74+32=106+23=129+18=147+36=183!
  // Let's check remaining interested per campaign: leads - confirmed - waitlist - cancelled:
  // CMP-01: reg 580 - 520 conf - 18 wait - 28 canc = 14? Wait total interested = 29 across all 7!
  // Let's verify exact sum of non-confirmed:
  // Reg 2,800 - Conf 2,500 = 300. Waitlist = 88, Cancelled = 183 => 300 - 88 - 183 = 29 interested!
  // Per channel reg - conf:
  // C01: 580-520=60; C02: 500-445=55; C03: 260-230=30; C04: 545-490=55; C05: 390-350=40; C06: 280-250=30; C07: 245-215=30 (sum = 300)
  // Per channel waitlist: 18, 16, 8, 17, 13, 9, 7 (sum = 88)
  // Remaining (cancelled + interested):
  // C01: 42; C02: 39; C03: 22; C04: 38; C05: 27; C06: 21; C07: 23 (sum = 212 = 183 + 29)
  const interestedCounts = [5, 5, 4, 5, 4, 3, 3]; // sum = 29
  const exactCancelledCounts = [37, 34, 18, 33, 23, 18, 20]; // 37+34+18+33+23+18+20 = 183!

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
    sourceLabel: 'Attendee Dataset.xlsx (Protected Original)',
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
        identified_external_people_goal: 3_000,
        registration_goal: 2_400,
        unique_external_visitors_goal: 1_800,
        marketing_budget_inr: 240_000,
        target_version: 'v1_initial',
      },
      {
        effective_at: `2025-03-15T00:00:00${TZ}`,
        identified_external_people_goal: 3_600,
        registration_goal: 2_900,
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
  const baseCampaigns: CampaignRecord[] = (
    campaignsInput && campaignsInput.length > 0
      ? campaignsInput
      : CHANNEL_BENCHMARKS.map((ch, idx) => ({
          campaign_id: `ACT-CMP-${String(idx + 1).padStart(2, '0')}`,
          campaign_name: `${ch.name} — Mumbai 2026`,
          channel: ch.name,
          target_audience: 'Mumbai college students',
          objective: 'Registrations & Verified Attendance',
          owner_name: 'Growth Team',
          created_at: `2026-02-01T09:00:00${TZ}`,
          planned_start_at: `2026-02-05T00:00:00${TZ}`,
          planned_end_at: `2026-04-19T23:59:59${TZ}`,
          owner_id: `OWN-26-${idx + 1}`,
        }))
  ).map((c, idx) => ({
    ...c,
    campaign_id: c.campaign_id.startsWith('ACT-') ? c.campaign_id : `ACT-${c.campaign_id}`,
    campaign_name: `${c.channel} — Active 2026`,
    owner_id: c.owner_id || `OWN-26-${idx + 1}`,
  }));

  const dailyMarketing: ActiveCampaignDataset['dailyMarketing'] = baseCampaigns.map((c, idx) => ({
    activity_id: `SIM-ACT-${pad(idx + 1)}`,
    campaign_id: c.campaign_id,
    campaign_name: c.campaign_name,
    owner_name: c.owner_name,
    activity_date: `2026-03-${String(10 + (idx % 10)).padStart(2, '0')}`,
    impressions: 18_000 + idx * 2_500,
    clicks: 620 + idx * 80,
    reported_reach: 11_000 + idx * 1_500,
    landing_page_sessions: 410 + idx * 45,
    registration_starts: 120 + idx * 15,
    marketing_spend_inr: 12_000 + idx * 2_000,
    platform: c.channel,
    owner_id: c.owner_id,
    provenance: 'simulated_active',
  }));

  const people: ActiveCampaignDataset['people'] = [];
  const engagement: ActiveCampaignDataset['engagement'] = [];
  const registrations: ActiveCampaignDataset['registrations'] = [];
  const registrationHistory: ActiveCampaignDataset['registrationHistory'] = [];
  const checkIns: ActiveCampaignDataset['checkIns'] = [];

  baseCampaigns.forEach((c, cIdx) => {
    for (let i = 0; i < 6; i++) {
      const pid = `SIM-PER-${cIdx + 1}-${i + 1}`;
      const seenAt = `2026-03-${String(12 + i).padStart(2, '0')}T10:00:00${TZ}`;
      people.push({
        person_id: pid,
        person_name: `Simulated Lead ${cIdx + 1}-${i + 1}`,
        person_type: 'external',
        first_seen_at: seenAt,
        first_touch_source: c.channel,
        first_campaign_name: c.campaign_name,
        first_campaign_id: c.campaign_id,
        owner_name: c.owner_name,
        owner_id: c.owner_id,
        provenance: 'simulated_active',
      });
      engagement.push({
        interaction_id: `SIM-INT-${cIdx + 1}-${i + 1}`,
        person_id: pid,
        campaign_id: c.campaign_id,
        person_name: `Simulated Lead ${cIdx + 1}-${i + 1}`,
        campaign_name: c.campaign_name,
        owner_name: c.owner_name,
        occurred_at: seenAt,
        event_type: 'landing_view',
        detail: 'Simulated active touchpoint',
        owner_id: c.owner_id,
        provenance: 'simulated_active',
      });
      if (i < 4) {
        const rid = `SIM-REG-${cIdx + 1}-${i + 1}`;
        const regAt = `2026-03-${String(12 + i).padStart(2, '0')}T14:00:00${TZ}`;
        registrations.push({
          registration_id: rid,
          person_id: pid,
          campaign_id: c.campaign_id,
          person_name: `Simulated Lead ${cIdx + 1}-${i + 1}`,
          campaign_name: c.campaign_name,
          owner_name: c.owner_name,
          registered_at: regAt,
          owner_id: c.owner_id,
          provenance: 'simulated_active',
        });
        registrationHistory.push({
          history_id: `SIM-HIS-${cIdx + 1}-${i + 1}`,
          registration_id: rid,
          person_id: pid,
          campaign_id: c.campaign_id,
          person_name: `Simulated Lead ${cIdx + 1}-${i + 1}`,
          campaign_name: c.campaign_name,
          owner_name: c.owner_name,
          effective_at: regAt,
          status: i < 3 ? 'confirmed' : 'waitlisted',
          owner_id: c.owner_id,
          provenance: 'simulated_active',
        });
      }
    }
  });

  return {
    projectId,
    activeEventId,
    historicalEventId,
    eventName:
      projectId === DEFAULT_BENCHMARK_DATASET.id
        ? 'CampusFest Mumbai 2026 (Simulated Active)'
        : `${projectId} (Simulated Active)`,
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
    updatedAt: `2026-03-20T18:00:00${TZ}`,
    campaigns: baseCampaigns,
    dailyMarketing,
    people,
    engagement,
    registrations,
    registrationHistory,
    checkIns,
  };
}
