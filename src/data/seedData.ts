import type {
  BenchmarkDataset,
  BudgetModelSettings,
  ChannelBenchmark,
  ExecutionTask,
  Experiment,
  ExperimentMeasurement,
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

export function createEmptyMeasurement(): ExperimentMeasurement {
  return {
    period: '',
    source: '',
    dataOrigin: 'manual',
    isSimulated: false,
    recordedAt: null,
    evidenceNote: '',
    comparisonCredible: true,
    maturityConfirmed: false,
    useDirectKpi: false,
    directKpiValue: null,
    directKpiDefinition: '',
    directSampleCount: null,
    budgetInputMode: 'counts',
    incrementalSpend: null,
    incrementalAttendees: null,
    observedMarginalReturnPer1k: null,
    modelledMarginalReturnPer1k: null,
    budgetChannelId: '',
    controlLeads: null,
    controlRegistrations: null,
    testLeads: null,
    testRegistrations: null,
    activeVolunteers: null,
    volunteerInputMode: 'net',
    netIncrementalLeads: null,
    grossVolunteerLeads: null,
    duplicateVolunteerLeads: null,
    baselineConfirmedPop: null,
    baselineFinalFailed: null,
    testConfirmedPop: null,
    testFinalFailed: null,
    eligibleWaitlisted: null,
    recoveredConfirmed: null,
    eligibilityKnown: true,
    controlSpend: null,
    controlAttributedLeads: null,
    testSpend: null,
    testAttributedLeads: null,
    customNumericValue: null,
    customNumerator: null,
    customDenominator: null,
    customRatioAsPercent: true,
    customControlNumerator: null,
    customControlDenominator: null,
    customTestNumerator: null,
    customTestDenominator: null,
    customCount: null,
    customUnits: null,
    customSampleCount: null,
    secondaryIndicators: {},
  };
}

export function createExperimentsForDataset(
  dataset: BenchmarkDataset = DEFAULT_BENCHMARK_DATASET
): Experiment[] {
  const bySource = new Map(dataset.channels.map((ch) => [ch.sourceKey, ch]));
  const hasAnyChannels = dataset.channels.length > 0;
  const hasEarlyLaunchChannels =
    bySource.has('college_partners') || bySource.has('referrals');
  const hasAmbassadors = bySource.has('ambassadors');
  const hasPaidSocial = bySource.has('paid_social');
  const hasGateBenchmark = dataset.channels.some((c) => c.histGateLosses > 0);
  const hasWaitlistBenchmark = dataset.channels.some((c) => c.histUnresolvedWaitlist > 0);

  const earlyLaunchChannels = [
    bySource.get('college_partners')?.id,
    bySource.get('referrals')?.id,
  ]
    .filter(Boolean)
    .join(' / ');

  const ambassadorId = bySource.get('ambassadors')?.id ?? 'Unmatched';
  const paidSocialId = bySource.get('paid_social')?.id ?? 'Unmatched';

  return [
    {
      id: 'EXP-01',
      datasetId: dataset.id,
      isDefault: true,
      kind: 'budget_optimisation',
      name: 'Budget optimisation',
      hypothesis:
        'Shifting spend within 0.75x–2.0x guardrails toward higher marginal-return channels preserves >= 90% of modelled marginal attendance per ₹1,000.',
      strategyLabel: 'Budget Reallocation & Halo',
      linkedChannels: hasAnyChannels ? `${dataset.channels[0].id}–${dataset.channels[dataset.channels.length - 1].id}` : 'All Channels',
      owner: 'Growth Lead',
      startDate: '',
      reviewDate: '',
      endDate: '',
      status: 'Planned',
      kpi: 'Observed/modelled marginal return (%)',
      kpiUnit: '%',
      baselineDefinition: 'Saved simulator scenario modelled marginal attendees per ₹1,000 at matching spend increment',
      direction: 'higher_is_better',
      scaleThreshold: 90,
      stopBoundary: 70,
      scaleCriteria: 'Scale >= 90%',
      stopCriteria: 'Modify 70 to <90% · Stop < 70%',
      minSampleSize: null,
      minSampleUnit: '₹1k spend units',
      minObservationDays: null,
      measurement: createEmptyMeasurement(),
      decisionNotes: '',
      latestDecision: null,
      linkedTaskIds: [],
      decisionLog: [],
      unavailableReason: hasAnyChannels ? null : 'Active dataset has no channels for budget optimisation.',
    },
    {
      id: 'EXP-02',
      datasetId: dataset.id,
      isDefault: true,
      kind: 'early_launch',
      name: 'Early launch',
      hypothesis:
        'Launching college partnerships and student referral cohorts early achieves >= 5% relative registration-rate uplift over normal launch cohorts.',
      strategyLabel: 'Early Launch Timing',
      linkedChannels: earlyLaunchChannels || 'Unmatched (College / Referrals)',
      owner: 'Meera Iyer',
      startDate: '',
      reviewDate: '',
      endDate: '',
      status: 'Planned',
      kpi: 'Relative registration-rate uplift (%)',
      kpiUnit: '%',
      baselineDefinition: 'Comparable normal-launch cohort registration rate (unique registered / unique eligible leads)',
      direction: 'higher_is_better',
      scaleThreshold: 5,
      stopBoundary: 0,
      scaleCriteria: 'Scale >= 5%',
      stopCriteria: 'Modify 0 to <5% · Stop < 0%',
      minSampleSize: null,
      minSampleUnit: 'eligible leads',
      minObservationDays: null,
      measurement: createEmptyMeasurement(),
      decisionNotes: '',
      latestDecision: null,
      linkedTaskIds: [],
      decisionLog: [],
      unavailableReason: hasEarlyLaunchChannels
        ? null
        : 'College Partnerships / Student Referrals channels not present in active dataset.',
    },
    {
      id: 'EXP-03',
      datasetId: dataset.id,
      isDefault: true,
      kind: 'volunteers',
      name: 'Volunteers',
      hypothesis:
        'Active unpaid campus volunteers generate >= 12 net deduplicated incremental unique leads per volunteer over the pilot period.',
      strategyLabel: 'Volunteer Programme',
      linkedChannels: `${ambassadorId} (Volunteers)`,
      owner: 'Campus Ops Lead',
      startDate: '',
      reviewDate: '',
      endDate: '',
      status: 'Planned',
      kpi: 'Net incremental unique leads per active volunteer',
      kpiUnit: 'leads/vol',
      baselineDefinition: 'Net deduplicated incremental unique leads divided by active volunteer headcount',
      direction: 'higher_is_better',
      scaleThreshold: 12,
      stopBoundary: 6,
      scaleCriteria: 'Scale >= 12 leads/vol',
      stopCriteria: 'Modify 6 to <12 · Stop < 6',
      minSampleSize: null,
      minSampleUnit: 'active volunteers',
      minObservationDays: null,
      measurement: createEmptyMeasurement(),
      decisionNotes: '',
      latestDecision: null,
      linkedTaskIds: [],
      decisionLog: [],
      unavailableReason: hasAmbassadors
        ? null
        : 'Campus Ambassadors channel not present in active dataset.',
    },
    {
      id: 'EXP-04',
      datasetId: dataset.id,
      isDefault: true,
      kind: 'gate_verification',
      name: 'Gate verification',
      hypothesis:
        'Pre-event scanner stress testing and pre-verification reduce final confirmed gate admission failure rate by >= 80% vs baseline.',
      strategyLabel: 'Gate Verification & Ops',
      linkedChannels: hasAmbassadors ? `${ambassadorId} / Operations` : 'Operations',
      owner: 'Arjun Verma',
      startDate: '',
      reviewDate: '',
      endDate: '',
      status: 'Planned',
      kpi: 'Relative reduction in final gate failure rate (%)',
      kpiUnit: '%',
      baselineDefinition: 'Baseline confirmed external people failing final admission without subsequent verified entry',
      direction: 'higher_is_better',
      scaleThreshold: 80,
      stopBoundary: 60,
      scaleCriteria: 'Scale >= 80%',
      stopCriteria: 'Modify 60 to <80% · Stop < 60%',
      minSampleSize: null,
      minSampleUnit: 'confirmed external people',
      minObservationDays: null,
      measurement: createEmptyMeasurement(),
      decisionNotes: '',
      latestDecision: null,
      linkedTaskIds: [],
      decisionLog: [],
      unavailableReason: hasGateBenchmark
        ? null
        : 'No historical gate-loss benchmark present in active dataset.',
    },
    {
      id: 'EXP-05',
      datasetId: dataset.id,
      isDefault: true,
      kind: 'waitlist_hygiene',
      name: 'Waitlist hygiene',
      hypothesis:
        'Weekly clearance of stale waitlisted entries recovers >= 70% of eligible waitlisted unique people to confirmed status.',
      strategyLabel: 'Waitlist Clearance',
      linkedChannels: 'Operations',
      owner: 'Dev Malhotra',
      startDate: '',
      reviewDate: '',
      endDate: '',
      status: 'Planned',
      kpi: 'Eligible waitlisted people recovered to confirmation (%)',
      kpiUnit: '%',
      baselineDefinition: 'Fixed cohort of eligible waitlisted unique people at cutoff',
      direction: 'higher_is_better',
      scaleThreshold: 70,
      stopBoundary: 50,
      scaleCriteria: 'Scale >= 70%',
      stopCriteria: 'Modify 50 to <70% · Stop < 50%',
      minSampleSize: null,
      minSampleUnit: 'eligible waitlisted people',
      minObservationDays: null,
      measurement: createEmptyMeasurement(),
      decisionNotes: '',
      latestDecision: null,
      linkedTaskIds: [],
      decisionLog: [],
      unavailableReason: hasWaitlistBenchmark
        ? null
        : 'No historical unresolved-waitlist benchmark present in active dataset.',
    },
    {
      id: 'EXP-06',
      datasetId: dataset.id,
      isDefault: true,
      kind: 'creative_refresh',
      name: 'Creative refresh',
      hypothesis:
        'Refreshed Paid Social creative delivers >= 5% relative uplift in direct acquisition efficiency (unique attributed leads per rupee).',
      strategyLabel: 'Paid Social Creative',
      linkedChannels: paidSocialId,
      owner: 'Nisha Rao',
      startDate: '',
      reviewDate: '',
      endDate: '',
      status: 'Planned',
      kpi: 'Relative acquisition-efficiency uplift (%)',
      kpiUnit: '%',
      baselineDefinition: 'Comparable control Paid Social creative (unique attributed leads / attributable spend)',
      direction: 'higher_is_better',
      scaleThreshold: 5,
      stopBoundary: 0,
      scaleCriteria: 'Scale >= 5%',
      stopCriteria: 'Modify 0 to <5% · Stop < 0%',
      minSampleSize: null,
      minSampleUnit: 'attributed leads',
      minObservationDays: null,
      measurement: createEmptyMeasurement(),
      decisionNotes: '',
      latestDecision: null,
      linkedTaskIds: [],
      decisionLog: [],
      unavailableReason: hasPaidSocial
        ? null
        : 'Paid Social channel not present in active dataset.',
    },
  ];
}

export const INITIAL_EXPERIMENTS: Experiment[] = createExperimentsForDataset(
  DEFAULT_BENCHMARK_DATASET
);

export const INITIAL_TASKS: ExecutionTask[] = [
  {
    id: 'T-01',
    title: 'Launch College Partnerships & Referrals early-cohort outreach',
    owner: 'Meera Iyer',
    dueDate: '2026-03-20',
    campaign: 'College Partnerships — Mumbai 2026',
    linkedCampaignId: 'ACT-CMP-04',
    status: 'In Progress',
    impactNotes: 'Early launch pilot setup',
    linkedExperimentId: 'EXP-02',
    isSimulatedSource: true,
  },
  {
    id: 'T-02',
    title: 'Audit gate barcode scanners & configure pre-verification workflow',
    owner: 'Arjun Verma',
    dueDate: '2026-04-10',
    campaign: 'Campus Ambassadors — Mumbai 2026',
    linkedCampaignId: 'ACT-CMP-01',
    status: 'To Do',
    impactNotes: 'Targets gate failure reduction',
    linkedExperimentId: 'EXP-04',
    isSimulatedSource: true,
  },
  {
    id: 'T-03',
    title: 'Configure weekly >7-day waitlist hygiene sweep',
    owner: 'Dev Malhotra',
    dueDate: '2026-03-25',
    campaign: 'Operations',
    status: 'To Do',
    impactNotes: 'Waitlist recovery workflow',
    linkedExperimentId: 'EXP-05',
    isSimulatedSource: true,
  },
  {
    id: 'T-04',
    title: 'Prepare Paid Social creative refresh batch #1',
    owner: 'Nisha Rao',
    dueDate: '2026-03-18',
    campaign: 'Paid Social — Mumbai 2026',
    linkedCampaignId: 'ACT-CMP-02',
    status: 'To Do',
    impactNotes: 'Acquisition-efficiency test',
    linkedExperimentId: 'EXP-06',
    isSimulatedSource: true,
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
  const experiments = createExperimentsForDataset(DEFAULT_BENCHMARK_DATASET);
  const tasks = INITIAL_TASKS.map((task) => ({ ...task }));
  return {
    activeDatasetId: DEFAULT_BENCHMARK_DATASET.id,
    datasetMode: 'plan_2026',
    channelBudgets: { ...REFERENCE_OPTIMAL_BUDGETS },
    budgetSettings,
    operationalAssumptions,
    experiments,
    tasks,
    campaignRecords: [],
    simulatorChanges: [],
    projectRecordsByDataset: {
      [DEFAULT_BENCHMARK_DATASET.id]: {
        experiments,
        tasks,
        campaignRecords: [],
        simulatorChanges: [],
      },
    },
    capEnforcement: true,
  };
}
