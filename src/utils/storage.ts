import {
  CHANNEL_BENCHMARKS,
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
  TaskStatus,
} from '../types/growth';
import { createSolvedInitialState, getChannelBounds } from './calculations';

export const STORAGE_KEY = 'risa_campusfest_mumbai_state_v2';

const VALID_MODES: DatasetMode[] = ['plan_2026', 'historical_2025'];
const VALID_EXP_STATUSES: ExperimentStatus[] = ['Active', 'Testing', 'Planned', 'Scaled', 'Stopped'];
const VALID_TASK_STATUSES: TaskStatus[] = ['To Do', 'In Progress', 'Done', 'Blocked'];
const VALID_PRESETS: OperationalPreset[] = ['base', 'stretch', 'custom'];

function mergeBudgetSettings(
  raw: Partial<BudgetModelSettings> | undefined,
  fallback: BudgetModelSettings
): BudgetModelSettings {
  if (!raw || typeof raw !== 'object') return fallback;

  const lockedChannels: Record<string, boolean> = { ...fallback.lockedChannels };
  if (raw.lockedChannels && typeof raw.lockedChannels === 'object') {
    for (const ch of CHANNEL_BENCHMARKS) {
      if (typeof raw.lockedChannels[ch.id] === 'boolean') {
        lockedChannels[ch.id] = raw.lockedChannels[ch.id];
      }
    }
  }

  const elasticities: Record<string, number> = { ...fallback.elasticities };
  if (raw.elasticities && typeof raw.elasticities === 'object') {
    for (const ch of CHANNEL_BENCHMARKS) {
      const val = raw.elasticities[ch.id];
      if (typeof val === 'number' && Number.isFinite(val) && val > 0 && val <= 1) {
        elasticities[ch.id] = val;
      }
    }
  }

  return {
    mode: raw.mode === 'target_led' || raw.mode === 'budget_led' ? raw.mode : fallback.mode,
    totalBudget:
      typeof raw.totalBudget === 'number' && Number.isFinite(raw.totalBudget) && raw.totalBudget >= 0
        ? raw.totalBudget
        : fallback.totalBudget,
    reserve:
      typeof raw.reserve === 'number' && Number.isFinite(raw.reserve) && raw.reserve >= 0
        ? raw.reserve
        : fallback.reserve,
    haloPct:
      typeof raw.haloPct === 'number' && Number.isFinite(raw.haloPct) && raw.haloPct >= 0 && raw.haloPct <= 100
        ? raw.haloPct
        : fallback.haloPct,
    targetAttendance:
      typeof raw.targetAttendance === 'number' && Number.isFinite(raw.targetAttendance) && raw.targetAttendance > 0
        ? raw.targetAttendance
        : fallback.targetAttendance,
    targetBasis:
      raw.targetBasis === 'campaign_attributed' || raw.targetBasis === 'total_verified'
        ? raw.targetBasis
        : fallback.targetBasis,
    lockedChannels,
    elasticities,
  };
}

