import {
  CHANNEL_BENCHMARKS,
  DEFAULT_BENCHMARK_DATASET,
  createDefaultBudgetSettings,
  createEmptyMeasurement,
  createExperimentsForDataset,
  createOperationalPreset,
} from '../data/seedData';
import type {
  BenchmarkDataset,
  BudgetModelSettings,
  CampaignRecordSnapshot,
  DatasetMode,
  ExecutionTask,
  Experiment,
  ExperimentMeasurement,
  ExperimentStatus,
  OperationalAssumptions,
  OperationalPreset,
  PersistedDashboardState,
  PlannerMode,
  ProjectScopedRecords,
  SavedScenario,
  SimulatorChangeRecord,
  TargetBasis,
  TaskStatus,
} from '../types/growth';
import {
  createSolvedInitialState,
  getChannelBounds,
  validateHaloPct,
  validateOperationalAssumptions,
} from './calculations';

export const STORAGE_KEY = 'risa_campusfest_mumbai_state_v3';
const LEGACY_STORAGE_KEYS = [
  'risa_campusfest_mumbai_state_v2',
  'risa_campusfest_mumbai_state_v1',
];

const VALID_MODES: DatasetMode[] = ['plan_2026', 'historical_2025'];
const VALID_EXP_STATUSES: ExperimentStatus[] = ['Draft', 'Planned', 'Running', 'Paused', 'Completed'];
const VALID_TASK_STATUSES: TaskStatus[] = ['To Do', 'In Progress', 'Done', 'Blocked'];
const VALID_PLANNER_MODES: PlannerMode[] = ['budget_led', 'target_led'];
const VALID_TARGET_BASES: TargetBasis[] = ['total_verified', 'campaign_attributed'];
const VALID_PRESETS: OperationalPreset[] = ['base', 'stretch', 'custom'];

function normalizeLegacyStatus(raw: unknown, fallback: ExperimentStatus): ExperimentStatus {
  if (VALID_EXP_STATUSES.includes(raw as ExperimentStatus)) {
    return raw as ExperimentStatus;
  }
  if (raw === 'Active' || raw === 'Testing') return 'Running';
  if (raw === 'Scaled' || raw === 'Stopped') return 'Completed';
  return fallback;
}

function mergeMeasurement(raw: Partial<ExperimentMeasurement> | undefined): ExperimentMeasurement {
  const empty = createEmptyMeasurement();
  if (!raw || typeof raw !== 'object') return empty;
  return {
    ...empty,
    ...raw,
    secondaryIndicators: {
      ...empty.secondaryIndicators,
      ...(raw.secondaryIndicators && typeof raw.secondaryIndicators === 'object'
        ? raw.secondaryIndicators
        : {}),
    },
  };
}

