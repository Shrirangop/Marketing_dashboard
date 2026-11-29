import { HISTORICAL_SYNTHETIC_FIDELITY_LABEL } from '../data/originalWorkbookFixture';
import { DEFAULT_BENCHMARK_DATASET } from '../data/seedData';
import {
  ALLOWED_COPILOT_TOOLS,
  type CopilotClientContext,
  type CopilotDatasetDescriptor,
  type CopilotExperimentSummary,
  type CopilotTaskDraft,
  type CopilotToolCallTrace,
  type CopilotToolName,
  type CopilotWhatIfOverrides,
} from '../types/copilot';
import type {
  ActiveCampaignDataset,
  DataProvenance,
  NormalizedWorkbookDataset,
  TargetRecord,
} from '../types/dataFoundation';
import type {
  BenchmarkDataset,
  BudgetModelSettings,
  CampaignRecordSnapshot,
  DatasetMode,
  ExecutionTask,
  Experiment,
  OperationalAssumptions,
  SavedScenario,
} from '../types/growth';
import { computeActiveCampaignOverview, computeActiveInsights, isValidYmdDate } from './activeCampaigns';
import {
  computeScenarioDashboard,
  solveOptimalAllocation,
  solveTargetLedBudget,
  validateHaloPct,
  validateOperationalAssumptions,
} from './calculations';
import {
  computeActiveCampaignSummary,
  computeHistoricalSnapshot,
  deriveBenchmarkDataset,
  makeAvailability,
} from './dataAnalytics';
import { evaluateExperiment, resolveExperimentWithCampaignRecords } from './experiments';
import {
  computeHistoricalInsights,
  computeHistoricalOverviewAnalysis,
  computeHistoricalTrendSeries,
  detectEventStage,
} from './historicalAnalytics';
import {
  PRESET_BASE_ID,
  PRESET_STRETCH_ID,
  evaluateScenarioComparison,
  loadScenarioWorkingState,
} from './scenarios';
import { extractLocalDateInTimeZone, parseTimestampInTimeZone } from './workbookParser';

export interface CopilotWorkspaceSnapshot {
  snapshotId: string;
  capturedAt: string;
  datasetsById: Record<string, NormalizedWorkbookDataset>;
  activeCampaignsByDatasetId: Record<string, ActiveCampaignDataset>;
  asOfDateByDatasetId: Record<string, string>;
  activeDatasetId: string;
  datasetMode: DatasetMode;
  activeScenarioId: string;
  savedScenarios: SavedScenario[];
  channelBudgets: Record<string, number>;
  budgetSettings: BudgetModelSettings;
  operationalAssumptions: OperationalAssumptions;
  experiments: Experiment[];
  campaignRecords: CampaignRecordSnapshot[];
  tasks: ExecutionTask[];
}

export interface CopilotToolExecutionResult {
  ok: boolean;
  data: Record<string, unknown>;
  sources: string[];
  summary: string;
  taskDraft?: CopilotTaskDraft;
}

const SUPPORTED_QUERY_FIELDS = new Set<string>([
  // Event
  'event_name',
  'history_start',
  'history_end',
  'event_starts_at',
  'event_ends_at',
  'timezone',
  'currency',
  // Targets
  'effective_at',
  'identified_external_people_goal',
  'registration_goal',
  'unique_external_visitors_goal',
  'marketing_budget_inr',
  'target_version',
  // Campaigns
  'campaign_id',
  'campaign_name',
  'channel',
  'target_audience',
  'objective',
  'owner_name',
  'planned_start_at',
  'planned_end_at',
  'status',
  'planned_budget_inr',
  // Daily Marketing / Active Aggregate
  'activity_id',
  'activity_date',
  'reporting_date',
  'impressions',
  'clicks',
  'reported_reach',
  'landing_page_sessions',
  'registration_starts',
  'marketing_spend_inr',
  'net_spend_inr',
  'platform',
  'new_leads',
  'new_registrations',
  'confirmed_count_eod',
  'new_verified_attendees',
  // People (de-identified IDs/attributes only; PII names excluded)
  'person_id',
  'person_type',
  'first_seen_at',
  'first_touch_source',
  'first_campaign_id',
  'first_campaign_name',
  // Engagement
  'interaction_id',
  'occurred_at',
  'event_type',
  'detail',
  // Registrations & History
  'registration_id',
  'registered_at',
  'history_id',
  'status_effective_at',
  'latest_status',
  // Check-ins
  'event_id',
  'result',
  'verification',
  'source',
]);

const DAY_MS = 86_400_000;

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function roundDisplay(v: number | null, decimals = 2): number | null {
  if (v === null || !Number.isFinite(v)) return null;
  const factor = Math.pow(10, decimals);
  return Math.round(v * factor) / factor;
}

function resolveDatasetFromSnapshot(
  snapshot: CopilotWorkspaceSnapshot,
  requestedDatasetId?: string
): { dataset: NormalizedWorkbookDataset | null; error?: string } {
  if (!requestedDatasetId) {
    const active =
      snapshot.datasetsById[snapshot.activeDatasetId] ??
      snapshot.datasetsById[DEFAULT_BENCHMARK_DATASET.id] ??
      Object.values(snapshot.datasetsById)[0] ??
      null;
    return { dataset: active };
  }
  const exact = snapshot.datasetsById[requestedDatasetId];
  if (exact) return { dataset: exact };

  const lower = requestedDatasetId.trim().toLowerCase();
  const byName = Object.values(snapshot.datasetsById).find(
    (d) =>
      d.datasetId.toLowerCase() === lower ||
      d.event.event_name.toLowerCase().includes(lower) ||
      (lower.includes('original') && d.isProtectedOriginal) ||
      (lower.includes('2025') && d.isProtectedOriginal)
  );
  if (byName) return { dataset: byName };

  return {
    dataset: null,
    error: `Dataset "${requestedDatasetId}" not found. Available datasets: ${Object.values(
      snapshot.datasetsById
    )
      .map((d) => `${d.datasetId} (${d.event.event_name})`)
      .join(', ')}.`,
  };
}

function resolveBenchmarkForDataset(
  snapshot: CopilotWorkspaceSnapshot,
  dataset: NormalizedWorkbookDataset
): BenchmarkDataset {
  if (dataset.isProtectedOriginal) {
    return DEFAULT_BENCHMARK_DATASET;
  }
  return deriveBenchmarkDataset(dataset);
}

function resolveScenarioDisplayName(
  scenarioId: string,
  savedScenarios: SavedScenario[]
): string {
  if (scenarioId === PRESET_BASE_ID) return 'Base (Preset)';
  if (scenarioId === PRESET_STRETCH_ID) return 'Stretch (Preset)';
  return savedScenarios.find((s) => s.id === scenarioId)?.name ?? scenarioId;
}

