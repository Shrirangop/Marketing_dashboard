import { useEffect, useMemo, useState } from 'react';
import { BudgetSimulatorView } from './components/BudgetSimulatorView';
import { ExecutionTrackerView } from './components/ExecutionTrackerView';
import { ExperimentsView } from './components/ExperimentsView';
import { OverviewView } from './components/OverviewView';
import { ConfirmResetModal, Phase2Modal } from './components/Phase2Modal';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { DEFAULT_BENCHMARK_DATASET } from './data/seedData';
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
import { resolveExperimentWithCampaignRecords } from './utils/experiments';
import {
  clearDashboardState,
  loadDashboardState,
  saveDashboardState,
} from './utils/storage';

export default function App() {
  const [state, setState] = useState<PersistedDashboardState>(() => loadDashboardState());
  const [activeView, setActiveView] = useState<NavView>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [copilotModalOpen, setCopilotModalOpen] = useState(false);
  const [resetModalOpen, setResetModalOpen] = useState(false);

  // Persist user edits automatically to localStorage
  useEffect(() => {
    saveDashboardState(state);
  }, [state]);

  const activeComputed = useMemo(
    () =>
      computeScenarioDashboard({
        mode: state.datasetMode,
        dataset: DEFAULT_BENCHMARK_DATASET,
        channelBudgets: state.channelBudgets,
        budgetSettings: state.budgetSettings,
        operationalAssumptions: state.operationalAssumptions,
        tasks: state.tasks,
      }),
    [
      state.datasetMode,
      state.channelBudgets,
      state.budgetSettings,
      state.operationalAssumptions,
      state.tasks,
    ]
  );

  // Budget simulator always evaluates the live 2026 plan model
  const planComputed = useMemo(
    () =>
      state.datasetMode === 'plan_2026'
        ? activeComputed
        : computeScenarioDashboard({
            mode: 'plan_2026',
            dataset: DEFAULT_BENCHMARK_DATASET,
            channelBudgets: state.channelBudgets,
            budgetSettings: state.budgetSettings,
            operationalAssumptions: state.operationalAssumptions,
            tasks: state.tasks,
          }),
    [
      state.datasetMode,
      activeComputed,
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
    const initial = createSolvedInitialState(DEFAULT_BENCHMARK_DATASET);
    return (
      JSON.stringify(state.channelBudgets) !== JSON.stringify(initial.channelBudgets) ||
      JSON.stringify(state.budgetSettings) !== JSON.stringify(initial.budgetSettings) ||
      JSON.stringify(state.operationalAssumptions) !==
        JSON.stringify(initial.operationalAssumptions) ||
      JSON.stringify(state.experiments) !== JSON.stringify(initial.experiments) ||
      JSON.stringify(state.tasks) !== JSON.stringify(initial.tasks)
    );
  }, [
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
          dataset: DEFAULT_BENCHMARK_DATASET,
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

  const handleRestoreOptimal = () => {
    setState((prev) => {
      const clearedLocks = Object.fromEntries(
        Object.keys(prev.budgetSettings.lockedChannels).map((id) => [id, false])
      );
      const nextSettings: BudgetModelSettings = {
        ...prev.budgetSettings,
        lockedChannels: clearedLocks,
      };
      const marketingBudget = Math.max(0, nextSettings.totalBudget - nextSettings.reserve);
      const opt = solveOptimalAllocation({
        dataset: DEFAULT_BENCHMARK_DATASET,
        marketingBudget,
        haloPct: nextSettings.haloPct,
        elasticities: nextSettings.elasticities,
        lockedChannels: clearedLocks,
        currentAllocations: prev.channelBudgets,
        leadCaps: prev.operationalAssumptions.channelLeadCaps,
        enforceLeadCaps: prev.operationalAssumptions.enforceLeadCaps,
        roundToRupees: true,
      });
      return {
        ...prev,
        budgetSettings: nextSettings,
        channelBudgets: opt.feasible ? opt.allocations : prev.channelBudgets,
      };
    });
  };

  const handleReoptimiseRemaining = () => {
    setState((prev) => {
      const marketingBudget = Math.max(
        0,
        prev.budgetSettings.totalBudget - prev.budgetSettings.reserve
      );
      const opt = solveOptimalAllocation({
        dataset: DEFAULT_BENCHMARK_DATASET,
        marketingBudget,
        haloPct: prev.budgetSettings.haloPct,
        elasticities: prev.budgetSettings.elasticities,
        lockedChannels: prev.budgetSettings.lockedChannels,
        currentAllocations: prev.channelBudgets,
        leadCaps: prev.operationalAssumptions.channelLeadCaps,
        enforceLeadCaps: prev.operationalAssumptions.enforceLeadCaps,
        roundToRupees: true,
      });
      return {
        ...prev,
        channelBudgets: opt.feasible ? opt.allocations : prev.channelBudgets,
      };
    });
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
          dataset: DEFAULT_BENCHMARK_DATASET,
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

  const handleApplyExperimentToSimulator = (
    updatedExperiment: Experiment,
    nextOps: OperationalAssumptions,
    changeRecord: SimulatorChangeRecord
  ) => {
    setState((prev) => ({
      ...prev,
      operationalAssumptions: nextOps,
      experiments: prev.experiments.map((exp) =>
        exp.id === updatedExperiment.id ? updatedExperiment : exp
      ),
      simulatorChanges: [changeRecord, ...prev.simulatorChanges],
    }));
  };

  const handleAddTask = (taskInput: Omit<ExecutionTask, 'id'>) => {
    setState((prev) => {
      const existingNums = prev.tasks
        .map((t) => {
          const match = /^T-(\d+)$/.exec(t.id);
          return match ? Number(match[1]) : 0;
        })
        .filter((n) => Number.isFinite(n));
      const nextNum = existingNums.length > 0 ? Math.max(...existingNums) + 1 : 1;
      const nextId = `T-${String(nextNum).padStart(2, '0')}`;
      return {
        ...prev,
        tasks: [...prev.tasks, { id: nextId, ...taskInput }],
      };
    });
  };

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
    const fresh = clearDashboardState();
    setState(fresh);
    setResetModalOpen(false);
  };

  return (
    <div className="min-h-screen flex bg-[#F7F8FA] text-[#0F172A]">
      <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        onOpenCopilotSlot={() => setCopilotModalOpen(true)}
        completedTasks={activeComputed.summary.completedTasks}
        totalTasks={activeComputed.summary.totalTasks}
        activeExperimentsCount={activeExperimentsCount}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          activeView={activeView}
          datasetMode={state.datasetMode}
          onChangeDataset={handleChangeDataset}
          onRequestReset={() => setResetModalOpen(true)}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          hasCustomEdits={hasCustomEdits}
        />

        <main className="flex-1 w-full max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {activeView === 'overview' && (
            <OverviewView
              datasetMode={state.datasetMode}
              summary={activeComputed.summary}
              channels={activeComputed.channels}
              funnel={activeComputed.funnel}
              liftBreakdown={activeComputed.liftBreakdown}
              volunteerSummary={activeComputed.volunteerSummary}
              operationalAssumptions={state.operationalAssumptions}
              onNavigate={setActiveView}
            />
          )}

          {activeView === 'simulator' && (
            <BudgetSimulatorView
              datasetMode={state.datasetMode}
              onSwitchToPlan={() => handleChangeDataset('plan_2026')}
              channelBudgets={state.channelBudgets}
              budgetSettings={state.budgetSettings}
              operationalAssumptions={state.operationalAssumptions}
              planComputed={planComputed}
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
              onSaveExperiment={handleSaveExperiment}
              onCreateExperiment={handleCreateExperiment}
              onCreateLinkedTask={handleCreateLinkedTask}
              onApplyToSimulator={handleApplyExperimentToSimulator}
            />
          )}

          {activeView === 'tasks' && (
            <ExecutionTrackerView
              tasks={state.tasks}
              completedTasks={activeComputed.summary.completedTasks}
              taskCompletionPct={activeComputed.summary.taskCompletionPct}
              onAddTask={handleAddTask}
              onUpdateTask={handleUpdateTask}
              onDeleteTask={handleDeleteTask}
            />
          )}
        </main>
      </div>

      <Phase2Modal
        open={copilotModalOpen}
        onClose={() => setCopilotModalOpen(false)}
      />

      <ConfirmResetModal
        open={resetModalOpen}
        onCancel={() => setResetModalOpen(false)}
        onConfirm={handleConfirmReset}
      />
    </div>
  );
}
