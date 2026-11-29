import { Database, Menu, RotateCcw } from 'lucide-react';
import { HISTORICAL_SYNTHETIC_FIDELITY_LABEL } from '../data/originalWorkbookFixture';
import type { DatasetMode, NavView } from '../types/growth';

interface TopBarProps {
  activeView: NavView;
  datasetMode: DatasetMode;
  datasetName: string;
  isHistoricalSynthetic?: boolean;
  baseTarget: number;
  stretchTarget: number;
  histAttendees: number;
  asOfDate: string;
  onChangeDataset: (mode: DatasetMode) => void;
  onOpenDataManager: () => void;
  onRequestReset: () => void;
  onOpenMobileMenu: () => void;
  hasCustomEdits: boolean;
}

const VIEW_LABELS: Record<NavView, string> = {
  overview: 'Overview',
  campaigns: 'Campaigns',
  simulator: 'Budget Simulator',
  experiments: 'Experiments',
  tasks: 'Execution Tracker',
};

export function TopBar({
  activeView,
  datasetMode,
  datasetName,
  isHistoricalSynthetic = false,
  baseTarget,
  stretchTarget,
  histAttendees,
  asOfDate,
  onChangeDataset,
  onOpenDataManager,
  onRequestReset,
  onOpenMobileMenu,
  hasCustomEdits,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
      <div className="max-w-[1360px] mx-auto px-3 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4">
        {/* Left Zone: Mobile drawer trigger + Breadcrumb */}
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="hidden sm:flex items-center gap-2 text-sm min-w-0">
            <span className="text-slate-500 whitespace-nowrap truncate max-w-[180px]">
              {datasetName}
            </span>
            <span className="text-slate-300" aria-hidden="true">
              /
            </span>
            <h1 className="font-display text-sm sm:text-base font-semibold text-slate-900 truncate">
              {VIEW_LABELS[activeView]}
            </h1>
          </div>
          <span className="sm:hidden font-display text-sm font-bold text-slate-900 whitespace-nowrap shrink-0">
            RISA
          </span>
        </div>

        {/* Right Zone: Dataset Switcher + Reset Data */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* Desktop segmented switcher */}
          <div
            role="group"
            aria-label="Dataset Switcher"
            className="hidden md:flex items-center p-1 bg-slate-100 rounded-md border border-slate-200"
          >
            <button
              type="button"
              onClick={() => onChangeDataset('plan_2026')}
              aria-pressed={datasetMode === 'plan_2026'}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1D4ED8] ${
                datasetMode === 'plan_2026'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Active Plan (Target: {baseTarget.toLocaleString('en-US')} / {stretchTarget.toLocaleString('en-US')})
            </button>
            <button
              type="button"
              onClick={() => onChangeDataset('historical_2025')}
              aria-pressed={datasetMode === 'historical_2025'}
              title={isHistoricalSynthetic ? HISTORICAL_SYNTHETIC_FIDELITY_LABEL : undefined}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1D4ED8] ${
                datasetMode === 'historical_2025'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Historical ({asOfDate}: {histAttendees.toLocaleString('en-US')})
              {isHistoricalSynthetic ? ' · Synthetic' : ''}
            </button>
          </div>

          {/* Mobile compact dataset selector */}
          <label className="md:hidden sr-only" htmlFor="mobile-dataset-select">
            Active Dataset
          </label>
          <select
            id="mobile-dataset-select"
            value={datasetMode}
            onChange={(e) => onChangeDataset(e.target.value as DatasetMode)}
            title={isHistoricalSynthetic ? HISTORICAL_SYNTHETIC_FIDELITY_LABEL : undefined}
            className="md:hidden h-8 px-2 text-xs font-medium text-slate-800 bg-slate-100 border border-slate-200 rounded-md max-w-[132px] truncate focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1D4ED8]"
          >
            <option value="plan_2026">Active Plan ({baseTarget.toLocaleString('en-US')})</option>
            <option value="historical_2025">
              Historical ({histAttendees.toLocaleString('en-US')})
              {isHistoricalSynthetic ? ` — ${HISTORICAL_SYNTHETIC_FIDELITY_LABEL}` : ''}
            </option>
          </select>

          <button
            type="button"
            onClick={onOpenDataManager}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 h-8 sm:h-9 text-xs font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
          >
            <Database className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span className="hidden sm:inline">Data Manager</span>
            <span className="sm:hidden">Data</span>
          </button>

          <button
            type="button"
            onClick={onRequestReset}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 h-8 sm:h-9 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] ${
              hasCustomEdits
                ? 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50 hover:border-slate-400'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Reset Data</span>
            <span className="sm:hidden">Reset</span>
          </button>
        </div>
      </div>
    </header>
  );
}