function mergeOperationalAssumptions(
  raw: Partial<OperationalAssumptions> | undefined,
  fallback: OperationalAssumptions
): OperationalAssumptions {
  if (!raw || typeof raw !== 'object') return fallback;

  const numOr = (val: unknown, def: number, min = 0, max = Infinity) =>
    typeof val === 'number' && Number.isFinite(val) && val >= min && val <= max ? val : def;

  const channelLeadCaps: Record<string, number | null> = { ...fallback.channelLeadCaps };
  if (raw.channelLeadCaps && typeof raw.channelLeadCaps === 'object') {
    for (const ch of CHANNEL_BENCHMARKS) {
      const val = raw.channelLeadCaps[ch.id];
      if (val === null) {
        channelLeadCaps[ch.id] = null;
      } else if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
        channelLeadCaps[ch.id] = Math.round(val);
      }
    }
  }

  const preset: OperationalPreset =
    raw.preset && VALID_PRESETS.includes(raw.preset) ? raw.preset : fallback.preset;

  return {
    preset,
    creativeRefresh: {
      enabled:
        typeof raw.creativeRefresh?.enabled === 'boolean'
          ? raw.creativeRefresh.enabled
          : fallback.creativeRefresh.enabled,
      paidSocialUpliftPct: numOr(
        raw.creativeRefresh?.paidSocialUpliftPct,
        fallback.creativeRefresh.paidSocialUpliftPct,
        0
      ),
    },
    earlyLaunch: {
      enabled:
        typeof raw.earlyLaunch?.enabled === 'boolean'
          ? raw.earlyLaunch.enabled
          : fallback.earlyLaunch.enabled,
      registrationUpliftPct: numOr(
        raw.earlyLaunch?.registrationUpliftPct,
        fallback.earlyLaunch.registrationUpliftPct,
        0
      ),
    },
    volunteers: {
      enabled:
        typeof raw.volunteers?.enabled === 'boolean'
          ? raw.volunteers.enabled
          : fallback.volunteers.enabled,
      activeCount: Math.round(
        numOr(raw.volunteers?.activeCount, fallback.volunteers.activeCount, 0)
      ),
      grossLeadsPerVolunteer: numOr(
        raw.volunteers?.grossLeadsPerVolunteer,
        fallback.volunteers.grossLeadsPerVolunteer,
        0
      ),
      duplicateDeductionPct: numOr(
        raw.volunteers?.duplicateDeductionPct,
        fallback.volunteers.duplicateDeductionPct,
        0,
        100
      ),
      registrationRatePct: numOr(
        raw.volunteers?.registrationRatePct,
        fallback.volunteers.registrationRatePct,
        0,
        100
      ),
      confirmationRatePct: numOr(
        raw.volunteers?.confirmationRatePct,
        fallback.volunteers.confirmationRatePct,
        0,
        100
      ),
      verifiedAttendanceRatePct: numOr(
        raw.volunteers?.verifiedAttendanceRatePct,
        fallback.volunteers.verifiedAttendanceRatePct,
        0,
        100
      ),
    },
    gateRecovery: {
      enabled:
        typeof raw.gateRecovery?.enabled === 'boolean'
          ? raw.gateRecovery.enabled
          : fallback.gateRecovery.enabled,
      preventionRatePct: numOr(
        raw.gateRecovery?.preventionRatePct,
        fallback.gateRecovery.preventionRatePct,
        0,
        100
      ),
    },
    waitlistRecovery: {
      enabled:
        typeof raw.waitlistRecovery?.enabled === 'boolean'
          ? raw.waitlistRecovery.enabled
          : fallback.waitlistRecovery.enabled,
      recoveryRatePct: numOr(
        raw.waitlistRecovery?.recoveryRatePct,
        fallback.waitlistRecovery.recoveryRatePct,
        0,
        100
      ),
      eligibilityPct: numOr(
        raw.waitlistRecovery?.eligibilityPct,
        fallback.waitlistRecovery.eligibilityPct,
        0,
        100
      ),
    },
    walkIns: numOr(raw.walkIns, fallback.walkIns, 0),
    channelLeadCaps,
    enforceLeadCaps:
      typeof raw.enforceLeadCaps === 'boolean' ? raw.enforceLeadCaps : fallback.enforceLeadCaps,
    venueCapacity:
      raw.venueCapacity === null
        ? null
        : typeof raw.venueCapacity === 'number' && Number.isFinite(raw.venueCapacity) && raw.venueCapacity >= 0
        ? Math.round(raw.venueCapacity)
        : fallback.venueCapacity,
    estimatedUniqueReach:
      raw.estimatedUniqueReach === null
        ? null
        : typeof raw.estimatedUniqueReach === 'number' &&
          Number.isFinite(raw.estimatedUniqueReach) &&
          raw.estimatedUniqueReach >= 0
        ? Math.round(raw.estimatedUniqueReach)
        : fallback.estimatedUniqueReach,
  };
}

export function loadDashboardState(): PersistedDashboardState {
  const fallback = createSolvedInitialState(DEFAULT_BENCHMARK_DATASET);
  if (typeof window === 'undefined') return fallback;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedDashboardState>;

    const datasetMode: DatasetMode =
      parsed.datasetMode && VALID_MODES.includes(parsed.datasetMode)
        ? parsed.datasetMode
        : fallback.datasetMode;

    const channelBudgets: Record<string, number> = {};
    for (const ch of CHANNEL_BENCHMARKS) {
      const { minSpend, maxSpend } = getChannelBounds(ch);
      const savedVal = parsed.channelBudgets?.[ch.id];
      channelBudgets[ch.id] =
        typeof savedVal === 'number' && Number.isFinite(savedVal)
          ? Math.min(maxSpend, Math.max(minSpend, Math.round(savedVal)))
          : fallback.channelBudgets[ch.id] ?? ch.histSpend;
    }

    const budgetSettings = mergeBudgetSettings(
      parsed.budgetSettings,
      createDefaultBudgetSettings(DEFAULT_BENCHMARK_DATASET)
    );
    const operationalAssumptions = mergeOperationalAssumptions(
      parsed.operationalAssumptions,
      createOperationalPreset('base', CHANNEL_BENCHMARKS)
    );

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
    } catch {
      // Ignore storage errors
    }
  }
  return createSolvedInitialState(DEFAULT_BENCHMARK_DATASET);
}
