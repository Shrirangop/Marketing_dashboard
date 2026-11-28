export type DatasetMode = 'plan_2026' | 'historical_2025';

export type NavView = 'overview' | 'campaigns' | 'simulator' | 'experiments' | 'tasks';

export type ProvenanceType = 'Sourced' | 'Model/Assumed';

export type ChannelStrategy = 'scale' | 'cap/bursts' | 'maintain' | 'optimize';

export type HaloRole = 'source' | 'recipient';

export type PlannerMode = 'budget_led' | 'target_led';

export type TargetBasis = 'total_verified' | 'campaign_attributed';

export type OperationalPreset = 'base' | 'stretch' | 'custom';

export interface ChannelBenchmark {
  id: string;
  sourceKey: string;
  name: string;
  histSpend: number;
  histLeads: number;
  histRegistrations: number;
  histConfirmations: number;
  histAttendees: number;
  histGateLosses: number;
  histUnresolvedWaitlist: number;
  defaultElasticity: number;
  minMultiplier: number;
  maxMultiplier: number;
  haloRole: HaloRole;
  defaultLeadCap: number | null;
  strategy: ChannelStrategy;
  guardrailLabel: string;
}

export interface BenchmarkDataset {
  id: string;
  name: string;
  eventDates: string;
  channels: ChannelBenchmark[];
  histWalkIns: number;
  histUnknownAttribution: number;
  baseTarget: number;
  stretchTarget: number;
  defaultTotalBudget: number;
  defaultReserve: number;
  defaultHaloPct: number;
}

export interface BudgetModelSettings {
  mode: PlannerMode;
  totalBudget: number;
  reserve: number;
  haloPct: number;
  targetAttendance: number;
  targetBasis: TargetBasis;
  lockedChannels: Record<string, boolean>;
  elasticities: Record<string, number>;
}

export interface OperationalAssumptions {
  preset: OperationalPreset;
  creativeRefresh: {
    enabled: boolean;
    paidSocialUpliftPct: number;
  };
  earlyLaunch: {
    enabled: boolean;
    registrationUpliftPct: number;
  };
  volunteers: {
    enabled: boolean;
    activeCount: number;
    grossLeadsPerVolunteer: number;
    duplicateDeductionPct: number;
    registrationRatePct: number;
    confirmationRatePct: number;
    verifiedAttendanceRatePct: number;
  };
  gateRecovery: {
    enabled: boolean;
    preventionRatePct: number;
  };
  waitlistRecovery: {
    enabled: boolean;
    recoveryRatePct: number;
    eligibilityPct: number;
  };
  walkIns: number;
  channelLeadCaps: Record<string, number | null>;
  enforceLeadCaps: boolean;
  venueCapacity: number | null;
  estimatedUniqueReach: number | null;
}

export interface ChannelComputed extends ChannelBenchmark {
  elasticity: number;
  currentSpend: number;
  optimalSpend: number;
  minSpend: number;
  maxSpend: number;
  isLocked: boolean;
  atFloor: boolean;
  atCeiling: boolean;
  leadCap: number | null;
  leadCapBinding: boolean;
  multiplierVsHist: number;
  directCredit: number;
  haloCredit: number;
  modelCredit: number;
  physicalBaselineAttendees: number;
  marginalReturnPer1k: number;
  impliedBaselineLeads: number;
  cappedBaselineLeads: number;
  lostBaselineLeads: number;
  creativeAddedLeads: number;
  totalChannelLeads: number;
  registrations: number;
  confirmations: number;
  gateRecoveredAttendees: number;
  waitlistRecoveredConfirmations: number;
  waitlistRecoveredAttendees: number;
  projectedAttendees: number;
  projectedCpa: number | null;
  attendeeDeltaVsHist: number;
  spendDeltaVsHist: number;
  spendSharePct: number;
  provenance: ProvenanceType;
  unsupportedReason: string | null;
}

export interface VolunteerCohortSummary {
  enabled: boolean;
  activeCount: number;
  grossLeads: number;
  netLeads: number;
  realisedNetLeads: number;
  capHeadroomRemaining: number;
  grossLeadsPerVolunteer: number;
  netLeadsPerVolunteer: number;
  registrations: number;
  confirmations: number;
  verifiedAttendees: number;
}

export interface OptimisationResult {
  feasible: boolean;
  infeasibilityReason: string | null;
  unsupportedReason: string | null;
  allocations: Record<string, number>;
  optimalAllocations: Record<string, number>;
  unconstrainedOptimalAllocations: Record<string, number>;
  marketingBudget: number;
  allocatedSpend: number;
  unallocatedSpend: number;
  minFeasibleMarketingBudget: number;
  maxFeasibleMarketingBudget: number;
  totalModelCredit: number;
  optimalModelCredit: number;
  unconstrainedOptimalModelCredit: number;
  opportunityCostAttendees: number;
}

export interface HaloSensitivityRow {
  haloPct: number;
  isHighAssumption: boolean;
  optimalMarketingSpend: number;
  campaignAttendees: number;
  upliftVsHistorical: number;
  sourceGroupSharePct: number;
  feasible: boolean;
}