function mergeExperiments(
  rawList: unknown,
  fallbackList: Experiment[],
  datasetId: string
): Experiment[] {
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return fallbackList.map((e) => ({ ...e, datasetId }));
  }

  const fallbackById = new Map(fallbackList.map((e) => [e.id, e]));
  return rawList
    .filter((item): item is Partial<Experiment> => Boolean(item && typeof item === 'object'))
    .map((exp, idx) => {
      const id = typeof exp.id === 'string' ? exp.id : `EXP-${String(idx + 1).padStart(2, '0')}`;
      const seed = fallbackById.get(id);
      const isDefault = typeof exp.isDefault === 'boolean' ? exp.isDefault : Boolean(seed);
      const kind = exp.kind ?? seed?.kind ?? 'manual_numeric';
      const direction =
        exp.direction === 'lower_is_better' || exp.direction === 'higher_is_better'
          ? exp.direction
          : seed?.direction ?? 'higher_is_better';
      const scaleThreshold =
        typeof exp.scaleThreshold === 'number' && Number.isFinite(exp.scaleThreshold)
          ? exp.scaleThreshold
          : seed?.scaleThreshold ?? 80;
      const stopBoundary =
        typeof exp.stopBoundary === 'number' && Number.isFinite(exp.stopBoundary)
          ? exp.stopBoundary
          : seed?.stopBoundary ?? 50;

      return {
        id,
        datasetId: typeof exp.datasetId === 'string' ? exp.datasetId : datasetId,
        isDefault,
        kind,
        name: typeof exp.name === 'string' ? exp.name : seed?.name ?? 'Custom experiment',
        hypothesis: typeof exp.hypothesis === 'string' ? exp.hypothesis : seed?.hypothesis ?? '',
        strategyLabel:
          typeof exp.strategyLabel === 'string' ? exp.strategyLabel : seed?.strategyLabel ?? 'Custom',
        linkedChannels:
          typeof exp.linkedChannels === 'string'
            ? exp.linkedChannels
            : seed?.linkedChannels ?? 'All',
        owner: typeof exp.owner === 'string' ? exp.owner : seed?.owner ?? '',
        startDate: typeof exp.startDate === 'string' ? exp.startDate : seed?.startDate ?? '',
        reviewDate: typeof exp.reviewDate === 'string' ? exp.reviewDate : seed?.reviewDate ?? '',
        endDate: typeof exp.endDate === 'string' ? exp.endDate : seed?.endDate ?? '',
        status: normalizeLegacyStatus(exp.status, seed?.status ?? 'Planned'),
        kpi: typeof exp.kpi === 'string' ? exp.kpi : seed?.kpi ?? 'Custom KPI',
        kpiUnit: typeof exp.kpiUnit === 'string' ? exp.kpiUnit : seed?.kpiUnit ?? '',
        baselineDefinition:
          typeof exp.baselineDefinition === 'string'
            ? exp.baselineDefinition
            : seed?.baselineDefinition ?? '',
        direction,
        scaleThreshold,
        stopBoundary,
        scaleCriteria:
          typeof exp.scaleCriteria === 'string' ? exp.scaleCriteria : seed?.scaleCriteria ?? '',
        stopCriteria:
          typeof exp.stopCriteria === 'string' ? exp.stopCriteria : seed?.stopCriteria ?? '',
        minSampleSize:
          exp.minSampleSize === null
            ? null
            : typeof exp.minSampleSize === 'number' && Number.isFinite(exp.minSampleSize)
            ? exp.minSampleSize
            : seed?.minSampleSize ?? null,
        minSampleUnit:
          typeof exp.minSampleUnit === 'string'
            ? exp.minSampleUnit
            : seed?.minSampleUnit ?? 'samples',
        minObservationDays:
          exp.minObservationDays === null
            ? null
            : typeof exp.minObservationDays === 'number' && Number.isFinite(exp.minObservationDays)
            ? exp.minObservationDays
            : seed?.minObservationDays ?? null,
        measurement: mergeMeasurement(exp.measurement),
        decisionNotes:
          typeof exp.decisionNotes === 'string' ? exp.decisionNotes : seed?.decisionNotes ?? '',
        latestDecision: exp.latestDecision ?? null,
        linkedTaskIds: Array.isArray(exp.linkedTaskIds)
          ? exp.linkedTaskIds.filter((t): t is string => typeof t === 'string')
          : [],
        decisionLog: Array.isArray(exp.decisionLog) ? exp.decisionLog : [],
        unavailableReason:
          typeof exp.unavailableReason === 'string'
            ? exp.unavailableReason
            : seed?.unavailableReason ?? null,
      };
    });
}

function mergeTasks(rawList: unknown, fallbackList: ExecutionTask[]): ExecutionTask[] {
  if (!Array.isArray(rawList)) return fallbackList;
  return rawList
    .filter(
      (t): t is Partial<ExecutionTask> =>
        Boolean(
          t &&
            typeof t === 'object' &&
            typeof (t as ExecutionTask).id === 'string' &&
            typeof (t as ExecutionTask).title === 'string'
        )
    )
    .map((t) => ({
      id: t.id!,
      title: t.title!,
      owner: typeof t.owner === 'string' ? t.owner : 'Unassigned',
      dueDate: typeof t.dueDate === 'string' ? t.dueDate : '',
      campaign: typeof t.campaign === 'string' ? t.campaign : 'Operations',
      linkedCampaignId:
        typeof t.linkedCampaignId === 'string' ? t.linkedCampaignId : undefined,
      status: VALID_TASK_STATUSES.includes(t.status as TaskStatus)
        ? (t.status as TaskStatus)
        : 'To Do',
      impactNotes: typeof t.impactNotes === 'string' ? t.impactNotes : '',
      linkedExperimentId:
        typeof t.linkedExperimentId === 'string' ? t.linkedExperimentId : undefined,
      isSimulatedSource:
        typeof t.isSimulatedSource === 'boolean' ? t.isSimulatedSource : undefined,
    }));
}