function collectKnownOwners(
  dataset: NormalizedWorkbookDataset,
  active: ActiveCampaignDataset | undefined,
  experiments: Experiment[],
  tasks: ExecutionTask[]
): string[] {
  const set = new Set<string>();
  for (const c of dataset.campaigns) {
    if (c.owner_name?.trim()) set.add(c.owner_name.trim());
  }
  for (const c of active?.campaigns ?? []) {
    if (c.owner_name?.trim()) set.add(c.owner_name.trim());
  }
  for (const e of experiments) {
    if (e.owner?.trim()) set.add(e.owner.trim());
  }
  for (const t of tasks) {
    if (t.owner?.trim() && t.owner.trim().toLowerCase() !== 'unassigned') {
      set.add(t.owner.trim());
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

function getDatasetProvenanceNote(provenance: DataProvenance): string | undefined {
  return provenance === 'supplied_historical_synthetic'
    ? HISTORICAL_SYNTHETIC_FIDELITY_LABEL
    : undefined;
}

function formatSourceProvenanceTag(provenance: DataProvenance): string {
  return provenance === 'supplied_historical_synthetic'
    ? HISTORICAL_SYNTHETIC_FIDELITY_LABEL
    : provenance;
}

export function buildCopilotClientContext(
  snapshot: CopilotWorkspaceSnapshot
): CopilotClientContext {
  const activeDs =
    snapshot.datasetsById[snapshot.activeDatasetId] ??
    snapshot.datasetsById[DEFAULT_BENCHMARK_DATASET.id] ??
    Object.values(snapshot.datasetsById)[0];

  const activeCamp = snapshot.activeCampaignsByDatasetId[activeDs.datasetId];
  const tz = activeDs.event.timezone || 'Asia/Kolkata';

  const availableDatasets: CopilotDatasetDescriptor[] = Object.values(snapshot.datasetsById).map(
    (ds) => {
      const dsTz = ds.event.timezone || 'Asia/Kolkata';
      const provenanceNote = getDatasetProvenanceNote(ds.provenance);
      return {
        datasetId: ds.datasetId,
        eventName: ds.event.event_name,
        sourceLabel: ds.sourceLabel,
        isProtectedOriginal: ds.isProtectedOriginal,
        provenance: ds.provenance,
        ...(provenanceNote ? { provenanceNote } : {}),
        historyStart: extractLocalDateInTimeZone(ds.event.history_start, dsTz),
        historyEnd: extractLocalDateInTimeZone(ds.event.history_end, dsTz),
        eventStart: extractLocalDateInTimeZone(ds.event.event_starts_at, dsTz),
        eventEnd: extractLocalDateInTimeZone(ds.event.event_ends_at, dsTz),
        timezone: dsTz,
        currency: ds.event.currency,
        channels: Array.from(new Set(ds.campaigns.map((c) => c.channel))),
        campaigns: ds.campaigns.map((c) => ({
          campaignId: c.campaign_id,
          campaignName: c.campaign_name,
          channel: c.channel,
          ownerName: c.owner_name,
        })),
      };
    }
  );

  const projectScenarios = snapshot.savedScenarios.filter(
    (s) => s.datasetId === activeDs.datasetId
  );

  const availableScenarios = [
    { id: PRESET_BASE_ID, name: 'Base (Preset)', isPreset: true },
    { id: PRESET_STRETCH_ID, name: 'Stretch (Preset)', isPreset: true },
    ...projectScenarios.map((s) => ({ id: s.id, name: s.name, isPreset: false })),
  ];

  const activeAsOfDate =
    snapshot.asOfDateByDatasetId[activeDs.datasetId] ??
    extractLocalDateInTimeZone(activeDs.event.history_end, tz);

  return {
    snapshotId: snapshot.snapshotId,
    capturedAt: snapshot.capturedAt,
    activeDatasetId: activeDs.datasetId,
    activeEventName: activeDs.event.event_name,
    activeDatasetMode: snapshot.datasetMode,
    activeAsOfDate,
    activeScenarioId: snapshot.activeScenarioId,
    activeScenarioName: resolveScenarioDisplayName(
      snapshot.activeScenarioId,
      projectScenarios
    ),
    availableDatasets,
    availableScenarios,
    activeCampaigns: (activeCamp?.campaigns ?? []).map((c) => ({
      campaignId: c.campaign_id,
      campaignName: c.campaign_name,
      channel: c.channel,
      status: c.status ?? 'Planned',
      ownerName: c.owner_name,
    })),
    experiments: snapshot.experiments.map((e) => ({
      id: e.id,
      name: e.name,
      status: e.status,
      linkedChannels: e.linkedChannels,
    })),
    knownOwners: collectKnownOwners(activeDs, activeCamp, snapshot.experiments, snapshot.tasks),
    activeEventStart: activeCamp?.eventStartsAt
      ? extractLocalDateInTimeZone(activeCamp.eventStartsAt, activeCamp.timezone || tz)
      : '2026-04-18',
    activeEventEnd: activeCamp?.eventEndsAt
      ? extractLocalDateInTimeZone(activeCamp.eventEndsAt, activeCamp.timezone || tz)
      : '2026-04-19',
  };
}

// ---------- Tool 1: resolve_context ----------

function execResolveContext(
  args: Record<string, unknown>,
  snapshot: CopilotWorkspaceSnapshot
): CopilotToolExecutionResult {
  const requestedId = typeof args.datasetId === 'string' ? args.datasetId : undefined;
  const resolved = resolveDatasetFromSnapshot(snapshot, requestedId);
  if (!resolved.dataset) {
    return {
      ok: false,
      data: { error: resolved.error },
      sources: [],
      summary: resolved.error ?? 'Unknown dataset',
    };
  }
  const ds = resolved.dataset;
  const tz = ds.event.timezone || 'Asia/Kolkata';
  const activeCamp = snapshot.activeCampaignsByDatasetId[ds.datasetId];
  const asOfDate =
    snapshot.asOfDateByDatasetId[ds.datasetId] ??
    extractLocalDateInTimeZone(ds.event.history_end, tz);
  const projectScenarios = snapshot.savedScenarios.filter((s) => s.datasetId === ds.datasetId);
  const provenanceNote = getDatasetProvenanceNote(ds.provenance);

  return {
    ok: true,
    data: {
      snapshotId: snapshot.snapshotId,
      activeDatasetId: snapshot.activeDatasetId,
      resolvedDataset: {
        datasetId: ds.datasetId,
        eventName: ds.event.event_name,
        sourceLabel: ds.sourceLabel,
        isProtectedOriginal: ds.isProtectedOriginal,
        provenance: ds.provenance,
        ...(provenanceNote ? { provenanceNote } : {}),
        historyStart: extractLocalDateInTimeZone(ds.event.history_start, tz),
        historyEnd: extractLocalDateInTimeZone(ds.event.history_end, tz),
        eventStart: extractLocalDateInTimeZone(ds.event.event_starts_at, tz),
        eventEnd: extractLocalDateInTimeZone(ds.event.event_ends_at, tz),
        timezone: tz,
        currency: ds.event.currency,
        selectedAsOfDate: asOfDate,
        targetVersions: ds.targets.map((t) => ({
          targetVersion: t.target_version,
          effectiveAt: extractLocalDateInTimeZone(t.effective_at, tz),
          identifiedPeopleGoal: t.identified_external_people_goal,
          registrationGoal: t.registration_goal,
          visitorsGoal: t.unique_external_visitors_goal,
          marketingBudgetInr: t.marketing_budget_inr,
        })),
        channels: Array.from(new Set(ds.campaigns.map((c) => c.channel))),
        campaigns: ds.campaigns.map((c) => ({
          campaignId: c.campaign_id,
          campaignName: c.campaign_name,
          channel: c.channel,
          ownerName: c.owner_name,
        })),
      },
      uiMode: snapshot.datasetMode,
      activeScenario: {
        id: snapshot.activeScenarioId,
        name: resolveScenarioDisplayName(snapshot.activeScenarioId, projectScenarios),
      },
      availableScenarios: [
        { id: PRESET_BASE_ID, name: 'Base (Preset)', isPreset: true },
        { id: PRESET_STRETCH_ID, name: 'Stretch (Preset)', isPreset: true },
        ...projectScenarios.map((s) => ({ id: s.id, name: s.name, isPreset: false })),
      ],
      activeCampaignProgram: activeCamp
        ? {
            eventName: activeCamp.eventName,
            provenance: activeCamp.provenance,
            isSimulated: activeCamp.isSimulated,
            planningReference: activeCamp.planningReference,
            campaigns: activeCamp.campaigns.map((c) => ({
              campaignId: c.campaign_id,
              campaignName: c.campaign_name,
              channel: c.channel,
              status: c.status ?? 'Planned',
              ownerName: c.owner_name,
              plannedBudgetInr: c.planned_budget_inr ?? 0,
            })),
            hasGranularRecords:
              activeCamp.people.length > 0 ||
              activeCamp.registrations.length > 0 ||
              activeCamp.checkIns.length > 0,
            aggregateRecordsCount: (activeCamp.aggregateRecords ?? []).length,
          }
        : null,
      knownValidOwners: collectKnownOwners(ds, activeCamp, snapshot.experiments, snapshot.tasks),
      experimentsCount: snapshot.experiments.length,
      tasksCount: snapshot.tasks.length,
      supportedQueryFields: Array.from(SUPPORTED_QUERY_FIELDS),
      unavailableConceptNotes: [
        'No socioeconomic, college-tier, income, age, gender, or contact-level PII fields exist in the schema.',
        'Check-in logs record result/verification/source but do not store root-cause failure diagnostics.',
        'Reported reach is non-deduplicated platform sum; cannot be deduplicated across days/campaigns.',
      ],
    },
    sources: [
      provenanceNote
        ? `Context (${ds.event.event_name} · ${ds.datasetId} — ${provenanceNote})`
        : `Context (${ds.event.event_name} · ${ds.datasetId})`,
    ],
    summary: provenanceNote
      ? `Resolved context for ${ds.event.event_name} (${snapshot.datasetMode}, as-of ${asOfDate}; ${provenanceNote}).`
      : `Resolved context for ${ds.event.event_name} (${snapshot.datasetMode}, as-of ${asOfDate}).`,
  };
}

// ---------- Tool 2: query_records (Composable 9-sheet query engine) ----------

function resolveChannelFilter(
  campaigns: { campaign_id: string; channel: string }[],
  channelArg?: string,
  campaignIdArg?: string
): { matchingCampaignIds: Set<string>; resolvedChannel: string | null; error?: string } {
  const matching = new Set<string>();
  let resolvedChannel: string | null = null;

  if (channelArg) {
    const lower = channelArg.trim().toLowerCase();
    const matchedChannels = Array.from(
      new Set(campaigns.map((c) => c.channel).filter((ch) => ch.toLowerCase() === lower))
    );
    if (matchedChannels.length === 0) {
      // Try partial match only if unique
      const partial = Array.from(
        new Set(
          campaigns
            .map((c) => c.channel)
            .filter((ch) => ch.toLowerCase().includes(lower))
        )
      );
      if (partial.length === 1) {
        resolvedChannel = partial[0];
      } else {
        return {
          matchingCampaignIds: matching,
          resolvedChannel: null,
          error: `Unknown channel "${channelArg}". Available channels: ${Array.from(
            new Set(campaigns.map((c) => c.channel))
          ).join(', ')}.`,
        };
      }
    } else {
      resolvedChannel = matchedChannels[0];
    }
  }

  for (const c of campaigns) {
    if (campaignIdArg && c.campaign_id !== campaignIdArg) continue;
    if (resolvedChannel && c.channel !== resolvedChannel) continue;
    matching.add(c.campaign_id);
  }

  if (campaignIdArg && matching.size === 0) {
    return {
      matchingCampaignIds: matching,
      resolvedChannel,
      error: `Campaign "${campaignIdArg}" not found in selected dataset.`,
    };
  }

  return { matchingCampaignIds: matching, resolvedChannel };
}

function getMondayKey(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = (dt.getUTCDay() + 6) % 7;
  const mon = new Date(Date.UTC(y, m - 1, d - dow));
  return `${mon.getUTCFullYear()}-${String(mon.getUTCMonth() + 1).padStart(2, '0')}-${String(
    mon.getUTCDate()
  ).padStart(2, '0')}`;
}

function execQueryRecords(
  args: Record<string, unknown>,
  snapshot: CopilotWorkspaceSnapshot
): CopilotToolExecutionResult {
  // 1. Validate requestedFields against supported schema fields
  if (Array.isArray(args.requestedFields)) {
    const requested = args.requestedFields.filter((f): f is string => typeof f === 'string');
    const unsupported = requested.filter((f) => !SUPPORTED_QUERY_FIELDS.has(f.trim()));
    if (unsupported.length > 0) {
      return {
        ok: false,
        data: {
          errorCode: 'UNSUPPORTED_FIELD',
          unsupportedFields: unsupported,
          message: `The requested field(s) do not exist in the 9-sheet operational schema: ${unsupported.join(', ')}.`,
          supportedFields: Array.from(SUPPORTED_QUERY_FIELDS),
        },
        sources: [],
        summary: `Rejected unsupported field(s): ${unsupported.join(', ')}`,
      };
    }
  }

  const requestedDatasetId = typeof args.datasetId === 'string' ? args.datasetId : undefined;
  const resolved = resolveDatasetFromSnapshot(snapshot, requestedDatasetId);
  if (!resolved.dataset) {
    return {
      ok: false,
      data: { error: resolved.error },
      sources: [],
      summary: resolved.error ?? 'Unknown dataset',
    };
  }
  const dataset = resolved.dataset;

  const scopeRaw = typeof args.scope === 'string' ? args.scope.toLowerCase() : 'auto';
  const scope: 'historical' | 'active' =
    scopeRaw === 'active'
      ? 'active'
      : scopeRaw === 'historical'
      ? 'historical'
      : snapshot.datasetMode === 'historical_2025'
      ? 'historical'
      : 'historical';

  // Active scope handling
  if (scope === 'active') {
    const active = snapshot.activeCampaignsByDatasetId[dataset.datasetId];
    if (!active) {
      return {
        ok: false,
        data: { error: `No active campaign workspace found for dataset "${dataset.datasetId}".` },
        sources: [],
        summary: 'No active campaign workspace found.',
      };
    }

    const tz = active.timezone || 'Asia/Kolkata';
    const aggAll = active.aggregateRecords ?? [];
    const maxAggDate = [...aggAll.map((r) => r.reporting_date), ...active.dailyMarketing.map((d) => d.activity_date)]
      .reduce((m, d) => (d > m ? d : m), '');
    const asOfDate =
      typeof args.asOfDate === 'string' && isValidYmdDate(args.asOfDate)
        ? args.asOfDate
        : maxAggDate || '2026-03-31';

    const channelArg = typeof args.channel === 'string' ? args.channel : undefined;
    const campaignIdArg = typeof args.campaignId === 'string' ? args.campaignId : undefined;
    const chRes = resolveChannelFilter(active.campaigns, channelArg, campaignIdArg);
    if (chRes.error) {
      return {
        ok: false,
        data: { error: chRes.error },
        sources: [],
        summary: chRes.error,
      };
    }

    const startDate = typeof args.startDate === 'string' ? args.startDate : undefined;
    const endDate = typeof args.endDate === 'string' ? args.endDate : undefined;
    const groupBy = typeof args.groupBy === 'string' ? args.groupBy : 'campaign';

    const hasGranularPeople =
      active.people.length > 0 || active.registrations.length > 0 || active.checkIns.length > 0;
    const asksPersonLevel = Boolean(
      args.requirePersonLevel === true ||
        args.latestStatus ||
        args.hasUnresolvedAttempt !== undefined ||
        args.walkInOnly ||
        args.registeredStartDate ||
        args.registeredEndDate ||
        args.verifiedStartDate ||
        args.verifiedEndDate ||
        args.verifiedAdmitted !== undefined ||
        args.engagementEventType ||
        ['latest_status', 'check_in_result', 'check_in_source', 'engagement_event_type', 'first_touch_source'].includes(
          groupBy
        )
    );

    const overview = computeActiveCampaignOverview(active, {
      asOfDate,
      selectedChannel: chRes.resolvedChannel,
    });

    // Authoritative aggregate rows filtered by channel/campaign/date range
    const filteredAgg = aggAll.filter((r) => {
      if (r.reporting_date > asOfDate) return false;
      if (startDate && r.reporting_date < startDate) return false;
      if (endDate && r.reporting_date > endDate) return false;
      if ((channelArg || campaignIdArg) && !chRes.matchingCampaignIds.has(r.campaign_id)) {
        return false;
      }
      return true;
    });

    const aggSpend = filteredAgg.reduce((s, r) => s + (r.net_spend_inr ?? 0), 0);
    const hasAnySpend = filteredAgg.some((r) => r.net_spend_inr !== null);
    const aggLeads = filteredAgg.reduce((s, r) => s + (r.new_leads ?? 0), 0);
    const hasAnyLeads = filteredAgg.some((r) => r.new_leads !== null);
    const aggRegs = filteredAgg.reduce((s, r) => s + (r.new_registrations ?? 0), 0);
    const hasAnyRegs = filteredAgg.some((r) => r.new_registrations !== null);
    const aggImp = filteredAgg.reduce((s, r) => s + (r.impressions ?? 0), 0);
    const hasAnyImp = filteredAgg.some((r) => r.impressions !== null);
    const aggClicks = filteredAgg.reduce((s, r) => s + (r.clicks ?? 0), 0);
    const hasAnyClicks = filteredAgg.some((r) => r.clicks !== null);
    const aggReach = filteredAgg.reduce((s, r) => s + (r.reported_reach ?? 0), 0);
    const aggAtt = filteredAgg.reduce((s, r) => s + (r.new_verified_attendees ?? 0), 0);
    const hasAnyAtt = filteredAgg.some((r) => r.new_verified_attendees !== null);
    const latestConfMap = new Map<string, { date: string; count: number }>();
    for (const r of filteredAgg) {
      if (r.confirmed_count_eod !== null) {
        const prev = latestConfMap.get(r.campaign_id);
        if (!prev || r.reporting_date >= prev.date) {
          latestConfMap.set(r.campaign_id, { date: r.reporting_date, count: r.confirmed_count_eod });
        }
      }
    }
    const aggConfirmed = Array.from(latestConfMap.values()).reduce((s, v) => s + v.count, 0);

    const campaignById = new Map(active.campaigns.map((c) => [c.campaign_id, c]));
    const groupsMap = new Map<
      string,
      {
        key: string;
        spendInr: number;
        hasSpend: boolean;
        leads: number;
        hasLeads: boolean;
        registrations: number;
        hasRegs: boolean;
        impressions: number;
        hasImp: boolean;
        clicks: number;
        hasClicks: boolean;
        reportedReachSum: number;
        latestConfirmed: number;
        verifiedAttendees: number | null;
      }
    >();

    for (const r of filteredAgg) {
      const camp = campaignById.get(r.campaign_id);
      const key =
        groupBy === 'date'
          ? r.reporting_date
          : groupBy === 'week'
          ? getMondayKey(r.reporting_date)
          : groupBy === 'channel'
          ? camp?.channel ?? r.campaign_id
          : groupBy === 'none'
          ? 'all'
          : `${r.campaign_id} (${camp?.campaign_name ?? r.campaign_id})`;
      const cur = groupsMap.get(key) ?? {
        key,
        spendInr: 0,
        hasSpend: false,
        leads: 0,
        hasLeads: false,
        registrations: 0,
        hasRegs: false,
        impressions: 0,
        hasImp: false,
        clicks: 0,
        hasClicks: false,
        reportedReachSum: 0,
        latestConfirmed: 0,
        verifiedAttendees: null,
      };
      if (r.net_spend_inr !== null) {
        cur.hasSpend = true;
        cur.spendInr += r.net_spend_inr;
      }
      if (r.new_leads !== null) {
        cur.hasLeads = true;
        cur.leads += r.new_leads;
      }
      if (r.new_registrations !== null) {
        cur.hasRegs = true;
        cur.registrations += r.new_registrations;
      }
      if (r.impressions !== null) {
        cur.hasImp = true;
        cur.impressions += r.impressions;
      }
      if (r.clicks !== null) {
        cur.hasClicks = true;
        cur.clicks += r.clicks;
      }
      cur.reportedReachSum += r.reported_reach ?? 0;
      if (r.new_verified_attendees !== null) {
        cur.verifiedAttendees = (cur.verifiedAttendees ?? 0) + r.new_verified_attendees;
      }
      groupsMap.set(key, cur);
    }

    const groups = Array.from(groupsMap.values()).map((g) => ({
      key: g.key,
      spendInr: g.spendInr,
      leads: g.hasLeads ? g.leads : null,
      registrations: g.hasRegs ? g.registrations : null,
      impressions: g.hasImp ? g.impressions : null,
      clicks: g.hasClicks ? g.clicks : null,
      reportedReachSum: g.reportedReachSum,
      latestConfirmed: g.latestConfirmed,
      verifiedAttendees: g.verifiedAttendees,
      cprInr: g.hasSpend && g.hasRegs && g.registrations > 0 ? round2(g.spendInr / g.registrations) : null,
      cplInr: g.hasSpend && g.hasLeads && g.leads > 0 ? round2(g.spendInr / g.leads) : null,
      ctrPct: g.hasClicks && g.hasImp && g.impressions > 0 ? round2((g.clicks / g.impressions) * 100) : null,
      leadToRegPct:
        g.hasRegs && g.hasLeads && g.leads > 0 ? round2((g.registrations / g.leads) * 100) : null,
      rateUnavailableReasons: {
        ctrPct: !g.hasClicks
          ? 'Clicks not recorded.'
          : !g.hasImp || g.impressions <= 0
          ? 'Impressions missing or zero.'
          : null,
        leadToRegPct: !g.hasRegs
          ? 'Registrations not recorded.'
          : !g.hasLeads || g.leads <= 0
          ? 'Identified leads missing or zero.'
          : null,
        cprInr: !g.hasSpend
          ? 'Spend not recorded.'
          : !g.hasRegs || g.registrations <= 0
          ? 'Registrations missing or zero.'
          : null,
        cplInr: !g.hasSpend
          ? 'Spend not recorded.'
          : !g.hasLeads || g.leads <= 0
          ? 'Identified leads missing or zero.'
          : null,
      },
    }));

    return {
      ok: true,
      data: {
        scope: 'active',
        datasetId: dataset.datasetId,
        eventName: active.eventName,
        provenance: active.provenance,
        isSimulated: active.isSimulated,
        timezone: tz,
        asOfDate,
        eventStage: overview.eventStage,
        granularity: hasGranularPeople ? 'mixed_or_granular' : 'aggregate_only',
        personLevelSupported: hasGranularPeople,
        limitation:
          asksPersonLevel && !hasGranularPeople
            ? 'Selected active campaign records are stored at aggregate daily campaign grain only. Person-level deduplication, individual attendee identities, waitlist >7d duration, and gate-attempt breakdowns are unavailable until granular person/check-in records exist.'
            : !hasGranularPeople
            ? 'Active campaign records are aggregate daily summaries (not deduplicated across campaigns/people).'
            : null,
        aggregates: {
          observationRows: filteredAgg.length,
          netSpendInr: aggSpend,
          identifiedLeads: hasAnyLeads ? aggLeads : null,
          registrations: hasAnyRegs ? aggRegs : null,
          latestConfirmedSnapshotSum: aggConfirmed,
          verifiedAttendees: hasAnyAtt ? aggAtt : null,
          impressions: hasAnyImp ? aggImp : null,
          clicks: hasAnyClicks ? aggClicks : null,
          reportedReachSum: aggReach,
          reportedReachCaveat: 'Reported reach is summed daily aggregate, not globally deduplicated.',
          cprInr: hasAnySpend && hasAnyRegs && aggRegs > 0 ? round2(aggSpend / aggRegs) : null,
          cplInr: hasAnySpend && hasAnyLeads && aggLeads > 0 ? round2(aggSpend / aggLeads) : null,
          ctrPct:
            hasAnyClicks && hasAnyImp && aggImp > 0 ? round2((aggClicks / aggImp) * 100) : null,
          leadToRegPct:
            hasAnyRegs && hasAnyLeads && aggLeads > 0 ? round2((aggRegs / aggLeads) * 100) : null,
          cpaInr:
            hasAnySpend && hasAnyAtt && aggAtt > 0
              ? round2(aggSpend / aggAtt)
              : null,
          rateUnavailableReasons: {
            ctrPct: !hasAnyClicks
              ? 'Clicks not recorded.'
              : !hasAnyImp || aggImp <= 0
              ? 'Impressions missing or zero.'
              : null,
            leadToRegPct: !hasAnyRegs
              ? 'Registrations not recorded.'
              : !hasAnyLeads || aggLeads <= 0
              ? 'Identified leads missing or zero.'
              : null,
            cprInr: !hasAnySpend
              ? 'Spend not recorded.'
              : !hasAnyRegs || aggRegs <= 0
              ? 'Registrations missing or zero.'
              : null,
            cplInr: !hasAnySpend
              ? 'Spend not recorded.'
              : !hasAnyLeads || aggLeads <= 0
              ? 'Identified leads missing or zero.'
              : null,
            cpaInr: !hasAnySpend
              ? 'Spend not recorded.'
              : !hasAnyAtt || aggAtt <= 0
              ? 'Verified attendees not recorded or zero.'
              : null,
          },
        },
        groups: groups.slice(0, 50),
        campaignsOverview: overview.rows.filter(
          (r) => !((channelArg || campaignIdArg) && !chRes.matchingCampaignIds.has(r.campaignId))
        ),
      },
      sources: [
        `${active.eventName} · Active Campaigns (${active.provenance}, as of ${asOfDate})`,
      ],
      summary: `Queried active campaign records (${filteredAgg.length} observations, ₹${Math.round(
        aggSpend
      ).toLocaleString('en-US')} spend, ${aggRegs} registrations).`,
    };
  }

  // Historical workbook scope (all 9 sheets)
  const tz = dataset.event.timezone || 'Asia/Kolkata';
  const historyEnd = extractLocalDateInTimeZone(dataset.event.history_end, tz);
  const historyStart = extractLocalDateInTimeZone(dataset.event.history_start, tz);
  const requestedAsOf =
    typeof args.asOfDate === 'string' && isValidYmdDate(args.asOfDate)
      ? args.asOfDate
      : snapshot.asOfDateByDatasetId[dataset.datasetId] &&
        dataset.datasetId === snapshot.activeDatasetId
      ? snapshot.asOfDateByDatasetId[dataset.datasetId]
      : historyEnd;

  const asOfDate = requestedAsOf > historyEnd ? historyEnd : requestedAsOf;
  const cutoffIso = parseTimestampInTimeZone(asOfDate, tz, true);
  const cutoffMs = cutoffIso ? Date.parse(cutoffIso) : Date.parse(dataset.event.history_end);

  const channelArg = typeof args.channel === 'string' ? args.channel : undefined;
  const campaignIdArg = typeof args.campaignId === 'string' ? args.campaignId : undefined;
  const chRes = resolveChannelFilter(dataset.campaigns, channelArg, campaignIdArg);
  if (chRes.error) {
    return {
      ok: false,
      data: { error: chRes.error },
      sources: [],
      summary: chRes.error,
    };
  }
  const hasCampFilter = Boolean(channelArg || campaignIdArg);
  const campaignById = new Map(dataset.campaigns.map((c) => [c.campaign_id, c]));

  const startDate = typeof args.startDate === 'string' ? args.startDate : undefined;
  const endDate = typeof args.endDate === 'string' ? args.endDate : undefined;
  const firstSeenStartDate =
    typeof args.firstSeenStartDate === 'string' ? args.firstSeenStartDate : undefined;
  const firstSeenEndDate =
    typeof args.firstSeenEndDate === 'string' ? args.firstSeenEndDate : undefined;
  const registeredStartDate =
    typeof args.registeredStartDate === 'string' ? args.registeredStartDate : undefined;
  const registeredEndDate =
    typeof args.registeredEndDate === 'string' ? args.registeredEndDate : undefined;
  const verifiedStartDate =
    typeof args.verifiedStartDate === 'string' ? args.verifiedStartDate : undefined;
  const verifiedEndDate =
    typeof args.verifiedEndDate === 'string' ? args.verifiedEndDate : undefined;

  const personTypeFilter =
    typeof args.personType === 'string' ? args.personType.trim().toLowerCase() : 'external';
  const firstAttributedOnly =
    typeof args.firstAttributedOnly === 'boolean' ? args.firstAttributedOnly : true;
  const walkInOnly = args.walkInOnly === true;
  const latestStatusFilter =
    typeof args.latestStatus === 'string' ? args.latestStatus.trim().toLowerCase() : undefined;
  const verifiedAdmittedFilter =
    typeof args.verifiedAdmitted === 'boolean' ? args.verifiedAdmitted : undefined;
  const hasUnresolvedAttemptFilter =
    typeof args.hasUnresolvedAttempt === 'boolean' ? args.hasUnresolvedAttempt : undefined;
  const checkInResultFilter =
    typeof args.checkInResult === 'string' ? args.checkInResult.trim().toLowerCase() : undefined;
  const checkInSourceFilter =
    typeof args.checkInSource === 'string' ? args.checkInSource.trim().toLowerCase() : undefined;
  const engagementEventTypeFilter =
    typeof args.engagementEventType === 'string'
      ? args.engagementEventType.trim().toLowerCase()
      : undefined;

  const inWindow = (dateStr: string, winStart?: string, winEnd?: string): boolean => {
    if (dateStr > asOfDate) return false;
    if (startDate && dateStr < startDate) return false;
    if (endDate && dateStr > endDate) return false;
    if (winStart && dateStr < winStart) return false;
    if (winEnd && dateStr > winEnd) return false;
    return true;
  };

  // 1. Targets effective <= cutoffMs
  const effectiveTargets = dataset.targets
    .filter((t) => {
      const ms = Date.parse(t.effective_at);
      return Number.isFinite(ms) && ms <= cutoffMs;
    })
    .sort((a, b) => Date.parse(a.effective_at) - Date.parse(b.effective_at));
  const activeTarget: TargetRecord | null =
    typeof args.targetVersion === 'string'
      ? effectiveTargets.find((t) => t.target_version === args.targetVersion) ?? null
      : effectiveTargets[effectiveTargets.length - 1] ?? null;

  // 2. Daily Marketing filtered
  const dailyFiltered = dataset.dailyMarketing.filter((d) => {
    if (!inWindow(d.activity_date)) return false;
    if (hasCampFilter && !chRes.matchingCampaignIds.has(d.campaign_id)) return false;
    return true;
  });

  // 3. People filtered <= cutoffMs
  const allExternalById = new Map<string, (typeof dataset.people)[number]>();
  const matchedPeopleById = new Map<string, (typeof dataset.people)[number]>();

  for (const p of dataset.people) {
    const ms = Date.parse(p.first_seen_at);
    if (!Number.isFinite(ms) || ms > cutoffMs) continue;
    const pType = p.person_type.trim().toLowerCase();
    if (pType === 'external') {
      allExternalById.set(p.person_id, p);
    }
    if (personTypeFilter !== 'all' && pType !== personTypeFilter) continue;

    const seenDate = extractLocalDateInTimeZone(p.first_seen_at, tz);
    if (firstSeenStartDate && seenDate < firstSeenStartDate) continue;
    if (firstSeenEndDate && seenDate > firstSeenEndDate) continue;
    if (!firstSeenStartDate && !firstSeenEndDate) {
      if (startDate && seenDate < startDate) continue;
      if (endDate && seenDate > endDate) continue;
    }

    if (walkInOnly) {
      if (p.first_campaign_id !== null && p.first_touch_source.toLowerCase() !== 'walk-in') {
        continue;
      }
    }
    if (hasCampFilter) {
      if (firstAttributedOnly) {
        if (!p.first_campaign_id || !chRes.matchingCampaignIds.has(p.first_campaign_id)) {
          continue;
        }
      }
    }
    matchedPeopleById.set(p.person_id, p);
  }

  // 4. Registrations & Registration History <= cutoffMs
  const regsByPerson = new Map<string, typeof dataset.registrations>();
  const eligibleRegIds = new Set<string>();
  const firstRegDateByPerson = new Map<string, string>();

  for (const r of dataset.registrations) {
    const ms = Date.parse(r.registered_at);
    if (!Number.isFinite(ms) || ms > cutoffMs) continue;
    if (!matchedPeopleById.has(r.person_id)) continue;
    const regDate = extractLocalDateInTimeZone(r.registered_at, tz);
    if (registeredStartDate && regDate < registeredStartDate) continue;
    if (registeredEndDate && regDate > registeredEndDate) continue;
    if (hasCampFilter && !firstAttributedOnly) {
      const person = matchedPeopleById.get(r.person_id)!;
      const cid = r.campaign_id ?? person.first_campaign_id ?? '';
      if (!chRes.matchingCampaignIds.has(cid)) continue;
    }
    eligibleRegIds.add(r.registration_id);
    if (!regsByPerson.has(r.person_id)) regsByPerson.set(r.person_id, []);
    regsByPerson.get(r.person_id)!.push(r);
    const prev = firstRegDateByPerson.get(r.person_id);
    if (!prev || regDate < prev) firstRegDateByPerson.set(r.person_id, regDate);
  }

  const latestStatusByRegId = new Map<
    string,
    { status: string; effectiveMs: number; seq: number }
  >();
  dataset.registrationHistory.forEach((h, idx) => {
    const ms = Date.parse(h.effective_at);
    if (!Number.isFinite(ms) || ms > cutoffMs) return;
    if (!eligibleRegIds.has(h.registration_id)) return;
    const st = h.status.trim().toLowerCase();
    const prev = latestStatusByRegId.get(h.registration_id);
    if (!prev || ms > prev.effectiveMs || (ms === prev.effectiveMs && idx > prev.seq)) {
      latestStatusByRegId.set(h.registration_id, { status: st, effectiveMs: ms, seq: idx });
    }
  });

  const resolvedStatusByPerson = new Map<
    string,
    { status: string; effectiveMs: number }
  >();
  for (const [pid, regList] of regsByPerson.entries()) {
    const entries = regList.map((reg) => {
      const res = latestStatusByRegId.get(reg.registration_id);
      return res
        ? { status: res.status, effectiveMs: res.effectiveMs }
        : { status: 'interested', effectiveMs: Date.parse(reg.registered_at) };
    });
    const pick = (s: string) =>
      entries.filter((e) => e.status === s).sort((a, b) => b.effectiveMs - a.effectiveMs)[0];
    const chosen =
      pick('confirmed') ??
      pick('waitlisted') ??
      pick('interested') ??
      entries.filter((e) => e.status !== 'cancelled').sort((a, b) => b.effectiveMs - a.effectiveMs)[0] ??
      pick('cancelled');
    if (chosen) {
      resolvedStatusByPerson.set(pid, chosen);
    }
  }

  // 5. Check-ins <= cutoffMs
  const verifiedPeople = new Set<string>();
  const verifiedInWindowPeople = new Set<string>();
  const attemptedPeople = new Set<string>();
  const deniedPeople = new Set<string>();
  const checkInsMatched: typeof dataset.checkIns = [];

  for (const c of dataset.checkIns) {
    const ms = Date.parse(c.occurred_at);
    if (!Number.isFinite(ms) || ms > cutoffMs) continue;
    if (!matchedPeopleById.has(c.person_id)) continue;
    const chkDate = extractLocalDateInTimeZone(c.occurred_at, tz);
    const res = c.result.trim().toLowerCase();
    const ver = c.verification.trim().toLowerCase();
    const src = c.source.trim().toLowerCase();

    attemptedPeople.add(c.person_id);
    if (res === 'denied') deniedPeople.add(c.person_id);
    if (res === 'admitted' && ver === 'verified') {
      verifiedPeople.add(c.person_id);
      if (
        (!verifiedStartDate || chkDate >= verifiedStartDate) &&
        (!verifiedEndDate || chkDate <= verifiedEndDate)
      ) {
        verifiedInWindowPeople.add(c.person_id);
      }
    }

    if (checkInResultFilter && res !== checkInResultFilter) continue;
    if (checkInSourceFilter && !src.includes(checkInSourceFilter)) continue;
    if (verifiedStartDate && chkDate < verifiedStartDate) continue;
    if (verifiedEndDate && chkDate > verifiedEndDate) continue;
    checkInsMatched.push(c);
  }

  // 6. Engagement <= cutoffMs
  const engagementMatched = dataset.engagement.filter((e) => {
    const ms = Date.parse(e.occurred_at);
    if (!Number.isFinite(ms) || ms > cutoffMs) return false;
    if (!matchedPeopleById.has(e.person_id)) return false;
    const d = extractLocalDateInTimeZone(e.occurred_at, tz);
    if (startDate && d < startDate) return false;
    if (endDate && d > endDate) return false;
    if (engagementEventTypeFilter && e.event_type.trim().toLowerCase() !== engagementEventTypeFilter) {
      return false;
    }
    return true;
  });

  // 7. Apply cohort-level filters across matched people
  const cohortPeople = new Set<string>();
  for (const [pid] of matchedPeopleById.entries()) {
    if ((registeredStartDate || registeredEndDate) && !regsByPerson.has(pid)) continue;
    if (latestStatusFilter && latestStatusFilter !== 'any') {
      const st = resolvedStatusByPerson.get(pid)?.status;
      if (st !== latestStatusFilter) continue;
    }
    if (verifiedAdmittedFilter === true) {
      const checkSet =
        verifiedStartDate || verifiedEndDate ? verifiedInWindowPeople : verifiedPeople;
      if (!checkSet.has(pid)) continue;
    } else if (verifiedAdmittedFilter === false) {
      if (verifiedPeople.has(pid)) continue;
    }
    if (hasUnresolvedAttemptFilter === true) {
      const st = resolvedStatusByPerson.get(pid)?.status;
      if (st !== 'confirmed' || verifiedPeople.has(pid) || !attemptedPeople.has(pid)) continue;
    } else if (hasUnresolvedAttemptFilter === false) {
      if (attemptedPeople.has(pid) && !verifiedPeople.has(pid)) continue;
    }
    if (engagementEventTypeFilter) {
      const hasEng = engagementMatched.some((e) => e.person_id === pid);
      if (!hasEng) continue;
    }
    cohortPeople.add(pid);
  }

  // Compute aggregates on cohortPeople + dailyFiltered
  const netSpendInr = dailyFiltered.reduce((s, d) => s + d.marketing_spend_inr, 0);
  const impressions = dailyFiltered.reduce((s, d) => s + d.impressions, 0);
  const clicks = dailyFiltered.reduce((s, d) => s + d.clicks, 0);
  const reportedReachSum = dailyFiltered.reduce((s, d) => s + d.reported_reach, 0);
  const landingPageSessions = dailyFiltered.reduce((s, d) => s + d.landing_page_sessions, 0);
  const registrationStarts = dailyFiltered.reduce((s, d) => s + d.registration_starts, 0);

  let registeredPeopleCount = 0;
  let confirmedCount = 0;
  let waitlistedCount = 0;
  let waitlistedOlderThan7Days = 0;
  let cancelledCount = 0;
  let interestedCount = 0;
  let verifiedCohortCount = 0;
  let unresolvedAttemptConfirmedCount = 0;

  for (const pid of cohortPeople) {
    if (regsByPerson.has(pid)) {
      registeredPeopleCount += 1;
      const st = resolvedStatusByPerson.get(pid);
      if (st?.status === 'confirmed') {
        confirmedCount += 1;
        if (!verifiedPeople.has(pid) && attemptedPeople.has(pid)) {
          unresolvedAttemptConfirmedCount += 1;
        }
      } else if (st?.status === 'waitlisted') {
        waitlistedCount += 1;
        if (Number.isFinite(st.effectiveMs) && cutoffMs - st.effectiveMs > 7 * DAY_MS) {
          waitlistedOlderThan7Days += 1;
        }
      } else if (st?.status === 'cancelled') {
        cancelledCount += 1;
      } else if (st?.status === 'interested') {
        interestedCount += 1;
      }
    }
    if (
      (verifiedStartDate || verifiedEndDate ? verifiedInWindowPeople : verifiedPeople).has(pid)
    ) {
      verifiedCohortCount += 1;
    }
  }

  // Grouping
  const groupBy = typeof args.groupBy === 'string' ? args.groupBy : 'none';
  const orderBy = typeof args.orderBy === 'string' ? args.orderBy : 'key';
  const orderDir = args.orderDir === 'desc' ? 'desc' : 'asc';
  const limit = Math.max(1, Math.min(50, Number(args.limit) || 25));

  interface GroupBucket {
    key: string;
    distinctPeopleCount: number;
    distinctRegisteredCount: number;
    confirmedCount: number;
    waitlistedCount: number;
    verifiedAttendeesCount: number;
    unresolvedAttemptConfirmedCount: number;
    netSpendInr: number;
    impressions: number;
    clicks: number;
    engagementEventsCount: number;
    checkInRowsCount: number;
  }

  const buckets = new Map<string, GroupBucket>();
  const ensureBucket = (key: string): GroupBucket => {
    let b = buckets.get(key);
    if (!b) {
      b = {
        key,
        distinctPeopleCount: 0,
        distinctRegisteredCount: 0,
        confirmedCount: 0,
        waitlistedCount: 0,
        verifiedAttendeesCount: 0,
        unresolvedAttemptConfirmedCount: 0,
        netSpendInr: 0,
        impressions: 0,
        clicks: 0,
        engagementEventsCount: 0,
        checkInRowsCount: 0,
      };
      buckets.set(key, b);
    }
    return b;
  };

  if (groupBy === 'channel' || groupBy === 'campaign' || groupBy === 'first_touch_source' || groupBy === 'latest_status') {
    for (const pid of cohortPeople) {
      const p = matchedPeopleById.get(pid)!;
      const camp = p.first_campaign_id ? campaignById.get(p.first_campaign_id) : undefined;
      let key = 'Unlinked / Walk-in';
      if (groupBy === 'channel') key = camp?.channel ?? 'Walk-in / Unattributed';
      else if (groupBy === 'campaign') {
        key = camp ? `${camp.campaign_id} (${camp.campaign_name})` : 'Walk-in / Unattributed';
      } else if (groupBy === 'first_touch_source') {
        key = p.first_touch_source || 'unknown';
      } else if (groupBy === 'latest_status') {
        key = resolvedStatusByPerson.get(pid)?.status ?? 'unregistered';
      }
      const b = ensureBucket(key);
      b.distinctPeopleCount += 1;
      if (regsByPerson.has(pid)) b.distinctRegisteredCount += 1;
      const st = resolvedStatusByPerson.get(pid)?.status;
      if (st === 'confirmed') {
        b.confirmedCount += 1;
        if (!verifiedPeople.has(pid) && attemptedPeople.has(pid)) {
          b.unresolvedAttemptConfirmedCount += 1;
        }
      } else if (st === 'waitlisted') {
        b.waitlistedCount += 1;
      }
      if ((verifiedStartDate || verifiedEndDate ? verifiedInWindowPeople : verifiedPeople).has(pid)) {
        b.verifiedAttendeesCount += 1;
      }
    }
    if (groupBy === 'channel' || groupBy === 'campaign') {
      for (const d of dailyFiltered) {
        const camp = campaignById.get(d.campaign_id);
        const key =
          groupBy === 'channel'
            ? camp?.channel ?? d.campaign_id
            : camp
            ? `${camp.campaign_id} (${camp.campaign_name})`
            : d.campaign_id;
        const b = ensureBucket(key);
        b.netSpendInr += d.marketing_spend_inr;
        b.impressions += d.impressions;
        b.clicks += d.clicks;
      }
    }
  } else if (groupBy === 'date' || groupBy === 'week') {
    for (const d of dailyFiltered) {
      const key = groupBy === 'date' ? d.activity_date : getMondayKey(d.activity_date);
      const b = ensureBucket(key);
      b.netSpendInr += d.marketing_spend_inr;
      b.impressions += d.impressions;
      b.clicks += d.clicks;
    }
    for (const pid of cohortPeople) {
      const p = matchedPeopleById.get(pid)!;
      const seenDate = extractLocalDateInTimeZone(p.first_seen_at, tz);
      const seenKey = groupBy === 'date' ? seenDate : getMondayKey(seenDate);
      ensureBucket(seenKey).distinctPeopleCount += 1;
      const regDate = firstRegDateByPerson.get(pid);
      if (regDate) {
        const regKey = groupBy === 'date' ? regDate : getMondayKey(regDate);
        ensureBucket(regKey).distinctRegisteredCount += 1;
      }
    }
  } else if (groupBy === 'check_in_result' || groupBy === 'check_in_source') {
    const seenByGroup = new Map<string, Set<string>>();
    for (const c of checkInsMatched) {
      if (!cohortPeople.has(c.person_id)) continue;
      const key =
        groupBy === 'check_in_result'
          ? `${c.result} (${c.verification})`
          : c.source || 'unknown';
      const b = ensureBucket(key);
      b.checkInRowsCount += 1;
      if (!seenByGroup.has(key)) seenByGroup.set(key, new Set());
      if (!seenByGroup.get(key)!.has(c.person_id)) {
        seenByGroup.get(key)!.add(c.person_id);
        b.distinctPeopleCount += 1;
        if (
          c.result.trim().toLowerCase() === 'admitted' &&
          c.verification.trim().toLowerCase() === 'verified'
        ) {
          b.verifiedAttendeesCount += 1;
        }
      }
    }
  } else if (groupBy === 'engagement_event_type') {
    const seenByGroup = new Map<string, Set<string>>();
    for (const e of engagementMatched) {
      if (!cohortPeople.has(e.person_id)) continue;
      const key = e.event_type || 'unknown';
      const b = ensureBucket(key);
      b.engagementEventsCount += 1;
      if (!seenByGroup.has(key)) seenByGroup.set(key, new Set());
      if (!seenByGroup.get(key)!.has(e.person_id)) {
        seenByGroup.get(key)!.add(e.person_id);
        b.distinctPeopleCount += 1;
      }
    }
  }

  const groupRows = Array.from(buckets.values())
    .map((b) => ({
      ...b,
      cpaInr:
        b.verifiedAttendeesCount > 0 ? round2(b.netSpendInr / b.verifiedAttendeesCount) : null,
      cprInr:
        b.distinctRegisteredCount > 0
          ? round2(b.netSpendInr / b.distinctRegisteredCount)
          : null,
      ctrPct: b.impressions > 0 ? round2((b.clicks / b.impressions) * 100) : null,
    }))
    .sort((a, b) => {
      if (orderBy === 'key') {
        return orderDir === 'asc' ? a.key.localeCompare(b.key) : b.key.localeCompare(a.key);
      }
      const va = Number((a as Record<string, unknown>)[orderBy] ?? 0);
      const vb = Number((b as Record<string, unknown>)[orderBy] ?? 0);
      return orderDir === 'asc' ? va - vb : vb - va;
    })
    .slice(0, limit);

  return {
    ok: true,
    data: {
      scope: 'historical',
      datasetId: dataset.datasetId,
      eventName: dataset.event.event_name,
      provenance: dataset.provenance,
      ...(getDatasetProvenanceNote(dataset.provenance)
        ? { provenanceNote: getDatasetProvenanceNote(dataset.provenance) }
        : {}),
      timezone: tz,
      historyStart,
      historyEnd,
      asOfDate,
      eventStage: detectEventStage(
        asOfDate,
        extractLocalDateInTimeZone(dataset.event.event_starts_at, tz),
        extractLocalDateInTimeZone(dataset.event.event_ends_at, tz)
      ),
      filtersApplied: {
        channel: chRes.resolvedChannel,
        campaignId: campaignIdArg ?? null,
        personType: personTypeFilter,
        firstAttributedOnly,
        startDate: startDate ?? null,
        endDate: endDate ?? null,
        firstSeenStartDate: firstSeenStartDate ?? null,
        firstSeenEndDate: firstSeenEndDate ?? null,
        registeredStartDate: registeredStartDate ?? null,
        registeredEndDate: registeredEndDate ?? null,
        verifiedStartDate: verifiedStartDate ?? null,
        verifiedEndDate: verifiedEndDate ?? null,
        latestStatus: latestStatusFilter ?? null,
        verifiedAdmitted: verifiedAdmittedFilter ?? null,
        hasUnresolvedAttempt: hasUnresolvedAttemptFilter ?? null,
        walkInOnly,
        checkInResult: checkInResultFilter ?? null,
        checkInSource: checkInSourceFilter ?? null,
        engagementEventType: engagementEventTypeFilter ?? null,
      },
      activeTargetAsOfCutoff: activeTarget
        ? {
            targetVersion: activeTarget.target_version,
            effectiveAt: extractLocalDateInTimeZone(activeTarget.effective_at, tz),
            identifiedExternalPeopleGoal: activeTarget.identified_external_people_goal,
            registrationGoal: activeTarget.registration_goal,
            uniqueExternalVisitorsGoal: activeTarget.unique_external_visitors_goal,
            marketingBudgetInr: activeTarget.marketing_budget_inr,
          }
        : null,
      aggregates: {
        distinctMatchedPeople: cohortPeople.size,
        distinctRegisteredPeople: registeredPeopleCount,
        currentlyConfirmedPeople: confirmedCount,
        currentlyWaitlistedPeople: waitlistedCount,
        waitlistedOlderThan7Days,
        currentlyCancelledPeople: cancelledCount,
        currentlyInterestedPeople: interestedCount,
        verifiedAttendees: verifiedCohortCount,
        unresolvedAttemptConfirmedCount,
        netSpendInr,
        impressions,
        clicks,
        reportedReachSum,
        landingPageSessions,
        registrationStarts,
        engagementEventsCount: engagementMatched.filter((e) => cohortPeople.has(e.person_id)).length,
        checkInRowsMatched: checkInsMatched.filter((c) => cohortPeople.has(c.person_id)).length,
        ctrPct: impressions > 0 ? round2((clicks / impressions) * 100) : null,
        cplInr: cohortPeople.size > 0 ? round2(netSpendInr / cohortPeople.size) : null,
        cprInr: registeredPeopleCount > 0 ? round2(netSpendInr / registeredPeopleCount) : null,
        cpaInr: verifiedCohortCount > 0 ? round2(netSpendInr / verifiedCohortCount) : null,
      },
      groupedResults: groupRows,
      notes: [
        'All people/registration/check-in counts are deduplicated by distinct person_id.',
        'Net spend includes negative posted credit adjustments.',
        'Reported reach is summed daily platform reach (not globally deduplicated).',
      ],
    },
    sources: [
      `${dataset.event.event_name} workbook (${formatSourceProvenanceTag(
        dataset.provenance
      )}, cutoff ${asOfDate}${
        chRes.resolvedChannel ? `, channel: ${chRes.resolvedChannel}` : ''
      })`,
    ],
    summary: `Queried ${dataset.event.event_name} (${asOfDate}): ${cohortPeople.size} distinct people, ${registeredPeopleCount} registered, ${verifiedCohortCount} verified attendees, ₹${Math.round(
      netSpendInr
    ).toLocaleString('en-US')} net spend.`,
  };
}

// ---------- Tool 3: calculate_kpi_funnel ----------

function execCalculateKpiFunnel(
  args: Record<string, unknown>,
  snapshot: CopilotWorkspaceSnapshot
): CopilotToolExecutionResult {
  const requestedDatasetId = typeof args.datasetId === 'string' ? args.datasetId : undefined;
  const resolved = resolveDatasetFromSnapshot(snapshot, requestedDatasetId);
  if (!resolved.dataset) {
    return {
      ok: false,
      data: { error: resolved.error },
      sources: [],
      summary: resolved.error ?? 'Unknown dataset',
    };
  }
  const dataset = resolved.dataset;
  const scopeRaw = typeof args.scope === 'string' ? args.scope.toLowerCase() : 'auto';
  const scope: 'historical' | 'active' =
    scopeRaw === 'active'
      ? 'active'
      : scopeRaw === 'historical'
      ? 'historical'
      : snapshot.datasetMode === 'historical_2025'
      ? 'historical'
      : 'historical';

  if (scope === 'active') {
    const active = snapshot.activeCampaignsByDatasetId[dataset.datasetId];
    if (!active) {
      return {
        ok: false,
        data: { error: `No active campaign dataset for "${dataset.datasetId}".` },
        sources: [],
        summary: 'No active campaign dataset found.',
      };
    }
    const benchmark = resolveBenchmarkForDataset(snapshot, dataset);
    const channelArg = typeof args.channel === 'string' ? args.channel : null;
    const asOfDate = typeof args.asOfDate === 'string' ? args.asOfDate : undefined;
    const overview = computeActiveCampaignOverview(active, {
      asOfDate,
      selectedChannel: channelArg,
      simulatorChannelBudgets: snapshot.channelBudgets,
      simulatorChannels: benchmark.channels,
    });
    const insights = computeActiveInsights(overview);

    return {
      ok: true,
      data: {
        scope: 'active',
        datasetId: dataset.datasetId,
        eventName: overview.eventName,
        provenance: overview.provenance,
        isSimulated: overview.isSimulated,
        asOfDate: overview.asOfDate,
        eventStage: overview.eventStage,
        planningReference: active.planningReference,
        totals: {
          plannedBudgetInr: overview.totals.plannedBudgetInr,
          actualSpendInr: overview.totals.actualSpendInr,
          remainingBudgetInr: overview.totals.remainingBudgetInr,
          isOverspent: overview.totals.isOverspent,
          identifiedLeads: overview.totals.identifiedLeads,
          registrations: overview.totals.registrations,
          currentConfirmed: overview.totals.currentConfirmed,
          verifiedAttendees: overview.totals.verifiedAttendees,
          impressions: overview.totals.impressions,
          clicks: overview.totals.clicks,
          ctrPct: roundDisplay(overview.totals.ctrPct.value, 2),
          cplInr: roundDisplay(overview.totals.cplInr.value, 2),
          cprInr: roundDisplay(overview.totals.cprInr.value, 2),
          cpaInr: roundDisplay(overview.totals.cpaInr.value, 2),
          leadToRegPct: roundDisplay(overview.totals.leadToRegPct.value, 2),
          rateUnavailableReasons: {
            ctrPct: overview.totals.ctrPct.reason,
            cplInr: overview.totals.cplInr.reason,
            cprInr: overview.totals.cprInr.reason,
            cpaInr: overview.totals.cpaInr.reason,
            leadToRegPct: overview.totals.leadToRegPct.reason,
          },
          registrationTargetTotal: overview.totals.registrationTargetTotal,
          attendanceTargetTotal: overview.totals.attendanceTargetTotal,
        },
        channels: overview.channels.map((c) => ({
          channelName: c.channelName,
          campaignCount: c.campaignCount,
          plannedBudgetInr: c.plannedBudgetInr,
          actualSpendInr: c.actualSpendInr,
          identifiedLeads: c.identifiedLeads,
          registrations: c.registrations,
          currentConfirmed: c.currentConfirmed,
          verifiedAttendees: c.verifiedAttendees,
          cprInr: roundDisplay(c.cprInr.value, 2),
          cplInr: roundDisplay(c.cplInr.value, 2),
          cpaInr: roundDisplay(c.cpaInr.value, 2),
          ctrPct: roundDisplay(c.ctrPct.value, 2),
          rateUnavailableReasons: {
            cprInr: c.cprInr.reason,
            cplInr: c.cplInr.reason,
            cpaInr: c.cpaInr.reason,
            ctrPct: c.ctrPct.reason,
          },
        })),
        campaigns: overview.rows.map((r) => ({
          campaignId: r.campaignId,
          campaignName: r.campaignName,
          channel: r.channel,
          status: r.status,
          ownerName: r.ownerName,
          sourceGrain: r.sourceGrain,
          actualSpendInr: r.actualSpendInr,
          plannedBudgetInr: r.plannedBudgetInr,
          identifiedLeads: r.identifiedLeads,
          registrations: r.registrations,
          currentConfirmed: r.currentConfirmed,
          verifiedAttendees: r.verifiedAttendees,
          ctrPct: roundDisplay(r.ctrPct.value, 2),
          cprInr: roundDisplay(r.cprInr.value, 2),
          cpaInr: roundDisplay(r.cpaInr.value, 2),
          leadToRegPct: roundDisplay(r.leadToRegPct.value, 2),
          regToConfirmPct: roundDisplay(r.regToConfirmPct.value, 2),
          confirmToAttendPct: roundDisplay(r.confirmToAttendPct.value, 2),
          rateUnavailableReasons: {
            ctrPct: r.ctrPct.reason,
            cprInr: r.cprInr.reason,
            cpaInr: r.cpaInr.reason,
            leadToRegPct: r.leadToRegPct.reason,
            regToConfirmPct: r.regToConfirmPct.reason,
            confirmToAttendPct: r.confirmToAttendPct.reason,
          },
          limitations: r.limitations,
        })),
        insights,
      },
      sources: [`${overview.eventName} · Active Campaigns (${overview.provenance}, as of ${overview.asOfDate})`],
      summary: `Active KPIs (${overview.asOfDate}): ₹${Math.round(overview.totals.actualSpendInr).toLocaleString(
        'en-US'
      )} spend, ${overview.totals.registrations} registrations, CPR ${
        overview.totals.cprInr.value !== null ? `₹${overview.totals.cprInr.value.toFixed(2)}` : 'Unavailable'
      }.`,
    };
  }

  // Historical scope
  const tz = dataset.event.timezone || 'Asia/Kolkata';
  const defaultAsOf =
    dataset.datasetId === snapshot.activeDatasetId
      ? snapshot.asOfDateByDatasetId[dataset.datasetId]
      : extractLocalDateInTimeZone(dataset.event.history_end, tz);
  const asOfDate =
    typeof args.asOfDate === 'string' && isValidYmdDate(args.asOfDate)
      ? args.asOfDate
      : defaultAsOf;
  const channelArg = typeof args.channel === 'string' ? args.channel : null;

  const analysis = computeHistoricalOverviewAnalysis(dataset, asOfDate, channelArg);
  const insights = computeHistoricalInsights({ dataset, analysis });

  const includeWeeklyTrend = args.includeWeeklyTrend === true;
  const weeklyCpr = includeWeeklyTrend
    ? computeHistoricalTrendSeries({
        dataset,
        asOfDate: analysis.asOfDate,
        metric: 'cpr',
        granularity: 'weekly',
        mode: 'period',
        channel: analysis.selectedChannel,
      })
    : null;

  return {
    ok: true,
    data: {
      scope: 'historical',
      datasetId: analysis.datasetId,
      eventName: analysis.eventName,
      provenance: analysis.provenance,
      ...(getDatasetProvenanceNote(analysis.provenance)
        ? { provenanceNote: getDatasetProvenanceNote(analysis.provenance) }
        : {}),
      asOfDate: analysis.asOfDate,
      eventStage: analysis.eventStage,
      selectedChannel: analysis.selectedChannel ?? 'All Channels',
      headline: {
        verifiedExternalAttendance: analysis.headline.verifiedExternalAttendance,
        netMarketingSpendInr: analysis.headline.netMarketingSpendInr,
        uniqueRegistrations: analysis.headline.uniqueRegistrations,
        cpaInr: roundDisplay(analysis.headline.cpaInr.value, 2),
        cpaExact: analysis.headline.cpaInr.value,
        cpaStatus: analysis.headline.cpaInr.status,
        cpaUnavailableReason: analysis.headline.cpaInr.reason,
      },
      supporting: {
        identifiedExternalPeople: analysis.supporting.identifiedExternalPeople,
        identifiedCampaignLeads: analysis.supporting.identifiedCampaignLeads,
        unlinkedIdentifiedPeople: analysis.supporting.unlinkedIdentifiedPeople,
        currentlyConfirmed: analysis.supporting.currentlyConfirmed,
        everConfirmed: analysis.supporting.everConfirmed,
        registeredVerifiedAttendees: analysis.supporting.registeredVerifiedAttendees,
        walkInVerifiedAttendees: analysis.supporting.walkInVerifiedAttendees,
        totalEventVerifiedAttendance: analysis.supporting.totalEventVerifiedAttendance,
        campaignAttributedVerifiedAttendance:
          analysis.supporting.campaignAttributedVerifiedAttendance,
        eventNetSpendInr: analysis.supporting.eventNetSpendInr,
        campaignAttributedCpaInr:
          analysis.supporting.campaignAttributedVerifiedAttendance > 0
            ? round2(
                analysis.supporting.eventNetSpendInr /
                  analysis.supporting.campaignAttributedVerifiedAttendance
              )
            : null,
        cplInr: roundDisplay(analysis.supporting.cplInr.value, 2),
        cprInr: roundDisplay(analysis.supporting.cprInr.value, 2),
        impressions: analysis.supporting.impressions,
        clicks: analysis.supporting.clicks,
        ctrPct: roundDisplay(analysis.supporting.ctrPct.value, 2),
        leadToRegPct: roundDisplay(analysis.supporting.leadToRegPct.value, 2),
        regToConfirmPct: roundDisplay(analysis.supporting.regToConfirmPct.value, 2),
        confirmToAttendPct: roundDisplay(analysis.supporting.confirmToAttendPct.value, 2),
        leadToAttendPct: roundDisplay(analysis.supporting.leadToAttendPct.value, 2),
        internalOrStaffExcluded: analysis.supporting.internalOrStaffExcluded,
      },
      targets: {
        activeTargetVersion: analysis.targets.activeTarget?.target_version ?? null,
        activeTarget: analysis.targets.activeTarget,
        targetAvailabilityReason: analysis.targets.targetAvailabilityReason,
        budgetUtilisationPct: roundDisplay(analysis.targets.budgetUtilisationPct.value, 2),
        budgetRemainingInr: analysis.targets.budgetRemainingInr,
        comparisons: analysis.targets.comparisons.map((c) => ({
          ...c,
          attainmentPct: roundDisplay(c.attainmentPct.value, 2),
        })),
      },
      funnelStages: analysis.funnelStages.map((s) => ({
        id: s.id,
        label: s.label,
        count: s.count,
        conversionFromLeadsPct: roundDisplay(s.conversionFromLeadsPct.value, 2),
        stepConversionPct: roundDisplay(s.stepConversionPct.value, 2),
        dropOffFromPrevious: s.dropOffFromPrevious,
        note: s.note,
      })),
      leakage: analysis.leakage,
      channels: analysis.channels.map((c) => ({
        channelId: c.channelId,
        channelName: c.channelName,
        spendInr: c.spendInr,
        spendSharePct: roundDisplay(c.spendSharePct.value, 2),
        identifiedLeads: c.identifiedLeads,
        registeredPeople: c.registeredPeople,
        confirmedPeople: c.confirmedPeople,
        waitlistedPeople: c.waitlistedPeople,
        waitlistedOlderThan7Days: c.waitlistedOlderThan7Days,
        cancelledPeople: c.cancelledPeople,
        interestedPeople: c.interestedPeople,
        verifiedAttendees: c.verifiedAttendees,
        attendanceShareOfTotalPct: roundDisplay(c.attendanceShareOfTotalPct.value, 2),
        attendanceShareOfCampaignPct: roundDisplay(c.attendanceShareOfCampaignPct.value, 2),
        cpaInr: roundDisplay(c.cpaInr.value, 2),
        cpaExact: c.cpaInr.value,
        cplInr: roundDisplay(c.cplInr.value, 2),
        cprInr: roundDisplay(c.cprInr.value, 2),
        ctrPct: roundDisplay(c.ctrPct.value, 2),
        leadToRegPct: roundDisplay(c.leadToRegPct.value, 2),
        regToConfirmPct: roundDisplay(c.regToConfirmPct.value, 2),
        confirmToAttendPct: roundDisplay(c.confirmToAttendPct.value, 2),
        leadToAttendPct: roundDisplay(c.leadToAttendPct.value, 2),
        noRecordedAttempt: c.noRecordedAttempt,
        unresolvedAttempts: c.unresolvedAttempts,
      })),
      deterministicInsights: insights,
      reconciliationNotes: analysis.reconciliationNotes,
      weeklyCprPoints: weeklyCpr?.points.slice(-8) ?? undefined,
    },
    sources: [
      `${analysis.eventName} workbook (${formatSourceProvenanceTag(
        analysis.provenance
      )}, as of ${analysis.asOfDate}, scope: ${
        analysis.selectedChannel ?? 'All Channels'
      })`,
    ],
    summary: `Historical KPIs (${analysis.asOfDate}): ${analysis.headline.verifiedExternalAttendance} verified attendees (${analysis.supporting.registeredVerifiedAttendees} reg + ${analysis.supporting.walkInVerifiedAttendees} walk-ins), ₹${Math.round(
      analysis.headline.netMarketingSpendInr
    ).toLocaleString('en-US')} net spend.`,
  };
}

// ---------- Tool 4: compare_performance ----------

function execComparePerformance(
  args: Record<string, unknown>,
  snapshot: CopilotWorkspaceSnapshot
): CopilotToolExecutionResult {
  const requestedDatasetId = typeof args.datasetId === 'string' ? args.datasetId : undefined;
  const resolved = resolveDatasetFromSnapshot(snapshot, requestedDatasetId);
  if (!resolved.dataset) {
    return {
      ok: false,
      data: { error: resolved.error },
      sources: [],
      summary: resolved.error ?? 'Unknown dataset',
    };
  }
  const dataset = resolved.dataset;
  const compareType = typeof args.compareType === 'string' ? args.compareType : 'channels';
  const tz = dataset.event.timezone || 'Asia/Kolkata';

  if (compareType === 'periods') {
    const dateA = typeof args.asOfDateA === 'string' ? args.asOfDateA : '';
    const dateB =
      typeof args.asOfDateB === 'string'
        ? args.asOfDateB
        : extractLocalDateInTimeZone(dataset.event.history_end, tz);
    if (!isValidYmdDate(dateA) || !isValidYmdDate(dateB)) {
      return {
        ok: false,
        data: { error: 'compareType "periods" requires valid YYYY-MM-DD asOfDateA and asOfDateB.' },
        sources: [],
        summary: 'Invalid period dates for comparison.',
      };
    }
    const channelArg = typeof args.channel === 'string' ? args.channel : null;
    const snapA = computeHistoricalOverviewAnalysis(dataset, dateA, channelArg);
    const snapB = computeHistoricalOverviewAnalysis(dataset, dateB, channelArg);

    return {
      ok: true,
      data: {
        compareType: 'periods',
        datasetId: dataset.datasetId,
        eventName: dataset.event.event_name,
        periodA: {
          asOfDate: snapA.asOfDate,
          eventStage: snapA.eventStage,
          targetVersion: snapA.targets.activeTarget?.target_version ?? null,
          target: snapA.targets.activeTarget,
          netMarketingSpendInr: snapA.headline.netMarketingSpendInr,
          identifiedCampaignLeads: snapA.supporting.identifiedCampaignLeads,
          uniqueRegistrations: snapA.headline.uniqueRegistrations,
          currentlyConfirmed: snapA.supporting.currentlyConfirmed,
          verifiedExternalAttendance: snapA.headline.verifiedExternalAttendance,
          cpaInr: roundDisplay(snapA.headline.cpaInr.value, 2),
          cpaUnavailableReason: snapA.headline.cpaInr.reason,
        },
        periodB: {
          asOfDate: snapB.asOfDate,
          eventStage: snapB.eventStage,
          targetVersion: snapB.targets.activeTarget?.target_version ?? null,
          target: snapB.targets.activeTarget,
          netMarketingSpendInr: snapB.headline.netMarketingSpendInr,
          identifiedCampaignLeads: snapB.supporting.identifiedCampaignLeads,
          uniqueRegistrations: snapB.headline.uniqueRegistrations,
          currentlyConfirmed: snapB.supporting.currentlyConfirmed,
          verifiedExternalAttendance: snapB.headline.verifiedExternalAttendance,
          cpaInr: roundDisplay(snapB.headline.cpaInr.value, 2),
          cpaUnavailableReason: snapB.headline.cpaInr.reason,
        },
        deltasBMinusA: {
          spendDeltaInr: snapB.headline.netMarketingSpendInr - snapA.headline.netMarketingSpendInr,
          leadsDelta:
            snapB.supporting.identifiedCampaignLeads - snapA.supporting.identifiedCampaignLeads,
          registrationsDelta:
            snapB.headline.uniqueRegistrations - snapA.headline.uniqueRegistrations,
          attendanceDelta:
            snapB.headline.verifiedExternalAttendance - snapA.headline.verifiedExternalAttendance,
        },
      },
      sources: [
        `${dataset.event.event_name} (${formatSourceProvenanceTag(
          dataset.provenance
        )}, ${dateA} vs ${dateB})`,
      ],
      summary: `Compared ${dataset.event.event_name} as of ${dateA} vs ${dateB}.`,
    };
  }

  // Channel comparison (historical or active)
  const scopeRaw = typeof args.scope === 'string' ? args.scope.toLowerCase() : 'historical';
  if (scopeRaw === 'active') {
    const active = snapshot.activeCampaignsByDatasetId[dataset.datasetId];
    if (!active) {
      return {
        ok: false,
        data: { error: 'No active campaign dataset found.' },
        sources: [],
        summary: 'No active campaign dataset found.',
      };
    }
    const overview = computeActiveCampaignOverview(active);
    return {
      ok: true,
      data: {
        compareType: 'channels',
        scope: 'active',
        asOfDate: overview.asOfDate,
        channels: overview.channels.map((c) => ({
          channelName: c.channelName,
          plannedBudgetInr: c.plannedBudgetInr,
          actualSpendInr: c.actualSpendInr,
          identifiedLeads: c.identifiedLeads,
          registrations: c.registrations,
          cprInr: roundDisplay(c.cprInr.value, 2),
          cpaInr: roundDisplay(c.cpaInr.value, 2),
        })),
      },
      sources: [`${overview.eventName} (active as of ${overview.asOfDate})`],
      summary: `Compared ${overview.channels.length} active channels as of ${overview.asOfDate}.`,
    };
  }

  const asOfDate =
    typeof args.asOfDate === 'string' && isValidYmdDate(args.asOfDate)
      ? args.asOfDate
      : extractLocalDateInTimeZone(dataset.event.history_end, tz);
  const analysis = computeHistoricalOverviewAnalysis(dataset, asOfDate, null);

  const requestedChannels = Array.isArray(args.channels)
    ? args.channels.filter((c): c is string => typeof c === 'string')
    : [];
  const rows =
    requestedChannels.length > 0
      ? analysis.channels.filter((c) =>
          requestedChannels.some((req) => c.channelName.toLowerCase() === req.toLowerCase())
        )
      : analysis.channels;

  let pairwiseCpaComparison: Record<string, unknown> | null = null;
  if (rows.length === 2 && rows[0].cpaInr.value !== null && rows[1].cpaInr.value !== null) {
    const higher = rows[0].cpaInr.value >= rows[1].cpaInr.value ? rows[0] : rows[1];
    const lower = rows[0].cpaInr.value >= rows[1].cpaInr.value ? rows[1] : rows[0];
    const ratio = lower.cpaInr.value! > 0 ? higher.cpaInr.value! / lower.cpaInr.value! : null;
    pairwiseCpaComparison = {
      higherCpaChannel: higher.channelName,
      higherCpaInr: round2(higher.cpaInr.value!),
      lowerCpaChannel: lower.channelName,
      lowerCpaInr: round2(lower.cpaInr.value!),
      cpaRatio: ratio !== null ? round2(ratio) : null,
      cpaDifferenceInr: round2(higher.cpaInr.value! - lower.cpaInr.value!),
      caveat:
        'Uses first-campaign attribution; historical CPA efficiency does not prove causal marginal return or exclude upper-funnel halo effects.',
    };
  }

  return {
    ok: true,
    data: {
      compareType: 'channels',
      scope: 'historical',
      datasetId: dataset.datasetId,
      asOfDate: analysis.asOfDate,
      channels: rows.map((c) => ({
        channelId: c.channelId,
        channelName: c.channelName,
        spendInr: c.spendInr,
        spendSharePct: roundDisplay(c.spendSharePct.value, 2),
        identifiedLeads: c.identifiedLeads,
        registeredPeople: c.registeredPeople,
        confirmedPeople: c.confirmedPeople,
        verifiedAttendees: c.verifiedAttendees,
        attendanceShareOfTotalPct: roundDisplay(c.attendanceShareOfTotalPct.value, 2),
        cpaInr: roundDisplay(c.cpaInr.value, 2),
        cpaExact: c.cpaInr.value,
        cprInr: roundDisplay(c.cprInr.value, 2),
        cplInr: roundDisplay(c.cplInr.value, 2),
        leadToRegPct: roundDisplay(c.leadToRegPct.value, 2),
        regToConfirmPct: roundDisplay(c.regToConfirmPct.value, 2),
        confirmToAttendPct: roundDisplay(c.confirmToAttendPct.value, 2),
        leadToAttendPct: roundDisplay(c.leadToAttendPct.value, 2),
      })),
      pairwiseCpaComparison,
      caveat:
        'Channel attribution uses first-campaign touch on external people; walk-ins are excluded from channel totals.',
    },
    sources: [
      `${analysis.eventName} channels (${formatSourceProvenanceTag(
        analysis.provenance
      )}, ${analysis.asOfDate})`,
    ],
    summary: `Compared ${rows.length} channel(s) in ${analysis.eventName} as of ${analysis.asOfDate}.`,
  };
}

// ---------- Tool 5: run_what_if_model (Read-only simulator) ----------

function execRunWhatIfModel(
  args: Record<string, unknown>,
  snapshot: CopilotWorkspaceSnapshot
): CopilotToolExecutionResult {
  const requestedDatasetId = typeof args.datasetId === 'string' ? args.datasetId : undefined;
  const resolved = resolveDatasetFromSnapshot(snapshot, requestedDatasetId);
  if (!resolved.dataset) {
    return {
      ok: false,
      data: { error: resolved.error },
      sources: [],
      summary: resolved.error ?? 'Unknown dataset',
    };
  }
  const dataset = resolved.dataset;
  const benchmark = resolveBenchmarkForDataset(snapshot, dataset);
  const projectScenarios = snapshot.savedScenarios.filter(
    (s) => s.datasetId === benchmark.id
  );
  const action = typeof args.action === 'string' ? args.action : 'simulate';

  if (action === 'compare_scenarios') {
    const requestedIds = Array.isArray(args.scenarioIds)
      ? args.scenarioIds.filter((s): s is string => typeof s === 'string')
      : [PRESET_BASE_ID, PRESET_STRETCH_ID, ...projectScenarios.map((s) => s.id)];

    // Resolve friendly names like "Base" or "Stretch" or custom scenario name to IDs
    const mappedIds = requestedIds.map((raw) => {
      const lower = raw.trim().toLowerCase();
      if (lower === 'base' || lower === 'preset_base' || lower === 'base (preset)') {
        return PRESET_BASE_ID;
      }
      if (lower === 'stretch' || lower === 'preset_stretch' || lower === 'stretch (preset)') {
        return PRESET_STRETCH_ID;
      }
      const match = projectScenarios.find(
        (s) => s.id === raw || s.name.trim().toLowerCase() === lower
      );
      return match?.id ?? raw;
    });

    const uniqueIds = Array.from(new Set(mappedIds));
    const rows = evaluateScenarioComparison({
      scenarioIds: uniqueIds,
      dataset: benchmark,
      savedScenarios: projectScenarios,
      tasks: snapshot.tasks,
    });

    return {
      ok: true,
      data: {
        action: 'compare_scenarios',
        readOnly: true,
        datasetId: benchmark.id,
        datasetName: benchmark.name,
        baseTarget: benchmark.baseTarget,
        stretchTarget: benchmark.stretchTarget,
        scenarios: rows.map((r) => ({
          ...r,
          deliverableAttendees: round2(r.deliverableAttendees),
          demandAttendees: round2(r.demandAttendees),
          targetGapVsBase: round2(r.targetGapVsBase),
          targetGapVsStretch: round2(r.targetGapVsStretch),
          totalBudgetCpa: roundDisplay(r.totalBudgetCpa, 2),
          marketingOnlyCpa: roundDisplay(r.marketingOnlyCpa, 2),
        })),
        distinctions: [
          'Total Budget = Marketing Spend + Operational Reserve; total-budget CPA divides Total Budget by deliverable attendees, whereas marketing-only CPA divides Marketing Spend by deliverable attendees.',
          'Base target (2,700) and Stretch target (3,000) are planning goals, separate from computed model forecasts (~2,698.06 and ~3,006.80 at default ₹300,000 budget).',
        ],
      },
      sources: [`Simulator scenario comparison (${benchmark.name}, read-only)`],
      summary: `Compared ${rows.length} scenario(s) in ${benchmark.name}.`,
    };
  }

  // action === 'simulate': temporary copy only, never mutates saved state!
  let baseScenarioId =
    typeof args.baseScenarioId === 'string' && args.baseScenarioId.trim()
      ? args.baseScenarioId.trim()
      : dataset.datasetId === snapshot.activeDatasetId
      ? snapshot.activeScenarioId
      : PRESET_BASE_ID;

  const lowerBase = baseScenarioId.toLowerCase();
  if (lowerBase === 'base' || lowerBase === 'base (preset)') baseScenarioId = PRESET_BASE_ID;
  else if (lowerBase === 'stretch' || lowerBase === 'stretch (preset)') {
    baseScenarioId = PRESET_STRETCH_ID;
  } else {
    const customMatch = projectScenarios.find(
      (s) => s.id === baseScenarioId || s.name.trim().toLowerCase() === lowerBase
    );
    if (customMatch) baseScenarioId = customMatch.id;
  }

  // If simulating on the currently active dataset and scenario with no explicit preset override,
  // start from the user's current working simulator state when baseScenarioId matches activeScenarioId.
  let working =
    dataset.datasetId === snapshot.activeDatasetId &&
    baseScenarioId === snapshot.activeScenarioId
      ? {
          channelBudgets: { ...snapshot.channelBudgets },
          budgetSettings: JSON.parse(JSON.stringify(snapshot.budgetSettings)) as BudgetModelSettings,
          operationalAssumptions: JSON.parse(
            JSON.stringify(snapshot.operationalAssumptions)
          ) as OperationalAssumptions,
        }
      : loadScenarioWorkingState({
          scenarioId: baseScenarioId,
          dataset: benchmark,
          savedScenarios: projectScenarios,
        }).working;

  const overrides = (args.overrides && typeof args.overrides === 'object'
    ? args.overrides
    : {}) as CopilotWhatIfOverrides;

  if (overrides.preset === 'base' || overrides.preset === 'stretch') {
    working = loadScenarioWorkingState({
      scenarioId: overrides.preset === 'stretch' ? PRESET_STRETCH_ID : PRESET_BASE_ID,
      dataset: benchmark,
      savedScenarios: projectScenarios,
    }).working;
  }

  const nextSettings: BudgetModelSettings = {
    ...working.budgetSettings,
    lockedChannels: { ...working.budgetSettings.lockedChannels, ...(overrides.lockedChannels ?? {}) },
    elasticities: { ...working.budgetSettings.elasticities, ...(overrides.elasticities ?? {}) },
  };
  if (overrides.mode === 'budget_led' || overrides.mode === 'target_led') {
    nextSettings.mode = overrides.mode;
  }
  if (typeof overrides.totalBudget === 'number' && Number.isFinite(overrides.totalBudget)) {
    nextSettings.totalBudget = overrides.totalBudget;
  }
  if (typeof overrides.reserve === 'number' && Number.isFinite(overrides.reserve)) {
    nextSettings.reserve = overrides.reserve;
  }
  if (typeof overrides.haloPct === 'number' && Number.isFinite(overrides.haloPct)) {
    const haloCheck = validateHaloPct(overrides.haloPct);
    if (!haloCheck.valid) {
      return {
        ok: false,
        data: {
          feasible: false,
          error: haloCheck.reason,
          constraintViolated: 'haloPct',
        },
        sources: [],
        summary: haloCheck.reason ?? 'Invalid halo percentage.',
      };
    }
    nextSettings.haloPct = overrides.haloPct;
  }
  if (typeof overrides.targetAttendance === 'number' && Number.isFinite(overrides.targetAttendance)) {
    nextSettings.targetAttendance = overrides.targetAttendance;
    if (!overrides.mode) {
      nextSettings.mode = 'target_led';
    }
  }
  if (overrides.targetBasis === 'total_verified' || overrides.targetBasis === 'campaign_attributed') {
    nextSettings.targetBasis = overrides.targetBasis;
  }

  const nextOps: OperationalAssumptions = {
    ...working.operationalAssumptions,
    creativeRefresh: {
      ...working.operationalAssumptions.creativeRefresh,
      ...(overrides.creativeRefresh ?? {}),
    },
    earlyLaunch: {
      ...working.operationalAssumptions.earlyLaunch,
      ...(overrides.earlyLaunch ?? {}),
    },
    volunteers: {
      ...working.operationalAssumptions.volunteers,
      ...(overrides.volunteers ?? {}),
    },
    gateRecovery: {
      ...working.operationalAssumptions.gateRecovery,
      ...(overrides.gateRecovery ?? {}),
    },
    waitlistRecovery: {
      ...working.operationalAssumptions.waitlistRecovery,
      ...(overrides.waitlistRecovery ?? {}),
    },
    walkIns:
      typeof overrides.walkIns === 'number' && Number.isFinite(overrides.walkIns)
        ? overrides.walkIns
        : working.operationalAssumptions.walkIns,
    venueCapacity:
      overrides.venueCapacity !== undefined
        ? overrides.venueCapacity
        : working.operationalAssumptions.venueCapacity,
    enforceLeadCaps:
      typeof overrides.enforceLeadCaps === 'boolean'
        ? overrides.enforceLeadCaps
        : working.operationalAssumptions.enforceLeadCaps,
    channelLeadCaps: {
      ...working.operationalAssumptions.channelLeadCaps,
      ...(overrides.channelLeadCaps ?? {}),
    },
  };

  // Validate operational assumptions
  const opsValidation = validateOperationalAssumptions(nextOps);
  if (!opsValidation.valid) {
    return {
      ok: false,
      data: {
        feasible: false,
        error: opsValidation.errors.join(' '),
        errors: opsValidation.errors,
      },
      sources: [],
      summary: `Invalid what-if operational assumptions: ${opsValidation.errors.join(' ')}`,
    };
  }

  if (nextSettings.reserve < 0 || nextSettings.reserve > nextSettings.totalBudget) {
    return {
      ok: false,
      data: {
        feasible: false,
        error: `Reserve (₹${nextSettings.reserve}) must be between ₹0 and Total Budget (₹${nextSettings.totalBudget}).`,
      },
      sources: [],
      summary: 'Reserve exceeds total budget.',
    };
  }

  let simBudgets = { ...working.channelBudgets, ...(overrides.channelBudgets ?? {}) };
  const budgetParamsChanged = Boolean(
    overrides.totalBudget !== undefined ||
      overrides.reserve !== undefined ||
      overrides.haloPct !== undefined ||
      overrides.elasticities !== undefined ||
      overrides.lockedChannels !== undefined ||
      overrides.channelLeadCaps !== undefined ||
      overrides.enforceLeadCaps !== undefined
  );
  const reoptimise =
    typeof args.reoptimise === 'boolean'
      ? args.reoptimise
      : budgetParamsChanged && !overrides.channelBudgets;

  let targetSearchResult: ReturnType<typeof solveTargetLedBudget> | null = null;
  if (nextSettings.mode === 'target_led') {
    targetSearchResult = solveTargetLedBudget({
      dataset: benchmark,
      targetAttendance: nextSettings.targetAttendance,
      targetBasis: nextSettings.targetBasis,
      reserve: nextSettings.reserve,
      haloPct: nextSettings.haloPct,
      elasticities: nextSettings.elasticities,
      lockedChannels: nextSettings.lockedChannels,
      currentAllocations: simBudgets,
      ops: nextOps,
    });
    if (!targetSearchResult.feasible) {
      return {
        ok: true,
        data: {
          readOnly: true,
          feasible: false,
          mode: 'target_led',
          baseScenarioId,
          targetAttendance: nextSettings.targetAttendance,
          targetBasis: nextSettings.targetBasis,
          limitingConstraint: targetSearchResult.limitingConstraint ?? targetSearchResult.reason,
          maxAttainableAttendance: round2(targetSearchResult.maxAttainableAttendance),
          achievedAttendance: round2(targetSearchResult.achievedAttendance),
          note: 'Target is outside feasible 0.75x–2.0x channel spend bounds / active caps; no fake feasible allocation returned.',
        },
        sources: [`Simulator target-led check (${benchmark.name}, read-only)`],
        summary: `Target ${nextSettings.targetAttendance} is infeasible: ${
          targetSearchResult.limitingConstraint ?? targetSearchResult.reason
        }`,
      };
    }
    if (targetSearchResult.allocations) {
      simBudgets = targetSearchResult.allocations;
      nextSettings.totalBudget = targetSearchResult.requiredTotalBudget ?? nextSettings.totalBudget;
    }
  } else if (reoptimise) {
    const marketingBudget = Math.max(0, nextSettings.totalBudget - nextSettings.reserve);
    const opt = solveOptimalAllocation({
      dataset: benchmark,
      marketingBudget,
      haloPct: nextSettings.haloPct,
      elasticities: nextSettings.elasticities,
      lockedChannels: nextSettings.lockedChannels,
      currentAllocations: simBudgets,
      leadCaps: nextOps.channelLeadCaps,
      enforceLeadCaps: nextOps.enforceLeadCaps,
      roundToRupees: true,
    });
    if (!opt.feasible) {
      return {
        ok: true,
        data: {
          readOnly: true,
          feasible: false,
          mode: 'budget_led',
          baseScenarioId,
          totalBudget: nextSettings.totalBudget,
          reserve: nextSettings.reserve,
          marketingBudget,
          minFeasibleMarketingBudget: opt.minFeasibleMarketingBudget,
          maxFeasibleMarketingBudget: opt.maxFeasibleMarketingBudget,
          minFeasibleTotalBudget: opt.minFeasibleMarketingBudget + nextSettings.reserve,
          maxFeasibleTotalBudget: opt.maxFeasibleMarketingBudget + nextSettings.reserve,
          limitingConstraint: opt.infeasibilityReason,
          note: 'Requested budget violates 0.75x–2.0x channel spend bounds; no fake feasible allocation returned.',
        },
        sources: [`Simulator feasibility check (${benchmark.name}, read-only)`],
        summary: `Budget ₹${nextSettings.totalBudget.toLocaleString(
          'en-US'
        )} is infeasible: ${opt.infeasibilityReason}`,
      };
    }
    simBudgets = opt.allocations;
  }

  // Validate manual channelBudgets against 0.75x-2.0x bounds if provided
  if (overrides.channelBudgets) {
    const boundViolations: string[] = [];
    for (const ch of benchmark.channels) {
      const val = simBudgets[ch.id] ?? 0;
      const minS = ch.histSpend * ch.minMultiplier;
      const maxS = ch.histSpend * ch.maxMultiplier;
      if (val < minS - 1 || val > maxS + 1) {
        boundViolations.push(
          `${ch.name} (₹${Math.round(val).toLocaleString('en-US')}) outside allowed [${Math.round(
            minS
          ).toLocaleString('en-US')}, ${Math.round(maxS).toLocaleString('en-US')}]`
        );
      }
    }
    if (boundViolations.length > 0) {
      return {
        ok: true,
        data: {
          readOnly: true,
          feasible: false,
          limitingConstraint: `Channel allocation violates 0.75x–2.0x historical bounds: ${boundViolations.join(
            '; '
          )}.`,
        },
        sources: [`Simulator guardrail check (${benchmark.name}, read-only)`],
        summary: `Manual allocation outside 0.75x–2.0x bounds.`,
      };
    }
  }

  const computed = computeScenarioDashboard({
    mode: 'plan_2026',
    dataset: benchmark,
    channelBudgets: simBudgets,
    budgetSettings: nextSettings,
    operationalAssumptions: nextOps,
    tasks: snapshot.tasks,
  });

  const baselineDash = computeScenarioDashboard({
    mode: 'plan_2026',
    dataset: benchmark,
    channelBudgets: working.channelBudgets,
    budgetSettings: working.budgetSettings,
    operationalAssumptions: working.operationalAssumptions,
    tasks: snapshot.tasks,
  });

  const haloFlag = validateHaloPct(nextSettings.haloPct);

  return {
    ok: true,
    data: {
      readOnly: true,
      savedStateUnchanged: true,
      datasetId: benchmark.id,
      baseScenarioId,
      baseScenarioName: resolveScenarioDisplayName(baseScenarioId, projectScenarios),
      mode: nextSettings.mode,
      feasible: computed.optimisation.feasible && computed.summary.unsupportedReasons.length === 0,
      infeasibilityReason: computed.optimisation.infeasibilityReason,
      unsupportedReasons: computed.summary.unsupportedReasons,
      inputsUsed: {
        totalBudget: nextSettings.totalBudget,
        reserve: nextSettings.reserve,
        marketingBudget: computed.summary.marketingBudgetCap,
        haloPct: nextSettings.haloPct,
        isHighHaloAssumption: haloFlag.isHighAssumption,
        preset: nextOps.preset,
        creativeRefresh: nextOps.creativeRefresh,
        earlyLaunch: nextOps.earlyLaunch,
        volunteers: nextOps.volunteers,
        gateRecovery: nextOps.gateRecovery,
        waitlistRecovery: nextOps.waitlistRecovery,
        walkIns: nextOps.walkIns,
        venueCapacity: nextOps.venueCapacity,
        enforceLeadCaps: nextOps.enforceLeadCaps,
      },
      outputs: {
        marketingSpend: computed.summary.marketingSpend,
        unallocatedSurplusInr: computed.optimisation.unallocatedSpend,
        demandAttendees: round2(computed.summary.demandAttendees),
        deliverableAttendees: round2(computed.summary.attendees),
        registeredVerifiedAttendees: round2(computed.summary.registeredAttendees),
        walkIns: computed.summary.walkInAttendees,
        baseTarget: benchmark.baseTarget,
        stretchTarget: benchmark.stretchTarget,
        targetGapVsBase: round2(computed.summary.attendees - benchmark.baseTarget),
        targetGapVsStretch: round2(computed.summary.attendees - benchmark.stretchTarget),
        totalBudgetCpa: roundDisplay(computed.summary.blendedCpa, 2),
        marketingOnlyCpa: roundDisplay(computed.summary.marketingOnlyCpa, 2),
        deltaAttendeesVsBaseScenario: round2(
          computed.summary.attendees - baselineDash.summary.attendees
        ),
        requiredTotalBudgetForTarget: targetSearchResult?.requiredTotalBudget ?? null,
        requiredMarketingBudgetForTarget: targetSearchResult?.requiredMarketingBudget ?? null,
      },
      volunteerSummary: {
        enabled: computed.volunteerSummary.enabled,
        activeCount: computed.volunteerSummary.activeCount,
        grossLeads: round2(computed.volunteerSummary.grossLeads),
        netLeads: round2(computed.volunteerSummary.netLeads),
        realisedNetLeads: round2(computed.volunteerSummary.realisedNetLeads),
        verifiedAttendees: round2(computed.volunteerSummary.verifiedAttendees),
      },
      liftBreakdown: computed.liftBreakdown.map((l) => ({
        id: l.id,
        label: l.label,
        attendees: round2(l.attendees),
        category: l.category,
        detail: l.detail,
      })),
      channels: computed.channels.map((c) => ({
        id: c.id,
        name: c.name,
        histSpend: c.histSpend,
        currentSpend: c.currentSpend,
        multiplierVsHist: round2(c.multiplierVsHist),
        atFloor: c.atFloor,
        atCeiling: c.atCeiling,
        leadCap: c.leadCap,
        leadCapBinding: c.leadCapBinding,
        marginalReturnPer1k: round2(c.marginalReturnPer1k),
        directCredit: round2(c.directCredit),
        haloCredit: round2(c.haloCredit),
        physicalBaselineAttendees: round2(c.physicalBaselineAttendees),
        projectedAttendees: round2(c.projectedAttendees),
        projectedCpa: roundDisplay(c.projectedCpa, 2),
      })),
    },
    sources: [
      `Simulator (${benchmark.name}, base: ${resolveScenarioDisplayName(
        baseScenarioId,
        projectScenarios
      )}, read-only temporary copy)`,
    ],
    summary: `What-if simulation (${benchmark.name}): ${round2(
      computed.summary.attendees
    )} deliverable attendees (Total CPA ${
      computed.summary.blendedCpa !== null ? `₹${computed.summary.blendedCpa.toFixed(2)}` : 'N/A'
    }).`,
  };
}

// ---------- Tool 6: retrieve_experiments ----------

function execRetrieveExperiments(
  args: Record<string, unknown>,
  snapshot: CopilotWorkspaceSnapshot
): CopilotToolExecutionResult {
  const activeDs =
    snapshot.datasetsById[snapshot.activeDatasetId] ?? Object.values(snapshot.datasetsById)[0];
  const benchmark = resolveBenchmarkForDataset(snapshot, activeDs);
  const simDash = computeScenarioDashboard({
    mode: 'plan_2026',
    dataset: benchmark,
    channelBudgets: snapshot.channelBudgets,
    budgetSettings: snapshot.budgetSettings,
    operationalAssumptions: snapshot.operationalAssumptions,
    tasks: snapshot.tasks,
  });

  const expIdFilter = typeof args.experimentId === 'string' ? args.experimentId.trim() : null;
  const statusFilter = typeof args.status === 'string' ? args.status.trim().toLowerCase() : null;
  const recFilter =
    typeof args.recommendation === 'string' ? args.recommendation.trim().toLowerCase() : null;

  const summaries: CopilotExperimentSummary[] = snapshot.experiments
    .map((exp) => {
      const resolved = resolveExperimentWithCampaignRecords(exp, snapshot.campaignRecords);
      const evalRes = evaluateExperiment(resolved, { simulatorChannels: simDash.channels });
      return {
        id: resolved.id,
        name: resolved.name,
        kind: resolved.kind,
        status: resolved.status,
        linkedChannels: resolved.linkedChannels,
        owner: resolved.owner,
        kpi: resolved.kpi,
        kpiUnit: resolved.kpiUnit,
        scaleThreshold: resolved.scaleThreshold,
        stopBoundary: resolved.stopBoundary,
        direction: resolved.direction,
        kpiValue: evalRes.kpiValue !== null ? round2(evalRes.kpiValue) : null,
        recommendation: evalRes.recommendation,
        reason: evalRes.reason,
        insufficientReasons: evalRes.insufficientReasons,
        inputsSummary: evalRes.inputsSummary,
        measurementPeriod: resolved.measurement.period,
        measurementSource: resolved.measurement.source,
        dataOrigin: resolved.measurement.dataOrigin,
        isSimulated: resolved.measurement.isSimulated,
        latestDecision: resolved.latestDecision
          ? {
              action: resolved.latestDecision.action,
              rationale: resolved.latestDecision.rationale,
              decidedAt: resolved.latestDecision.decidedAt,
              decidedBy: resolved.latestDecision.decidedBy,
              overridesRecommendation: resolved.latestDecision.overridesRecommendation,
            }
          : null,
        linkedTaskIds: resolved.linkedTaskIds,
        suggestedAction: evalRes.suggestedAction,
      };
    })
    .filter((s) => {
      if (expIdFilter && s.id.toLowerCase() !== expIdFilter.toLowerCase() && !s.name.toLowerCase().includes(expIdFilter.toLowerCase())) {
        return false;
      }
      if (statusFilter && s.status.toLowerCase() !== statusFilter) return false;
      if (recFilter && s.recommendation.toLowerCase() !== recFilter) return false;
      return true;
    });

  return {
    ok: true,
    data: {
      datasetId: activeDs.datasetId,
      experiments: summaries,
      totalCount: summaries.length,
      note: 'Computed recommendation (Scale/Modify/Stop/Insufficient evidence/Not evaluated) is strictly separate from the user’s recorded decision (latestDecision).',
    },
    sources: [`Experiments Governance (${activeDs.event.event_name})`],
    summary: `Retrieved ${summaries.length} experiment(s) for ${activeDs.event.event_name}.`,
  };
}

// ---------- Tool 7: retrieve_tasks ----------

function execRetrieveTasks(
  args: Record<string, unknown>,
  snapshot: CopilotWorkspaceSnapshot
): CopilotToolExecutionResult {
  const activeDs =
    snapshot.datasetsById[snapshot.activeDatasetId] ?? Object.values(snapshot.datasetsById)[0];
  const activeCamp = snapshot.activeCampaignsByDatasetId[activeDs.datasetId];
  const activeCampById = new Map(
    (activeCamp?.campaigns ?? []).map((c) => [c.campaign_id, c])
  );

  const statusFilter = typeof args.status === 'string' ? args.status.trim().toLowerCase() : null;
  const ownerFilter = typeof args.owner === 'string' ? args.owner.trim().toLowerCase() : null;
  const campaignIdFilter =
    typeof args.campaignId === 'string' ? args.campaignId.trim() : null;
  const experimentIdFilter =
    typeof args.experimentId === 'string' ? args.experimentId.trim() : null;
  const refDate =
    typeof args.referenceDate === 'string' && isValidYmdDate(args.referenceDate)
      ? args.referenceDate
      : snapshot.asOfDateByDatasetId[activeDs.datasetId] ??
        computeActiveCampaignSummary(activeCamp).asOfDate;

  const filtered = snapshot.tasks
    .filter((t) => {
      if (statusFilter && statusFilter !== 'all' && t.status.toLowerCase() !== statusFilter) {
        return false;
      }
      if (ownerFilter && !t.owner.toLowerCase().includes(ownerFilter)) return false;
      if (campaignIdFilter && t.linkedCampaignId !== campaignIdFilter) return false;
      if (experimentIdFilter && t.linkedExperimentId !== experimentIdFilter) return false;
      return true;
    })
    .map((t) => {
      const linkedCamp = t.linkedCampaignId ? activeCampById.get(t.linkedCampaignId) : undefined;
      return {
        ...t,
        resolvedCampaignName: linkedCamp?.campaign_name ?? t.campaign,
        isOverdueRelativeToRefDate:
          Boolean(t.dueDate && refDate && t.dueDate < refDate && t.status !== 'Done'),
      };
    });

  return {
    ok: true,
    data: {
      datasetId: activeDs.datasetId,
      referenceDate: refDate,
      totalTasks: snapshot.tasks.length,
      completedTasks: snapshot.tasks.filter((t) => t.status === 'Done').length,
      matchedCount: filtered.length,
      tasks: filtered,
    },
    sources: [`Execution Tracker (${activeDs.event.event_name})`],
    summary: `Retrieved ${filtered.length} task(s) from Execution Tracker.`,
  };
}

// ---------- Tool 8: propose_task (Draft only — never writes!) ----------

function execProposeTask(
  args: Record<string, unknown>,
  snapshot: CopilotWorkspaceSnapshot
): CopilotToolExecutionResult {
  const activeDs =
    snapshot.datasetsById[snapshot.activeDatasetId] ?? Object.values(snapshot.datasetsById)[0];
  const activeCamp = snapshot.activeCampaignsByDatasetId[activeDs.datasetId];

  const title = typeof args.title === 'string' ? args.title.trim() : '';
  if (!title) {
    return {
      ok: false,
      data: { error: 'Task draft requires a non-empty title.' },
      sources: [],
      summary: 'Rejected task proposal: missing title.',
    };
  }

  const evidenceSummary =
    typeof args.evidenceSummary === 'string' ? args.evidenceSummary.trim() : '';
  const expectedOutcome =
    typeof args.expectedOutcome === 'string' ? args.expectedOutcome.trim() : '';
  const impactNotes =
    typeof args.impactNotes === 'string' && args.impactNotes.trim()
      ? args.impactNotes.trim()
      : [evidenceSummary, expectedOutcome ? `Expected outcome: ${expectedOutcome}` : '']
          .filter(Boolean)
          .join(' · ') || 'Proposed from Copilot analysis.';

  // Validate owner only against explicit user request or known valid owners — do not invent committed owner!
  const knownOwners = collectKnownOwners(
    activeDs,
    activeCamp,
    snapshot.experiments,
    snapshot.tasks
  );
  const rawOwner = typeof args.owner === 'string' ? args.owner.trim() : '';
  const owner =
    rawOwner && knownOwners.some((o) => o.toLowerCase() === rawOwner.toLowerCase())
      ? knownOwners.find((o) => o.toLowerCase() === rawOwner.toLowerCase())!
      : rawOwner;

  const rawDueDate = typeof args.dueDate === 'string' ? args.dueDate.trim() : '';
  const dueDate = rawDueDate && isValidYmdDate(rawDueDate) ? rawDueDate : '';

  // Validate linkedCampaignId if supplied
  let linkedCampaignId: string | undefined;
  let campaignLabel = typeof args.campaign === 'string' ? args.campaign.trim() : 'Operations';
  if (typeof args.linkedCampaignId === 'string' && args.linkedCampaignId.trim()) {
    const camp = activeCamp?.campaigns.find(
      (c) => c.campaign_id === args.linkedCampaignId
    );
    if (camp) {
      linkedCampaignId = camp.campaign_id;
      campaignLabel = camp.campaign_name;
    }
  } else if (campaignLabel && activeCamp) {
    const byChanOrName = activeCamp.campaigns.find(
      (c) =>
        c.channel.toLowerCase() === campaignLabel.toLowerCase() ||
        c.campaign_name.toLowerCase() === campaignLabel.toLowerCase()
    );
    if (byChanOrName) {
      linkedCampaignId = byChanOrName.campaign_id;
      campaignLabel = byChanOrName.campaign_name;
    }
  }

  // Validate linkedExperimentId if supplied
  let linkedExperimentId: string | undefined;
  if (typeof args.linkedExperimentId === 'string' && args.linkedExperimentId.trim()) {
    const exp = snapshot.experiments.find(
      (e) => e.id.toLowerCase() === String(args.linkedExperimentId).trim().toLowerCase()
    );
    if (exp) linkedExperimentId = exp.id;
  }

  const draftId = `DRAFT-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const taskDraft: CopilotTaskDraft = {
    draftId,
    datasetId: activeDs.datasetId,
    datasetName: activeDs.event.event_name,
    title,
    owner,
    dueDate,
    campaign: campaignLabel || 'Operations',
    linkedCampaignId,
    linkedExperimentId,
    impactNotes,
    expectedOutcome,
    evidenceSummary,
    status: 'pending',
  };

  return {
    ok: true,
    data: {
      draftCreated: true,
      persistedToTracker: false,
      requiresExplicitUserConfirmation: true,
      draft: taskDraft,
      missingFieldsToConfirm: [
        ...(!taskDraft.owner ? ['owner'] : []),
        ...(!taskDraft.dueDate ? ['dueDate'] : []),
      ],
      knownValidOwners: knownOwners,
    },
    sources: [`Task Draft (${activeDs.event.event_name})`],
    summary: `Prepared reviewable task draft "${title}" (not saved yet; awaiting user confirmation).`,
    taskDraft,
  };
}

// ---------- Dispatcher & Idempotent Task Commit ----------

export function executeCopilotTool(
  toolName: string,
  rawArgs: Record<string, unknown> | undefined,
  snapshot: CopilotWorkspaceSnapshot
): CopilotToolExecutionResult {
  if (!ALLOWED_COPILOT_TOOLS.has(toolName as CopilotToolName)) {
    return {
      ok: false,
      data: {
        error: `Tool "${toolName}" is not permitted. Only read-only analytical tools and validated task-draft proposals are allowed.`,
      },
      sources: [],
      summary: `Blocked unpermitted tool "${toolName}".`,
    };
  }
  const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
  switch (toolName as CopilotToolName) {
    case 'resolve_context':
      return execResolveContext(args, snapshot);
    case 'query_records':
      return execQueryRecords(args, snapshot);
    case 'calculate_kpi_funnel':
      return execCalculateKpiFunnel(args, snapshot);
    case 'compare_performance':
      return execComparePerformance(args, snapshot);
    case 'run_what_if_model':
      return execRunWhatIfModel(args, snapshot);
    case 'retrieve_experiments':
      return execRetrieveExperiments(args, snapshot);
    case 'retrieve_tasks':
      return execRetrieveTasks(args, snapshot);
    case 'propose_task':
      return execProposeTask(args, snapshot);
  }
}

export function validateAndCommitTaskDraft(params: {
  draft: CopilotTaskDraft;
  currentDatasetId: string;
  activeCampaigns: ActiveCampaignDataset['campaigns'];
  committedDraftIds: Set<string>;
  onAddTask: (task: Omit<ExecutionTask, 'id'>) => string | void;
}): { ok: boolean; error?: string; createdTaskId?: string; alreadyCommitted?: boolean } {
  const { draft, currentDatasetId, activeCampaigns, committedDraftIds, onAddTask } = params;

  if (draft.status === 'cancelled') {
    return { ok: false, error: 'This task draft was cancelled.' };
  }
  if (draft.datasetId !== currentDatasetId || draft.status === 'stale') {
    return {
      ok: false,
      error: `Project context changed from "${draft.datasetName}" — review or create a new draft in the active project before saving.`,
    };
  }
  if (committedDraftIds.has(draft.draftId) || draft.status === 'confirmed') {
    return {
      ok: true,
      alreadyCommitted: true,
      createdTaskId: draft.createdTaskId,
    };
  }

  const title = draft.title.trim();
  const owner = draft.owner.trim();
  const dueDate = draft.dueDate.trim();
  const campaign = draft.campaign.trim();

  if (!title) return { ok: false, error: 'Task title is required.' };
  if (!owner) return { ok: false, error: 'Please assign an owner before confirming.' };
  if (!dueDate || !isValidYmdDate(dueDate)) {
    return { ok: false, error: 'Please choose a valid due date (YYYY-MM-DD) before confirming.' };
  }
  if (!campaign) return { ok: false, error: 'Campaign or workstream is required.' };

  const linkedCamp = draft.linkedCampaignId
    ? activeCampaigns.find((c) => c.campaign_id === draft.linkedCampaignId)
    : undefined;

  committedDraftIds.add(draft.draftId);
  const createdId = onAddTask({
    title,
    owner,
    dueDate,
    campaign: linkedCamp ? linkedCamp.campaign_name : campaign,
    linkedCampaignId: linkedCamp?.campaign_id,
    status: 'To Do',
    impactNotes: draft.impactNotes.trim(),
    linkedExperimentId: draft.linkedExperimentId,
  });

  return {
    ok: true,
    createdTaskId: typeof createdId === 'string' ? createdId : undefined,
  };
}

export function buildToolTrace(
  id: string,
  name: CopilotToolName,
  args: Record<string, unknown>,
  result: CopilotToolExecutionResult
): CopilotToolCallTrace {
  return {
    id,
    name,
    args,
    ok: result.ok,
    summary: result.summary,
    sources: result.sources,
  };
}

// Re-export makeAvailability for tests if needed
export { makeAvailability };
