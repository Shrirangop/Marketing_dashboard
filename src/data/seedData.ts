import type {
  BenchmarkDataset,
  BudgetModelSettings,
  ChannelBenchmark,
  ExecutionTask,
  Experiment,
  OperationalAssumptions,
  OperationalPreset,
  PersistedDashboardState,
} from '../types/growth';

export const BUDGET_CONSTANTS = {
  TOTAL_PLAN_BUDGET: 300_000,
  MARKETING_BUDGET_CAP: 295_000,
  OPERATIONAL_RESERVE: 5_000,
  PLAN_BASE_TARGET: 2_700,
  PLAN_STRETCH_TARGET: 3_000,
  DEFAULT_HALO_PCT: 10,
  HALO_ELASTICITY: 0.5,
  HALO_SENSITIVITY_MAX_PCT: 25,
  WALK_IN_SENSITIVITY_MIN: 75,
  WALK_IN_SENSITIVITY_MAX: 175,
  HIST_TOTAL_SPEND: 274_000,
  HIST_VERIFIED_ATTENDEES: 2_050,
  HIST_REGISTERED_ATTENDEES: 1_925,
  HIST_WALK_INS: 125,
  HIST_EXTERNAL_PEOPLE: 3_625,
  HIST_CAMPAIGN_PEOPLE: 3_500,
  HIST_REGISTRATIONS: 2_800,
  HIST_CONFIRMED: 2_500,
  HIST_CANCELLED: 183,
  HIST_WAITLISTED: 88,
  HIST_INTERESTED: 29,
  HIST_GATE_LOSSES: 60,
} as const;

export const HISTORICAL_AUDIT = {
  eventDates: 'Apr 12–13, 2025',
  targetRevisions: [
    { date: 'Jan 15, 2025', label: 'Initial Plan', attendees: 1_800, budget: 240_000 },
    { date: 'Mar 15, 2025', label: 'Revised Plan', attendees: 2_200, budget: 300_000 },
    { date: 'Apr 12–13, 2025', label: 'Verified Actual', attendees: 2_050, budget: 274_000 },
  ],
  gateIssue: {
    failedRegistrants: 60,
    channel: 'Campus Ambassadors (C01)',
    pattern: 'Two 1-minute scanner failure bursts',
    apparentNoShowPct: 18.8,
    trueNoShowPct: 6.3,
  },
} as const;

