import type {
  ActiveCampaignDataset,
  CampaignRecord,
  NormalizedWorkbookDataset,
} from '../types/dataFoundation';
import { ORIGINAL_WORKBOOK_DATA } from './originalWorkbookData';
import {
  BUDGET_CONSTANTS,
  CHANNEL_BENCHMARKS,
  DEFAULT_BENCHMARK_DATASET,
  REFERENCE_OPTIMAL_BUDGETS,
} from './seedData';

const TZ = '+05:30';

function buildOriginalProtectedDataset(): NormalizedWorkbookDataset {
  return {
    datasetId: DEFAULT_BENCHMARK_DATASET.id,
    eventId: 'hist_campusfest_2025',
    sourceLabel: 'Attendee Dataset.xlsx (Protected Original)',
    isProtectedOriginal: true,
    isReadOnly: true,
    provenance: 'supplied_historical_synthetic',
    importedAt: '2025-04-20T23:59:59+05:30',
    event: ORIGINAL_WORKBOOK_DATA.event,
    targets: ORIGINAL_WORKBOOK_DATA.targets,
    campaigns: ORIGINAL_WORKBOOK_DATA.campaigns,
    dailyMarketing: ORIGINAL_WORKBOOK_DATA.dailyMarketing,
    people: ORIGINAL_WORKBOOK_DATA.people,
    engagement: ORIGINAL_WORKBOOK_DATA.engagement,
    registrations: ORIGINAL_WORKBOOK_DATA.registrations,
    registrationHistory: ORIGINAL_WORKBOOK_DATA.registrationHistory,
    checkIns: ORIGINAL_WORKBOOK_DATA.checkIns,
    deduplicationReport: ORIGINAL_WORKBOOK_DATA.deduplicationReport,
    warnings: ORIGINAL_WORKBOOK_DATA.warnings,
    extraSheets: ORIGINAL_WORKBOOK_DATA.extraSheets,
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

    const mappedCampaignId = c.campaign_id.startsWith('ACT-')
      ? c.campaign_id
      : isDefaultProject && /^C(\d{2})$/.test(c.campaign_id)
      ? `ACT-CMP-${c.campaign_id.slice(1)}`
      : `ACT-${c.campaign_id}`;

    return {
      ...c,
      campaign_id: mappedCampaignId,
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