function sanitizeBudgetSettings(
  raw: Partial<BudgetModelSettings> | undefined,
  fallback: BudgetModelSettings
): BudgetModelSettings {
  if (!raw || typeof raw !== 'object') return fallback;

  const mode: PlannerMode =
    raw.mode && VALID_PLANNER_MODES.includes(raw.mode) ? raw.mode : fallback.mode;
  const targetBasis: TargetBasis =
    raw.targetBasis && VALID_TARGET_BASES.includes(raw.targetBasis)
      ? raw.targetBasis
      : fallback.targetBasis;

  const totalBudget =
    typeof raw.totalBudget === 'number' && Number.isFinite(raw.totalBudget) && raw.totalBudget >= 0
      ? raw.totalBudget
      : fallback.totalBudget;

  const reserve =
    typeof raw.reserve === 'number' &&
    Number.isFinite(raw.reserve) &&
    raw.reserve >= 0 &&
    raw.reserve <= totalBudget
      ? raw.reserve
      : Math.min(fallback.reserve, totalBudget);

  const haloPct =
    typeof raw.haloPct === 'number' && validateHaloPct(raw.haloPct).valid
      ? raw.haloPct
      : fallback.haloPct;

  const targetAttendance =
    typeof raw.targetAttendance === 'number' &&
    Number.isFinite(raw.targetAttendance) &&
    raw.targetAttendance >= 0
      ? raw.targetAttendance
      : fallback.targetAttendance;

  const lockedChannels: Record<string, boolean> = { ...fallback.lockedChannels };
  if (raw.lockedChannels && typeof raw.lockedChannels === 'object') {
    for (const [key, val] of Object.entries(raw.lockedChannels)) {
      if (typeof val === 'boolean') {
        lockedChannels[key] = val;
      }
    }
  }

  const elasticities: Record<string, number> = { ...fallback.elasticities };
  if (raw.elasticities && typeof raw.elasticities === 'object') {
    for (const [key, val] of Object.entries(raw.elasticities)) {
      if (typeof val === 'number' && Number.isFinite(val) && val > 0 && val <= 1) {
        elasticities[key] = val;
      }
    }
  }

  return {
    mode,
    totalBudget,
    reserve,
    haloPct,
    targetAttendance,
    targetBasis,
    lockedChannels,
    elasticities,
  };
}