export const CHANNEL_BENCHMARKS: ChannelBenchmark[] = [
  {
    id: 'C01',
    sourceKey: 'ambassadors',
    name: 'Campus Ambassadors',
    histSpend: 42_000,
    histLeads: 720,
    histRegistrations: 580,
    histConfirmations: 520,
    histAttendees: 390,
    histGateLosses: 60,
    histUnresolvedWaitlist: 18,
    defaultElasticity: 0.80,
    minMultiplier: 0.75,
    maxMultiplier: 2.0,
    haloRole: 'recipient',
    defaultLeadCap: 1_300,
    strategy: 'optimize',
    guardrailLabel: '0.75x–2.0x',
  },
  {
    id: 'C02',
    sourceKey: 'paid_social',
    name: 'Paid Social',
    histSpend: 93_000,
    histLeads: 650,
    histRegistrations: 500,
    histConfirmations: 445,
    histAttendees: 340,
    histGateLosses: 0,
    histUnresolvedWaitlist: 16,
    defaultElasticity: 0.60,
    minMultiplier: 0.75,
    maxMultiplier: 2.0,
    haloRole: 'source',
    defaultLeadCap: 1_100,
    strategy: 'cap/bursts',
    guardrailLabel: '0.75x–2.0x (cap/bursts)',
  },
  {
    id: 'C03',
    sourceKey: 'creators',
    name: 'Creator Partners',
    histSpend: 59_000,
    histLeads: 340,
    histRegistrations: 260,
    histConfirmations: 230,
    histAttendees: 175,
    histGateLosses: 0,
    histUnresolvedWaitlist: 8,
    defaultElasticity: 0.75,
    minMultiplier: 0.75,
    maxMultiplier: 2.0,
    haloRole: 'source',
    defaultLeadCap: 500,
    strategy: 'cap/bursts',
    guardrailLabel: '0.75x–2.0x (cap/bursts)',
  },
  {
    id: 'C04',
    sourceKey: 'college_partners',
    name: 'College Partnerships',
    histSpend: 31_000,
    histLeads: 670,
    histRegistrations: 545,
    histConfirmations: 490,
    histAttendees: 385,
    histGateLosses: 0,
    histUnresolvedWaitlist: 17,
    defaultElasticity: 0.80,
    minMultiplier: 0.75,
    maxMultiplier: 2.0,
    haloRole: 'recipient',
    defaultLeadCap: 1_000,
    strategy: 'scale',
    guardrailLabel: '0.75x–2.0x (scale)',
  },
  {
    id: 'C05',
    sourceKey: 'referrals',
    name: 'Student Referrals',
    histSpend: 19_000,
    histLeads: 475,
    histRegistrations: 390,
    histConfirmations: 350,
    histAttendees: 275,
    histGateLosses: 0,
    histUnresolvedWaitlist: 13,
    defaultElasticity: 0.75,
    minMultiplier: 0.75,
    maxMultiplier: 2.0,
    haloRole: 'recipient',
    defaultLeadCap: 800,
    strategy: 'scale',
    guardrailLabel: '0.75x–2.0x (scale)',
  },
  {
    id: 'C06',
    sourceKey: 'organic',
    name: 'Organic Search',
    histSpend: 14_000,
    histLeads: 345,
    histRegistrations: 280,
    histConfirmations: 250,
    histAttendees: 195,
    histGateLosses: 0,
    histUnresolvedWaitlist: 9,
    defaultElasticity: 0.50,
    minMultiplier: 0.75,
    maxMultiplier: 2.0,
    haloRole: 'recipient',
    defaultLeadCap: 400,
    strategy: 'maintain',
    guardrailLabel: '0.75x–2.0x (maintain)',
  },
  {
    id: 'C07',
    sourceKey: 'community',
    name: 'Community Groups',
    histSpend: 16_000,
    histLeads: 300,
    histRegistrations: 245,
    histConfirmations: 215,
    histAttendees: 165,
    histGateLosses: 0,
    histUnresolvedWaitlist: 7,
    defaultElasticity: 0.70,
    minMultiplier: 0.75,
    maxMultiplier: 2.0,
    haloRole: 'recipient',
    defaultLeadCap: 350,
    strategy: 'maintain',
    guardrailLabel: '0.75x–2.0x (maintain)',
  },
];

export const DEFAULT_BENCHMARK_DATASET: BenchmarkDataset = {
  id: 'campusfest_2025_mumbai',
  name: 'CampusFest 2025 → Mumbai 2026',
  eventDates: HISTORICAL_AUDIT.eventDates,
  channels: CHANNEL_BENCHMARKS,
  histWalkIns: BUDGET_CONSTANTS.HIST_WALK_INS,
  histUnknownAttribution: 0,
  baseTarget: BUDGET_CONSTANTS.PLAN_BASE_TARGET,
  stretchTarget: BUDGET_CONSTANTS.PLAN_STRETCH_TARGET,
  defaultTotalBudget: BUDGET_CONSTANTS.TOTAL_PLAN_BUDGET,
  defaultReserve: BUDGET_CONSTANTS.OPERATIONAL_RESERVE,
  defaultHaloPct: BUDGET_CONSTANTS.DEFAULT_HALO_PCT,
};

export function createDefaultLeadCaps(
  channels: ChannelBenchmark[] = CHANNEL_BENCHMARKS
): Record<string, number | null> {
  return channels.reduce<Record<string, number | null>>((acc, ch) => {
    acc[ch.id] = ch.defaultLeadCap;
    return acc;
  }, {});
}

