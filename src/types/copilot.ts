import type { DataProvenance } from './dataFoundation';
import type {
  ExperimentRecommendation,
  OperationalPreset,
  PlannerMode,
  TargetBasis,
  TaskStatus,
  UserDecisionAction,
} from './growth';

export type CopilotProviderId = 'gemini' | 'groq' | 'openrouter' | 'github';

export interface CopilotModelOption {
  id: string;
  provider: CopilotProviderId;
  label: string;
  contextTokens: number;
  freeTierNotes: string;
}

export const FREE_TIER_MODEL_CATALOG: CopilotModelOption[] = [
  {
    id: 'gemini-3.8-flash',
    provider: 'gemini',
    label: 'Gemini 3.8 Flash (Free Tier)',
    contextTokens: 1_000_000,
    freeTierNotes: 'Gemini Developer API free tier · native tool calling',
  },
  {
    id: 'gemini-3.6-flash',
    provider: 'gemini',
    label: 'Gemini 3.6 Flash (Free Tier)',
    contextTokens: 1_000_000,
    freeTierNotes: 'Gemini Developer API free tier · general analytical/tool use',
  },
  {
    id: 'gemini-3.5-flash-lite',
    provider: 'gemini',
    label: 'Gemini 3.5 Flash-Lite (Free Tier)',
    contextTokens: 1_000_000,
    freeTierNotes: 'Gemini Developer API free tier · fast low-latency tool calling',
  },
  {
    id: 'openai/gpt-oss-120b',
    provider: 'groq',
    label: 'GPT-OSS 120B via Groq (Free Tier)',
    contextTokens: 131_072,
    freeTierNotes: 'Groq free plan · sequential tool calling (30 RPM / 1K RPD)',
  },
  {
    id: 'openai/gpt-oss-120b:free',
    provider: 'openrouter',
    label: 'GPT-OSS 120B via OpenRouter (Free Tier)',
    contextTokens: 131_072,
    freeTierNotes: 'OpenRouter free tier · OpenAI-compatible tool calling',
  },
  {
    id: 'gpt-4o-mini',
    provider: 'github',
    label: 'GPT-4o mini via GitHub Models (Free Tier)',
    contextTokens: 128_000,
    freeTierNotes: 'GitHub Models free tier · OpenAI-compatible tool calling',
  },
];

export type CopilotToolName =
  | 'resolve_context'
  | 'query_records'
  | 'calculate_kpi_funnel'
  | 'compare_performance'
  | 'run_what_if_model'
  | 'retrieve_experiments'
  | 'retrieve_tasks'
  | 'propose_task';

export const ALLOWED_COPILOT_TOOLS: ReadonlySet<CopilotToolName> = new Set([
  'resolve_context',
  'query_records',
  'calculate_kpi_funnel',
  'compare_performance',
  'run_what_if_model',
  'retrieve_experiments',
  'retrieve_tasks',
  'propose_task',
]);

export interface CopilotDatasetDescriptor {
  datasetId: string;
  eventName: string;
  isProtectedOriginal: boolean;
  provenance: DataProvenance;
  historyStart: string;
  historyEnd: string;
  eventStart: string;
  eventEnd: string;
  timezone: string;
  currency: string;
  channels: string[];
  campaigns: { campaignId: string; campaignName: string; channel: string; ownerName: string }[];
}

export interface CopilotClientContext {
  snapshotId: string;
  capturedAt: string;
  activeDatasetId: string;
  activeEventName: string;
  activeDatasetMode: 'plan_2026' | 'historical_2025';
  activeAsOfDate: string;
  activeScenarioId: string;
  activeScenarioName: string;
  availableDatasets: CopilotDatasetDescriptor[];
  availableScenarios: { id: string; name: string; isPreset: boolean }[];
  activeCampaigns: {
    campaignId: string;
    campaignName: string;
    channel: string;
    status: string;
    ownerName: string;
  }[];
  experiments: { id: string; name: string; status: string; linkedChannels: string }[];
  knownOwners: string[];
  activeEventStart: string;
  activeEventEnd: string;
}

export interface CopilotTaskDraft {
  draftId: string;
  datasetId: string;
  datasetName: string;
  title: string;
  owner: string;
  dueDate: string;
  campaign: string;
  linkedCampaignId?: string;
  linkedExperimentId?: string;
  impactNotes: string;
  expectedOutcome: string;
  evidenceSummary: string;
  status: 'pending' | 'confirmed' | 'cancelled' | 'stale';
  createdTaskId?: string;
}

