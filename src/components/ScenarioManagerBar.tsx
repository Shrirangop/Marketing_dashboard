import { useMemo, useState } from 'react';
import { AlertTriangle, BookmarkPlus, Columns3, Save, Trash2 } from 'lucide-react';
import type {
  BenchmarkDataset,
  ExecutionTask,
  SavedScenario,
} from '../types/growth';
import { formatINR, formatNumber, formatSignedNumber } from '../utils/calculations';
import {
  PRESET_BASE_ID,
  PRESET_STRETCH_ID,
  evaluateScenarioComparison,
} from '../utils/scenarios';

interface ScenarioManagerBarProps {
  dataset: BenchmarkDataset;
  activeScenarioId: string;
  savedScenarios: SavedScenario[];
  hasUnsavedEdits: boolean;
  benchmarkMismatchMessage: string | null;
  tasks: ExecutionTask[];
  onSelectScenario: (scenarioId: string) => void;
  onSaveNewScenario: (name: string) => { ok: boolean; error?: string };
  onSaveChangesToScenario: () => { ok: boolean; error?: string };
  onDeleteScenario: (scenarioId: string) => void;
}

function fmtCpa(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return 'Unavailable';
  return `₹${val.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function ScenarioManagerBar({
  dataset,
  activeScenarioId,
  savedScenarios,
  hasUnsavedEdits,
  benchmarkMismatchMessage,
  tasks,
  onSelectScenario,
  onSaveNewScenario,
  onSaveChangesToScenario,
  onDeleteScenario,
}: ScenarioManagerBarProps) {
  const [saveAsOpen, setSaveAsOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [statusMessage, setStatusMessage] = useState<{
    type: 'info' | 'error';
    text: string;
  } | null>(null);
  const [pendingSwitchId, setPendingSwitchId] = useState<string | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareSelection, setCompareSelection] = useState<string[]>([
    PRESET_BASE_ID,
    PRESET_STRETCH_ID,
  ]);

  const projectScenarios = useMemo(
    () => savedScenarios.filter((s) => s.datasetId === dataset.id),
    [savedScenarios, dataset.id]
  );

  const isCustomActive =
    activeScenarioId !== PRESET_BASE_ID && activeScenarioId !== PRESET_STRETCH_ID;
  const activeScenarioObj = isCustomActive
    ? projectScenarios.find((s) => s.id === activeScenarioId) ?? null
    : null;
  const activeScenarioLabel =
    activeScenarioId === PRESET_BASE_ID
      ? 'Base (Preset)'
      : activeScenarioId === PRESET_STRETCH_ID
      ? 'Stretch (Preset)'
      : activeScenarioObj?.name ?? 'Custom Scenario';

  const effectiveCompareIds = useMemo(() => {
    const validIds = new Set([
      PRESET_BASE_ID,
      PRESET_STRETCH_ID,
      ...projectScenarios.map((s) => s.id),
    ]);
    const list = compareSelection.filter((id) => validIds.has(id));
    for (const s of projectScenarios) {
      if (!list.includes(s.id) && list.length < 5) list.push(s.id);
    }
    return list;
  }, [compareSelection, projectScenarios]);

  const comparisonRows = useMemo(() => {
    if (!compareOpen) return [];
    return evaluateScenarioComparison({
      scenarioIds: effectiveCompareIds,
      dataset,
      savedScenarios: projectScenarios,
      tasks,
    });
  }, [compareOpen, effectiveCompareIds, dataset, projectScenarios, tasks]);

  const handleRequestSelect = (targetId: string) => {
    if (targetId === activeScenarioId) return;
    setStatusMessage(null);
    if (hasUnsavedEdits) {
      setPendingSwitchId(targetId);
      return;
    }
    onSelectScenario(targetId);
  };

  const handleConfirmSaveNew = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onSaveNewScenario(newName);
    if (!res.ok) {
      setStatusMessage({ type: 'error', text: res.error ?? 'Could not save scenario.' });
      return;
    }
    setStatusMessage({ type: 'info', text: `Saved scenario "${newName.trim()}".` });
    setNewName('');
    setSaveAsOpen(false);
  };

  const toggleCompareId = (id: string) => {
    setCompareSelection((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <section
      aria-label="Scenario Management"
      className="bg-white border border-slate-200 rounded-md p-4 space-y-3"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <label
            htmlFor="scenario-selector"
            className="text-xs font-semibold text-slate-700 whitespace-nowrap"
          >
            Active Scenario:
          </label>
          <select
            id="scenario-selector"
            value={activeScenarioId}
            onChange={(e) => handleRequestSelect(e.target.value)}
            className="h-8 px-2.5 text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-md"
          >
            <option value={PRESET_BASE_ID}>Base (Default Preset)</option>
            <option value={PRESET_STRETCH_ID}>Stretch (Default Preset)</option>
            {projectScenarios.map((sc) => (
              <option key={sc.id} value={sc.id}>
                {sc.name} ({sc.allocationStrategy === 'manual' ? 'Manual' : 'Optimised'})
              </option>
            ))}
          </select>

          {hasUnsavedEdits && (
            <span className="px-2 py-0.5 text-[11px] font-medium rounded bg-amber-50 text-amber-800 border border-amber-200">
              Unsaved edits
            </span>
          )}
          {!isCustomActive && (
            <span className="text-[11px] text-slate-500">
              Default presets stay immutable; save edits as a custom scenario.
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isCustomActive && (
            <button
              type="button"
              disabled={!hasUnsavedEdits}
              onClick={() => {
                const res = onSaveChangesToScenario();
                if (!res.ok) {
                  setStatusMessage({ type: 'error', text: res.error ?? 'Save failed.' });
                } else {
                  setStatusMessage({
                    type: 'info',
                    text: `Updated "${activeScenarioLabel}".`,
                  });
                }
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-45"
            >
              <Save className="w-3.5 h-3.5 text-[#1D4ED8]" />
              <span>Save Changes</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setStatusMessage(null);
              setSaveAsOpen(!saveAsOpen);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border border-[#1D4ED8]/30 bg-[#1D4ED8]/5 text-[#1D4ED8] hover:bg-[#1D4ED8]/10"
          >
            <BookmarkPlus className="w-3.5 h-3.5" />
            <span>Save as New</span>
          </button>

          {isCustomActive && (
            <button
              type="button"
              onClick={() => {
                onDeleteScenario(activeScenarioId);
                setStatusMessage({
                  type: 'info',
                  text: `Deleted scenario "${activeScenarioLabel}".`,
                });
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-200 text-slate-600 hover:text-[#B91C1C] hover:border-red-200"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setCompareOpen(!compareOpen)}
            aria-pressed={compareOpen}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border ${
              compareOpen
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <Columns3 className="w-3.5 h-3.5" />
            <span>Compare ({2 + projectScenarios.length})</span>
          </button>
        </div>
      </div>

      {/* Save as New inline form */}
      {saveAsOpen && (
        <form
          onSubmit={handleConfirmSaveNew}
          className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2 text-xs"
        >
          <label htmlFor="new-scenario-name" className="font-medium text-slate-700">
            New scenario name:
          </label>
          <input
            id="new-scenario-name"
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="e.g., Mumbai High-Halo ₹320k"
            className="h-8 px-2.5 border border-slate-300 rounded w-64 text-slate-900"
          />
          <button
            type="submit"
            className="px-3 py-1.5 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-medium rounded"
          >
            Save Scenario
          </button>
          <button
            type="button"
            onClick={() => setSaveAsOpen(false)}
            className="px-3 py-1.5 border border-slate-300 rounded text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
        </form>
      )}

      {/* Unsaved edits warning when switching */}
      {pendingSwitchId && (
        <div
          role="alert"
          className="p-3 rounded border border-amber-300 bg-amber-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
        >
          <div className="flex items-center gap-2 text-amber-950">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              You have unsaved edits in <strong>{activeScenarioLabel}</strong>. Discard them and switch?
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {isCustomActive && (
              <button
                type="button"
                onClick={() => {
                  const res = onSaveChangesToScenario();
                  if (res.ok) {
                    const target = pendingSwitchId;
                    setPendingSwitchId(null);
                    onSelectScenario(target);
                  }
                }}
                className="px-2.5 py-1 bg-[#1D4ED8] text-white rounded font-medium"
              >
                Save &amp; Switch
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const target = pendingSwitchId;
                setPendingSwitchId(null);
                onSelectScenario(target);
              }}
              className="px-2.5 py-1 bg-amber-700 text-white rounded font-medium"
            >
              Discard &amp; Switch
            </button>
            <button
              type="button"
              onClick={() => setPendingSwitchId(null)}
              className="px-2.5 py-1 bg-white border border-slate-300 rounded text-slate-700"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {benchmarkMismatchMessage && (
        <div className="p-2.5 rounded border border-amber-200 bg-amber-50 text-xs text-amber-900 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>{benchmarkMismatchMessage}</span>
        </div>
      )}

      {statusMessage && (
        <div
          role={statusMessage.type === 'error' ? 'alert' : 'status'}
          className={`px-3 py-2 rounded border text-xs ${
            statusMessage.type === 'error'
              ? 'border-red-200 bg-red-50 text-[#B91C1C]'
              : 'border-emerald-200 bg-emerald-50 text-[#15803D]'
          }`}
        >
          {statusMessage.text}
        </div>
      )}

      {/* Side-by-side Scenario Comparison Table */}
      {compareOpen && (
        <div className="pt-3 border-t border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="font-semibold text-slate-700">Compare scenarios:</span>
            {[
              { id: PRESET_BASE_ID, label: 'Base (Preset)' },
              { id: PRESET_STRETCH_ID, label: 'Stretch (Preset)' },
              ...projectScenarios.map((s) => ({ id: s.id, label: s.name })),
            ].map((item) => (
              <label key={item.id} className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={effectiveCompareIds.includes(item.id)}
                  onChange={() => toggleCompareId(item.id)}
                />
                <span>{item.label}</span>
              </label>
            ))}
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2 pl-3 pr-2">Scenario</th>
                  <th className="py-2 px-2 text-right">Total Budget</th>
                  <th className="py-2 px-2 text-right">Marketing</th>
                  <th className="py-2 px-2 text-right">Deliverable Att.</th>
                  <th className="py-2 px-2 text-right">Gap vs Base ({formatNumber(dataset.baseTarget)})</th>
                  <th className="py-2 px-2 text-right">Total CPA</th>
                  <th className="py-2 px-2 text-right">Mktg CPA</th>
                  <th className="py-2 px-2 text-right">Halo / Ops</th>
                  <th className="py-2 pl-2 pr-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {comparisonRows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className="py-2 pl-3 pr-2 font-medium text-slate-900 whitespace-nowrap">
                      {row.name}
                      <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                        {row.allocationStrategy}
                      </span>
                    </td>
                    <td className="py-2 px-2 text-right font-mono-num whitespace-nowrap">
                      {formatINR(row.totalBudget)}
                    </td>
                    <td className="py-2 px-2 text-right font-mono-num whitespace-nowrap">
                      {formatINR(row.marketingBudget)}
                    </td>
                    <td className="py-2 px-2 text-right font-mono-num font-semibold text-slate-900 whitespace-nowrap">
                      {row.valid ? (
                        <>
                          {formatNumber(row.deliverableAttendees, 1)}
                          {row.venueCapacity !== null && (
                            <span className="block text-[10px] font-normal text-slate-500">
                              Demand {formatNumber(row.demandAttendees, 1)} (Cap {formatNumber(row.venueCapacity)})
                            </span>
                          )}
                        </>
                      ) : (
                        'Unavailable'
                      )}
                    </td>
                    <td
                      className={`py-2 px-2 text-right font-mono-num whitespace-nowrap ${
                        row.targetGapVsBase >= 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'
                      }`}
                    >
                      {row.valid ? formatSignedNumber(row.targetGapVsBase, 1) : 'Unavailable'}
                    </td>
                    <td className="py-2 px-2 text-right font-mono-num whitespace-nowrap">
                      {row.valid ? fmtCpa(row.totalBudgetCpa) : 'Unavailable'}
                    </td>
                    <td className="py-2 px-2 text-right font-mono-num text-slate-600 whitespace-nowrap">
                      {row.valid ? fmtCpa(row.marketingOnlyCpa) : 'Unavailable'}
                    </td>
                    <td className="py-2 px-2 text-right font-mono-num text-slate-600 whitespace-nowrap">
                      {row.haloPct}% · {row.presetLabel}
                    </td>
                    <td className="py-2 pl-2 pr-3 text-right whitespace-nowrap">
                      {row.valid ? (
                        <span className="text-[#15803D] font-medium">
                          {row.benchmarkMismatch ? 'Benchmark changed' : 'Valid'}
                        </span>
                      ) : (
                        <span
                          className="text-[#B91C1C] font-medium"
                          title={row.unsupportedReasons.join(' ')}
                        >
                          Unsupported / Infeasible
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
