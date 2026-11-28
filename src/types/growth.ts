export type DatasetMode = 'plan_2026' | 'historical_2025';

export type NavView = 'overview' | 'simulator' | 'experiments' | 'tasks';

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

export type ExperimentStatus = 'Active' | 'Testing' | 'Planned' | 'Scaled' | 'Stopped';

export interface Experiment {
  id: string;
  name: string;
  kpi: string;
  scaleCriteria: string;
  stopCriteria: string;
  status: ExperimentStatus;
  decisionNotes: string;
  linkedChannels: string;
}

export type TaskStatus = 'To Do' | 'In Progress' | 'Done' | 'Blocked';

export interface ExecutionTask {
  id: string;
  title: string;
  owner: string;
  dueDate: string;
  campaign: string;
  status: TaskStatus;
  impactNotes: string;
}

export interface PersistedDashboardState {
  datasetMode: DatasetMode;
  channelBudgets: Record<string, number>;
  budgetSettings: BudgetModelSettings;
  operationalAssumptions: OperationalAssumptions;
  experiments: Experiment[];
  tasks: ExecutionTask[];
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