function sanitizeOperationalAssumptions(
  raw: Partial<OperationalAssumptions> | undefined,
  fallback: OperationalAssumptions
): OperationalAssumptions {
  if (!raw || typeof raw !== 'object') return fallback;

  const preset: OperationalPreset =
    raw.preset && VALID_PRESETS.includes(raw.preset) ? raw.preset : fallback.preset;

  const channelLeadCaps: Record<string, number | null> = { ...fallback.channelLeadCaps };
  if (raw.channelLeadCaps && typeof raw.channelLeadCaps === 'object') {
    for (const [key, val] of Object.entries(raw.channelLeadCaps)) {
      if (val === null) {
        channelLeadCaps[key] = null;
      } else if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
        channelLeadCaps[key] = Math.round(val);
      }
    }
  }

  const candidate: OperationalAssumptions = {
    preset,
    creativeRefresh: {
      enabled:
        typeof raw.creativeRefresh?.enabled === 'boolean'
          ? raw.creativeRefresh.enabled
          : fallback.creativeRefresh.enabled,
      paidSocialUpliftPct:
        typeof raw.creativeRefresh?.paidSocialUpliftPct === 'number'
          ? raw.creativeRefresh.paidSocialUpliftPct
          : fallback.creativeRefresh.paidSocialUpliftPct,
    },
    earlyLaunch: {
      enabled:
        typeof raw.earlyLaunch?.enabled === 'boolean'
          ? raw.earlyLaunch.enabled
          : fallback.earlyLaunch.enabled,
      registrationUpliftPct:
        typeof raw.earlyLaunch?.registrationUpliftPct === 'number'
          ? raw.earlyLaunch.registrationUpliftPct
          : fallback.earlyLaunch.registrationUpliftPct,
    },
    volunteers: {
      enabled:
        typeof raw.volunteers?.enabled === 'boolean'
          ? raw.volunteers.enabled
          : fallback.volunteers.enabled,
      activeCount:
        typeof raw.volunteers?.activeCount === 'number'
          ? raw.volunteers.activeCount
          : fallback.volunteers.activeCount,
      grossLeadsPerVolunteer:
        typeof raw.volunteers?.grossLeadsPerVolunteer === 'number'
          ? raw.volunteers.grossLeadsPerVolunteer
          : fallback.volunteers.grossLeadsPerVolunteer,
      duplicateDeductionPct:
        typeof raw.volunteers?.duplicateDeductionPct === 'number'
          ? raw.volunteers.duplicateDeductionPct
          : fallback.volunteers.duplicateDeductionPct,
      registrationRatePct:
        typeof raw.volunteers?.registrationRatePct === 'number'
          ? raw.volunteers.registrationRatePct
          : fallback.volunteers.registrationRatePct,
      confirmationRatePct:
        typeof raw.volunteers?.confirmationRatePct === 'number'
          ? raw.volunteers.confirmationRatePct
          : fallback.volunteers.confirmationRatePct,
      verifiedAttendanceRatePct:
        typeof raw.volunteers?.verifiedAttendanceRatePct === 'number'
          ? raw.volunteers.verifiedAttendanceRatePct
          : fallback.volunteers.verifiedAttendanceRatePct,
    },
    gateRecovery: {
      enabled:
        typeof raw.gateRecovery?.enabled === 'boolean'
          ? raw.gateRecovery.enabled
          : fallback.gateRecovery.enabled,
      preventionRatePct:
        typeof raw.gateRecovery?.preventionRatePct === 'number'
          ? raw.gateRecovery.preventionRatePct
          : fallback.gateRecovery.preventionRatePct,
    },
    waitlistRecovery: {
      enabled:
        typeof raw.waitlistRecovery?.enabled === 'boolean'
          ? raw.waitlistRecovery.enabled
          : fallback.waitlistRecovery.enabled,
      recoveryRatePct:
        typeof raw.waitlistRecovery?.recoveryRatePct === 'number'
          ? raw.waitlistRecovery.recoveryRatePct
          : fallback.waitlistRecovery.recoveryRatePct,
      eligibilityPct:
        typeof raw.waitlistRecovery?.eligibilityPct === 'number'
          ? raw.waitlistRecovery.eligibilityPct
          : fallback.waitlistRecovery.eligibilityPct,
    },
    walkIns: typeof raw.walkIns === 'number' ? raw.walkIns : fallback.walkIns,
    channelLeadCaps,
    enforceLeadCaps:
      typeof raw.enforceLeadCaps === 'boolean' ? raw.enforceLeadCaps : fallback.enforceLeadCaps,
    venueCapacity:
      raw.venueCapacity === null
        ? null
        : typeof raw.venueCapacity === 'number' && Number.isFinite(raw.venueCapacity)
        ? Math.round(raw.venueCapacity)
        : fallback.venueCapacity,
    estimatedUniqueReach:
      raw.estimatedUniqueReach === null
        ? null
        : typeof raw.estimatedUniqueReach === 'number' && Number.isFinite(raw.estimatedUniqueReach)
        ? Math.round(raw.estimatedUniqueReach)
        : fallback.estimatedUniqueReach,
  };

  return validateOperationalAssumptions(candidate).valid ? candidate : fallback;
}

/**
 * Switches active project/dataset without leaking experiments, tasks,
 * campaign records, simulator change logs, budgets, or assumptions across datasets (§6, E16, D15).
 */
