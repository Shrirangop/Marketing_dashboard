import { CHANNEL_SEEDS, createInitialState } from '../data/seedData';
import type {
  DatasetMode,
  ExecutionTask,
  Experiment,
  ExperimentStatus,
  PersistedDashboardState,
  TaskStatus,
} from '../types/growth';
import { clampChannelSpend } from './calculations';

export const STORAGE_KEY = 'risa_campusfest_mumbai_state_v1';

const VALID_MODES: DatasetMode[] = ['plan_2026', 'historical_2025'];
const VALID_EXP_STATUSES: ExperimentStatus[] = ['Active', 'Testing', 'Planned', 'Scaled', 'Stopped'];
const VALID_TASK_STATUSES: TaskStatus[] = ['To Do', 'In Progress', 'Done', 'Blocked'];

export function loadDashboardState(): PersistedDashboardState {
  const fallback = createInitialState();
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
    for (const ch of CHANNEL_SEEDS) {
      const savedVal = parsed.channelBudgets?.[ch.id];
      channelBudgets[ch.id] =
        typeof savedVal === 'number' && Number.isFinite(savedVal)
          ? clampChannelSpend(ch, savedVal)
          : ch.planSpend;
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
  return createInitialState();
}
