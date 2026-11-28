import { useEffect, useMemo, useState } from 'react';
import { BudgetSimulatorView } from './components/BudgetSimulatorView';
import { ExecutionTrackerView } from './components/ExecutionTrackerView';
import { ExperimentsView } from './components/ExperimentsView';
import { OverviewView } from './components/OverviewView';
import { ConfirmResetModal, Phase2Modal } from './components/Phase2Modal';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { createInitialState } from './data/seedData';
import type {
  DatasetMode,
  ExecutionTask,
  Experiment,
  NavView,
  PersistedDashboardState,
} from './types/growth';
import { computeDashboardSummary } from './utils/calculations';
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
    () => computeDashboardSummary(state.datasetMode, state.channelBudgets, state.tasks),
    [state.datasetMode, state.channelBudgets, state.tasks]
  );

  // Budget simulator always evaluates the live 2026 plan model
  const planComputed = useMemo(
    () =>
      state.datasetMode === 'plan_2026'
        ? activeComputed
        : computeDashboardSummary('plan_2026', state.channelBudgets, state.tasks),
    [state.datasetMode, activeComputed, state.channelBudgets, state.tasks]
  );

  const hasCustomEdits = useMemo(() => {
    const initial = createInitialState();
    return (
      JSON.stringify(state.channelBudgets) !== JSON.stringify(initial.channelBudgets) ||
      JSON.stringify(state.experiments) !== JSON.stringify(initial.experiments) ||
      JSON.stringify(state.tasks) !== JSON.stringify(initial.tasks)
    );
  }, [state.channelBudgets, state.experiments, state.tasks]);

  const activeExperimentsCount = useMemo(
    () =>
      state.experiments.filter(
        (e) => e.status === 'Active' || e.status === 'Testing'
      ).length,
    [state.experiments]
  );

  const handleChangeDataset = (mode: DatasetMode) => {
    setState((prev) => ({ ...prev, datasetMode: mode }));
  };

  const handleUpdateBudgets = (channelBudgets: Record<string, number>) => {
    setState((prev) => ({ ...prev, channelBudgets }));
  };

  const handleToggleCapEnforcement = (capEnforcement: boolean) => {
    setState((prev) => ({ ...prev, capEnforcement }));
  };

  const handleUpdateExperiment = (
    id: string,
    patch: Partial<Pick<Experiment, 'status' | 'decisionNotes'>>
  ) => {
    setState((prev) => ({
      ...prev,
      experiments: prev.experiments.map((exp) =>
        exp.id === id ? { ...exp, ...patch } : exp
      ),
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
              onNavigate={setActiveView}
            />
          )}

          {activeView === 'simulator' && (
            <BudgetSimulatorView
              datasetMode={state.datasetMode}
              onSwitchToPlan={() => handleChangeDataset('plan_2026')}
              channelBudgets={state.channelBudgets}
              planChannels={planComputed.channels}
              planSummary={planComputed.summary}
              capEnforcement={state.capEnforcement}
              onToggleCapEnforcement={handleToggleCapEnforcement}
              onUpdateBudgets={handleUpdateBudgets}
            />
          )}

          {activeView === 'experiments' && (
            <ExperimentsView
              experiments={state.experiments}
              onUpdateExperiment={handleUpdateExperiment}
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
