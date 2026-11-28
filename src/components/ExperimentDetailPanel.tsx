import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardPlus,
  FlaskConical,
  History,
  Sliders,
} from 'lucide-react';
import type {
  ChannelComputed,
  DataOrigin,
  ExecutionTask,
  Experiment,
  ExperimentMeasurement,
  ExperimentRecommendation,
  ExperimentStatus,
  OperationalAssumptions,
  SavedScenario,
  SimulatorChangeRecord,
  ThresholdDirection,
  UserDecisionAction,
} from '../types/growth';
import {
  applyConfirmedSimulatorUpdate,
  buildPrefilledTaskDraft,
  evaluateExperiment,
  formatKpiDisplay,
  formatThresholdCriteria,
  getScenarioModelledMarginalReturn,
  proposeSimulatorUpdate,
  recordExperimentDecision,
  validateThresholds,
} from '../utils/experiments';

interface ExperimentDetailPanelProps {
  experiment: Experiment;
  tasks: ExecutionTask[];
  operationalAssumptions: OperationalAssumptions;
  simulatorChannels: ChannelComputed[];
  savedScenarios?: SavedScenario[];
  activeScenarioId?: string;
  onBack: () => void;
  onSaveExperiment: (updated: Experiment) => void;
  onCreateLinkedTask: (experimentId: string, task: Omit<ExecutionTask, 'id'>) => string;
  onApplyToSimulator: (
    updatedExperiment: Experiment,
    nextOps: OperationalAssumptions,
    changeRecord: SimulatorChangeRecord,
    targetScenario?: {
      mode: 'new_custom' | 'existing_custom' | 'working_only';
      scenarioId?: string;
      name?: string;
    }
  ) => void;
}

const LIFECYCLE_STATUSES: ExperimentStatus[] = [
  'Draft',
  'Planned',
  'Running',
  'Paused',
  'Completed',
];

const DECISION_ACTIONS: UserDecisionAction[] = ['Scale', 'Modify', 'Stop', 'Hold / Defer'];

export function getRecommendationBadgeStyle(rec: ExperimentRecommendation): string {
  switch (rec) {
    case 'Scale':
      return 'bg-emerald-50 text-[#15803D] border-emerald-200';
    case 'Modify':
      return 'bg-amber-50 text-[#B45309] border-amber-200';
    case 'Stop':
      return 'bg-red-50 text-[#B91C1C] border-red-200';
    case 'Insufficient evidence':
      return 'bg-slate-100 text-slate-700 border-slate-300';
    case 'Not evaluated':
    default:
      return 'bg-slate-50 text-slate-500 border-slate-200';
  }
}

