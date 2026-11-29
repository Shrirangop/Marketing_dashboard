import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, MotionConfig } from 'motion/react';
import { BudgetSimulatorView } from './components/BudgetSimulatorView';
import { CampaignsView } from './components/CampaignsView';
import { CopilotPanel } from './components/CopilotPanel';
import { DataManagerModal } from './components/DataManagerModal';
import { ExecutionTrackerView } from './components/ExecutionTrackerView';
import { ExperimentsView } from './components/ExperimentsView';
import { OverviewView } from './components/OverviewView';
import { ConfirmResetModal } from './components/Phase2Modal';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { DEFAULT_BENCHMARK_DATASET } from './data/seedData';
import type { NormalizedWorkbookDataset } from './types/dataFoundation';
import type {
  BudgetModelSettings,
  DatasetMode,
  ExecutionTask,
  Experiment,
  NavView,
  OperationalAssumptions,
  PersistedDashboardState,
  SimulatorChangeRecord,
} from './types/growth';
import {
  computeScenarioDashboard,
  createSolvedInitialState,
  solveOptimalAllocation,
} from './utils/calculations';
import {
  computeActiveCampaignSummary,
  computeHistoricalSnapshot,
  deriveBenchmarkDataset,
} from './utils/dataAnalytics';
import {
  createActiveCampaign,
  syncSupportedExperimentSnapshots,
  updateActiveCampaign,
  upsertActiveCampaignObservation,
  type ActiveCampaignInput,
  type ActiveObservationInput,
} from './utils/activeCampaigns';
import {
  PRESET_BASE_ID,
  PRESET_STRETCH_ID,
  deleteCustomScenario,
  hasUnsavedScenarioEdits,
  loadScenarioWorkingState,
  saveNewCustomScenario,
  updateCustomScenario,
} from './utils/scenarios';
import type { CopilotWorkspaceSnapshot } from './utils/copilotTools';
import { resolveExperimentWithCampaignRecords } from './utils/experiments';
import {
  createBrowserDataFoundationBackend,
  createInitialDataFoundationSnapshot,
  loadDataFoundationSnapshot,
  persistAndActivateImportedDataset,
  type DataFoundationSnapshot,
} from './utils/persistence';
import {
  clearDashboardState,
  loadDashboardState,
  saveDashboardState,
  switchDatasetWorkspace,
} from './utils/storage';