export interface CopilotToolCallTrace {
  id: string;
  name: CopilotToolName;
  args: Record<string, unknown>;
  ok: boolean;
  summary: string;
  sources: string[];
}

export interface CopilotChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  datasetId: string;
  datasetName: string;
  provider?: CopilotProviderId;
  model?: string;
  keySlot?: number;
  fallbackUsed?: boolean;
  toolTraces?: CopilotToolCallTrace[];
  sources?: string[];
  taskDrafts?: CopilotTaskDraft[];
  error?: {
    code: string;
    message: string;
    retryable: boolean;
  };
}

export interface CopilotServerStatus {
  available: boolean;
  defaultProvider: CopilotProviderId | null;
  defaultModel: string | null;
  configuredProviders: {
    gemini: boolean;
    groq: boolean;
    openrouter?: boolean;
    github?: boolean;
  };
  keyCounts?: {
    groq: number;
    gemini: number;
    openrouter?: number;
    github?: number;
  };
  fallbackOrder?: CopilotProviderId[];
  models: CopilotModelOption[];
  message: string;
}

export interface CopilotTurnStep {
  provider?: CopilotProviderId;
  modelTurnPayload: unknown;
  calls: { id: string; name: string; args: Record<string, unknown> }[];
  results: { id: string; name: string; response: Record<string, unknown> }[];
}

export interface CopilotTurnRequest {
  provider?: CopilotProviderId | 'auto';
  model?: string;
  clientContext: CopilotClientContext;
  history: { role: 'user' | 'assistant'; content: string }[];
  userMessage: string;
  turnSteps: CopilotTurnStep[];
}

export type CopilotTurnResponse =
  | {
      kind: 'tool_calls';
      provider: CopilotProviderId;
      model: string;
      keySlot?: number;
      fallbackUsed?: boolean;
      calls: { id: string; name: string; args: Record<string, unknown> }[];
      modelTurnPayload: unknown;
    }
  | {
      kind: 'final';
      provider: CopilotProviderId;
      model: string;
      keySlot?: number;
      fallbackUsed?: boolean;
      answer: string;
    }
  | {
      kind: 'error';
      code: string;
      message: string;
      retryable: boolean;
    };

export interface CopilotWhatIfOverrides {
  mode?: PlannerMode;
  totalBudget?: number;
  reserve?: number;
  haloPct?: number;
  targetAttendance?: number;
  targetBasis?: TargetBasis;
  preset?: OperationalPreset;
  lockedChannels?: Record<string, boolean>;
  channelBudgets?: Record<string, number>;
  elasticities?: Record<string, number>;
  creativeRefresh?: { enabled?: boolean; paidSocialUpliftPct?: number };
  earlyLaunch?: { enabled?: boolean; registrationUpliftPct?: number };
  volunteers?: {
    enabled?: boolean;
    activeCount?: number;
    grossLeadsPerVolunteer?: number;
    duplicateDeductionPct?: number;
  };
  gateRecovery?: { enabled?: boolean; preventionRatePct?: number };
  waitlistRecovery?: {
    enabled?: boolean;
    recoveryRatePct?: number;
    eligibilityPct?: number;
  };
  walkIns?: number;
  venueCapacity?: number | null;
  enforceLeadCaps?: boolean;
  channelLeadCaps?: Record<string, number | null>;
}

export interface CopilotExperimentSummary {
  id: string;
  name: string;
  kind: string;
  status: string;
  linkedChannels: string;
  owner: string;
  kpi: string;
  kpiUnit: string;
  scaleThreshold: number;
  stopBoundary: number;
  direction: string;
  kpiValue: number | null;
  recommendation: ExperimentRecommendation;
  reason: string;
  insufficientReasons: string[];
  inputsSummary: string[];
  measurementPeriod: string;
  measurementSource: string;
  dataOrigin: string;
  isSimulated: boolean;
  latestDecision: {
    action: UserDecisionAction;
    rationale: string;
    decidedAt: string;
    decidedBy: string;
    overridesRecommendation: boolean;
  } | null;
  linkedTaskIds: string[];
  suggestedAction: string;
}

export type CopilotTaskFilterStatus = TaskStatus | 'All';