export interface TargetSearchResult {
  feasible: boolean;
  reason: string | null;
  targetAttendance: number;
  targetBasis: TargetBasis;
  requiredMarketingBudget: number | null;
  requiredTotalBudget: number | null;
  achievedAttendance: number;
  maxAttainableAttendance: number;
  limitingConstraint: string | null;
  allocations: Record<string, number> | null;
}

export interface LiftDriver {
  id: string;
  label: string;
  attendees: number;
  category: 'budget_model' | 'cap' | 'operational' | 'baseline' | 'capacity';
  provenance: ProvenanceType;
  detail: string;
  subComponents?: { label: string; attendees: number }[];
}

export interface FunnelStage {
  stage: string;
  shortLabel: string;
  count: number;
  conversionFromTop: number;
  stepConversion: number;
  detail: string;
  provenance: ProvenanceType;
}

export type ExperimentStatus = 'Draft' | 'Planned' | 'Running' | 'Paused' | 'Completed';

export type DefaultExperimentKind =
  | 'budget_optimisation'
  | 'early_launch'
  | 'volunteers'
  | 'gate_verification'
  | 'waitlist_hygiene'
  | 'creative_refresh';

export type CustomKpiInputKind =
  | 'manual_numeric'
  | 'ratio'
  | 'relative_uplift'
  | 'count_per_unit';

export type ExperimentKpiKind = DefaultExperimentKind | CustomKpiInputKind;

export type ThresholdDirection = 'higher_is_better' | 'lower_is_better';

export type ExperimentRecommendation =
  | 'Scale'
  | 'Modify'
  | 'Stop'
  | 'Insufficient evidence'
  | 'Not evaluated';

export type UserDecisionAction = 'Scale' | 'Modify' | 'Stop' | 'Hold / Defer';

export type DataOrigin = 'manual' | 'campaign_records' | 'simulated';

export interface ExperimentMeasurement {
  period: string;
  source: string;
  dataOrigin: DataOrigin;
  isSimulated: boolean;
  recordedAt: string | null;
  evidenceNote: string;
  comparisonCredible: boolean;
  maturityConfirmed: boolean;
  // Optional manual direct KPI override
  useDirectKpi?: boolean;
  directKpiValue?: number | null;
  directKpiDefinition?: string;
  directSampleCount?: number | null;
  // EXP-01 Budget optimisation
  budgetInputMode?: 'counts' | 'direct_return';
  incrementalSpend?: number | null;
  incrementalAttendees?: number | null;
  observedMarginalReturnPer1k?: number | null;
  modelledMarginalReturnPer1k?: number | null;
  budgetChannelId?: string;
  // EXP-02 Early launch
  controlLeads?: number | null;
  controlRegistrations?: number | null;
  testLeads?: number | null;
  testRegistrations?: number | null;
  // EXP-03 Volunteers
  activeVolunteers?: number | null;
  volunteerInputMode?: 'net' | 'gross_and_duplicates';
  netIncrementalLeads?: number | null;
  grossVolunteerLeads?: number | null;
  duplicateVolunteerLeads?: number | null;
  // EXP-04 Gate verification
  baselineConfirmedPop?: number | null;
  baselineFinalFailed?: number | null;
  testConfirmedPop?: number | null;
  testFinalFailed?: number | null;
  // EXP-05 Waitlist hygiene
  eligibleWaitlisted?: number | null;
  recoveredConfirmed?: number | null;
  eligibilityKnown?: boolean;
  // EXP-06 Creative refresh
  controlSpend?: number | null;
  controlAttributedLeads?: number | null;
  testSpend?: number | null;
  testAttributedLeads?: number | null;
  // Custom KPI inputs
  customNumericValue?: number | null;
  customNumerator?: number | null;
  customDenominator?: number | null;
  customRatioAsPercent?: boolean;
  customControlNumerator?: number | null;
  customControlDenominator?: number | null;
  customTestNumerator?: number | null;
  customTestDenominator?: number | null;
  customCount?: number | null;
  customUnits?: number | null;
  customSampleCount?: number | null;
  // Optional secondary indicators (diagnostic only; never override primary classification)
  secondaryIndicators?: {
    costPerRegistration?: number | null;
    activeCollegePartners?: number | null;
    registrationPacePerDay?: number | null;
    verificationCompletionPct?: number | null;
    deniedScanClusters?: number | null;
    subsequentVerifiedShowUps?: number | null;
    unresolvedOlderThan7Days?: number | null;
    ctrPct?: number | null;
    customSecondaryLabel?: string;
    customSecondaryValue?: string;
  };
}

export interface ExperimentDecision {
  action: UserDecisionAction;
  overridesRecommendation: boolean;
  recommendedAtDecision: ExperimentRecommendation;
  rationale: string;
  decidedAt: string;
  decidedBy: string;
}

export interface SimulatorChangeRecord {
  id: string;
  appliedAt: string;
  scenarioName: string;
  parameterLabel: string;
  previousValue: string;
  newValue: string;
  sourceLabel: string;
  isSimulated: boolean;
  experimentId: string;
}