export function createDefaultElasticities(
  channels: ChannelBenchmark[] = CHANNEL_BENCHMARKS
): Record<string, number> {
  return channels.reduce<Record<string, number>>((acc, ch) => {
    acc[ch.id] = ch.defaultElasticity;
    return acc;
  }, {});
}

export function createOperationalPreset(
  preset: Exclude<OperationalPreset, 'custom'>,
  channels: ChannelBenchmark[] = CHANNEL_BENCHMARKS
): OperationalAssumptions {
  const isStretch = preset === 'stretch';
  return {
    preset,
    creativeRefresh: {
      enabled: true,
      paidSocialUpliftPct: isStretch ? 10 : 5,
    },
    earlyLaunch: {
      enabled: true,
      registrationUpliftPct: isStretch ? 8 : 5,
    },
    volunteers: {
      enabled: true,
      activeCount: isStretch ? 35 : 20,
      grossLeadsPerVolunteer: isStretch ? 18 : 12,
      duplicateDeductionPct: isStretch ? 25 : 30,
      registrationRatePct: 75,
      confirmationRatePct: 90,
      verifiedAttendanceRatePct: 85,
    },
    gateRecovery: {
      enabled: true,
      preventionRatePct: isStretch ? 100 : 80,
    },
    waitlistRecovery: {
      enabled: true,
      recoveryRatePct: isStretch ? 100 : 70,
      eligibilityPct: 100,
    },
    walkIns: isStretch ? 175 : 125,
    channelLeadCaps: createDefaultLeadCaps(channels),
    enforceLeadCaps: true,
    venueCapacity: null,
    estimatedUniqueReach: isStretch ? 136_000 : 122_000,
  };
}

export function createDefaultBudgetSettings(
  dataset: BenchmarkDataset = DEFAULT_BENCHMARK_DATASET
): BudgetModelSettings {
  const lockedChannels: Record<string, boolean> = {};
  for (const ch of dataset.channels) {
    lockedChannels[ch.id] = false;
  }
  return {
    mode: 'budget_led',
    totalBudget: dataset.defaultTotalBudget,
    reserve: dataset.defaultReserve,
    haloPct: dataset.defaultHaloPct,
    targetAttendance: dataset.baseTarget,
    targetBasis: 'total_verified',
    lockedChannels,
    elasticities: createDefaultElasticities(dataset.channels),
  };
}

