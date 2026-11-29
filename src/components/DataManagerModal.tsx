import { useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Database,
  FileSpreadsheet,
  Lock,
  Upload,
  X,
} from 'lucide-react';
import type {
  ActiveCampaignSummaryMetrics,
  HistoricalSnapshotMetrics,
  NormalizedWorkbookDataset,
  StagedWorkbookImport,
} from '../types/dataFoundation';
import { HISTORICAL_SYNTHETIC_FIDELITY_LABEL } from '../data/originalWorkbookFixture';
import { formatINR, formatNumber } from '../utils/calculations';
import { extractLocalDateInTimeZone, parseAndValidateWorkbook } from '../utils/workbookParser';

interface DataManagerModalProps {
  open: boolean;
  onClose: () => void;
  datasets: NormalizedWorkbookDataset[];
  activeDatasetId: string;
  asOfDate: string;
  historicalMetrics: HistoricalSnapshotMetrics;
  activeCampaignSummary: ActiveCampaignSummaryMetrics;
  onSelectDataset: (datasetId: string) => void;
  onChangeAsOfDate: (asOfDate: string) => void;
  onConfirmImport: (
    dataset: NormalizedWorkbookDataset
  ) => Promise<{ ok: boolean; error?: string }>;
}

export function DataManagerModal({
  open,
  onClose,
  datasets,
  activeDatasetId,
  asOfDate,
  historicalMetrics,
  activeCampaignSummary,
  onSelectDataset,
  onChangeAsOfDate,
  onConfirmImport,
}: DataManagerModalProps) {
  const [staged, setStaged] = useState<StagedWorkbookImport | null>(null);
  const [persistError, setPersistError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  if (!open) return null;

  const activeDataset = datasets.find((d) => d.datasetId === activeDatasetId) ?? datasets[0];
  const hasSyntheticHistorical = datasets.some(
    (d) => d.provenance === 'supplied_historical_synthetic'
  );
  const tz = activeDataset?.event.timezone || 'Asia/Kolkata';
  const minDate = activeDataset
    ? extractLocalDateInTimeZone(activeDataset.event.history_start, tz)
    : '2025-01-15';
  const maxDate = activeDataset
    ? extractLocalDateInTimeZone(activeDataset.event.history_end, tz)
    : '2025-04-20';

  const quickDates: { label: string; date: string }[] = [];
  if (activeDataset?.isProtectedOriginal) {
    quickDates.push(
      { label: '14 Mar (v1)', date: '2025-03-14' },
      { label: '15 Mar (v2)', date: '2025-03-15' },
      { label: '11 Apr (Pre-event)', date: '2025-04-11' },
      { label: '20 Apr (End)', date: '2025-04-20' }
    );
  } else if (activeDataset) {
    quickDates.push(
      { label: 'Start', date: minDate },
      { label: 'End of History', date: maxDate }
    );
  }

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPersistError(null);
    try {
      const buffer = await file.arrayBuffer();
      const result = parseAndValidateWorkbook(buffer, file.name);
      setStaged(result);
    } catch (err) {
      setPersistError(
        `Unable to read "${file.name}": ${err instanceof Error ? err.message : String(err)}`
      );
      setStaged(null);
    }
  };

  const handleConfirm = async () => {
    if (!staged || !staged.valid || !staged.stagedDataset) return;
    setIsImporting(true);
    setPersistError(null);
    const res = await onConfirmImport(staged.stagedDataset);
    setIsImporting(false);
    if (!res.ok) {
      setPersistError(res.error ?? 'Failed to persist imported dataset.');
      return;
    }
    setStaged(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Data Foundation & Workbook Manager"
    >
      <div className="fixed inset-0 bg-slate-900/50" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-3xl max-h-[90vh] overflow-y-auto bg-white border border-slate-200 rounded-md shadow-xl">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-white px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Database className="w-4 h-4 text-[#1D4ED8] shrink-0" />
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Data Manager &amp; Workbook Import
              </h2>
              <p className="text-xs text-slate-500">
                {hasSyntheticHistorical
                  ? `${HISTORICAL_SYNTHETIC_FIDELITY_LABEL} · Project switching & same-schema .xlsx staging`
                  : 'Protected historical reference, project switching, and same-schema .xlsx staging'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Data Manager"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Project / Dataset Selector */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Projects &amp; Historical Workbooks
              </h3>
              <span className="text-[11px] text-slate-500">
                {datasets.length} available · Switching restores independent project state
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {datasets.map((ds) => {
                const isActive = ds.datasetId === activeDatasetId;
                return (
                  <button
                    key={ds.datasetId}
                    type="button"
                    onClick={() => {
                      setPersistError(null);
                      onSelectDataset(ds.datasetId);
                    }}
                    className={`text-left p-3 rounded-md border transition-colors ${
                      isActive
                        ? 'border-[#1D4ED8] bg-[#1D4ED8]/5'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 truncate">
                        {ds.event.event_name}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0 ${
                          ds.provenance === 'supplied_historical_synthetic'
                            ? 'bg-amber-50 text-[#B45309] border border-amber-200'
                            : ds.isProtectedOriginal
                            ? 'bg-emerald-50 text-[#15803D] border border-emerald-200'
                            : 'bg-blue-50 text-[#1D4ED8] border border-blue-200'
                        }`}
                      >
                        {ds.isProtectedOriginal && <Lock className="w-2.5 h-2.5" />}
                        {ds.provenance === 'supplied_historical_synthetic'
                          ? 'Reconstructed (Synthetic)'
                          : ds.isProtectedOriginal
                          ? 'Protected Original'
                          : 'Imported'}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500">
                      {ds.provenance === 'supplied_historical_synthetic'
                        ? HISTORICAL_SYNTHETIC_FIDELITY_LABEL
                        : ds.sourceLabel}{' '}
                      · {ds.campaigns.length} campaigns · {ds.event.timezone}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Historical As-of Date & Active Simulated Campaign Summary */}
          <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Historical snapshot card */}
            <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/60 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                  <Calendar className="w-3.5 h-3.5 text-slate-500" />
                  Historical As-Of Snapshot
                </span>
                <span
                  className={`text-[10px] font-medium px-1.5 py-0.5 rounded border ${
                    historicalMetrics.provenance === 'supplied_historical_synthetic'
                      ? 'bg-amber-50 text-[#B45309] border-amber-200'
                      : 'bg-emerald-50 text-[#15803D] border-emerald-200'
                  }`}
                >
                  {historicalMetrics.provenance === 'supplied_historical_synthetic'
                    ? HISTORICAL_SYNTHETIC_FIDELITY_LABEL
                    : 'Imported Historical'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  aria-label="Historical as-of date"
                  min={minDate}
                  max={maxDate}
                  value={asOfDate}
                  onChange={(e) => {
                    if (e.target.value) onChangeAsOfDate(e.target.value);
                  }}
                  className="h-8 px-2 text-xs font-mono-num border border-slate-300 rounded bg-white"
                />
                <div className="flex flex-wrap gap-1">
                  {quickDates.map((q) => (
                    <button
                      key={q.date}
                      type="button"
                      onClick={() => onChangeAsOfDate(q.date)}
                      className={`px-2 py-1 text-[10px] font-medium rounded border ${
                        asOfDate === q.date
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] pt-1 border-t border-slate-200">
                <div className="flex justify-between">
                  <span className="text-slate-500">Net Spend</span>
                  <span className="font-mono-num font-medium text-slate-900">
                    {formatINR(historicalMetrics.netMarketingSpendInr)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Verified Att.</span>
                  <span className="font-mono-num font-medium text-slate-900">
                    {formatNumber(historicalMetrics.totalUniqueExternalAttendees)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Confirmed</span>
                  <span className="font-mono-num font-medium text-slate-900">
                    {formatNumber(historicalMetrics.currentlyConfirmedExternalPeople)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Target Cap</span>
                  <span className="font-mono-num font-medium text-slate-900">
                    {historicalMetrics.activeTarget
                      ? `${formatINR(historicalMetrics.activeTarget.marketing_budget_inr)} / ${formatNumber(
                          historicalMetrics.activeTarget.unique_external_visitors_goal
                        )}`
                      : 'Unavailable'}
                  </span>
                </div>
              </div>
            </div>

            {/* Active simulated campaign card */}
            <div className="p-3.5 rounded-md border border-amber-200 bg-amber-50/40 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 truncate">
                  {activeCampaignSummary.eventName}
                </span>
                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-100 text-[#B45309] border border-amber-300 shrink-0">
                  {activeCampaignSummary.isSimulated
                    ? 'Simulated Active · Not Observed'
                    : 'User Observed'}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                Separate editable active campaign store (event ID{' '}
                <code className="font-mono-num text-[10px]">{activeCampaignSummary.activeEventId}</code>
                ). Planning reference: {formatINR(activeCampaignSummary.planningEnvelopeInr)} envelope,{' '}
                {formatNumber(activeCampaignSummary.baseTarget)} Base /{' '}
                {formatNumber(activeCampaignSummary.stretchTarget)} Stretch.
              </p>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] pt-1 border-t border-amber-200">
                <div className="flex justify-between">
                  <span className="text-slate-600">Active Spend</span>
                  <span className="font-mono-num font-medium text-slate-900">
                    {formatINR(activeCampaignSummary.netMarketingSpendInr)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Sim. Leads</span>
                  <span className="font-mono-num font-medium text-slate-900">
                    {formatNumber(activeCampaignSummary.campaignIdentifiedExternalPeople)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Sim. Regs</span>
                  <span className="font-mono-num font-medium text-slate-900">
                    {formatNumber(activeCampaignSummary.uniqueRegisteredExternalPeople)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Confirmed</span>
                  <span className="font-mono-num font-medium text-slate-900">
                    {formatNumber(activeCampaignSummary.currentlyConfirmedExternalPeople)}
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* Workbook Upload & Staging Area */}
          <section className="space-y-3 pt-2 border-t border-slate-200">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Import Same-Schema Workbook (.xlsx)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Files are parsed and validated in staging first. Failed or cancelled imports never mutate active data.
                </p>
              </div>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-md cursor-pointer shrink-0">
                <Upload className="w-3.5 h-3.5" />
                <span>Choose .xlsx File</span>
                <input
                  type="file"
                  accept=".xlsx"
                  onChange={handleFileChange}
                  className="sr-only"
                />
              </label>
            </div>

            {persistError && (
              <div className="p-3 rounded-md border border-red-200 bg-red-50 text-xs text-[#B91C1C] flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{persistError}</span>
              </div>
            )}

            {staged && (
              <div className="p-4 rounded-md border border-slate-300 bg-slate-50 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200">
                  <div className="flex items-center gap-2">
                    <FileSpreadsheet className="w-4 h-4 text-slate-600" />
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        Staging Preview: {staged.eventName} ({staged.fileName})
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {staged.campaignCount} campaigns · {staged.channelCount} channels ·{' '}
                        {staged.timezone || 'N/A'} · {staged.currency || 'N/A'} ·{' '}
                        {staged.totalDuplicatesRemoved} duplicate rows removed
                      </div>
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium ${
                      staged.valid
                        ? 'bg-emerald-50 text-[#15803D] border border-emerald-200'
                        : 'bg-red-50 text-[#B91C1C] border border-red-200'
                    }`}
                  >
                    {staged.valid ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Ready to activate
                      </>
                    ) : (
                      <>
                        <AlertCircle className="w-3.5 h-3.5" />
                        {staged.criticalErrors.length} critical error(s)
                      </>
                    )}
                  </span>
                </div>

                {/* Sheet counts & deduplication */}
                {staged.deduplicationReport.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                    {staged.deduplicationReport.map((stat) => (
                      <div
                        key={stat.sheet}
                        className="px-2.5 py-1.5 rounded bg-white border border-slate-200 flex items-center justify-between gap-2"
                      >
                        <span className="text-slate-600 truncate">{stat.sheet}</span>
                        <span className="font-mono-num text-slate-900 shrink-0">
                          {stat.uniqueCount}
                          {stat.duplicatesRemoved > 0 && (
                            <span className="text-[#B45309]">
                              {' '}
                              (-{stat.duplicatesRemoved})
                            </span>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Critical Errors */}
                {staged.criticalErrors.length > 0 && (
                  <div className="p-2.5 rounded bg-red-50 border border-red-200 space-y-1 max-h-36 overflow-y-auto">
                    <div className="text-[11px] font-semibold text-[#B91C1C]">
                      Critical Validation Errors (import blocked)
                    </div>
                    {staged.criticalErrors.map((err, idx) => (
                      <div key={idx} className="text-[11px] text-red-900">
                        • [{err.sheet}
                        {err.row ? ` row ${err.row}` : ''}
                        {err.column ? ` · ${err.column}` : ''}
                        {err.recordId ? ` · ${err.recordId}` : ''}] {err.message}
                      </div>
                    ))}
                  </div>
                )}

                {/* Non-blocking Warnings */}
                {staged.warnings.length > 0 && (
                  <div className="p-2.5 rounded bg-amber-50 border border-amber-200 space-y-1 max-h-28 overflow-y-auto">
                    <div className="text-[11px] font-semibold text-[#B45309] flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Warnings ({staged.warnings.length}, non-blocking)
                    </div>
                    {staged.warnings.slice(0, 8).map((w, idx) => (
                      <div key={idx} className="text-[11px] text-amber-900">
                        • [{w.sheet}
                        {w.row ? ` row ${w.row}` : ''}
                        {w.recordId ? ` · ${w.recordId}` : ''}] {w.message}
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setStaged(null);
                      setPersistError(null);
                    }}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!staged.valid || isImporting}
                    onClick={handleConfirm}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-md disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {isImporting ? 'Persisting...' : 'Confirm & Activate Dataset'}
                  </button>
                </div>
              </div>
            )}

            <p className="text-[11px] text-slate-400">
              Storage note: Imported workbooks and project states are persisted locally in browser IndexedDB (with localStorage fallback). Clearing browser site data removes imported workbooks;{' '}
              {hasSyntheticHistorical
                ? 'the built-in synthetic historical fixture is always retained.'
                : 'the protected original dataset is always retained.'}
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