export interface ExperimentDecisionLogEntry {
  id: string;
  timestamp: string;
  kpiValue: number | null;
  kpiUnit: string;
  scaleThreshold: number;
  stopBoundary: number;
  direction: ThresholdDirection;
  evidenceSource: string;
  isSimulated: boolean;
  recommendation: ExperimentRecommendation;
  userDecision: UserDecisionAction | null;
  rationale: string;
  linkedTaskId?: string;
  simulatorChange?: string;
}

export interface Experiment {
  id: string;
  datasetId: string;
  isDefault: boolean;
  kind: ExperimentKpiKind;
  name: string;
  hypothesis: string;
  strategyLabel: string;
  linkedChannels: string;
  owner: string;
  startDate: string;
  reviewDate: string;
  endDate: string;
  status: ExperimentStatus;
  kpi: string;
  kpiUnit: string;
  baselineDefinition: string;
  direction: ThresholdDirection;
  scaleThreshold: number;
  stopBoundary: number;
  scaleCriteria: string;
  stopCriteria: string;
  minSampleSize: number | null;
  minSampleUnit: string;
  minObservationDays: number | null;
  measurement: ExperimentMeasurement;
  decisionNotes: string;
  latestDecision: ExperimentDecision | null;
  linkedTaskIds: string[];
  decisionLog: ExperimentDecisionLogEntry[];
  unavailableReason: string | null;
}

export interface ExperimentEvaluation {
  kpiValue: number | null;
  provisionalKpiValue: number | null;
  recommendation: ExperimentRecommendation;
  reason: string;
  formulaText: string;
  inputsSummary: string[];
  insufficientReasons: string[];
  observedSampleCount: number | null;
  secondaryMetrics: { label: string; value: string }[];
  suggestedAction: string;
}

export interface CampaignRecordSnapshot {
  experimentKind: DefaultExperimentKind;
  datasetId: string;
  period: string;
  source: string;
  updatedAt: string;
  fields: Partial<ExperimentMeasurement>;
}

export type TaskStatus = 'To Do' | 'In Progress' | 'Done' | 'Blocked';

export interface ExecutionTask {
  id: string;
  title: string;
  owner: string;
  dueDate: string;
  campaign: string;
  linkedCampaignId?: string;
  status: TaskStatus;
  impactNotes: string;
  linkedExperimentId?: string;
  isSimulatedSource?: boolean;
}

export type ScenarioAllocationStrategy = 'optimised' | 'manual';

export interface SavedScenario {
  id: string;
  name: string;
  datasetId: string;
  baselinePreset: 'base' | 'stretch';
  allocationStrategy: ScenarioAllocationStrategy;
  benchmarkSignature: string;
  channelBudgets: Record<string, number>;
  budgetSettings: BudgetModelSettings;
  operationalAssumptions: OperationalAssumptions;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectScopedRecords {
  experiments: Experiment[];
  tasks: ExecutionTask[];
  campaignRecords: CampaignRecordSnapshot[];
  simulatorChanges: SimulatorChangeRecord[];
  savedScenarios?: SavedScenario[];
  activeScenarioId?: string;
  datasetMode?: DatasetMode;
  channelBudgets?: Record<string, number>;
  budgetSettings?: BudgetModelSettings;
  operationalAssumptions?: OperationalAssumptions;
  capEnforcement?: boolean;
  asOfDate?: string;
}

export interface PersistedDashboardState {
  activeDatasetId: string;
  datasetMode: DatasetMode;
  activeScenarioId?: string;
  savedScenarios?: SavedScenario[];
  channelBudgets: Record<string, number>;
  budgetSettings: BudgetModelSettings;
  operationalAssumptions: OperationalAssumptions;
  experiments: Experiment[];
  tasks: ExecutionTask[];
  campaignRecords: CampaignRecordSnapshot[];
  simulatorChanges: SimulatorChangeRecord[];
  projectRecordsByDataset?: Record<string, ProjectScopedRecords>;
  capEnforcement: boolean;
}

export interface DashboardSummary {
  attendees: number;
  demandAttendees: number;
  excessDemand: number;
  venueCapacity: number | null;
  registeredAttendees: number;
  walkInAttendees: number;
  campaignBaselineAttendees: number;
  totalModelCredit: number;
  optimalCampaignAttendees: number;
  opportunityCostAttendees: number;
  baseTarget: number;
  stretchTarget: number;
  deltaVsBaseTarget: number;
  deltaVsStretchTarget: number;
  deltaVsHistorical: number;
  marketingSpend: number;
  operationalReserve: number;
  totalBudgetUsed: number;
  totalBudgetCap: number;
  marketingBudgetCap: number;
  marketingBudgetRemaining: number;
  blendedCpa: number | null;
  marketingOnlyCpa: number | null;
  funnelConversionRate: number;
  registeredShowUpRate: number;
  budgetReallocationLift: number;
  operationalLift: number;
  walkInAdjustment: number;
  taskCompletionPct: number;
  completedTasks: number;
  totalTasks: number;
  warnings: string[];
  unsupportedReasons: string[];
}