export const INITIAL_EXPERIMENTS: Experiment[] = [
  {
    id: 'EXP-01',
    name: 'Budget Reallocation & Halo',
    kpi: 'Channel CPA & Net Incremental Attendees',
    scaleCriteria: 'Scale >= +350 lift & CPA <= ₹115',
    stopCriteria: 'Stop if CPA > ₹145 after Week 3',
    status: 'Active',
    decisionNotes: 'Shifting spend from Paid Social (C02) and Creator Partners (C03) toward College Partnerships (C04) and Student Referrals (C05).',
    linkedChannels: 'C01–C07',
  },
  {
    id: 'EXP-02',
    name: 'Early Launch & Volunteer Pilot',
    kpi: 'Net Deduplicated Leads/Volunteer',
    scaleCriteria: 'Scale >= 12 net leads/vol',
    stopCriteria: 'Stop if < 5 net leads/vol after 2 wks',
    status: 'Active',
    decisionNotes: '20–35 unpaid volunteer campus leads recruited for Week-1 awareness surge.',
    linkedChannels: 'C01 / C04',
  },
  {
    id: 'EXP-03',
    name: 'Gate Scanner & Pre-Verification',
    kpi: 'Gate Rejection Rate & Denied Bursts',
    scaleCriteria: 'Scale if bursts = 0 & rejection < 4%',
    stopCriteria: 'Stop/Change if manual queue > 15m',
    status: 'Active',
    decisionNotes: 'Pre-event QR stress test and burst-alert threshold configured to prevent repeat of 2025 60-person loss.',
    linkedChannels: 'C01 / Ops',
  },
  {
    id: 'EXP-04',
    name: 'Waitlist Hygiene (>7 Days)',
    kpi: 'Waitlist Conversion & Aged (>7d) Count',
    scaleCriteria: 'Scale if aged >7d = 0 & conv >= 35%',
    stopCriteria: 'Stop if < 10% conv',
    status: 'Active',
    decisionNotes: 'Automated weekly clearance targets 88-person baseline waitlist bottleneck.',
    linkedChannels: 'Operations',
  },
  {
    id: 'EXP-05',
    name: 'Paid Social Creative Bursts',
    kpi: 'CTR & Cost/Reg',
    scaleCriteria: 'Scale if CTR >= 2.0%',
    stopCriteria: 'Stop if CTR < 1.1% across 2 refreshes',
    status: 'Testing',
    decisionNotes: 'Batch #1 short-form reels queued to counter mid-campaign audience fatigue.',
    linkedChannels: 'C02 / C03',
  },
  {
    id: 'EXP-06',
    name: 'Referral & Club Incentive Loop',
    kpi: 'Referral-to-Check-in Rate',
    scaleCriteria: 'Scale if check-in rate >= 22%',
    stopCriteria: 'Stop if < 10%',
    status: 'Planned',
    decisionNotes: 'Tiered club passes tied to verified gate check-ins rather than raw registrations.',
    linkedChannels: 'C05 / C07',
  },
];

export const INITIAL_TASKS: ExecutionTask[] = [
  {
    id: 'T-01',
    title: 'Launch College Partnerships & Referrals in Week 1',
    owner: 'Meera Iyer',
    dueDate: '2026-02-05',
    campaign: 'C04 / C05',
    status: 'In Progress',
    impactNotes: 'Unlocks early lead compounding',
  },
  {
    id: 'T-02',
    title: 'Audit gate barcode scanners & set burst alert',
    owner: 'Arjun Verma',
    dueDate: '2026-02-12',
    campaign: 'C01',
    status: 'To Do',
    impactNotes: 'Prevents 60-person gate loss',
  },
  {
    id: 'T-03',
    title: 'Enforce weekly >7-day waitlist sweep',
    owner: 'Dev Malhotra',
    dueDate: '2026-02-15',
    campaign: 'Operations',
    status: 'To Do',
    impactNotes: 'Recovers stuck waitlist demand',
  },
  {
    id: 'T-04',
    title: 'Ship fresh Paid Social creative batch #1',
    owner: 'Nisha Rao',
    dueDate: '2026-02-18',
    campaign: 'C02 / C03',
    status: 'To Do',
    impactNotes: 'Counters CTR fatigue',
  },
];

// Reference unconstrained optimum for ₹295k marketing, 10% halo (Update 01 §6.1)
export const REFERENCE_OPTIMAL_BUDGETS: Record<string, number> = {
  C01: 51_113,
  C02: 69_750,
  C03: 44_250,
  C04: 62_000,
  C05: 38_000,
  C06: 13_310,
  C07: 16_577,
};

export function createInitialState(): PersistedDashboardState {
  const budgetSettings = createDefaultBudgetSettings(DEFAULT_BENCHMARK_DATASET);
  const operationalAssumptions = createOperationalPreset('base', CHANNEL_BENCHMARKS);
  return {
    datasetMode: 'plan_2026',
    channelBudgets: { ...REFERENCE_OPTIMAL_BUDGETS },
    budgetSettings,
    operationalAssumptions,
    experiments: INITIAL_EXPERIMENTS.map((exp) => ({ ...exp })),
    tasks: INITIAL_TASKS.map((task) => ({ ...task })),
    capEnforcement: true,
  };
}
