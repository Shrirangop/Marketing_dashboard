import { useMemo, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import { createEmptyMeasurement } from '../data/seedData';
import type {
  ChannelComputed,
  CustomKpiInputKind,
  ExecutionTask,
  Experiment,
  ExperimentStatus,
  OperationalAssumptions,
  SavedScenario,
  SimulatorChangeRecord,
  ThresholdDirection,
} from '../types/growth';
import {
  evaluateExperiment,
  formatKpiDisplay,
  formatThresholdCriteria,
  validateThresholds,
} from '../utils/experiments';
import { ExperimentDetailPanel, getRecommendationBadgeStyle } from './ExperimentDetailPanel';

interface ExperimentsViewProps {
  activeDatasetId: string;
  experiments: Experiment[];
  tasks: ExecutionTask[];
  operationalAssumptions: OperationalAssumptions;
  simulatorChannels: ChannelComputed[];
  simulatorChanges: SimulatorChangeRecord[];
  savedScenarios?: SavedScenario[];
  activeScenarioId?: string;
  onSaveExperiment: (updated: Experiment) => void;
  onCreateExperiment: (created: Experiment) => void;
  onCreateLinkedTask: (experimentId: string, task: Omit<ExecutionTask, 'id'>) => string;
  onApplyToSimulator: (
    updatedExperiment: Experiment,
    nextOps: OperationalAssumptions,
    changeRecord: SimulatorChangeRecord,
    targetScenario?: { mode: 'new_custom' | 'existing_custom' | 'working_only'; scenarioId?: string; name?: string }
  ) => void;
}

const STATUS_OPTIONS: ExperimentStatus[] = [
  'Draft',
  'Planned',
  'Running',
  'Paused',
  'Completed',
];

const FILTER_OPTIONS: ('All' | ExperimentStatus)[] = [
  'All',
  'Draft',
  'Planned',
  'Running',
  'Paused',
  'Completed',
];

function getStatusTextColor(status: ExperimentStatus): string {
  switch (status) {
    case 'Running':
    case 'Completed':
      return 'text-[#15803D]';
    case 'Paused':
      return 'text-[#B45309]';
    case 'Draft':
    case 'Planned':
    default:
      return 'text-slate-600';
  }
}

export function ExperimentsView({
  activeDatasetId,
  experiments,
  tasks,
  operationalAssumptions,
  simulatorChannels,
  simulatorChanges,
  savedScenarios = [],
  activeScenarioId = 'preset_base',
  onSaveExperiment,
  onCreateExperiment,
  onCreateLinkedTask,
  onApplyToSimulator,
}: ExperimentsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'All' | ExperimentStatus>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);

  // Custom experiment form state
  const [customName, setCustomName] = useState('');
  const [customHypothesis, setCustomHypothesis] = useState('');
  const [customChannels, setCustomChannels] = useState('');
  const [customOwner, setCustomOwner] = useState('Growth Lead');
  const [customKind, setCustomKind] = useState<CustomKpiInputKind>('manual_numeric');
  const [customKpiName, setCustomKpiName] = useState('');
  const [customUnit, setCustomUnit] = useState('%');
  const [customDirection, setCustomDirection] = useState<ThresholdDirection>('higher_is_better');
  const [customScale, setCustomScale] = useState('10');
  const [customStop, setCustomStop] = useState('0');
  const [customMinSample, setCustomMinSample] = useState('');
  const [customError, setCustomError] = useState<string | null>(null);

  const evaluationsById = useMemo(() => {
    const map = new Map<string, ReturnType<typeof evaluateExperiment>>();
    for (const exp of experiments) {
      map.set(exp.id, evaluateExperiment(exp, { simulatorChannels }));
    }
    return map;
  }, [experiments, simulatorChannels]);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { All: experiments.length };
    for (const st of STATUS_OPTIONS) {
      counts[st] = experiments.filter((e) => e.status === st).length;
    }
    return counts;
  }, [experiments]);

  const filteredExperiments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return experiments.filter((exp) => {
      if (statusFilter !== 'All' && exp.status !== statusFilter) return false;
      if (!q) return true;
      return (
        exp.id.toLowerCase().includes(q) ||
        exp.name.toLowerCase().includes(q) ||
        exp.kpi.toLowerCase().includes(q) ||
        exp.owner.toLowerCase().includes(q) ||
        exp.strategyLabel.toLowerCase().includes(q) ||
        exp.linkedChannels.toLowerCase().includes(q) ||
        exp.decisionNotes.toLowerCase().includes(q)
      );
    });
  }, [experiments, statusFilter, searchQuery]);

  const selectedExperiment = selectedId
    ? experiments.find((e) => e.id === selectedId) ?? null
    : null;

  if (selectedExperiment) {
    return (
      <ExperimentDetailPanel
        experiment={selectedExperiment}
        tasks={tasks}
        operationalAssumptions={operationalAssumptions}
        simulatorChannels={simulatorChannels}
        savedScenarios={savedScenarios.filter((s) => s.datasetId === activeDatasetId)}
        activeScenarioId={activeScenarioId}
        onBack={() => setSelectedId(null)}
        onSaveExperiment={onSaveExperiment}
        onCreateLinkedTask={onCreateLinkedTask}
        onApplyToSimulator={onApplyToSimulator}
      />
    );
  }

  const handleCreateCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customName.trim() || !customKpiName.trim()) {
      setCustomError('Experiment name and primary KPI name are required.');
      return;
    }
    const scaleNum = Number(customScale);
    const stopNum = Number(customStop);
    const thresholdCheck = validateThresholds(customDirection, scaleNum, stopNum);
    if (!thresholdCheck.valid) {
      setCustomError(thresholdCheck.reason);
      return;
    }

    const existingNums = experiments
      .map((exp) => {
        const match = /^EXP-(\d+)$/.exec(exp.id);
        return match ? Number(match[1]) : 0;
      })
      .filter((n) => Number.isFinite(n));
    const nextNum = existingNums.length > 0 ? Math.max(...existingNums) + 1 : 1;
    const nextId = `EXP-${String(nextNum).padStart(2, '0')}`;
    const criteria = formatThresholdCriteria(customDirection, scaleNum, stopNum, customUnit.trim());
    const minSample = customMinSample.trim() ? Number(customMinSample) : null;

    const created: Experiment = {
      id: nextId,
      datasetId: activeDatasetId,
      isDefault: false,
      kind: customKind,
      name: customName.trim(),
      hypothesis: customHypothesis.trim(),
      strategyLabel: 'Custom Experiment',
      linkedChannels: customChannels.trim() || 'All',
      owner: customOwner.trim() || 'Growth Lead',
      startDate: '',
      reviewDate: '',
      endDate: '',
      status: 'Draft',
      kpi: customKpiName.trim(),
      kpiUnit: customUnit.trim(),
      baselineDefinition: 'Custom baseline comparison',
      direction: customDirection,
      scaleThreshold: scaleNum,
      stopBoundary: stopNum,
      scaleCriteria: criteria.scaleCriteria,
      stopCriteria: criteria.stopCriteria,
      minSampleSize: minSample !== null && Number.isFinite(minSample) && minSample > 0 ? minSample : null,
      minSampleUnit: 'samples',
      minObservationDays: null,
      measurement: createEmptyMeasurement(),
      decisionNotes: '',
      latestDecision: null,
      linkedTaskIds: [],
      decisionLog: [],
      unavailableReason: null,
    };

    onCreateExperiment(created);
    setShowCreateForm(false);
    setCustomName('');
    setCustomHypothesis('');
    setCustomKpiName('');
    setCustomError(null);
    setSelectedId(nextId);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">
            Experiments &amp; Decisions
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Record evidence, evaluate KPIs deterministically, decide actions, and link tasks or simulator updates
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setCustomError(null);
            setShowCreateForm(!showCreateForm);
          }}
          className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-md transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>New Experiment</span>
        </button>
      </div>

      {/* Create Custom Experiment Form */}
      {showCreateForm && (
        <section className="bg-white border border-slate-300 rounded-md p-5 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-200">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Create Custom Experiment
            </h3>
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              aria-label="Close custom experiment form"
              className="p-1 text-slate-400 hover:text-slate-700"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleCreateCustom} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Experiment Name *</label>
                <input
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="e.g., Check-in Cost Efficiency"
                  className="w-full h-8 px-2.5 border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Channels / Strategy</label>
                <input
                  type="text"
                  value={customChannels}
                  onChange={(e) => setCustomChannels(e.target.value)}
                  placeholder="e.g., C04 / C05"
                  className="w-full h-8 px-2.5 border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Owner</label>
                <input
                  type="text"
                  value={customOwner}
                  onChange={(e) => setCustomOwner(e.target.value)}
                  className="w-full h-8 px-2.5 border border-slate-300 rounded"
                />
              </div>
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1">Hypothesis / Action Note</label>
              <input
                type="text"
                value={customHypothesis}
                onChange={(e) => setCustomHypothesis(e.target.value)}
                placeholder="What intervention is being tested and what decision follows..."
                className="w-full h-8 px-2.5 border border-slate-300 rounded"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">KPI Input Type</label>
                <select
                  value={customKind}
                  onChange={(e) => setCustomKind(e.target.value as CustomKpiInputKind)}
                  className="w-full h-8 px-2 bg-white border border-slate-300 rounded"
                >
                  <option value="manual_numeric">Manual numeric KPI</option>
                  <option value="ratio">Ratio (numerator / denominator)</option>
                  <option value="relative_uplift">Relative uplift (%)</option>
                  <option value="count_per_unit">Count per unit</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Primary KPI Label *</label>
                <input
                  type="text"
                  value={customKpiName}
                  onChange={(e) => setCustomKpiName(e.target.value)}
                  placeholder="e.g., Cost per verified check-in"
                  className="w-full h-8 px-2.5 border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Unit</label>
                <input
                  type="text"
                  value={customUnit}
                  onChange={(e) => setCustomUnit(e.target.value)}
                  placeholder="%, ₹, or leads/unit"
                  className="w-full h-8 px-2.5 border border-slate-300 rounded"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Direction</label>
                <select
                  value={customDirection}
                  onChange={(e) => setCustomDirection(e.target.value as ThresholdDirection)}
                  className="w-full h-8 px-2 bg-white border border-slate-300 rounded"
                >
                  <option value="higher_is_better">Higher is better</option>
                  <option value="lower_is_better">Lower is better</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Scale Threshold</label>
                <input
                  type="number"
                  step="any"
                  value={customScale}
                  onChange={(e) => setCustomScale(e.target.value)}
                  className="w-full h-8 px-2.5 font-mono-num border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Stop Boundary</label>
                <input
                  type="number"
                  step="any"
                  value={customStop}
                  onChange={(e) => setCustomStop(e.target.value)}
                  className="w-full h-8 px-2.5 font-mono-num border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Min Sample (opt.)</label>
                <input
                  type="number"
                  min={0}
                  value={customMinSample}
                  onChange={(e) => setCustomMinSample(e.target.value)}
                  placeholder="Optional"
                  className="w-full h-8 px-2.5 font-mono-num border border-slate-300 rounded"
                />
              </div>
            </div>

            {customError && (
              <p className="text-[#B91C1C]" role="alert">
                {customError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="px-3.5 py-1.5 border border-slate-300 bg-white rounded text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3.5 py-1.5 bg-[#1D4ED8] text-white rounded font-medium"
              >
                Create Experiment
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Filter experiments by status"
          className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md border border-slate-200"
        >
          {FILTER_OPTIONS.map((opt) => {
            const active = statusFilter === opt;
            return (
              <button
                key={opt}
                type="button"
                onClick={() => setStatusFilter(opt)}
                aria-pressed={active}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#1D4ED8] ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt} ({statusCounts[opt] ?? 0})
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-72">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <label htmlFor="experiment-search" className="sr-only">
            Search experiments
          </label>
          <input
            id="experiment-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by ID, KPI, channel, owner..."
            className="w-full h-9 pl-9 pr-3 text-xs bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1D4ED8] focus:ring-1 focus:ring-[#1D4ED8]"
          />
        </div>
      </div>

      {/* Experiments List */}
      {filteredExperiments.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-md p-10 text-center">
          <p className="text-sm font-medium text-slate-800">
            No experiments match the current filter.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Try switching the lifecycle tab or clearing your search query.
          </p>
          <button
            type="button"
            onClick={() => {
              setStatusFilter('All');
              setSearchQuery('');
            }}
            className="mt-4 px-3.5 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-md transition-colors"
          >
            Clear Filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredExperiments.map((exp) => {
            const evalRes = evaluationsById.get(exp.id)!;
            const statusSelectId = `exp-status-${exp.id}`;
            const linkedCount = tasks.filter(
              (t) => exp.linkedTaskIds.includes(t.id) || t.linkedExperimentId === exp.id
            ).length;

            return (
              <article
                key={exp.id}
                className="bg-white border border-slate-200 rounded-md p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  {/* Top Row */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono-num font-semibold text-slate-700">
                          {exp.id}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{exp.linkedChannels}</span>
                        <span aria-hidden="true">·</span>
                        <span>{exp.owner || 'Unassigned'}</span>
                        {exp.measurement.isSimulated && (
                          <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-amber-100 text-[#B45309] rounded">
                            Simulated
                          </span>
                        )}
                      </div>
                      <h3 className="mt-1 font-display text-base font-semibold text-slate-900">
                        {exp.name}
                      </h3>
                    </div>

                    <div className="shrink-0">
                      <label htmlFor={statusSelectId} className="sr-only">
                        Lifecycle status for {exp.id} {exp.name}
                      </label>
                      <select
                        id={statusSelectId}
                        value={exp.status}
                        onChange={(e) =>
                          onSaveExperiment({
                            ...exp,
                            status: e.target.value as ExperimentStatus,
                          })
                        }
                        className={`h-8 px-2.5 text-xs font-semibold bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-[#1D4ED8] ${getStatusTextColor(
                          exp.status
                        )}`}
                      >
                        {STATUS_OPTIONS.map((st) => (
                          <option key={st} value={st} className="text-slate-900">
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Primary KPI & Observed Value */}
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-slate-50 border border-slate-200 rounded">
                    <div className="min-w-0">
                      <div className="text-[11px] text-slate-500">{exp.kpi}</div>
                      <div className="mt-0.5 font-mono-num text-lg font-semibold text-slate-900">
                        {formatKpiDisplay(evalRes.kpiValue, exp.kpiUnit)}
                      </div>
                    </div>
                    <span
                      className={`px-2.5 py-1 text-xs font-semibold border rounded ${getRecommendationBadgeStyle(
                        evalRes.recommendation
                      )}`}
                    >
                      {evalRes.recommendation}
                    </span>
                  </div>

                  {/* Thresholds & Metadata */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs">
                    <div>
                      <span className="font-semibold text-[#15803D]">Scale: </span>
                      <span className="text-slate-700 font-mono-num">{exp.scaleCriteria}</span>
                    </div>
                    <div>
                      <span className="font-semibold text-[#B91C1C]">Thresholds: </span>
                      <span className="text-slate-700 font-mono-num">{exp.stopCriteria}</span>
                    </div>
                  </div>
                </div>

                {/* Footer Row */}
                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="text-slate-500 space-x-2">
                    {exp.measurement.recordedAt && (
                      <span>
                        Eval: {new Date(exp.measurement.recordedAt).toLocaleDateString()}
                      </span>
                    )}
                    {exp.latestDecision && (
                      <span className="font-medium text-slate-700">
                        {exp.measurement.recordedAt ? '· ' : ''}Decided: {exp.latestDecision.action}
                      </span>
                    )}
                    {linkedCount > 0 && (
                      <span className="font-mono-num text-slate-600">
                        {exp.measurement.recordedAt || exp.latestDecision ? '· ' : ''}{linkedCount} task{linkedCount > 1 ? 's' : ''}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedId(exp.id)}
                    className="px-3 py-1.5 text-xs font-medium text-[#1D4ED8] bg-[#1D4ED8]/8 hover:bg-[#1D4ED8]/15 rounded transition-colors"
                  >
                    Record Evidence &amp; Decide
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Recent Simulator Changes from Experiments */}
      {simulatorChanges.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-md p-4 space-y-2 text-xs">
          <div className="font-display font-semibold text-slate-900">
            Recent Simulator Assumption Updates from Experiments
          </div>
          <div className="divide-y divide-slate-100">
            {simulatorChanges.slice(0, 5).map((chg) => (
              <div key={chg.id} className="py-1.5 flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong className="font-mono-num">{chg.experimentId}</strong> ·{' '}
                  {chg.parameterLabel}: <span className="font-mono-num">{chg.previousValue}</span> →{' '}
                  <span className="font-mono-num font-semibold text-[#1D4ED8]">
                    {chg.newValue}
                  </span>
                  {chg.isSimulated && (
                    <span className="ml-2 px-1.5 py-0.5 text-[10px] bg-amber-100 text-[#B45309] rounded">
                      Simulated
                    </span>
                  )}
                </span>
                <span className="text-slate-400 font-mono-num">
                  {new Date(chg.appliedAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
