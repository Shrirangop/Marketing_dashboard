import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Edit3,
  Filter,
  FlaskConical,
  Info,
  Plus,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  ActiveCampaignDataset,
  ActiveCampaignStatus,
  DataProvenance,
  HistoricalTrendPoint,
  RateMetric,
  TrendGranularity,
  TrendMetricKey,
  TrendSeriesMode,
} from '../types/dataFoundation';
import type {
  ChannelBenchmark,
  ExecutionTask,
  Experiment,
  NavView,
} from '../types/growth';
import {
  computeActiveCampaignOverview,
  computeActiveInsights,
  computeActiveTrendSeries,
  type ActiveCampaignInput,
  type ActiveCampaignRow,
  type ActiveObservationInput,
} from '../utils/activeCampaigns';
import { formatINR, formatNumber } from '../utils/calculations';

interface CampaignsViewProps {
  activeCampaignDataset: ActiveCampaignDataset;
  simulatorChannels: ChannelBenchmark[];
  simulatorChannelBudgets: Record<string, number>;
  tasks: ExecutionTask[];
  experiments: Experiment[];
  onCreateCampaign: (
    input: ActiveCampaignInput
  ) => { ok: boolean; error?: string };
  onUpdateCampaign: (
    campaignId: string,
    patch: Partial<ActiveCampaignInput>
  ) => { ok: boolean; error?: string };
  onUpsertObservation: (
    input: ActiveObservationInput
  ) => { ok: boolean; error?: string; warning?: string };
  onNavigateToTasks: (campaignId: string) => void;
  onNavigate: (view: NavView) => void;
}

const STATUS_OPTIONS: ActiveCampaignStatus[] = [
  'Planned',
  'Running',
  'Paused',
  'Completed',
];