function parseNullableNum(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

export function ExperimentDetailPanel({
  experiment,
  tasks,
  operationalAssumptions,
  simulatorChannels,
  savedScenarios = [],
  activeScenarioId = 'preset_base',
  onBack,
  onSaveExperiment,
  onCreateLinkedTask,
  onApplyToSimulator,
}: ExperimentDetailPanelProps) {
  const evaluation = evaluateExperiment(experiment, { simulatorChannels });
  const simProposal = proposeSimulatorUpdate(experiment, evaluation, operationalAssumptions);

  const [thresholdError, setThresholdError] = useState<string | null>(null);
  const [scaleDraft, setScaleDraft] = useState<string>(String(experiment.scaleThreshold));
  const [stopDraft, setStopDraft] = useState<string>(String(experiment.stopBoundary));
  const [directionDraft, setDirectionDraft] = useState<ThresholdDirection>(experiment.direction);

  // Decision form state
  const [decisionAction, setDecisionAction] = useState<UserDecisionAction>(
    evaluation.recommendation === 'Scale' ||
      evaluation.recommendation === 'Modify' ||
      evaluation.recommendation === 'Stop'
      ? evaluation.recommendation
      : experiment.latestDecision?.action ?? 'Modify'
  );
  const [decisionRationale, setDecisionRationale] = useState<string>('');
  const [decisionFeedback, setDecisionFeedback] = useState<string | null>(null);

  // Task creation modal/inline state
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [taskDraft, setTaskDraft] = useState<Omit<ExecutionTask, 'id'>>(() =>
    buildPrefilledTaskDraft(experiment, evaluation)
  );
  const [taskSubmitting, setTaskSubmitting] = useState(false);

  // Simulator confirmation inline state
  const [simConfirmOpen, setSimConfirmOpen] = useState(false);
  const [simAck, setSimAck] = useState(false);
  const [simFeedback, setSimFeedback] = useState<string | null>(null);
  const isCustomActive =
    activeScenarioId !== 'preset_base' &&
    activeScenarioId !== 'preset_stretch' &&
    savedScenarios.some((s) => s.id === activeScenarioId);
  const [targetScenarioChoice, setTargetScenarioChoice] = useState<string>(
    isCustomActive ? activeScenarioId : 'new_custom'
  );
  const [newScenarioName, setNewScenarioName] = useState<string>(
    `${activeScenarioId === 'preset_stretch' ? 'Stretch' : 'Base'} + ${experiment.name}`
  );

  const [showSecondary, setShowSecondary] = useState(false);

  const linkedTasks = tasks.filter(
    (t) => experiment.linkedTaskIds.includes(t.id) || t.linkedExperimentId === experiment.id
  );

  const updateMeta = (patch: Partial<Experiment>) => {
    onSaveExperiment({ ...experiment, ...patch });
  };

  const updateMeasurement = (patch: Partial<ExperimentMeasurement>) => {
    const nextIsSim =
      patch.dataOrigin !== undefined
        ? patch.dataOrigin === 'simulated'
        : patch.isSimulated ?? experiment.measurement.isSimulated;
    onSaveExperiment({
      ...experiment,
      measurement: {
        ...experiment.measurement,
        ...patch,
        isSimulated: nextIsSim,
        recordedAt: new Date().toISOString(),
      },
    });
  };

  const handleSaveThresholds = () => {
    const s = Number(scaleDraft);
    const st = Number(stopDraft);
    const check = validateThresholds(directionDraft, s, st);
    if (!check.valid) {
      setThresholdError(check.reason);
      return;
    }
    setThresholdError(null);
    const criteria = formatThresholdCriteria(directionDraft, s, st, experiment.kpiUnit);
    updateMeta({
      direction: directionDraft,
      scaleThreshold: s,
      stopBoundary: st,
      scaleCriteria: criteria.scaleCriteria,
      stopCriteria: criteria.stopCriteria,
    });
  };

  const handleSaveDecision = () => {
    const updated = recordExperimentDecision({
      experiment,
      evaluation,
      action: decisionAction,
      rationale: decisionRationale || `Recorded ${decisionAction} decision.`,
    });
    onSaveExperiment(updated);
    setDecisionRationale('');
    setDecisionFeedback(`Saved decision: ${decisionAction}.`);
  };

  const handleOpenTaskModal = () => {
    setTaskDraft(buildPrefilledTaskDraft(experiment, evaluation));
    setTaskSubmitting(false);
    setTaskModalOpen(true);
  };

  const handleConfirmCreateTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (taskSubmitting) return;
    if (!taskDraft.title.trim()) return;
    setTaskSubmitting(true);
    const newId = onCreateLinkedTask(experiment.id, {
      ...taskDraft,
      title: taskDraft.title.trim(),
      owner: taskDraft.owner.trim() || 'Growth Lead',
      campaign: taskDraft.campaign.trim() || experiment.linkedChannels || 'Operations',
    });
    setTaskModalOpen(false);
    setDecisionFeedback(`Linked action task ${newId} created in Execution Tracker.`);
  };

  const handleConfirmSimulatorUpdate = () => {
    const res = applyConfirmedSimulatorUpdate({
      experiment,
      evaluation,
      ops: operationalAssumptions,
      simulatedAcknowledged: simAck,
    });
    if (!res.applied || !res.changeRecord) {
      setSimFeedback(res.reason ?? 'Could not apply assumption update.');
      return;
    }
    const targetSpec =
      targetScenarioChoice === 'new_custom'
        ? {
            mode: 'new_custom' as const,
            name: newScenarioName.trim() || `${experiment.name} Scenario`,
          }
        : targetScenarioChoice === 'working_only'
        ? { mode: 'working_only' as const }
        : { mode: 'existing_custom' as const, scenarioId: targetScenarioChoice };
    onApplyToSimulator(res.nextExperiment, res.nextOps, res.changeRecord, targetSpec);
    setSimConfirmOpen(false);
    setSimAck(false);
    setSimFeedback(
      `Updated ${res.changeRecord.parameterLabel} (${res.changeRecord.newValue}) and recalculated forecast${
        targetSpec.mode === 'new_custom'
          ? ` in new scenario "${targetSpec.name}"`
          : targetSpec.mode === 'existing_custom'
          ? ' in selected custom scenario'
          : ''
      }.`
    );
  };

  const m = experiment.measurement;
  const sec = m.secondaryIndicators ?? {};

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Experiments</span>
          </button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-mono-num font-semibold text-slate-700">{experiment.id}</span>
              <span>·</span>
              <span>{experiment.strategyLabel}</span>
              <span>·</span>
              <span>{experiment.linkedChannels}</span>
              {m.isSimulated && (
                <span className="px-2 py-0.5 text-[11px] font-semibold bg-amber-100 text-[#B45309] rounded">
                  Simulated Observation
                </span>
              )}
            </div>
            <h2 className="font-display text-lg font-bold text-slate-900 truncate">
              {experiment.name}
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`px-2.5 py-1 text-xs font-semibold border rounded ${getRecommendationBadgeStyle(
              evaluation.recommendation
            )}`}
          >
            {evaluation.recommendation}
          </span>
          <select
            aria-label="Lifecycle status"
            value={experiment.status}
            onChange={(e) => updateMeta({ status: e.target.value as ExperimentStatus })}
            className="h-8 px-2.5 text-xs font-semibold bg-white border border-slate-300 rounded text-slate-800"
          >
            {LIFECYCLE_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>
      </div>

      {experiment.unavailableReason && (
        <div className="flex items-center gap-2 px-4 py-3 bg-amber-50 border border-amber-200 rounded-md text-xs text-[#B45309]">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{experiment.unavailableReason}</span>
        </div>
      )}

      {/* Evaluation Summary Strip */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="text-xs text-slate-500">Calculated Primary KPI</div>
          <div className="mt-1 font-mono-num text-2xl font-semibold text-slate-900">
            {formatKpiDisplay(evaluation.kpiValue, experiment.kpiUnit)}
          </div>
          {evaluation.kpiValue === null && evaluation.provisionalKpiValue !== null && (
            <div className="mt-1 text-xs text-[#B45309] font-mono-num">
              Provisional: {formatKpiDisplay(evaluation.provisionalKpiValue, experiment.kpiUnit)} (withheld)
            </div>
          )}
          <div className="mt-2 text-[11px] text-slate-500">{experiment.kpi}</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="text-xs text-slate-500">System Recommendation (Deterministic)</div>
          <div className="mt-1.5 flex items-center gap-2">
            <span
              className={`px-2.5 py-0.5 text-xs font-semibold border rounded ${getRecommendationBadgeStyle(
                evaluation.recommendation
              )}`}
            >
              {evaluation.recommendation}
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-600 leading-relaxed">{evaluation.reason}</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="text-xs text-slate-500">Latest User Decision (Separate from Rec.)</div>
          {experiment.latestDecision ? (
            <>
              <div className="mt-1 flex items-center gap-2">
                <span className="font-semibold text-sm text-slate-900">
                  {experiment.latestDecision.action}
                </span>
                {experiment.latestDecision.overridesRecommendation && (
                  <span className="px-1.5 py-0.5 text-[10px] font-medium bg-slate-100 text-slate-700 rounded">
                    Override (rec was {experiment.latestDecision.recommendedAtDecision})
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-600">{experiment.latestDecision.rationale}</p>
              <div className="mt-1.5 text-[11px] text-slate-400 font-mono-num">
                {new Date(experiment.latestDecision.decidedAt).toLocaleString()}
              </div>
            </>
          ) : (
            <p className="mt-2 text-xs text-slate-500">No user decision saved yet.</p>
          )}
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Measurement & Thresholds */}
        <div className="xl:col-span-7 space-y-6">
          {/* Measurement & Evidence Card */}
          <section className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <FlaskConical className="w-4 h-4 text-[#1D4ED8]" />
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Measurement Inputs &amp; Evidence Controls
                </h3>
              </div>
              {m.recordedAt && (
                <span className="text-[11px] text-slate-400 font-mono-num">
                  Updated {new Date(m.recordedAt).toLocaleDateString()}
                </span>
              )}
            </div>

            {m.isSimulated && (
              <div className="flex items-center gap-2 px-3 py-2 bg-amber-50 border border-amber-200 rounded text-xs text-[#B45309]">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  Marked as <strong>Simulated</strong> observation — will be clearly labelled across
                  evaluation, tasks, and simulator change logs.
                </span>
              </div>
            )}

            {/* Provenance & Period */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Data Origin</label>
                <select
                  value={m.dataOrigin}
                  onChange={(e) => {
                    const origin = e.target.value as DataOrigin;
                    updateMeasurement({
                      dataOrigin: origin,
                      isSimulated: origin === 'simulated',
                      source:
                        m.source ||
                        (origin === 'simulated'
                          ? 'Simulated observation'
                          : origin === 'campaign_records'
                          ? 'Campaign records'
                          : 'Manual entry'),
                    });
                  }}
                  className="w-full h-8 px-2 border border-slate-300 rounded bg-white"
                >
                  <option value="manual">Manual entry</option>
                  <option value="campaign_records">Campaign records (auto-sync)</option>
                  <option value="simulated">Simulated observation</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Observation Period</label>
                <input
                  type="text"
                  value={m.period}
                  placeholder="e.g., Week 1–2"
                  onChange={(e) => updateMeasurement({ period: e.target.value })}
                  className="w-full h-8 px-2.5 border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Source Label</label>
                <input
                  type="text"
                  value={m.source}
                  placeholder="e.g., Registration export"
                  onChange={(e) => updateMeasurement({ source: e.target.value })}
                  className="w-full h-8 px-2.5 border border-slate-300 rounded"
                />
              </div>
            </div>

            {/* Direct KPI Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
              <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(m.useDirectKpi)}
                  onChange={(e) => updateMeasurement({ useDirectKpi: e.target.checked })}
                />
                Use labelled manual direct KPI instead of input fields
              </label>
            </div>

            {m.useDirectKpi ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 bg-slate-50 border border-slate-200 rounded text-xs">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Direct KPI Value ({experiment.kpiUnit || 'num'})
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={m.directKpiValue ?? ''}
                    onChange={(e) =>
                      updateMeasurement({ directKpiValue: parseNullableNum(e.target.value) })
                    }
                    className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Sample Count (optional)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={m.directSampleCount ?? ''}
                    onChange={(e) =>
                      updateMeasurement({ directSampleCount: parseNullableNum(e.target.value) })
                    }
                    className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Documented Definition *
                  </label>
                  <input
                    type="text"
                    value={m.directKpiDefinition ?? ''}
                    placeholder="Formula & baseline definition"
                    onChange={(e) => updateMeasurement({ directKpiDefinition: e.target.value })}
                    className="w-full h-8 px-2.5 bg-white border border-slate-300 rounded"
                  />
                </div>
              </div>
            ) : (
              <div className="p-3.5 bg-slate-50/70 border border-slate-200 rounded space-y-3 text-xs">
                {experiment.kind === 'budget_optimisation' && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="radio"
                            name="budget-mode"
                            checked={m.budgetInputMode !== 'direct_return'}
                            onChange={() => updateMeasurement({ budgetInputMode: 'counts' })}
                          />
                          Incremental Spend &amp; Attendees
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="radio"
                            name="budget-mode"
                            checked={m.budgetInputMode === 'direct_return'}
                            onChange={() => updateMeasurement({ budgetInputMode: 'direct_return' })}
                          />
                          Observed Marginal Return
                        </label>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const modelVal = getScenarioModelledMarginalReturn(
                            simulatorChannels,
                            m.budgetChannelId || undefined
                          );
                          if (modelVal !== null) {
                            updateMeasurement({
                              modelledMarginalReturnPer1k: Number(modelVal.toFixed(2)),
                            });
                          }
                        }}
                        className="text-[#1D4ED8] hover:underline font-medium"
                      >
                        Pull Modelled Return from Simulator
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {m.budgetInputMode === 'direct_return' ? (
                        <div>
                          <label className="block font-medium text-slate-700 mb-1">
                            Observed Att. / ₹1,000
                          </label>
                          <input
                            type="number"
                            step="any"
                            value={m.observedMarginalReturnPer1k ?? ''}
                            onChange={(e) =>
                              updateMeasurement({
                                observedMarginalReturnPer1k: parseNullableNum(e.target.value),
                              })
                            }
                            className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                          />
                        </div>
                      ) : (
                        <>
                          <div>
                            <label className="block font-medium text-slate-700 mb-1">
                              Incremental Spend (₹)
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={m.incrementalSpend ?? ''}
                              onChange={(e) =>
                                updateMeasurement({
                                  incrementalSpend: parseNullableNum(e.target.value),
                                })
                              }
                              className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                            />
                          </div>
                          <div>
                            <label className="block font-medium text-slate-700 mb-1">
                              Incremental Attendees (neg. allowed)
                            </label>
                            <input
                              type="number"
                              step="any"
                              value={m.incrementalAttendees ?? ''}
                              onChange={(e) =>
                                updateMeasurement({
                                  incrementalAttendees: parseNullableNum(e.target.value),
                                })
                              }
                              className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                            />
                          </div>
                        </>
                      )}
                      <div>
                        <label className="block font-medium text-slate-700 mb-1">
                          Modelled Att. / ₹1,000
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={m.modelledMarginalReturnPer1k ?? ''}
                          onChange={(e) =>
                            updateMeasurement({
                              modelledMarginalReturnPer1k: parseNullableNum(e.target.value),
                            })
                          }
                          className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                        />
                      </div>
                    </div>
                  </>
                )}

                {experiment.kind === 'early_launch' && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Control Leads</label>
                      <input
                        type="number"
                        min={0}
                        value={m.controlLeads ?? ''}
                        onChange={(e) =>
                          updateMeasurement({ controlLeads: parseNullableNum(e.target.value) })
                        }
                        className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Control Reg.</label>
                      <input
                        type="number"
                        min={0}
                        value={m.controlRegistrations ?? ''}
                        onChange={(e) =>
                          updateMeasurement({
                            controlRegistrations: parseNullableNum(e.target.value),
                          })
                        }
                        className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Test Leads</label>
                      <input
                        type="number"
                        min={0}
                        value={m.testLeads ?? ''}
                        onChange={(e) =>
                          updateMeasurement({ testLeads: parseNullableNum(e.target.value) })
                        }
                        className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Test Reg.</label>
                      <input
                        type="number"
                        min={0}
                        value={m.testRegistrations ?? ''}
                        onChange={(e) =>
                          updateMeasurement({ testRegistrations: parseNullableNum(e.target.value) })
                        }
                        className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                      />
                    </div>
                  </div>
                )}

                {experiment.kind === 'volunteers' && (
                  <>
                    <div className="flex flex-wrap items-center gap-4">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="vol-mode"
                          checked={m.volunteerInputMode !== 'gross_and_duplicates'}
                          onChange={() => updateMeasurement({ volunteerInputMode: 'net' })}
                        />
                        Net Incremental Unique Leads
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="vol-mode"
                          checked={m.volunteerInputMode === 'gross_and_duplicates'}
                          onChange={() =>
                            updateMeasurement({ volunteerInputMode: 'gross_and_duplicates' })
                          }
                        />
                        Gross Leads &amp; Duplicates
                      </label>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block font-medium text-slate-700 mb-1">
                          Active Volunteers
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={m.activeVolunteers ?? ''}
                          onChange={(e) =>
                            updateMeasurement({ activeVolunteers: parseNullableNum(e.target.value) })
                          }
                          className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                        />
                      </div>
                      {m.volunteerInputMode === 'gross_and_duplicates' ? (
                        <>
                          <div>
                            <label className="block font-medium text-slate-700 mb-1">
                              Gross Leads
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={m.grossVolunteerLeads ?? ''}
                              onChange={(e) =>
                                updateMeasurement({
                                  grossVolunteerLeads: parseNullableNum(e.target.value),
                                })
                              }
                              className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                            />
                          </div>
                          <div>
                            <label className="block font-medium text-slate-700 mb-1">
                              Duplicate Leads
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={m.duplicateVolunteerLeads ?? ''}
                              onChange={(e) =>
                                updateMeasurement({
                                  duplicateVolunteerLeads: parseNullableNum(e.target.value),
                                })
                              }
                              className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                            />
                          </div>
                        </>
                      ) : (
                        <div>
                          <label className="block font-medium text-slate-700 mb-1">
                            Net Incremental Unique Leads
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={m.netIncrementalLeads ?? ''}
                            onChange={(e) =>
                              updateMeasurement({
                                netIncrementalLeads: parseNullableNum(e.target.value),
                              })
                            }
                            className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                          />
                        </div>
                      )}
                    </div>
                  </>
                )}

                {experiment.kind === 'gate_verification' && (
                  <>
                    <p className="text-[11px] text-slate-500">
                      Count unique confirmed external people who never obtained verified admission
                      (exclude repeat denied scans followed by successful entry).
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div>
                        <label className="block font-medium text-slate-700 mb-1">
                          Baseline Confirmed
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={m.baselineConfirmedPop ?? ''}
                          onChange={(e) =>
                            updateMeasurement({
                              baselineConfirmedPop: parseNullableNum(e.target.value),
                            })
                          }
                          className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-slate-700 mb-1">
                          Baseline Final Failed
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={m.baselineFinalFailed ?? ''}
                          onChange={(e) =>
                            updateMeasurement({
                              baselineFinalFailed: parseNullableNum(e.target.value),
                            })
                          }
                          className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-slate-700 mb-1">
                          Test Confirmed
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={m.testConfirmedPop ?? ''}
                          onChange={(e) =>
                            updateMeasurement({ testConfirmedPop: parseNullableNum(e.target.value) })
                          }
                          className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-slate-700 mb-1">
                          Test Final Failed
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={m.testFinalFailed ?? ''}
                          onChange={(e) =>
                            updateMeasurement({ testFinalFailed: parseNullableNum(e.target.value) })
                          }
                          className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                        />
                      </div>
                    </div>
                  </>
                )}

                {experiment.kind === 'waitlist_hygiene' && (
                  <div className="space-y-3">
                    <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={m.eligibilityKnown !== false}
                        onChange={(e) =>
                          updateMeasurement({ eligibilityKnown: e.target.checked })
                        }
                      />
                      Waitlist cohort eligibility verified at cutoff
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-medium text-slate-700 mb-1">
                          Eligible Waitlisted Unique People
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={m.eligibleWaitlisted ?? ''}
                          onChange={(e) =>
                            updateMeasurement({
                              eligibleWaitlisted: parseNullableNum(e.target.value),
                            })
                          }
                          className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-slate-700 mb-1">
                          Recovered to Confirmed
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={m.recoveredConfirmed ?? ''}
                          onChange={(e) =>
                            updateMeasurement({
                              recoveredConfirmed: parseNullableNum(e.target.value),
                            })
                          }
                          className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {experiment.kind === 'creative_refresh' && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        Control Spend (₹)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={m.controlSpend ?? ''}
                        onChange={(e) =>
                          updateMeasurement({ controlSpend: parseNullableNum(e.target.value) })
                        }
                        className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        Control Leads
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={m.controlAttributedLeads ?? ''}
                        onChange={(e) =>
                          updateMeasurement({
                            controlAttributedLeads: parseNullableNum(e.target.value),
                          })
                        }
                        className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        Test Spend (₹)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={m.testSpend ?? ''}
                        onChange={(e) =>
                          updateMeasurement({ testSpend: parseNullableNum(e.target.value) })
                        }
                        className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        Test Leads
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={m.testAttributedLeads ?? ''}
                        onChange={(e) =>
                          updateMeasurement({
                            testAttributedLeads: parseNullableNum(e.target.value),
                          })
                        }
                        className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                      />
                    </div>
                  </div>
                )}

                {experiment.kind === 'manual_numeric' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        Observed KPI Value ({experiment.kpiUnit || 'num'})
                      </label>
                      <input
                        type="number"
                        step="any"
                        value={m.customNumericValue ?? ''}
                        onChange={(e) =>
                          updateMeasurement({ customNumericValue: parseNullableNum(e.target.value) })
                        }
                        className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        Observed Sample Count
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={m.customSampleCount ?? ''}
                        onChange={(e) =>
                          updateMeasurement({ customSampleCount: parseNullableNum(e.target.value) })
                        }
                        className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                      />
                    </div>
                  </div>
                )}

                {experiment.kind === 'ratio' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Numerator</label>
                      <input
                        type="number"
                        step="any"
                        value={m.customNumerator ?? ''}
                        onChange={(e) =>
                          updateMeasurement({ customNumerator: parseNullableNum(e.target.value) })
                        }
                        className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Denominator</label>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={m.customDenominator ?? ''}
                        onChange={(e) =>
                          updateMeasurement({ customDenominator: parseNullableNum(e.target.value) })
                        }
                        className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                      />
                    </div>
                  </div>
                )}

                {experiment.kind === 'relative_uplift' && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Control Num.</label>
                      <input
                        type="number"
                        min={0}
                        value={m.customControlNumerator ?? ''}
                        onChange={(e) =>
                          updateMeasurement({
                            customControlNumerator: parseNullableNum(e.target.value),
                          })
                        }
                        className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Control Den.</label>
                      <input
                        type="number"
                        min={0}
                        value={m.customControlDenominator ?? ''}
                        onChange={(e) =>
                          updateMeasurement({
                            customControlDenominator: parseNullableNum(e.target.value),
                          })
                        }
                        className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Test Num.</label>
                      <input
                        type="number"
                        min={0}
                        value={m.customTestNumerator ?? ''}
                        onChange={(e) =>
                          updateMeasurement({
                            customTestNumerator: parseNullableNum(e.target.value),
                          })
                        }
                        className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Test Den.</label>
                      <input
                        type="number"
                        min={0}
                        value={m.customTestDenominator ?? ''}
                        onChange={(e) =>
                          updateMeasurement({
                            customTestDenominator: parseNullableNum(e.target.value),
                          })
                        }
                        className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                      />
                    </div>
                  </div>
                )}

                {experiment.kind === 'count_per_unit' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Count</label>
                      <input
                        type="number"
                        min={0}
                        value={m.customCount ?? ''}
                        onChange={(e) =>
                          updateMeasurement({ customCount: parseNullableNum(e.target.value) })
                        }
                        className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Units</label>
                      <input
                        type="number"
                        min={0}
                        value={m.customUnits ?? ''}
                        onChange={(e) =>
                          updateMeasurement({ customUnits: parseNullableNum(e.target.value) })
                        }
                        className="w-full h-8 px-2.5 font-mono-num bg-white border border-slate-300 rounded"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Credibility & Maturity Controls */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 text-xs pt-1">
              <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={m.comparisonCredible}
                  onChange={(e) => updateMeasurement({ comparisonCredible: e.target.checked })}
                />
                Comparison cohort/baseline is comparable &amp; credible
              </label>
              <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={m.maturityConfirmed}
                  onChange={(e) => updateMeasurement({ maturityConfirmed: e.target.checked })}
                />
                Observation is sufficiently mature for evaluation
              </label>
            </div>

            {/* Evidence Note */}
            <div className="text-xs">
              <label className="block font-medium text-slate-700 mb-1">Evidence Context Note</label>
              <input
                type="text"
                value={m.evidenceNote}
                placeholder="Cohort dates, caveats, or source verification note..."
                onChange={(e) => updateMeasurement({ evidenceNote: e.target.value })}
                className="w-full h-8 px-2.5 border border-slate-300 rounded"
              />
            </div>

            {/* Optional Secondary Indicators */}
            <div className="pt-2 border-t border-slate-100 text-xs">
              <button
                type="button"
                onClick={() => setShowSecondary(!showSecondary)}
                className="font-medium text-[#1D4ED8] hover:underline"
              >
                {showSecondary
                  ? 'Hide Secondary Diagnostic Indicators'
                  : 'Add / View Secondary Diagnostic Indicators (never override decision)'}
              </button>

              {showSecondary && (
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">
                      Cost per Registration (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={sec.costPerRegistration ?? ''}
                      onChange={(e) =>
                        updateMeasurement({
                          secondaryIndicators: {
                            ...sec,
                            costPerRegistration: parseNullableNum(e.target.value),
                          },
                        })
                      }
                      className="w-full h-8 px-2 font-mono-num border border-slate-300 rounded"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">CTR (%)</label>
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      value={sec.ctrPct ?? ''}
                      onChange={(e) =>
                        updateMeasurement({
                          secondaryIndicators: {
                            ...sec,
                            ctrPct: parseNullableNum(e.target.value),
                          },
                        })
                      }
                      className="w-full h-8 px-2 font-mono-num border border-slate-300 rounded"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">
                      Unresolved &gt;7d / Denied Clusters
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={sec.unresolvedOlderThan7Days ?? sec.deniedScanClusters ?? ''}
                      onChange={(e) =>
                        updateMeasurement({
                          secondaryIndicators: {
                            ...sec,
                            unresolvedOlderThan7Days: parseNullableNum(e.target.value),
                          },
                        })
                      }
                      className="w-full h-8 px-2 font-mono-num border border-slate-300 rounded"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Formula & Inputs Trace */}
            <div className="pt-3 border-t border-slate-100 text-xs text-slate-600 space-y-1">
              <div>
                <strong className="text-slate-800">Formula:</strong> {evaluation.formulaText}
              </div>
              {evaluation.inputsSummary.length > 0 && (
                <div className="font-mono-num text-[11px] text-slate-500">
                  Inputs: {evaluation.inputsSummary.join(' · ')}
                </div>
              )}
              {evaluation.secondaryMetrics.length > 0 && (
                <div className="text-[11px] text-slate-500">
                  Secondary (diagnostic only):{' '}
                  {evaluation.secondaryMetrics.map((s) => `${s.label}: ${s.value}`).join(' · ')}
                </div>
              )}
            </div>
          </section>

          {/* Thresholds & Evidence Minimums */}
          <section className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
            <h3 className="font-display text-sm font-semibold text-slate-900 pb-2 border-b border-slate-100">
              Thresholds, Evidence Minimums &amp; Metadata
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Direction</label>
                <select
                  value={directionDraft}
                  disabled={experiment.isDefault}
                  onChange={(e) => setDirectionDraft(e.target.value as ThresholdDirection)}
                  className="w-full h-8 px-2 border border-slate-300 rounded bg-white disabled:bg-slate-100"
                >
                  <option value="higher_is_better">Higher is better</option>
                  <option value="lower_is_better">Lower is better</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Scale Threshold ({experiment.kpiUnit || 'val'})
                </label>
                <input
                  type="number"
                  step="any"
                  value={scaleDraft}
                  onChange={(e) => setScaleDraft(e.target.value)}
                  className="w-full h-8 px-2.5 font-mono-num border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Stop Boundary ({experiment.kpiUnit || 'val'})
                </label>
                <input
                  type="number"
                  step="any"
                  value={stopDraft}
                  onChange={(e) => setStopDraft(e.target.value)}
                  className="w-full h-8 px-2.5 font-mono-num border border-slate-300 rounded"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={handleSaveThresholds}
                  className="w-full h-8 px-3 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded"
                >
                  Update Thresholds
                </button>
              </div>
            </div>
            {thresholdError && (
              <p className="text-xs text-[#B91C1C]" role="alert">
                {thresholdError}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-2 border-t border-slate-100">
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Min Sample ({experiment.minSampleUnit})
                </label>
                <input
                  type="number"
                  min={0}
                  placeholder="Optional"
                  value={experiment.minSampleSize ?? ''}
                  onChange={(e) =>
                    updateMeta({ minSampleSize: parseNullableNum(e.target.value) })
                  }
                  className="w-full h-8 px-2.5 font-mono-num border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Owner</label>
                <input
                  type="text"
                  value={experiment.owner}
                  onChange={(e) => updateMeta({ owner: e.target.value })}
                  className="w-full h-8 px-2.5 border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Review Date</label>
                <input
                  type="date"
                  value={experiment.reviewDate}
                  onChange={(e) => updateMeta({ reviewDate: e.target.value })}
                  className="w-full h-8 px-2.5 font-mono-num border border-slate-300 rounded"
                />
              </div>
            </div>
          </section>
        </div>

        {/* Right: Decision, Task Integration, Simulator Integration & Log */}
        <div className="xl:col-span-5 space-y-6">
          {/* Decision Panel */}
          <section className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
            <h3 className="font-display text-sm font-semibold text-slate-900 pb-2 border-b border-slate-100">
              Decision &amp; Action Workflow
            </h3>

            <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded p-3">
              <div className="font-medium text-slate-800">Suggested Next Action</div>
              <p className="mt-1 leading-relaxed">{evaluation.suggestedAction}</p>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Record Decision (Accept or Override Recommendation)
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {DECISION_ACTIONS.map((act) => (
                    <button
                      key={act}
                      type="button"
                      onClick={() => setDecisionAction(act)}
                      className={`py-1.5 px-2 rounded border text-xs font-medium transition-colors ${
                        decisionAction === act
                          ? 'border-[#1D4ED8] bg-[#1D4ED8]/10 text-[#1D4ED8]'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {act}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Decision Rationale</label>
                <textarea
                  rows={2}
                  value={decisionRationale}
                  onChange={(e) => setDecisionRationale(e.target.value)}
                  placeholder="Document evidence rationale or why overriding..."
                  className="w-full px-3 py-2 border border-slate-300 rounded"
                />
              </div>

              <button
                type="button"
                onClick={handleSaveDecision}
                className="w-full py-2 px-3 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-md inline-flex items-center justify-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Save Decision to Log</span>
              </button>
            </div>

            {decisionFeedback && (
              <div className="text-xs text-[#15803D] bg-emerald-50 border border-emerald-200 rounded px-3 py-2">
                {decisionFeedback}
              </div>
            )}

            {/* Task & Simulator Actions */}
            <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleOpenTaskModal}
                className="py-2 px-3 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md inline-flex items-center justify-center gap-1.5"
              >
                <ClipboardPlus className="w-3.5 h-3.5 text-[#1D4ED8]" />
                <span>Create Action Item</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSimFeedback(null);
                  setSimAck(false);
                  setSimConfirmOpen(true);
                }}
                className="py-2 px-3 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md inline-flex items-center justify-center gap-1.5"
              >
                <Sliders className="w-3.5 h-3.5 text-[#1D4ED8]" />
                <span>Apply to Scenario</span>
              </button>
            </div>

            {simFeedback && (
              <div className="text-xs text-[#15803D] bg-emerald-50 border border-emerald-200 rounded px-3 py-2">
                {simFeedback}
              </div>
            )}

            {/* Prefilled Task Creation Form */}
            {taskModalOpen && (
              <form
                onSubmit={handleConfirmCreateTask}
                className="p-3.5 bg-slate-50 border border-slate-300 rounded-md space-y-2.5 text-xs"
              >
                <div className="font-semibold text-slate-900">
                  Create Linked Action Item in Execution Tracker
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Title</label>
                  <input
                    type="text"
                    required
                    value={taskDraft.title}
                    onChange={(e) => setTaskDraft({ ...taskDraft, title: e.target.value })}
                    className="w-full h-8 px-2.5 bg-white border border-slate-300 rounded"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Owner</label>
                    <input
                      type="text"
                      value={taskDraft.owner}
                      onChange={(e) => setTaskDraft({ ...taskDraft, owner: e.target.value })}
                      className="w-full h-8 px-2 bg-white border border-slate-300 rounded"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Deadline</label>
                    <input
                      type="date"
                      value={taskDraft.dueDate}
                      onChange={(e) => setTaskDraft({ ...taskDraft, dueDate: e.target.value })}
                      className="w-full h-8 px-2 font-mono-num bg-white border border-slate-300 rounded"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Measurable Outcome / Notes</label>
                  <input
                    type="text"
                    value={taskDraft.impactNotes}
                    onChange={(e) => setTaskDraft({ ...taskDraft, impactNotes: e.target.value })}
                    className="w-full h-8 px-2.5 bg-white border border-slate-300 rounded"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setTaskModalOpen(false)}
                    className="px-3 py-1.5 border border-slate-300 bg-white rounded text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={taskSubmitting}
                    className="px-3 py-1.5 bg-[#1D4ED8] text-white rounded font-medium disabled:opacity-50"
                  >
                    Confirm Create Task
                  </button>
                </div>
              </form>
            )}

            {/* Simulator Confirmation Preview */}
            {simConfirmOpen && (
              <div className="p-3.5 bg-slate-50 border border-slate-300 rounded-md space-y-2.5 text-xs">
                <div className="font-semibold text-slate-900">
                  Apply Experiment Outcome to Simulator Scenario
                </div>
                {!simProposal.supported ? (
                  <>
                    <div className="text-[#B91C1C] leading-relaxed">{simProposal.reason}</div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => setSimConfirmOpen(false)}
                        className="px-3 py-1.5 border border-slate-300 bg-white rounded text-slate-700"
                      >
                        Close
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="space-y-1 text-slate-700">
                      <div>
                        <strong>Scenario:</strong> {simProposal.targetScenario}
                      </div>
                      <div>
                        <strong>Parameter:</strong> {simProposal.parameterLabel}
                      </div>
                      <div className="font-mono-num">
                        <strong>Change:</strong> {simProposal.previousValueLabel} →{' '}
                        <span className="text-[#1D4ED8] font-semibold">
                          {simProposal.proposedValueLabel}
                        </span>
                      </div>
                      <div>
                        <strong>Evidence Source:</strong> {simProposal.sourceLabel}
                      </div>
                      <div className="pt-1 space-y-1.5">
                        <label className="block font-medium text-slate-800">
                          Target Scenario (preserves Base &amp; Stretch defaults):
                        </label>
                        <select
                          value={targetScenarioChoice}
                          onChange={(e) => setTargetScenarioChoice(e.target.value)}
                          className="w-full h-8 px-2 bg-white border border-slate-300 rounded text-slate-900"
                        >
                          <option value="new_custom">Save as new custom scenario</option>
                          {savedScenarios.map((s) => (
                            <option key={s.id} value={s.id}>
                              Update custom scenario: {s.name}
                            </option>
                          ))}
                          <option value="working_only">Update current working draft only</option>
                        </select>
                        {targetScenarioChoice === 'new_custom' && (
                          <input
                            type="text"
                            value={newScenarioName}
                            onChange={(e) => setNewScenarioName(e.target.value)}
                            placeholder="New custom scenario name"
                            className="w-full h-8 px-2 bg-white border border-slate-300 rounded text-slate-900"
                          />
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 pt-1">
                        Confirming recalculates the shared forward funnel. Channel budget
                        allocations and other scenarios remain unchanged.
                      </p>
                    </div>

                    {simProposal.requiresSimulatedAcknowledgement && (
                      <label className="flex items-start gap-2 p-2 bg-amber-50 border border-amber-200 rounded text-[#B45309] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={simAck}
                          onChange={(e) => setSimAck(e.target.checked)}
                          className="mt-0.5"
                        />
                        <span>
                          I acknowledge this uses a <strong>simulated observation</strong> and want
                          to apply it to the planning scenario.
                        </span>
                      </label>
                    )}

                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setSimConfirmOpen(false)}
                        className="px-3 py-1.5 border border-slate-300 bg-white rounded text-slate-700"
                      >
                        Decline / Cancel
                      </button>
                      <button
                        type="button"
                        disabled={simProposal.requiresSimulatedAcknowledgement && !simAck}
                        onClick={handleConfirmSimulatorUpdate}
                        className="px-3 py-1.5 bg-[#1D4ED8] text-white rounded font-medium disabled:opacity-50"
                      >
                        Confirm Update
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Linked Tasks List */}
            <div className="pt-3 border-t border-slate-100 space-y-2 text-xs">
              <div className="font-medium text-slate-700">
                Linked Action Tasks ({linkedTasks.length})
              </div>
              {linkedTasks.length === 0 ? (
                <p className="text-slate-400">No linked tasks yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {linkedTasks.map((t) => (
                    <div
                      key={t.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-2 bg-slate-50 border border-slate-200 rounded"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-800 truncate">
                          <span className="font-mono-num text-slate-400 mr-1.5">{t.id}</span>
                          {t.title}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {t.owner} · Due {t.dueDate || 'TBD'}
                        </div>
                      </div>
                      <span className="px-2 py-0.5 text-[11px] font-medium bg-white border border-slate-200 rounded shrink-0">
                        {t.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Decision Log */}
          <section className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
              <History className="w-4 h-4 text-slate-500" />
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Decision &amp; Change Log ({experiment.decisionLog.length})
              </h3>
            </div>
            {experiment.decisionLog.length === 0 ? (
              <p className="text-xs text-slate-400">
                Saved decisions and confirmed scenario updates appear here chronologically.
              </p>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {experiment.decisionLog.map((entry) => (
                  <div
                    key={entry.id}
                    className="p-2.5 bg-slate-50 border border-slate-200 rounded text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {entry.userDecision ?? entry.recommendation}
                      </span>
                      <span className="font-mono-num text-[11px] text-slate-400">
                        {new Date(entry.timestamp).toLocaleString()}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 font-mono-num">
                      KPI: {formatKpiDisplay(entry.kpiValue, entry.kpiUnit)} · Rec:{' '}
                      {entry.recommendation} · Source: {entry.evidenceSource}
                      {entry.isSimulated && ' [Simulated]'}
                    </div>
                    {entry.rationale && <p className="text-slate-700">{entry.rationale}</p>}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
