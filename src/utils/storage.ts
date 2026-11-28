import {
  DEFAULT_BENCHMARK_DATASET,
  createDefaultBudgetSettings,
  createOperationalPreset,
} from '../data/seedData';
import type {
  BudgetModelSettings,
  DatasetMode,
  ExecutionTask,
  Experiment,
  ExperimentStatus,
  OperationalAssumptions,
  OperationalPreset,
  PersistedDashboardState,
  PlannerMode,
  TargetBasis,
  TaskStatus,
} from '../types/growth';
import {
  createSolvedInitialState,
  getChannelBounds,
  validateHaloPct,
  validateOperationalAssumptions,
} from './calculations';

export const STORAGE_KEY = 'risa_campusfest_mumbai_state_v2';
const LEGACY_STORAGE_KEY = 'risa_campusfest_mumbai_state_v1';

const VALID_MODES: DatasetMode[] = ['plan_2026', 'historical_2025'];
const VALID_EXP_STATUSES: ExperimentStatus[] = ['Active', 'Testing', 'Planned', 'Scaled', 'Stopped'];
const VALID_TASK_STATUSES: TaskStatus[] = ['To Do', 'In Progress', 'Done', 'Blocked'];
const VALID_PLANNER_MODES: PlannerMode[] = ['budget_led', 'target_led'];
const VALID_TARGET_BASES: TargetBasis[] = ['total_verified', 'campaign_attributed'];
const VALID_PRESETS: OperationalPreset[] = ['base', 'stretch', 'custom'];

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

  const lockedChannels: Record<string, boolean> = {};
  const elasticities: Record<string, number> = {};
  for (const ch of DEFAULT_BENCHMARK_DATASET.channels) {
    lockedChannels[ch.id] = Boolean(raw.lockedChannels?.[ch.id]);
    const savedBeta = raw.elasticities?.[ch.id];
    elasticities[ch.id] =
      typeof savedBeta === 'number' && Number.isFinite(savedBeta) && savedBeta > 0 && savedBeta <= 1
        ? savedBeta
        : ch.defaultElasticity;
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

  const channelLeadCaps: Record<string, number | null> = {};
  for (const ch of DEFAULT_BENCHMARK_DATASET.channels) {
    const savedCap = raw.channelLeadCaps?.[ch.id];
    if (savedCap === null) {
      channelLeadCaps[ch.id] = null;
    } else if (typeof savedCap === 'number' && Number.isFinite(savedCap) && savedCap >= 0) {
      channelLeadCaps[ch.id] = Math.round(savedCap);
    } else {
      channelLeadCaps[ch.id] = ch.defaultLeadCap;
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

export function loadDashboardState(): PersistedDashboardState {
  const fallback = createSolvedInitialState(DEFAULT_BENCHMARK_DATASET);
  if (typeof window === 'undefined') return fallback;

  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedDashboardState>;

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
    for (const ch of DEFAULT_BENCHMARK_DATASET.channels) {
      const { minSpend, maxSpend } = getChannelBounds(ch);
      const savedVal = parsed.channelBudgets?.[ch.id];
      channelBudgets[ch.id] =
        typeof savedVal === 'number' && Number.isFinite(savedVal)
          ? Math.min(maxSpend, Math.max(minSpend, Math.round(savedVal)))
          : fallback.channelBudgets[ch.id];
    }

    const experiments: Experiment[] =
      Array.isArray(parsed.experiments) && parsed.experiments.length > 0
        ? parsed.experiments.map((exp, idx) => {
            const seed = fallback.experiments[idx];
            return {
              id: typeof exp?.id === 'string' ? exp.id : seed?.id ?? `EXP-0${idx + 1}`,
              name: typeof exp?.name === 'string' ? exp.name : seed?.name ?? 'Experiment',
              kpi: typeof exp?.kpi === 'string' ? exp.kpi : seed?.kpi ?? '',
              scaleCriteria:
                typeof exp?.scaleCriteria === 'string' ? exp.scaleCriteria : seed?.scaleCriteria ?? '',
              stopCriteria:
                typeof exp?.stopCriteria === 'string' ? exp.stopCriteria : seed?.stopCriteria ?? '',
              status: VALID_EXP_STATUSES.includes(exp?.status as ExperimentStatus)
                ? (exp.status as ExperimentStatus)
                : seed?.status ?? 'Planned',
              decisionNotes:
                typeof exp?.decisionNotes === 'string'
                  ? exp.decisionNotes
                  : seed?.decisionNotes ?? '',
              linkedChannels:
                typeof exp?.linkedChannels === 'string'
                  ? exp.linkedChannels
                  : seed?.linkedChannels ?? 'All',
            };
          })
        : fallback.experiments;

    const tasks: ExecutionTask[] = Array.isArray(parsed.tasks)
      ? parsed.tasks
          .filter((t) => t && typeof t.id === 'string' && typeof t.title === 'string')
          .map((t) => ({
            id: t.id,
            title: t.title,
            owner: typeof t.owner === 'string' ? t.owner : 'Unassigned',
            dueDate: typeof t.dueDate === 'string' ? t.dueDate : '2026-02-28',
            campaign: typeof t.campaign === 'string' ? t.campaign : 'Operations',
            status: VALID_TASK_STATUSES.includes(t.status as TaskStatus)
              ? (t.status as TaskStatus)
              : 'To Do',
            impactNotes: typeof t.impactNotes === 'string' ? t.impactNotes : '',
          }))
      : fallback.tasks;

    const capEnforcement =
      typeof parsed.capEnforcement === 'boolean' ? parsed.capEnforcement : true;

    return {
      datasetMode,
      channelBudgets,
      budgetSettings,
      operationalAssumptions,
      experiments,
      tasks,
      capEnforcement,
    };
  } catch {
    return fallback;
  }
}

export function saveDashboardState(state: PersistedDashboardState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in restricted environments
  }
}

export function clearDashboardState(): PersistedDashboardState {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
  return createSolvedInitialState(DEFAULT_BENCHMARK_DATASET);
}
