import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { Experiment, ExperimentStatus } from '../types/growth';

interface ExperimentsViewProps {
  experiments: Experiment[];
  onUpdateExperiment: (
    id: string,
    patch: Partial<Pick<Experiment, 'status' | 'decisionNotes'>>
  ) => void;
}

const STATUS_OPTIONS: ExperimentStatus[] = [
  'Active',
  'Testing',
  'Planned',
  'Scaled',
  'Stopped',
];

const FILTER_OPTIONS: ('All' | ExperimentStatus)[] = [
  'All',
  'Active',
  'Testing',
  'Planned',
  'Scaled',
  'Stopped',
];

function getStatusTextColor(status: ExperimentStatus): string {
  switch (status) {
    case 'Active':
    case 'Scaled':
      return 'text-[#15803D]';
    case 'Testing':
      return 'text-[#B45309]';
    case 'Stopped':
      return 'text-[#B91C1C]';
    case 'Planned':
    default:
      return 'text-slate-600';
  }
}

export function ExperimentsView({
  experiments,
  onUpdateExperiment,
}: ExperimentsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'All' | ExperimentStatus>('All');
  const [searchQuery, setSearchQuery] = useState('');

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
        exp.decisionNotes.toLowerCase().includes(q) ||
        exp.linkedChannels.toLowerCase().includes(q)
      );
    });
  }, [experiments, statusFilter, searchQuery]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-4 border-b border-slate-200">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">
            Growth Experiments Governance
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Scale / Change / Stop decision thresholds for CampusFest Mumbai 2026 growth levers
          </p>
        </div>
        <div className="text-xs text-slate-500 font-mono-num">
          {statusCounts.Active} Active · {statusCounts.Testing} Testing · {statusCounts.Planned} Planned · {statusCounts.Scaled} Scaled · {statusCounts.Stopped} Stopped
        </div>
      </div>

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
            placeholder="Search by ID, KPI, channel, or notes..."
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
            Try switching the status tab or clearing your search query.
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
            const statusSelectId = `exp-status-${exp.id}`;
            const notesId = `exp-notes-${exp.id}`;
            return (
              <article
                key={exp.id}
                className="bg-white border border-slate-200 rounded-md p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  {/* Top Row: ID + Title + Status Selector */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono-num font-semibold text-slate-700">
                          {exp.id}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>Channels: {exp.linkedChannels}</span>
                      </div>
                      <h3 className="mt-1 font-display text-base font-semibold text-slate-900">
                        {exp.name}
                      </h3>
                    </div>

                    <div className="shrink-0">
                      <label htmlFor={statusSelectId} className="sr-only">
                        Status for {exp.id} {exp.name}
                      </label>
                      <select
                        id={statusSelectId}
                        value={exp.status}
                        onChange={(e) =>
                          onUpdateExperiment(exp.id, {
                            status: e.target.value as ExperimentStatus,
                          })
                        }
                        className={`h-8 px-2.5 text-xs font-semibold bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-[#1D4ED8] focus:ring-1 focus:ring-[#1D4ED8] ${getStatusTextColor(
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

                  {/* Primary KPI */}
                  <div className="text-xs">
                    <span className="text-slate-500">Primary KPI: </span>
                    <span className="font-medium text-slate-800">{exp.kpi}</span>
                  </div>

                  {/* Scale / Stop Decision Rules */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 text-xs">
                    <div>
                      <div className="font-semibold text-[#15803D]">Scale Threshold</div>
                      <p className="mt-0.5 text-slate-700 leading-relaxed">
                        {exp.scaleCriteria}
                      </p>
                    </div>
                    <div>
                      <div className="font-semibold text-[#B91C1C]">Stop / Change Rule</div>
                      <p className="mt-0.5 text-slate-700 leading-relaxed">
                        {exp.stopCriteria}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Editable Decision Notes */}
                <div className="pt-3 border-t border-slate-100">
                  <label
                    htmlFor={notesId}
                    className="block text-xs font-medium text-slate-600 mb-1.5"
                  >
                    Decision Notes
                  </label>
                  <textarea
                    id={notesId}
                    rows={2}
                    value={exp.decisionNotes}
                    onChange={(e) =>
                      onUpdateExperiment(exp.id, { decisionNotes: e.target.value })
                    }
                    placeholder="Record weekly review observations or scale/stop rationale..."
                    className="w-full px-3 py-2 text-xs text-slate-800 bg-slate-50/70 border border-slate-200 rounded focus:bg-white focus:outline-none focus:border-[#1D4ED8] focus:ring-1 focus:ring-[#1D4ED8] resize-y"
                  />
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