export function switchDatasetWorkspace(
  state: PersistedDashboardState,
  targetDataset: BenchmarkDataset
): PersistedDashboardState {
  const currentId = state.activeDatasetId;
  const currentRecord: ProjectScopedRecords = {
    experiments: state.experiments,
    tasks: state.tasks,
    campaignRecords: state.campaignRecords,
    simulatorChanges: state.simulatorChanges,
    savedScenarios: state.savedScenarios ?? [],
    activeScenarioId: state.activeScenarioId ?? 'preset_base',
    datasetMode: state.datasetMode,
    channelBudgets: state.channelBudgets,
    budgetSettings: state.budgetSettings,
    operationalAssumptions: state.operationalAssumptions,
    capEnforcement: state.capEnforcement,
  };
  const savedProjects: Record<string, ProjectScopedRecords> = {
    ...(state.projectRecordsByDataset ?? {}),
    [currentId]: currentRecord,
  };

  if (targetDataset.id === currentId) {
    return {
      ...state,
      projectRecordsByDataset: savedProjects,
    };
  }

  const existingTarget = savedProjects[targetDataset.id];
  const freshTarget = createSolvedInitialState(targetDataset);
  const nextRecords: ProjectScopedRecords = existingTarget
    ? {
        experiments: existingTarget.experiments,
        tasks: existingTarget.tasks,
        campaignRecords: existingTarget.campaignRecords,
        simulatorChanges: existingTarget.simulatorChanges,
        savedScenarios: (existingTarget.savedScenarios ?? []).filter(
          (s) => s.datasetId === targetDataset.id
        ),
        activeScenarioId: existingTarget.activeScenarioId ?? 'preset_base',
        datasetMode: existingTarget.datasetMode ?? 'plan_2026',
        channelBudgets: existingTarget.channelBudgets ?? freshTarget.channelBudgets,
        budgetSettings: existingTarget.budgetSettings ?? freshTarget.budgetSettings,
        operationalAssumptions:
          existingTarget.operationalAssumptions ?? freshTarget.operationalAssumptions,
        capEnforcement: existingTarget.capEnforcement ?? true,
      }
    : {
        experiments: freshTarget.experiments,
        tasks: freshTarget.tasks,
        campaignRecords: [],
        simulatorChanges: [],
        savedScenarios: [],
        activeScenarioId: 'preset_base',
        datasetMode: freshTarget.datasetMode,
        channelBudgets: freshTarget.channelBudgets,
        budgetSettings: freshTarget.budgetSettings,
        operationalAssumptions: freshTarget.operationalAssumptions,
        capEnforcement: freshTarget.capEnforcement,
      };

  return {
    ...state,
    activeDatasetId: targetDataset.id,
    datasetMode: nextRecords.datasetMode ?? 'plan_2026',
    activeScenarioId: nextRecords.activeScenarioId ?? 'preset_base',
    savedScenarios: nextRecords.savedScenarios ?? [],
    channelBudgets: nextRecords.channelBudgets ?? freshTarget.channelBudgets,
    budgetSettings: nextRecords.budgetSettings ?? freshTarget.budgetSettings,
    operationalAssumptions:
      nextRecords.operationalAssumptions ?? freshTarget.operationalAssumptions,
    capEnforcement: nextRecords.capEnforcement ?? true,
    experiments: nextRecords.experiments,
    tasks: nextRecords.tasks,
    campaignRecords: nextRecords.campaignRecords,
    simulatorChanges: nextRecords.simulatorChanges,
    projectRecordsByDataset: {
      ...savedProjects,
      [targetDataset.id]: nextRecords,
    },
  };
}