function fmtCurrency2(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  return `₹${val.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtRate(rate: RateMetric, suffix = '%', decimals = 1): string {
  if (rate.status === 'unavailable' || rate.value === null || !Number.isFinite(rate.value)) {
    return '—';
  }
  return `${rate.value.toFixed(decimals)}${suffix}`;
}

function parseOptionalIntInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  return num;
}

function parseOptionalNumInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return Number(trimmed);
}

export function CampaignsView({
  activeCampaignDataset,
  simulatorChannels,
  simulatorChannelBudgets,
  tasks,
  experiments,
  onCreateCampaign,
  onUpdateCampaign,
  onUpsertObservation,
  onNavigateToTasks,
  onNavigate,
}: CampaignsViewProps) {
  const [selectedChannel, setSelectedChannel] = useState<string | null>(null);

  // Campaign create/edit form state
  const [campaignFormOpen, setCampaignFormOpen] = useState(false);
  const [editingCampaignId, setEditingCampaignId] = useState<string | null>(null);
  const [campName, setCampName] = useState('');
  const [campChannel, setCampChannel] = useState('');
  const [campOwner, setCampOwner] = useState('');
  const [campStatus, setCampStatus] = useState<ActiveCampaignStatus>('Planned');
  const [campStart, setCampStart] = useState('');
  const [campDeadline, setCampDeadline] = useState('');
  const [campBudget, setCampBudget] = useState('0');
  const [campRegTarget, setCampRegTarget] = useState('');
  const [campAttTarget, setCampAttTarget] = useState('');
  const [campAudience, setCampAudience] = useState('');
  const [campObjective, setCampObjective] = useState('');
  const [campError, setCampError] = useState<string | null>(null);

  // Observation form state
  const [obsFormOpen, setObsFormOpen] = useState(false);
  const [obsCampaignId, setObsCampaignId] = useState<string>(
    activeCampaignDataset.campaigns[0]?.campaign_id ?? ''
  );
  const [obsDate, setObsDate] = useState<string>('2026-03-15');
  const [obsSpend, setObsSpend] = useState('');
  const [obsImp, setObsImp] = useState('');
  const [obsClicks, setObsClicks] = useState('');
  const [obsReach, setObsReach] = useState('');
  const [obsLeads, setObsLeads] = useState('');
  const [obsRegs, setObsRegs] = useState('');
  const [obsConf, setObsConf] = useState('');
  const [obsAtt, setObsAtt] = useState('');
  const [obsProvenance, setObsProvenance] =
    useState<Extract<DataProvenance, 'simulated_active' | 'user_observed'>>('user_observed');
  const [obsNote, setObsNote] = useState('');
  const [obsError, setObsError] = useState<string | null>(null);
  const [obsWarning, setObsWarning] = useState<string | null>(null);

  // Trend controls
  const [trendMetric, setTrendMetric] = useState<TrendMetricKey>('registrations');
  const [trendGranularity, setTrendGranularity] = useState<TrendGranularity>('daily');
  const [trendMode, setTrendMode] = useState<TrendSeriesMode>('cumulative');

  const overview = useMemo(
    () =>
      computeActiveCampaignOverview(activeCampaignDataset, {
        selectedChannel,
        simulatorChannels,
        simulatorChannelBudgets,
      }),
    [activeCampaignDataset, selectedChannel, simulatorChannels, simulatorChannelBudgets]
  );

  const insights = useMemo(() => computeActiveInsights(overview), [overview]);

  const trendSeries = useMemo(
    () =>
      computeActiveTrendSeries({
        active: activeCampaignDataset,
        asOfDate: overview.asOfDate,
        metric: trendMetric,
        granularity: trendGranularity,
        mode: trendMode,
        channel: selectedChannel,
      }),
    [activeCampaignDataset, overview.asOfDate, trendMetric, trendGranularity, trendMode, selectedChannel]
  );

  const channelNames = useMemo(
    () => Array.from(new Set(activeCampaignDataset.campaigns.map((c) => c.channel))),
    [activeCampaignDataset.campaigns]
  );

  const visibleRows = useMemo(
    () =>
      selectedChannel
        ? overview.rows.filter((r) => r.channel === selectedChannel)
        : overview.rows,
    [overview.rows, selectedChannel]
  );

  const existingObsForCampaign = useMemo(
    () =>
      (activeCampaignDataset.aggregateRecords ?? [])
        .filter((r) => r.campaign_id === obsCampaignId)
        .sort((a, b) => a.reporting_date.localeCompare(b.reporting_date)),
    [activeCampaignDataset.aggregateRecords, obsCampaignId]
  );

  const openAddCampaign = () => {
    setEditingCampaignId(null);
    setCampName('');
    setCampChannel(channelNames[0] ?? 'Paid Social');
    setCampOwner('Growth Lead');
    setCampStatus('Planned');
    setCampStart('2026-03-01');
    setCampDeadline('2026-04-17');
    setCampBudget('20000');
    setCampRegTarget('');
    setCampAttTarget('');
    setCampAudience('Mumbai college students');
    setCampObjective('Registrations & Verified Attendance');
    setCampError(null);
    setCampaignFormOpen(true);
    setObsFormOpen(false);
  };

  const openEditCampaign = (row: ActiveCampaignRow) => {
    setEditingCampaignId(row.campaignId);
    setCampName(row.campaignName);
    setCampChannel(row.channel);
    setCampOwner(row.ownerName);
    setCampStatus(row.status);
    setCampStart(row.startDate);
    setCampDeadline(row.deadline);
    setCampBudget(String(row.plannedBudgetInr));
    setCampRegTarget(row.registrationTarget !== null ? String(row.registrationTarget) : '');
    setCampAttTarget(row.attendanceTarget !== null ? String(row.attendanceTarget) : '');
    setCampAudience(row.audience);
    setCampObjective(row.objective);
    setCampError(null);
    setCampaignFormOpen(true);
    setObsFormOpen(false);
  };

  const loadObservationIntoForm = (campaignId: string, date: string) => {
    const rec = (activeCampaignDataset.aggregateRecords ?? []).find(
      (r) => r.campaign_id === campaignId && r.reporting_date === date
    );
    setObsCampaignId(campaignId);
    setObsDate(date);
    setObsError(null);
    setObsWarning(null);
    if (rec) {
      setObsSpend(rec.net_spend_inr !== null ? String(rec.net_spend_inr) : '');
      setObsImp(rec.impressions !== null ? String(rec.impressions) : '');
      setObsClicks(rec.clicks !== null ? String(rec.clicks) : '');
      setObsReach(rec.reported_reach !== null ? String(rec.reported_reach) : '');
      setObsLeads(rec.new_leads !== null ? String(rec.new_leads) : '');
      setObsRegs(rec.new_registrations !== null ? String(rec.new_registrations) : '');
      setObsConf(rec.confirmed_count_eod !== null ? String(rec.confirmed_count_eod) : '');
      setObsAtt(rec.new_verified_attendees !== null ? String(rec.new_verified_attendees) : '');
      setObsProvenance(rec.provenance);
      setObsNote(rec.source_note ?? '');
    } else {
      setObsSpend('');
      setObsImp('');
      setObsClicks('');
      setObsReach('');
      setObsLeads('');
      setObsRegs('');
      setObsConf('');
      setObsAtt('');
      setObsProvenance('user_observed');
      setObsNote('');
    }
  };

  const openUpdatePerf = (campaignId: string) => {
    const existing = (activeCampaignDataset.aggregateRecords ?? [])
      .filter((r) => r.campaign_id === campaignId)
      .sort((a, b) => a.reporting_date.localeCompare(b.reporting_date));
    const latestDate =
      existing.length > 0 ? existing[existing.length - 1].reporting_date : '2026-03-15';
    loadObservationIntoForm(campaignId, latestDate);
    setObsFormOpen(true);
    setCampaignFormOpen(false);
  };

  const handleSaveCampaign = (e: React.FormEvent) => {
    e.preventDefault();
    const budgetNum = Number(campBudget);
    const payload: ActiveCampaignInput = {
      campaignName: campName,
      channel: campChannel,
      ownerName: campOwner,
      status: campStatus,
      startDate: campStart,
      deadline: campDeadline,
      plannedBudgetInr: budgetNum,
      registrationTarget: parseOptionalIntInput(campRegTarget),
      attendanceTarget: parseOptionalIntInput(campAttTarget),
      audience: campAudience,
      objective: campObjective,
    };

    const res = editingCampaignId
      ? onUpdateCampaign(editingCampaignId, payload)
      : onCreateCampaign(payload);
    if (!res.ok) {
      setCampError(res.error ?? 'Failed to save campaign.');
      return;
    }
    setCampError(null);
    setCampaignFormOpen(false);
  };

  const handleSaveObservation = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onUpsertObservation({
      campaignId: obsCampaignId,
      reportingDate: obsDate,
      netSpendInr: parseOptionalNumInput(obsSpend),
      impressions: parseOptionalIntInput(obsImp),
      clicks: parseOptionalIntInput(obsClicks),
      reportedReach: parseOptionalIntInput(obsReach),
      newLeads: parseOptionalIntInput(obsLeads),
      newRegistrations: parseOptionalIntInput(obsRegs),
      confirmedCountEod: parseOptionalIntInput(obsConf),
      newVerifiedAttendees: parseOptionalIntInput(obsAtt),
      provenance: obsProvenance,
      sourceNote: obsNote,
      mergeExisting: false,
    });
    if (!res.ok) {
      setObsError(res.error ?? 'Invalid performance observation.');
      return;
    }
    setObsError(null);
    setObsWarning(res.warning ?? null);
  };

  const getLinkedTasksCount = (row: ActiveCampaignRow) =>
    tasks.filter(
      (t) =>
        t.linkedCampaignId === row.campaignId ||
        (!t.linkedCampaignId &&
          (t.campaign.toLowerCase().includes(row.channel.toLowerCase()) ||
            t.campaign.toLowerCase().includes(row.campaignName.toLowerCase())))
    ).length;

  const getLinkedExperimentsCount = (row: ActiveCampaignRow) =>
    experiments.filter(
      (exp) =>
        exp.linkedChannels.toLowerCase().includes(row.channel.toLowerCase()) ||
        exp.name.toLowerCase().includes(row.channel.toLowerCase())
    ).length;

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="bg-white border border-slate-200 rounded-md p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">
              {overview.eventName}
            </h2>
            <span
              className={`px-2 py-0.5 text-[11px] font-medium rounded border ${
                overview.isSimulated
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-emerald-50 text-[#15803D] border-emerald-200'
              }`}
            >
              {overview.isSimulated ? 'Simulated Active Fixture' : 'User Observed + Active'}
            </span>
            <span className="px-2 py-0.5 text-[11px] font-medium rounded bg-slate-100 text-slate-700 border border-slate-200">
              {overview.eventStage === 'pre_event'
                ? `Pre-event (Starts ${overview.eventStartDate})`
                : overview.eventStage === 'during_event'
                ? 'Event in progress'
                : 'Post-event'}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Active observations as of <strong className="font-mono-num text-slate-800">{overview.asOfDate}</strong> ·{' '}
            {activeCampaignDataset.planningReference.note}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5">
            <Filter className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <label htmlFor="active-channel-filter" className="sr-only">
              Filter by channel
            </label>
            <select
              id="active-channel-filter"
              value={selectedChannel ?? 'ALL'}
              onChange={(e) =>
                setSelectedChannel(e.target.value === 'ALL' ? null : e.target.value)
              }
              className="h-7 px-1.5 text-xs font-medium bg-white border border-slate-300 rounded text-slate-900"
            >
              <option value="ALL">All Channels ({channelNames.length})</option>
              {channelNames.map((ch) => (
                <option key={ch} value={ch}>
                  {ch}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => openUpdatePerf(visibleRows[0]?.campaignId ?? activeCampaignDataset.campaigns[0]?.campaign_id ?? '')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md"
          >
            <TrendingUp className="w-3.5 h-3.5 text-[#1D4ED8]" />
            <span>Update Performance</span>
          </button>

          <button
            type="button"
            onClick={openAddCampaign}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-md"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Campaign</span>
          </button>
        </div>
      </div>

      {/* Add / Edit Campaign Form */}
      {campaignFormOpen && (
        <section className="bg-white border border-slate-300 rounded-md p-5 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-200">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              {editingCampaignId ? `Edit Campaign ${editingCampaignId}` : 'Add Active Campaign'}
            </h3>
            <button
              type="button"
              onClick={() => setCampaignFormOpen(false)}
              aria-label="Close campaign form"
              className="p-1 text-slate-400 hover:text-slate-700"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {campError && (
            <div role="alert" className="p-2.5 rounded border border-red-200 bg-red-50 text-xs text-[#B91C1C]">
              {campError}
            </div>
          )}

          <form onSubmit={handleSaveCampaign} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700 mb-1">Campaign Name *</label>
              <input
                type="text"
                value={campName}
                onChange={(e) => setCampName(e.target.value)}
                placeholder="e.g., Paid Social — Meta Sprint 2"
                className="w-full h-8 px-2.5 border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Channel *</label>
              <input
                type="text"
                list="active-channel-suggestions"
                value={campChannel}
                onChange={(e) => setCampChannel(e.target.value)}
                className="w-full h-8 px-2.5 border border-slate-300 rounded"
              />
              <datalist id="active-channel-suggestions">
                {channelNames.map((ch) => (
                  <option key={ch} value={ch} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Owner *</label>
              <input
                type="text"
                value={campOwner}
                onChange={(e) => setCampOwner(e.target.value)}
                className="w-full h-8 px-2.5 border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Status</label>
              <select
                value={campStatus}
                onChange={(e) => setCampStatus(e.target.value as ActiveCampaignStatus)}
                className="w-full h-8 px-2 border border-slate-300 rounded bg-white"
              >
                {STATUS_OPTIONS.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Start Date</label>
              <input
                type="date"
                value={campStart}
                onChange={(e) => setCampStart(e.target.value)}
                className="w-full h-8 px-2 font-mono-num border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Deadline</label>
              <input
                type="date"
                value={campDeadline}
                onChange={(e) => setCampDeadline(e.target.value)}
                className="w-full h-8 px-2 font-mono-num border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Planned Budget (₹) *</label>
              <input
                type="number"
                step="1"
                value={campBudget}
                onChange={(e) => setCampBudget(e.target.value)}
                className="w-full h-8 px-2 font-mono-num border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Registration Target</label>
              <input
                type="number"
                step="1"
                value={campRegTarget}
                onChange={(e) => setCampRegTarget(e.target.value)}
                placeholder="Optional"
                className="w-full h-8 px-2 font-mono-num border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Attendance Target</label>
              <input
                type="number"
                step="1"
                value={campAttTarget}
                onChange={(e) => setCampAttTarget(e.target.value)}
                placeholder="Optional"
                className="w-full h-8 px-2 font-mono-num border border-slate-300 rounded"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700 mb-1">Audience / Objective</label>
              <input
                type="text"
                value={campObjective}
                onChange={(e) => setCampObjective(e.target.value)}
                className="w-full h-8 px-2.5 border border-slate-300 rounded"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-4 flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCampaignFormOpen(false)}
                className="px-3.5 py-1.5 border border-slate-300 rounded text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-medium rounded"
              >
                {editingCampaignId ? 'Save Campaign Changes' : 'Create Campaign'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Dated Observation Entry / Correction Panel */}
      {obsFormOpen && (
        <section className="bg-white border border-slate-300 rounded-md p-5 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-200">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Record or Correct Dated Campaign Performance
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Unique key: (Campaign, Reporting Date). Saving an existing date updates that record without double counting. Leave unmeasured fields blank.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setObsFormOpen(false)}
              aria-label="Close performance form"
              className="p-1 text-slate-400 hover:text-slate-700"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {existingObsForCampaign.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-slate-500">Saved dates (click to edit):</span>
              {existingObsForCampaign.map((rec) => (
                <button
                  key={rec.reporting_date}
                  type="button"
                  onClick={() => loadObservationIntoForm(rec.campaign_id, rec.reporting_date)}
                  className={`px-2 py-1 rounded border font-mono-num ${
                    obsDate === rec.reporting_date
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {rec.reporting_date} · {formatINR(rec.net_spend_inr)}
                </button>
              ))}
            </div>
          )}

          {obsError && (
            <div role="alert" className="p-2.5 rounded border border-red-200 bg-red-50 text-xs text-[#B91C1C]">
              {obsError}
            </div>
          )}
          {obsWarning && (
            <div className="p-2.5 rounded border border-amber-200 bg-amber-50 text-xs text-amber-800">
              {obsWarning}
            </div>
          )}

          <form onSubmit={handleSaveObservation} className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3 text-xs">
            <div className="col-span-2">
              <label className="block font-medium text-slate-700 mb-1">Campaign *</label>
              <select
                value={obsCampaignId}
                onChange={(e) => loadObservationIntoForm(e.target.value, obsDate)}
                className="w-full h-8 px-2 border border-slate-300 rounded bg-white"
              >
                {activeCampaignDataset.campaigns.map((c) => (
                  <option key={c.campaign_id} value={c.campaign_id}>
                    {c.campaign_name} ({c.channel})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Reporting Date *</label>
              <input
                type="date"
                value={obsDate}
                onChange={(e) => loadObservationIntoForm(obsCampaignId, e.target.value)}
                className="w-full h-8 px-2 font-mono-num border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Net Spend (₹, credit allowed)</label>
              <input
                type="number"
                step="any"
                value={obsSpend}
                onChange={(e) => setObsSpend(e.target.value)}
                placeholder="e.g., 10000 or -1500"
                className="w-full h-8 px-2 font-mono-num border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Provenance</label>
              <select
                value={obsProvenance}
                onChange={(e) =>
                  setObsProvenance(
                    e.target.value as Extract<DataProvenance, 'simulated_active' | 'user_observed'>
                  )
                }
                className="w-full h-8 px-2 border border-slate-300 rounded bg-white"
              >
                <option value="user_observed">User Observed</option>
                <option value="simulated_active">Simulated Active</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">New Leads (unique)</label>
              <input
                type="number"
                step="1"
                value={obsLeads}
                onChange={(e) => setObsLeads(e.target.value)}
                placeholder="Optional"
                className="w-full h-8 px-2 font-mono-num border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">New Registrations</label>
              <input
                type="number"
                step="1"
                value={obsRegs}
                onChange={(e) => setObsRegs(e.target.value)}
                placeholder="Optional"
                className="w-full h-8 px-2 font-mono-num border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Confirmed EOD (snapshot)</label>
              <input
                type="number"
                step="1"
                value={obsConf}
                onChange={(e) => setObsConf(e.target.value)}
                placeholder="Snapshot total"
                className="w-full h-8 px-2 font-mono-num border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">New Verified Attendees</label>
              <input
                type="number"
                step="1"
                value={obsAtt}
                onChange={(e) => setObsAtt(e.target.value)}
                placeholder="Blank pre-event"
                className="w-full h-8 px-2 font-mono-num border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Impressions</label>
              <input
                type="number"
                step="1"
                value={obsImp}
                onChange={(e) => setObsImp(e.target.value)}
                placeholder="Optional"
                className="w-full h-8 px-2 font-mono-num border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Clicks</label>
              <input
                type="number"
                step="1"
                value={obsClicks}
                onChange={(e) => setObsClicks(e.target.value)}
                placeholder="Optional"
                className="w-full h-8 px-2 font-mono-num border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Reported Reach</label>
              <input
                type="number"
                step="1"
                value={obsReach}
                onChange={(e) => setObsReach(e.target.value)}
                placeholder="Optional"
                className="w-full h-8 px-2 font-mono-num border border-slate-300 rounded"
              />
            </div>
            <div className="col-span-2 sm:col-span-2 lg:col-span-3">
              <label className="block font-medium text-slate-700 mb-1">Note / Credit Context</label>
              <input
                type="text"
                value={obsNote}
                onChange={(e) => setObsNote(e.target.value)}
                placeholder="e.g., Invoice credit adjustment or daily burst note"
                className="w-full h-8 px-2.5 border border-slate-300 rounded"
              />
            </div>
            <div className="col-span-2 sm:col-span-4 lg:col-span-5 flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setObsFormOpen(false)}
                className="px-3.5 py-1.5 border border-slate-300 rounded text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-medium rounded"
              >
                Save Observation
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Active KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="text-xs font-medium text-slate-500">Actual vs Planned Spend</div>
          <div className="mt-1.5 font-mono-num text-2xl font-semibold text-slate-900">
            {formatINR(overview.totals.actualSpendInr)}
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 text-xs flex justify-between">
            <span className="text-slate-500">Planned {formatINR(overview.totals.plannedBudgetInr)}</span>
            <span
              className={`font-mono-num font-medium ${
                overview.totals.isOverspent ? 'text-[#B91C1C]' : 'text-[#15803D]'
              }`}
            >
              {overview.totals.isOverspent
                ? `Overspent ${formatINR(Math.abs(overview.totals.remainingBudgetInr))}`
                : `${formatINR(overview.totals.remainingBudgetInr)} left`}
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="text-xs font-medium text-slate-500">Identified Leads &amp; CPL</div>
          <div className="mt-1.5 font-mono-num text-2xl font-semibold text-slate-900">
            {formatNumber(overview.totals.identifiedLeads)}
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 text-xs flex justify-between">
            <span className="text-slate-500">CPL</span>
            <span className="font-mono-num text-slate-800">{fmtCurrency2(overview.totals.cplInr.value)}</span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="text-xs font-medium text-slate-500">Registrations &amp; Confirmations</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono-num text-2xl font-semibold text-slate-900">
              {formatNumber(overview.totals.registrations)}
            </span>
            <span className="font-mono-num text-xs text-slate-500">
              ({formatNumber(overview.totals.currentConfirmed)} confirmed)
            </span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 text-xs flex justify-between">
            <span className="text-slate-500" title={overview.totals.cprInr.reason ?? undefined}>
              CPR: {fmtCurrency2(overview.totals.cprInr.value)}
            </span>
            <span
              className="font-mono-num text-slate-800"
              title={overview.totals.leadToRegPct.reason ?? undefined}
            >
              L→R {fmtRate(overview.totals.leadToRegPct)}
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="text-xs font-medium text-slate-500">Verified Attendance &amp; CPA</div>
          <div className="mt-1.5 font-mono-num text-2xl font-semibold text-slate-900">
            {overview.totals.verifiedAttendees === null
              ? overview.eventStage === 'pre_event'
                ? 'Pre-event'
                : 'Unavailable'
              : formatNumber(overview.totals.verifiedAttendees)}
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 text-xs flex justify-between">
            <span className="text-slate-500">
              {overview.totals.verifiedAttendees === null
                ? 'Not yet measurable'
                : `CTR ${fmtRate(overview.totals.ctrPct)}`}
            </span>
            <span className="font-mono-num text-slate-800">
              CPA {fmtCurrency2(overview.totals.cpaInr.value)}
            </span>
          </div>
        </div>
      </section>

      {/* Campaign Management & Summary Table */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Active Campaigns ({visibleRows.length})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Marketing spend vs marketing budget · Aggregate-only records clearly labelled without invented person-level detail
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('simulator')}
            className="text-xs font-medium text-[#1D4ED8] hover:underline self-start sm:self-auto"
          >
            Compare with Simulator Plan →
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
                <th className="py-2.5 pl-5 pr-3 whitespace-nowrap">Campaign</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Owner / Deadline</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Planned</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Actual</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Remaining</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Leads / Reg / Conf</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Att. / CPA</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Target Progress</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Links</th>
                <th className="py-2.5 pl-3 pr-5 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {visibleRows.map((row) => {
                const linkedTasks = getLinkedTasksCount(row);
                const linkedExps = getLinkedExperimentsCount(row);
                return (
                  <tr key={row.campaignId} className="hover:bg-slate-50/70">
                    <td className="py-3 pl-5 pr-3 min-w-[200px]">
                      <div className="font-semibold text-slate-900">{row.campaignName}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                        <span className="font-mono-num">{row.campaignId}</span>
                        <span>· {row.channel}</span>
                        {row.sourceGrain === 'aggregate_only' && (
                          <span className="px-1 py-0.5 rounded bg-slate-100 text-slate-600">
                            Aggregate
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="text-slate-800 font-medium">{row.ownerName}</div>
                      <div className="font-mono-num text-[11px] text-slate-500">
                        {row.deadline || 'No deadline'}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                          row.status === 'Running'
                            ? 'bg-emerald-50 text-[#15803D] border border-emerald-200'
                            : row.status === 'Completed'
                            ? 'bg-blue-50 text-[#1D4ED8] border border-blue-200'
                            : row.status === 'Paused'
                            ? 'bg-amber-50 text-amber-800 border border-amber-200'
                            : 'bg-slate-100 text-slate-700 border border-slate-200'
                        }`}
                      >
                        {row.status}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-slate-700 whitespace-nowrap">
                      {formatINR(row.plannedBudgetInr)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num font-medium text-slate-900 whitespace-nowrap">
                      {formatINR(row.actualSpendInr)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">
                      <span className={row.isOverspent ? 'text-[#B91C1C] font-semibold' : 'text-slate-700'}>
                        {row.isOverspent
                          ? `-${formatINR(Math.abs(row.remainingBudgetInr))} (Over)`
                          : formatINR(row.remainingBudgetInr)}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">
                      <div className="text-slate-900">
                        {row.identifiedLeads !== null ? formatNumber(row.identifiedLeads) : '—'} /{' '}
                        {row.registrations !== null ? formatNumber(row.registrations) : '—'} /{' '}
                        {row.currentConfirmed !== null ? formatNumber(row.currentConfirmed) : '—'}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        <span title={row.cprInr.reason ?? undefined}>
                          CPR {fmtCurrency2(row.cprInr.value)}
                        </span>
                        {' · '}
                        <span title={row.leadToRegPct.reason ?? undefined}>
                          L→R {fmtRate(row.leadToRegPct)}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">
                      <div className="text-slate-900">
                        {row.verifiedAttendees !== null
                          ? formatNumber(row.verifiedAttendees)
                          : overview.eventStage === 'pre_event'
                          ? 'Pre-event'
                          : 'Unavailable'}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {fmtCurrency2(row.cpaInr.value)}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">
                      <div>
                        Reg:{' '}
                        {row.registrationTarget === null
                          ? 'Unset'
                          : fmtRate(row.registrationProgressPct)}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        Att:{' '}
                        {row.attendanceTarget === null
                          ? 'Unset'
                          : row.verifiedAttendees === null
                          ? 'Not measurable'
                          : fmtRate(row.attendanceProgressPct)}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onNavigateToTasks(row.campaignId)}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700"
                          title="View linked tasks"
                        >
                          <ClipboardList className="w-3 h-3" />
                          <span>{linkedTasks}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigate('experiments')}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700"
                          title="View linked experiments"
                        >
                          <FlaskConical className="w-3 h-3" />
                          <span>{linkedExps}</span>
                        </button>
                      </div>
                    </td>
                    <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditCampaign(row)}
                          className="px-2 py-1 text-[11px] font-medium text-slate-700 border border-slate-200 hover:bg-slate-100 rounded inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3 h-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => openUpdatePerf(row.campaignId)}
                          className="px-2 py-1 text-[11px] font-medium text-[#1D4ED8] border border-[#1D4ED8]/30 bg-[#1D4ED8]/5 hover:bg-[#1D4ED8]/10 rounded"
                        >
                          Update Perf.
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Active Trend + Insights Split (Reusing Update 05 Trend & Insight Patterns) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-md p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Active Trend ({selectedChannel ?? 'All Channels'})
              </h3>
              <p className="text-[11px] text-slate-500">{trendSeries.note}</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <select
                aria-label="Active trend metric"
                value={trendMetric}
                onChange={(e) => setTrendMetric(e.target.value as TrendMetricKey)}
                className="h-7 px-2 border border-slate-300 rounded bg-white"
              >
                <option value="registrations">Registrations</option>
                <option value="spend">Net Spend</option>
                <option value="leads">Leads</option>
                <option value="confirmations">Confirmations (Snapshot)</option>
                <option value="cpr">CPR</option>
                <option value="ctr">CTR</option>
              </select>
              <button
                type="button"
                onClick={() =>
                  setTrendGranularity(trendGranularity === 'daily' ? 'weekly' : 'daily')
                }
                className="h-7 px-2 border border-slate-300 rounded bg-slate-50 text-slate-700"
              >
                {trendGranularity === 'daily' ? 'Daily' : 'Weekly'}
              </button>
              {trendMetric !== 'confirmations' && (
                <button
                  type="button"
                  onClick={() =>
                    setTrendMode(trendMode === 'cumulative' ? 'period' : 'cumulative')
                  }
                  className="h-7 px-2 border border-slate-300 rounded bg-slate-50 text-slate-700 capitalize"
                >
                  {trendMode}
                </button>
              )}
            </div>
          </div>

          <div className="h-56 w-full mt-3">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trendSeries.points} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#475569', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                  axisLine={{ stroke: '#E2E8F0' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#64748B', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const pt = payload[0].payload as HistoricalTrendPoint;
                    return (
                      <div className="bg-white border border-slate-200 rounded shadow-md p-2.5 text-xs">
                        <div className="font-semibold text-slate-900">
                          {pt.startDate === pt.endDate ? pt.startDate : `${pt.startDate}–${pt.endDate}`}
                        </div>
                        <div className="font-mono-num text-[#1D4ED8] font-semibold mt-0.5">
                          {pt.value === null
                            ? 'Unavailable'
                            : trendSeries.unit === 'INR'
                            ? formatINR(pt.value)
                            : trendSeries.unit === 'pct'
                            ? `${pt.value.toFixed(2)}%`
                            : formatNumber(pt.value)}
                        </div>
                      </div>
                    );
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="value"
                  stroke="#1D4ED8"
                  strokeWidth={2}
                  dot={{ r: 3, fill: '#1D4ED8' }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-md p-5 space-y-3">
          <h3 className="font-display text-sm font-semibold text-slate-900 pb-2 border-b border-slate-100">
            Active Campaign Signals
          </h3>
          {insights.length === 0 ? (
            <div className="p-3 rounded border border-slate-200 bg-slate-50 text-xs text-slate-600 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#15803D]" />
              <span>All active campaigns are within planned spend and pacing ranges.</span>
            </div>
          ) : (
            <div className="space-y-2.5">
              {insights.map((ins) => (
                <div
                  key={ins.id}
                  className={`p-3 rounded border text-xs ${
                    ins.severity === 'warning'
                      ? 'border-amber-200 bg-amber-50/50'
                      : 'border-slate-200 bg-slate-50/60'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                    {ins.severity === 'warning' ? (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    ) : (
                      <Info className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                    )}
                    <span>{ins.title}</span>
                  </div>
                  <p className="mt-1 text-slate-700">{ins.observation}</p>
                  <p className="mt-1 text-[11px] text-slate-500">{ins.investigationSuggestion}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