export default function App() {
  const storageBackend = useMemo(() => createBrowserDataFoundationBackend(), []);
  const [foundation, setFoundation] = useState<DataFoundationSnapshot>(() =>
    createInitialDataFoundationSnapshot()
  );
  const [foundationHydrated, setFoundationHydrated] = useState(false);

  const [state, setState] = useState<PersistedDashboardState>(() => loadDashboardState());
  const [activeView, setActiveView] = useState<NavView>('overview');
  const [taskCampaignFilterId, setTaskCampaignFilterId] = useState<string | null>(null);
  const [scenarioMismatchMessage, setScenarioMismatchMessage] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [copilotModalOpen, setCopilotModalOpen] = useState(false);
  const [dataManagerOpen, setDataManagerOpen] = useState(false);
  const [resetModalOpen, setResetModalOpen] = useState(false);

  // Hydrate persisted IndexedDB / browser data foundation snapshot on mount
  useEffect(() => {
    let cancelled = false;
    loadDataFoundationSnapshot(storageBackend).then((loaded) => {
      if (cancelled) return;
      setFoundation(loaded);
      setFoundationHydrated(true);
      if (loaded.activeDatasetId && loaded.datasetsById[loaded.activeDatasetId]) {
        const ds = loaded.datasetsById[loaded.activeDatasetId];
        const asOf = loaded.asOfDateByDatasetId[loaded.activeDatasetId];
        const derived = deriveBenchmarkDataset(ds, asOf);
        setState((prev) =>
          prev.activeDatasetId === loaded.activeDatasetId
            ? prev
            : switchDatasetWorkspace(prev, derived)
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [storageBackend]);

  // Persist user edits automatically to localStorage
  useEffect(() => {
    saveDashboardState(state);
  }, [state]);

  // Persist foundation changes (as-of date, active project, active campaign edits) after hydration
  useEffect(() => {
    if (!foundationHydrated) return;
    storageBackend.write(foundation).catch(() => {
      // Preserve in-memory state if background write fails
    });
  }, [foundation, foundationHydrated, storageBackend]);

  const activeWorkbookDataset = useMemo(
    () =>
      foundation.datasetsById[state.activeDatasetId] ??
      foundation.datasetsById[DEFAULT_BENCHMARK_DATASET.id] ??
      Object.values(foundation.datasetsById)[0],
    [foundation.datasetsById, state.activeDatasetId]
  );

  const activeAsOfDate =
    foundation.asOfDateByDatasetId[activeWorkbookDataset.datasetId] ??
    activeWorkbookDataset.event.history_end.slice(0, 10);

  const historicalMetrics = useMemo(
    () => computeHistoricalSnapshot(activeWorkbookDataset, activeAsOfDate),
    [activeWorkbookDataset, activeAsOfDate]
  );

  const activeCampaignDataset =
    foundation.activeCampaignsByDatasetId[activeWorkbookDataset.datasetId] ??
    Object.values(foundation.activeCampaignsByDatasetId)[0];

  const activeCampaignSummary = useMemo(
    () => computeActiveCampaignSummary(activeCampaignDataset),
    [activeCampaignDataset]
  );

  const activeBenchmarkDataset = useMemo(
    () => deriveBenchmarkDataset(activeWorkbookDataset),
    [activeWorkbookDataset]
  );

  const activeComputed = useMemo(
    () =>
      computeScenarioDashboard({
        mode: state.datasetMode,
        dataset: activeBenchmarkDataset,
        channelBudgets: state.channelBudgets,
        budgetSettings: state.budgetSettings,
        operationalAssumptions: state.operationalAssumptions,
        tasks: state.tasks,
      }),
    [
      state.datasetMode,
      activeBenchmarkDataset,
      state.channelBudgets,
      state.budgetSettings,
      state.operationalAssumptions,
      state.tasks,
    ]
  );

  // Budget simulator always evaluates the live plan model for the active dataset
  const planComputed = useMemo(
    () =>
      state.datasetMode === 'plan_2026'
        ? activeComputed
        : computeScenarioDashboard({
            mode: 'plan_2026',
            dataset: activeBenchmarkDataset,
            channelBudgets: state.channelBudgets,
            budgetSettings: state.budgetSettings,
            operationalAssumptions: state.operationalAssumptions,
            tasks: state.tasks,
          }),
    [
      state.datasetMode,
      activeComputed,
      activeBenchmarkDataset,
      state.channelBudgets,
      state.budgetSettings,
      state.operationalAssumptions,
      state.tasks,
    ]
  );

  const resolvedExperiments = useMemo(
    () =>
      state.experiments.map((exp) =>
        resolveExperimentWithCampaignRecords(exp, state.campaignRecords)
      ),
    [state.experiments, state.campaignRecords]
  );

  const hasCustomEdits = useMemo(() => {
    const initial = createSolvedInitialState(activeBenchmarkDataset);
    return (
      JSON.stringify(state.channelBudgets) !== JSON.stringify(initial.channelBudgets) ||
      JSON.stringify(state.budgetSettings) !== JSON.stringify(initial.budgetSettings) ||
      JSON.stringify(state.operationalAssumptions) !==
        JSON.stringify(initial.operationalAssumptions) ||
      JSON.stringify(state.experiments) !== JSON.stringify(initial.experiments) ||
      JSON.stringify(state.tasks) !== JSON.stringify(initial.tasks)
    );
  }, [
    activeBenchmarkDataset,
    state.channelBudgets,
    state.budgetSettings,
    state.operationalAssumptions,
    state.experiments,
    state.tasks,
  ]);

  const activeExperimentsCount = useMemo(
    () => resolvedExperiments.filter((e) => e.status === 'Running').length,
    [resolvedExperiments]
  );

  const handleChangeDataset = (mode: DatasetMode) => {
    setState((prev) => ({ ...prev, datasetMode: mode }));
  };

  const handleSelectProjectDataset = (datasetId: string) => {
    const target = foundation.datasetsById[datasetId];
    if (!target) return;
    const asOf =
      foundation.asOfDateByDatasetId[datasetId] ?? target.event.history_end.slice(0, 10);
    const derived = deriveBenchmarkDataset(target, asOf);
    setTaskCampaignFilterId(null);
    setFoundation((prev) => ({
      ...prev,
      activeDatasetId: datasetId,
    }));
    setState((prev) => switchDatasetWorkspace(prev, derived));
  };

  const handleCreateActiveCampaign = (input: ActiveCampaignInput) => {
    const res = createActiveCampaign(activeCampaignDataset, input);
    if (!res.ok) return { ok: false, error: res.error };
    setFoundation((prev) => ({
      ...prev,
      activeCampaignsByDatasetId: {
        ...prev.activeCampaignsByDatasetId,
        [activeWorkbookDataset.datasetId]: res.nextActive,
      },
    }));
    return { ok: true };
  };

  const handleUpdateActiveCampaign = (
    campaignId: string,
    patch: Partial<ActiveCampaignInput>
  ) => {
    const res = updateActiveCampaign(activeCampaignDataset, campaignId, patch);
    if (!res.ok) return { ok: false, error: res.error };
    setFoundation((prev) => ({
      ...prev,
      activeCampaignsByDatasetId: {
        ...prev.activeCampaignsByDatasetId,
        [activeWorkbookDataset.datasetId]: res.nextActive,
      },
    }));
    const renamed = res.nextActive.campaigns.find((c) => c.campaign_id === campaignId);
    if (renamed) {
      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.linkedCampaignId === campaignId ? { ...t, campaign: renamed.campaign_name } : t
        ),
      }));
    }
    return { ok: true };
  };

  const handleUpsertActiveObservation = (input: ActiveObservationInput) => {
    const res = upsertActiveCampaignObservation(activeCampaignDataset, input);
    if (!res.ok) return { ok: false, error: res.error };
    setFoundation((prev) => ({
      ...prev,
      activeCampaignsByDatasetId: {
        ...prev.activeCampaignsByDatasetId,
        [activeWorkbookDataset.datasetId]: res.nextActive,
      },
    }));
    setState((prev) => ({
      ...prev,
      campaignRecords: syncSupportedExperimentSnapshots({
        active: res.nextActive,
        experiments: prev.experiments,
        existingSnapshots: prev.campaignRecords,
      }),
    }));
    return { ok: true, warning: res.warning };
  };

  const handleChangeAsOfDate = (asOfDate: string) => {
    setFoundation((prev) => ({
      ...prev,
      asOfDateByDatasetId: {
        ...prev.asOfDateByDatasetId,
        [activeWorkbookDataset.datasetId]: asOfDate,
      },
    }));
  };

  const handleConfirmWorkbookImport = async (
    imported: NormalizedWorkbookDataset
  ): Promise<{ ok: boolean; error?: string }> => {
    const res = await persistAndActivateImportedDataset({
      backend: storageBackend,
      current: foundation,
      imported,
    });
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    const asOf = res.snapshot.asOfDateByDatasetId[imported.datasetId];
    const derived = deriveBenchmarkDataset(imported, asOf);
    setFoundation(res.snapshot);
    setState((prev) => switchDatasetWorkspace(prev, derived));
    return { ok: true };
  };

  const handleUpdateBudgets = (channelBudgets: Record<string, number>) => {
    setState((prev) => ({ ...prev, channelBudgets }));
  };

  const handleUpdateBudgetSettings = (
    nextSettings: BudgetModelSettings,
    reoptimise = true
  ) => {
    setState((prev) => {
      let nextBudgets = prev.channelBudgets;
      if (reoptimise) {
        const marketingBudget = Math.max(0, nextSettings.totalBudget - nextSettings.reserve);
        const opt = solveOptimalAllocation({
          dataset: activeBenchmarkDataset,
          marketingBudget,
          haloPct: nextSettings.haloPct,
          elasticities: nextSettings.elasticities,
          lockedChannels: nextSettings.lockedChannels,
          currentAllocations: prev.channelBudgets,
          leadCaps: prev.operationalAssumptions.channelLeadCaps,
          enforceLeadCaps: prev.operationalAssumptions.enforceLeadCaps,
          roundToRupees: true,
        });
        if (opt.feasible) {
          nextBudgets = opt.allocations;
        }
      }
      return {
        ...prev,
        budgetSettings: nextSettings,
        channelBudgets: nextBudgets,
      };
    });
  };

  const handleToggleChannelLock = (channelId: string) => {
    setState((prev) => ({
      ...prev,
      budgetSettings: {
        ...prev.budgetSettings,
        lockedChannels: {
          ...prev.budgetSettings.lockedChannels,
          [channelId]: !prev.budgetSettings.lockedChannels[channelId],
        },
      },
    }));
  };

  const handleRestoreOptimal = (): { ok: boolean; reason?: string } => {
    const clearedLocks = Object.fromEntries(
      Object.keys(state.budgetSettings.lockedChannels).map((id) => [id, false])
    );
    const marketingBudget = Math.max(
      0,
      state.budgetSettings.totalBudget - state.budgetSettings.reserve
    );
    const opt = solveOptimalAllocation({
      dataset: activeBenchmarkDataset,
      marketingBudget,
      haloPct: state.budgetSettings.haloPct,
      elasticities: state.budgetSettings.elasticities,
      lockedChannels: clearedLocks,
      currentAllocations: state.channelBudgets,
      leadCaps: state.operationalAssumptions.channelLeadCaps,
      enforceLeadCaps: state.operationalAssumptions.enforceLeadCaps,
      roundToRupees: true,
    });
    if (!opt.feasible) {
      return {
        ok: false,
        reason:
          opt.infeasibilityReason ??
          opt.unsupportedReason ??
          'Current budget and constraints are infeasible.',
      };
    }
    setState((prev) => ({
      ...prev,
      budgetSettings: {
        ...prev.budgetSettings,
        lockedChannels: clearedLocks,
      },
      channelBudgets: opt.allocations,
    }));
    return { ok: true };
  };

  const handleReoptimiseRemaining = (): { ok: boolean; reason?: string } => {
    const marketingBudget = Math.max(
      0,
      state.budgetSettings.totalBudget - state.budgetSettings.reserve
    );
    const opt = solveOptimalAllocation({
      dataset: activeBenchmarkDataset,
      marketingBudget,
      haloPct: state.budgetSettings.haloPct,
      elasticities: state.budgetSettings.elasticities,
      lockedChannels: state.budgetSettings.lockedChannels,
      currentAllocations: state.channelBudgets,
      leadCaps: state.operationalAssumptions.channelLeadCaps,
      enforceLeadCaps: state.operationalAssumptions.enforceLeadCaps,
      roundToRupees: true,
    });
    if (!opt.feasible) {
      return {
        ok: false,
        reason:
          opt.infeasibilityReason ??
          opt.unsupportedReason ??
          'Current budget and constraints are infeasible.',
      };
    }
    setState((prev) => ({
      ...prev,
      channelBudgets: opt.allocations,
    }));
    return { ok: true };
  };

  const handleUpdateOperationalAssumptions = (nextOps: OperationalAssumptions) => {
    setState((prev) => {
      const capsChanged =
        JSON.stringify(nextOps.channelLeadCaps) !==
          JSON.stringify(prev.operationalAssumptions.channelLeadCaps) ||
        nextOps.enforceLeadCaps !== prev.operationalAssumptions.enforceLeadCaps;

      let nextBudgets = prev.channelBudgets;
      if (capsChanged) {
        const marketingBudget = Math.max(
          0,
          prev.budgetSettings.totalBudget - prev.budgetSettings.reserve
        );
        const opt = solveOptimalAllocation({
          dataset: activeBenchmarkDataset,
          marketingBudget,
          haloPct: prev.budgetSettings.haloPct,
          elasticities: prev.budgetSettings.elasticities,
          lockedChannels: prev.budgetSettings.lockedChannels,
          currentAllocations: prev.channelBudgets,
          leadCaps: nextOps.channelLeadCaps,
          enforceLeadCaps: nextOps.enforceLeadCaps,
          roundToRupees: true,
        });
        if (opt.feasible) {
          nextBudgets = opt.allocations;
        }
      }
      return {
        ...prev,
        operationalAssumptions: nextOps,
        channelBudgets: nextBudgets,
      };
    });
  };

  const handleApplyTargetResult = (
    requiredMarketingBudget: number,
    allocations: Record<string, number>
  ) => {
    setState((prev) => ({
      ...prev,
      budgetSettings: {
        ...prev.budgetSettings,
        totalBudget: requiredMarketingBudget + prev.budgetSettings.reserve,
      },
      channelBudgets: allocations,
    }));
  };

  const handleSaveExperiment = (updated: Experiment) => {
    setState((prev) => ({
      ...prev,
      experiments: prev.experiments.map((exp) =>
        exp.id === updated.id ? updated : exp
      ),
    }));
  };

  const handleCreateExperiment = (created: Experiment) => {
    setState((prev) => ({
      ...prev,
      experiments: [...prev.experiments, created],
    }));
  };

  const handleCreateLinkedTask = (
    experimentId: string,
    taskInput: Omit<ExecutionTask, 'id'>
  ): string => {
    let createdId = '';
    setState((prev) => {
      const existingNums = prev.tasks
        .map((t) => {
          const match = /^T-(\d+)$/.exec(t.id);
          return match ? Number(match[1]) : 0;
        })
        .filter((n) => Number.isFinite(n));
      const nextNum = existingNums.length > 0 ? Math.max(...existingNums) + 1 : 1;
      const nextId = `T-${String(nextNum).padStart(2, '0')}`;
      createdId = nextId;

      const newTask: ExecutionTask = {
        id: nextId,
        ...taskInput,
        linkedExperimentId: experimentId,
      };

      return {
        ...prev,
        tasks: [...prev.tasks, newTask],
        experiments: prev.experiments.map((exp) =>
          exp.id === experimentId
            ? {
                ...exp,
                linkedTaskIds: exp.linkedTaskIds.includes(nextId)
                  ? exp.linkedTaskIds
                  : [...exp.linkedTaskIds, nextId],
              }
            : exp
        ),
      };
    });
    return createdId;
  };

  const activeScenarioId = state.activeScenarioId ?? PRESET_BASE_ID;
  const activeProjectScenarios = useMemo(
    () =>
      (state.savedScenarios ?? []).filter(
        (s) => s.datasetId === activeBenchmarkDataset.id
      ),
    [state.savedScenarios, activeBenchmarkDataset.id]
  );

  const hasUnsavedEditsInScenario = useMemo(
    () =>
      hasUnsavedScenarioEdits({
        working: {
          channelBudgets: state.channelBudgets,
          budgetSettings: state.budgetSettings,
          operationalAssumptions: state.operationalAssumptions,
        },
        activeScenarioId,
        dataset: activeBenchmarkDataset,
        savedScenarios: activeProjectScenarios,
      }),
    [
      state.channelBudgets,
      state.budgetSettings,
      state.operationalAssumptions,
      activeScenarioId,
      activeBenchmarkDataset,
      activeProjectScenarios,
    ]
  );

  const handleSelectScenario = (scenarioId: string) => {
    const loaded = loadScenarioWorkingState({
      scenarioId,
      dataset: activeBenchmarkDataset,
      savedScenarios: activeProjectScenarios,
    });
    if (!loaded.ok) return;
    setScenarioMismatchMessage(loaded.mismatchMessage);
    setState((prev) => ({
      ...prev,
      activeScenarioId: scenarioId,
      channelBudgets: loaded.working.channelBudgets,
      budgetSettings: loaded.working.budgetSettings,
      operationalAssumptions: loaded.working.operationalAssumptions,
    }));
  };

  const handleSaveNewScenario = (name: string) => {
    const res = saveNewCustomScenario({
      name,
      dataset: activeBenchmarkDataset,
      working: {
        channelBudgets: state.channelBudgets,
        budgetSettings: state.budgetSettings,
        operationalAssumptions: state.operationalAssumptions,
      },
      existingScenarios: state.savedScenarios ?? [],
    });
    if (!res.ok || !res.scenario) {
      return { ok: false, error: res.error };
    }
    setScenarioMismatchMessage(null);
    setState((prev) => ({
      ...prev,
      savedScenarios: res.nextScenarios,
      activeScenarioId: res.scenario!.id,
    }));
    return { ok: true };
  };

  const handleSaveChangesToScenario = () => {
    const res = updateCustomScenario({
      scenarioId: activeScenarioId,
      dataset: activeBenchmarkDataset,
      working: {
        channelBudgets: state.channelBudgets,
        budgetSettings: state.budgetSettings,
        operationalAssumptions: state.operationalAssumptions,
      },
      existingScenarios: state.savedScenarios ?? [],
    });
    if (!res.ok) return { ok: false, error: res.error };
    setScenarioMismatchMessage(null);
    setState((prev) => ({
      ...prev,
      savedScenarios: res.nextScenarios,
    }));
    return { ok: true };
  };

  const handleDeleteScenario = (scenarioId: string) => {
    setScenarioMismatchMessage(null);
    setState((prev) => {
      const nextList = deleteCustomScenario(prev.savedScenarios ?? [], scenarioId);
      if (prev.activeScenarioId !== scenarioId) {
        return { ...prev, savedScenarios: nextList };
      }
      const loaded = loadScenarioWorkingState({
        scenarioId: PRESET_BASE_ID,
        dataset: activeBenchmarkDataset,
        savedScenarios: nextList,
      });
      return {
        ...prev,
        savedScenarios: nextList,
        activeScenarioId: PRESET_BASE_ID,
        channelBudgets: loaded.working.channelBudgets,
        budgetSettings: loaded.working.budgetSettings,
        operationalAssumptions: loaded.working.operationalAssumptions,
      };
    });
  };

  const handleApplyExperimentToSimulator = (
    updatedExperiment: Experiment,
    nextOps: OperationalAssumptions,
    changeRecord: SimulatorChangeRecord,
    targetScenario?: {
      mode: 'new_custom' | 'existing_custom' | 'working_only';
      scenarioId?: string;
      name?: string;
    }
  ) => {
    setState((prev) => {
      const nextExperiments = prev.experiments.map((exp) =>
        exp.id === updatedExperiment.id ? updatedExperiment : exp
      );
      const nextChanges = [changeRecord, ...prev.simulatorChanges];

      if (targetScenario?.mode === 'new_custom') {
        const baseName = targetScenario.name?.trim() || `${updatedExperiment.name} Scenario`;
        let candidateName = baseName;
        let suffix = 2;
        const existingLower = new Set(
          (prev.savedScenarios ?? [])
            .filter((s) => s.datasetId === activeBenchmarkDataset.id)
            .map((s) => s.name.trim().toLowerCase())
        );
        while (existingLower.has(candidateName.toLowerCase()) || candidateName.toLowerCase() === 'base' || candidateName.toLowerCase() === 'stretch') {
          candidateName = `${baseName} (${suffix++})`;
        }
        const saved = saveNewCustomScenario({
          name: candidateName,
          dataset: activeBenchmarkDataset,
          working: {
            channelBudgets: prev.channelBudgets,
            budgetSettings: prev.budgetSettings,
            operationalAssumptions: nextOps,
          },
          existingScenarios: prev.savedScenarios ?? [],
        });
        if (saved.ok && saved.scenario) {
          return {
            ...prev,
            operationalAssumptions: nextOps,
            savedScenarios: saved.nextScenarios,
            activeScenarioId: saved.scenario.id,
            experiments: nextExperiments,
            simulatorChanges: nextChanges,
          };
        }
      }

      if (targetScenario?.mode === 'existing_custom' && targetScenario.scenarioId) {
        const targetObj = (prev.savedScenarios ?? []).find(
          (s) => s.id === targetScenario.scenarioId && s.datasetId === activeBenchmarkDataset.id
        );
        if (targetObj) {
          const updatedTarget = updateCustomScenario({
            scenarioId: targetObj.id,
            dataset: activeBenchmarkDataset,
            working: {
              channelBudgets: targetObj.channelBudgets,
              budgetSettings: targetObj.budgetSettings,
              operationalAssumptions: nextOps,
            },
            existingScenarios: prev.savedScenarios ?? [],
          });
          if (updatedTarget.ok) {
            return {
              ...prev,
              savedScenarios: updatedTarget.nextScenarios,
              operationalAssumptions:
                prev.activeScenarioId === targetObj.id ? nextOps : prev.operationalAssumptions,
              experiments: nextExperiments,
              simulatorChanges: nextChanges,
            };
          }
        }
      }

      return {
        ...prev,
        operationalAssumptions: nextOps,
        experiments: nextExperiments,
        simulatorChanges: nextChanges,
      };
    });
  };

  const handleAddTask = (taskInput: Omit<ExecutionTask, 'id'>): string => {
    const existingNums = state.tasks
      .map((t) => {
        const match = /^T-(\d+)$/.exec(t.id);
        return match ? Number(match[1]) : 0;
      })
      .filter((n) => Number.isFinite(n));
    const nextNum = existingNums.length > 0 ? Math.max(...existingNums) + 1 : 1;
    const nextId = `T-${String(nextNum).padStart(2, '0')}`;
    setState((prev) => ({
      ...prev,
      tasks: [...prev.tasks, { id: nextId, ...taskInput }],
      experiments: taskInput.linkedExperimentId
        ? prev.experiments.map((exp) =>
            exp.id === taskInput.linkedExperimentId
              ? {
                  ...exp,
                  linkedTaskIds: exp.linkedTaskIds.includes(nextId)
                    ? exp.linkedTaskIds
                    : [...exp.linkedTaskIds, nextId],
                }
              : exp
          )
        : prev.experiments,
    }));
    return nextId;
  };

  const liveSnapshotRef = useRef<{ foundation: DataFoundationSnapshot; state: PersistedDashboardState }>({
    foundation,
    state,
  });
  liveSnapshotRef.current = { foundation, state };

  const getCopilotSnapshot = useCallback((): CopilotWorkspaceSnapshot => {
    const { foundation: f, state: s } = liveSnapshotRef.current;
    return {
      snapshotId: `SNAP-${f.activeDatasetId}-${Date.now()}`,
      capturedAt: new Date().toISOString(),
      datasetsById: f.datasetsById,
      activeCampaignsByDatasetId: f.activeCampaignsByDatasetId,
      asOfDateByDatasetId: f.asOfDateByDatasetId,
      activeDatasetId: s.activeDatasetId,
      datasetMode: s.datasetMode,
      activeScenarioId: s.activeScenarioId ?? PRESET_BASE_ID,
      savedScenarios: s.savedScenarios ?? [],
      channelBudgets: s.channelBudgets,
      budgetSettings: s.budgetSettings,
      operationalAssumptions: s.operationalAssumptions,
      experiments: s.experiments,
      campaignRecords: s.campaignRecords,
      tasks: s.tasks,
    };
  }, []);

  const activeScenarioLabel = useMemo(() => {
    if (activeScenarioId === PRESET_BASE_ID) return 'Base (Preset)';
    if (activeScenarioId === PRESET_STRETCH_ID) return 'Stretch (Preset)';
    return (
      activeProjectScenarios.find((s) => s.id === activeScenarioId)?.name ??
      'Custom Scenario'
    );
  }, [activeScenarioId, activeProjectScenarios]);

  const knownTaskOwners = useMemo(() => {
    const set = new Set<string>();
    for (const c of activeWorkbookDataset.campaigns) {
      if (c.owner_name?.trim()) set.add(c.owner_name.trim());
    }
    for (const c of activeCampaignDataset.campaigns) {
      if (c.owner_name?.trim()) set.add(c.owner_name.trim());
    }
    for (const e of resolvedExperiments) {
      if (e.owner?.trim()) set.add(e.owner.trim());
    }
    for (const t of state.tasks) {
      if (t.owner?.trim() && t.owner.trim().toLowerCase() !== 'unassigned') {
        set.add(t.owner.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [activeWorkbookDataset, activeCampaignDataset, resolvedExperiments, state.tasks]);

  const handleUpdateTask = (
    id: string,
    patch: Partial<Omit<ExecutionTask, 'id'>>
  ) => {
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    }));
  };

  const handleDeleteTask = (id: string) => {
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.filter((t) => t.id !== id),
      experiments: prev.experiments.map((exp) => ({
        ...exp,
        linkedTaskIds: exp.linkedTaskIds.filter((tid) => tid !== id),
      })),
    }));
  };

  const handleConfirmReset = () => {
    storageBackend.clear().catch(() => {});
    const initialFoundation = createInitialDataFoundationSnapshot();
    setFoundation(initialFoundation);
    const fresh = clearDashboardState();
    setState(fresh);
    setResetModalOpen(false);
  };

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-screen flex bg-[#F8FAFC] text-[#0F172A]">
      <Sidebar
        activeView={activeView}
        onSelectView={(v) => {
          if (v !== 'tasks') setTaskCampaignFilterId(null);
          setActiveView(v);
        }}
        onOpenCopilotSlot={() => setCopilotModalOpen(true)}
        completedTasks={activeComputed.summary.completedTasks}
        totalTasks={activeComputed.summary.totalTasks}
        activeExperimentsCount={activeExperimentsCount}
        activeCampaignsCount={activeCampaignDataset.campaigns.length}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          activeView={activeView}
          datasetMode={state.datasetMode}
          datasetName={activeBenchmarkDataset.name}
          isHistoricalSynthetic={
            activeWorkbookDataset.provenance === 'supplied_historical_synthetic'
          }
          baseTarget={activeBenchmarkDataset.baseTarget}
          stretchTarget={activeBenchmarkDataset.stretchTarget}
          histAttendees={historicalMetrics.totalUniqueExternalAttendees}
          asOfDate={activeAsOfDate}
          onChangeDataset={handleChangeDataset}
          onOpenDataManager={() => setDataManagerOpen(true)}
          onRequestReset={() => setResetModalOpen(true)}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          hasCustomEdits={hasCustomEdits}
        />

        <main className="flex-1 w-full max-w-[1360px] mx-auto px-3 sm:px-6 lg:px-8 py-5 sm:py-6">
          <motion.div
            key={`${activeView}-${state.datasetMode}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
          >
          {activeView === 'overview' && (
            <OverviewView
              datasetMode={state.datasetMode}
              benchmarkDataset={activeBenchmarkDataset}
              historicalDataset={activeWorkbookDataset}
              asOfDate={activeAsOfDate}
              onChangeAsOfDate={handleChangeAsOfDate}
              historicalMetrics={historicalMetrics}
              activeCampaignSummary={activeCampaignSummary}
              summary={activeComputed.summary}
              channels={activeComputed.channels}
              funnel={activeComputed.funnel}
              liftBreakdown={activeComputed.liftBreakdown}
              volunteerSummary={activeComputed.volunteerSummary}
              operationalAssumptions={state.operationalAssumptions}
              onNavigate={setActiveView}
            />
          )}

          {activeView === 'campaigns' && (
            <CampaignsView
              activeCampaignDataset={activeCampaignDataset}
              simulatorChannels={activeBenchmarkDataset.channels}
              simulatorChannelBudgets={state.channelBudgets}
              tasks={state.tasks}
              experiments={resolvedExperiments}
              onCreateCampaign={handleCreateActiveCampaign}
              onUpdateCampaign={handleUpdateActiveCampaign}
              onUpsertObservation={handleUpsertActiveObservation}
              onNavigateToTasks={(cid) => {
                setTaskCampaignFilterId(cid);
                setActiveView('tasks');
              }}
              onNavigate={setActiveView}
            />
          )}

          {activeView === 'simulator' && (
            <BudgetSimulatorView
              datasetMode={state.datasetMode}
              benchmarkDataset={activeBenchmarkDataset}
              isHistoricalSynthetic={
                activeWorkbookDataset.provenance === 'supplied_historical_synthetic'
              }
              onSwitchToPlan={() => handleChangeDataset('plan_2026')}
              channelBudgets={state.channelBudgets}
              budgetSettings={state.budgetSettings}
              operationalAssumptions={state.operationalAssumptions}
              planComputed={planComputed}
              activeScenarioId={activeScenarioId}
              savedScenarios={activeProjectScenarios}
              hasUnsavedScenarioEdits={hasUnsavedEditsInScenario}
              benchmarkMismatchMessage={scenarioMismatchMessage}
              tasks={state.tasks}
              onSelectScenario={handleSelectScenario}
              onSaveNewScenario={handleSaveNewScenario}
              onSaveChangesToScenario={handleSaveChangesToScenario}
              onDeleteScenario={handleDeleteScenario}
              onUpdateBudgets={handleUpdateBudgets}
              onUpdateBudgetSettings={handleUpdateBudgetSettings}
              onToggleChannelLock={handleToggleChannelLock}
              onRestoreOptimal={handleRestoreOptimal}
              onReoptimiseRemaining={handleReoptimiseRemaining}
              onUpdateOperationalAssumptions={handleUpdateOperationalAssumptions}
              onApplyTargetResult={handleApplyTargetResult}
            />
          )}

          {activeView === 'experiments' && (
            <ExperimentsView
              activeDatasetId={state.activeDatasetId}
              experiments={resolvedExperiments}
              tasks={state.tasks}
              operationalAssumptions={state.operationalAssumptions}
              simulatorChannels={planComputed.channels}
              simulatorChanges={state.simulatorChanges}
              savedScenarios={activeProjectScenarios}
              activeScenarioId={activeScenarioId}
              onSaveExperiment={handleSaveExperiment}
              onCreateExperiment={handleCreateExperiment}
              onCreateLinkedTask={handleCreateLinkedTask}
              onApplyToSimulator={handleApplyExperimentToSimulator}
            />
          )}

          {activeView === 'tasks' && (
            <ExecutionTrackerView
              tasks={state.tasks}
              activeCampaigns={activeCampaignDataset.campaigns}
              campaignFilterId={taskCampaignFilterId}
              onClearCampaignFilter={() => setTaskCampaignFilterId(null)}
              completedTasks={activeComputed.summary.completedTasks}
              taskCompletionPct={activeComputed.summary.taskCompletionPct}
              onAddTask={handleAddTask}
              onUpdateTask={handleUpdateTask}
              onDeleteTask={handleDeleteTask}
            />
          )}
          </motion.div>
        </main>
      </div>

      <DataManagerModal
        open={dataManagerOpen}
        onClose={() => setDataManagerOpen(false)}
        datasets={Object.values(foundation.datasetsById)}
        activeDatasetId={activeWorkbookDataset.datasetId}
        asOfDate={activeAsOfDate}
        historicalMetrics={historicalMetrics}
        activeCampaignSummary={activeCampaignSummary}
        onSelectDataset={handleSelectProjectDataset}
        onChangeAsOfDate={handleChangeAsOfDate}
        onConfirmImport={handleConfirmWorkbookImport}
      />

      <CopilotPanel
        open={copilotModalOpen}
        onClose={() => setCopilotModalOpen(false)}
        getSnapshot={getCopilotSnapshot}
        activeDatasetId={activeWorkbookDataset.datasetId}
        activeDatasetName={activeWorkbookDataset.event.event_name}
        isHistoricalSynthetic={
          activeWorkbookDataset.provenance === 'supplied_historical_synthetic'
        }
        datasetMode={state.datasetMode}
        activeAsOfDate={activeAsOfDate}
        activeScenarioName={activeScenarioLabel}
        activeCampaigns={activeCampaignDataset.campaigns}
        experiments={resolvedExperiments}
        knownOwners={knownTaskOwners}
        onAddTask={handleAddTask}
        onNavigate={(v) => {
          if (v !== 'tasks') setTaskCampaignFilterId(null);
          setActiveView(v);
        }}
      />

      <ConfirmResetModal
        open={resetModalOpen}
        onCancel={() => setResetModalOpen(false)}
        onConfirm={handleConfirmReset}
      />
    </div>
    </MotionConfig>
  );
}