export function loadDashboardState(storageKey = STORAGE_KEY): PersistedDashboardState {
  const fallback = createSolvedInitialState(DEFAULT_BENCHMARK_DATASET);
  if (typeof window === 'undefined') return fallback;

  try {
    let raw = window.localStorage.getItem(storageKey);
    if (!raw && storageKey === STORAGE_KEY) {
      for (const legacyKey of LEGACY_STORAGE_KEYS) {
        const candidate = window.localStorage.getItem(legacyKey);
        if (candidate) {
          raw = candidate;
          break;
        }
      }
    }
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedDashboardState>;

    const activeDatasetId =
      typeof parsed.activeDatasetId === 'string' && parsed.activeDatasetId.trim()
        ? parsed.activeDatasetId
        : fallback.activeDatasetId;

    const datasetMode: DatasetMode =
      parsed.datasetMode && VALID_MODES.includes(parsed.datasetMode)
        ? parsed.datasetMode
        : fallback.datasetMode;

    const budgetSettings = sanitizeBudgetSettings(
      parsed.budgetSettings,
      createDefaultBudgetSettings(DEFAULT_BENCHMARK_DATASET)
    );
    const operationalAssumptions = sanitizeOperationalAssumptions(
      parsed.operationalAssumptions,
      createOperationalPreset('base', DEFAULT_BENCHMARK_DATASET.channels)
    );

    const channelBudgets: Record<string, number> = {};
    if (activeDatasetId === DEFAULT_BENCHMARK_DATASET.id) {
      for (const ch of CHANNEL_BENCHMARKS) {
        const { minSpend, maxSpend } = getChannelBounds(ch);
        const savedVal = parsed.channelBudgets?.[ch.id];
        channelBudgets[ch.id] =
          typeof savedVal === 'number' && Number.isFinite(savedVal)
            ? Math.min(maxSpend, Math.max(minSpend, Math.round(savedVal)))
            : fallback.channelBudgets[ch.id] ?? ch.histSpend;
      }
    } else if (parsed.channelBudgets && typeof parsed.channelBudgets === 'object') {
      for (const [k, val] of Object.entries(parsed.channelBudgets)) {
        if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
          channelBudgets[k] = Math.round(val);
        }
      }
    }

    const experiments = mergeExperiments(
      parsed.experiments,
      fallback.experiments,
      activeDatasetId
    );
    const tasks = mergeTasks(parsed.tasks, fallback.tasks);
    const campaignRecords: CampaignRecordSnapshot[] = Array.isArray(parsed.campaignRecords)
      ? parsed.campaignRecords
      : [];
    const simulatorChanges: SimulatorChangeRecord[] = Array.isArray(parsed.simulatorChanges)
      ? parsed.simulatorChanges
      : [];
    const savedScenarios: SavedScenario[] = Array.isArray(parsed.savedScenarios)
      ? parsed.savedScenarios.filter(
          (s): s is SavedScenario =>
            Boolean(s && typeof s.id === 'string' && typeof s.name === 'string' && s.datasetId === activeDatasetId)
        )
      : [];
    const activeScenarioId =
      typeof parsed.activeScenarioId === 'string' && parsed.activeScenarioId.trim()
        ? parsed.activeScenarioId
        : 'preset_base';
    const capEnforcement =
      typeof parsed.capEnforcement === 'boolean' ? parsed.capEnforcement : true;

    const projectRecordsByDataset: Record<string, ProjectScopedRecords> = {
      ...(parsed.projectRecordsByDataset ?? {}),
      [activeDatasetId]: {
        experiments,
        tasks,
        campaignRecords,
        simulatorChanges,
        savedScenarios,
        activeScenarioId,
        datasetMode,
        channelBudgets,
        budgetSettings,
        operationalAssumptions,
        capEnforcement,
      },
    };

    return {
      activeDatasetId,
      datasetMode,
      activeScenarioId,
      savedScenarios,
      channelBudgets,
      budgetSettings,
      operationalAssumptions,
      experiments,
      tasks,
      campaignRecords,
      simulatorChanges,
      projectRecordsByDataset,
      capEnforcement,
    };
  } catch {
    return fallback;
  }
}

export function saveDashboardState(
  state: PersistedDashboardState,
  storageKey = STORAGE_KEY
): void {
  if (typeof window === 'undefined') return;
  try {
    const synced: PersistedDashboardState = {
      ...state,
      projectRecordsByDataset: {
        ...(state.projectRecordsByDataset ?? {}),
        [state.activeDatasetId]: {
          experiments: state.experiments,
          tasks: state.tasks,
          campaignRecords: state.campaignRecords,
          simulatorChanges: state.simulatorChanges,
          savedScenarios: state.savedScenarios ?? [],
          activeScenarioId: state.activeScenarioId ?? 'preset_base',
          datasetMode: state.datasetMode,
          channelBudgets: state.channelBudgets,
          budgetSettings: state.budgetSettings,
          operationalAssumptions: state.operationalAssumptions,
          capEnforcement: state.capEnforcement,
        },
      },
    };
    window.localStorage.setItem(storageKey, JSON.stringify(synced));
  } catch {
    // Ignore storage quota errors in restricted environments
  }
}

export function clearDashboardState(storageKey = STORAGE_KEY): PersistedDashboardState {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(storageKey);
      if (storageKey === STORAGE_KEY) {
        for (const legacyKey of LEGACY_STORAGE_KEYS) {
          window.localStorage.removeItem(legacyKey);
        }
      }
    } catch {
      // Ignore storage errors
    }
  }
  return createSolvedInitialState(DEFAULT_BENCHMARK_DATASET);
}
