export type DatasetMode = 'plan_2026' | 'historical_2025';

export type NavView = 'overview' | 'simulator' | 'experiments' | 'tasks';

export type ProvenanceType = 'Sourced' | 'Model/Assumed';

export type ChannelStrategy = 'scale' | 'cap/bursts' | 'maintain' | 'optimize';

export interface ChannelSeed {
  id: string;
  name: string;
  histSpend: number;
  histAttendees: number;
  histCpa: number;
  planSpend: number;
  projBaseAtt: number;
  guardrailLabel: string;
  strategy: ChannelStrategy;
  minMultiplier: number;
  maxMultiplier: number;
  elasticity: number;
}

export interface ChannelComputed extends ChannelSeed {
  currentSpend: number;
  minSpend: number;
  maxSpend: number;
  multiplierVsHist: number;
  projectedAttendees: number;
  projectedCpa: number;
  attendeeDeltaVsHist: number;
  spendDeltaVsHist: number;
  spendSharePct: number;
  provenance: ProvenanceType;
}

export interface LiftDriver {
  id: string;
  label: string;
  attendees: number;
  category: 'budget_model' | 'operational' | 'baseline';
  provenance: ProvenanceType;
  detail: string;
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
  experiments: Experiment[];
  tasks: ExecutionTask[];
  capEnforcement: boolean;
}

export interface DashboardSummary {
  attendees: number;
  registeredAttendees: number;
  walkInAttendees: number;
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
  blendedCpa: number;
  marketingOnlyCpa: number;
  funnelConversionRate: number;
  registeredShowUpRate: number;
  budgetReallocationLift: number;
  operationalLift: number;
  walkInAdjustment: number;
  taskCompletionPct: number;
  completedTasks: number;
  totalTasks: number;
}
