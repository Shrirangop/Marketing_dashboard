import { useMemo, useState } from 'react';
import { Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import type { ActiveCampaignMeta } from '../types/dataFoundation';
import type { ExecutionTask, TaskStatus } from '../types/growth';

interface ExecutionTrackerViewProps {
  tasks: ExecutionTask[];
  activeCampaigns?: ActiveCampaignMeta[];
  campaignFilterId?: string | null;
  onClearCampaignFilter?: () => void;
  completedTasks: number;
  taskCompletionPct: number;
  onAddTask: (task: Omit<ExecutionTask, 'id'>) => void;
  onUpdateTask: (id: string, patch: Partial<Omit<ExecutionTask, 'id'>>) => void;
  onDeleteTask: (id: string) => void;
}

const TASK_STATUSES: TaskStatus[] = ['To Do', 'In Progress', 'Done', 'Blocked'];
const FILTER_STATUSES: ('All' | TaskStatus)[] = [
  'All',
  'To Do',
  'In Progress',
  'Done',
  'Blocked',
];

const CAMPAIGN_SUGGESTIONS = [
  'C01',
  'C02 / C03',
  'C04 / C05',
  'C06 / C07',
  'Operations',
  'All Channels',
];

interface TaskFormState {
  title: string;
  owner: string;
  dueDate: string;
  campaign: string;
  linkedCampaignId: string;
  status: TaskStatus;
  impactNotes: string;
}

const EMPTY_FORM: TaskFormState = {
  title: '',
  owner: '',
  dueDate: '2026-02-22',
  campaign: 'Operations',
  linkedCampaignId: '',
  status: 'To Do',
  impactNotes: '',
};

function getTaskStatusColor(status: TaskStatus): string {
  switch (status) {
    case 'Done':
      return 'text-[#15803D]';
    case 'In Progress':
      return 'text-[#1D4ED8]';
    case 'Blocked':
      return 'text-[#B91C1C]';
    case 'To Do':
    default:
      return 'text-slate-700';
  }
}

export function ExecutionTrackerView({
  tasks,
  activeCampaigns = [],
  campaignFilterId = null,
  onClearCampaignFilter,
  completedTasks,
  taskCompletionPct,
  onAddTask,
  onUpdateTask,
  onDeleteTask,
}: ExecutionTrackerViewProps) {
  const [statusFilter, setStatusFilter] = useState<'All' | TaskStatus>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [formState, setFormState] = useState<TaskFormState>(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState<Partial<Record<keyof TaskFormState, string>>>({});

  const campaignById = useMemo(
    () => new Map(activeCampaigns.map((c) => [c.campaign_id, c])),
    [activeCampaigns]
  );

  const resolveTaskCampaignLabel = (t: ExecutionTask): string => {
    if (t.linkedCampaignId) {
      const matched = campaignById.get(t.linkedCampaignId);
      if (matched) return matched.campaign_name;
    }
    return t.campaign;
  };

  const countsByStatus = useMemo(() => {
    const map: Record<string, number> = { All: tasks.length };
    for (const st of TASK_STATUSES) {
      map[st] = tasks.filter((t) => t.status === st).length;
    }
    return map;
  }, [tasks]);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((t) => {
      if (campaignFilterId && t.linkedCampaignId !== campaignFilterId) {
        const camp = campaignById.get(campaignFilterId);
        const matchesName =
          camp &&
          (t.campaign.toLowerCase().includes(camp.channel.toLowerCase()) ||
            t.campaign.toLowerCase().includes(camp.campaign_name.toLowerCase()));
        if (!matchesName) return false;
      }
      if (statusFilter !== 'All' && t.status !== statusFilter) return false;
      if (!q) return true;
      const resolvedCamp = resolveTaskCampaignLabel(t).toLowerCase();
      return (
        t.id.toLowerCase().includes(q) ||
        t.title.toLowerCase().includes(q) ||
        t.owner.toLowerCase().includes(q) ||
        t.campaign.toLowerCase().includes(q) ||
        resolvedCamp.includes(q) ||
        t.impactNotes.toLowerCase().includes(q)
      );
    });
  }, [tasks, statusFilter, searchQuery, campaignFilterId, campaignById]);

  const openCreateForm = () => {
    setEditingTaskId(null);
    setFormState(EMPTY_FORM);
    setFormErrors({});
    setShowAddForm(true);
  };

  const openEditForm = (task: ExecutionTask) => {
    setEditingTaskId(task.id);
    setFormState({
      title: task.title,
      owner: task.owner,
      dueDate: task.dueDate,
      campaign: resolveTaskCampaignLabel(task),
      linkedCampaignId: task.linkedCampaignId ?? '',
      status: task.status,
      impactNotes: task.impactNotes,
    });
    setFormErrors({});
    setShowAddForm(true);
  };

  const closeForm = () => {
    setShowAddForm(false);
    setEditingTaskId(null);
    setFormErrors({});
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errors: Partial<Record<keyof TaskFormState, string>> = {};

    if (!formState.title.trim()) {
      errors.title = 'Task title is required.';
    }
    if (!formState.owner.trim()) {
      errors.owner = 'Owner name is required.';
    }
    if (!formState.dueDate.trim()) {
      errors.dueDate = 'Due date is required.';
    }
    if (!formState.campaign.trim()) {
      errors.campaign = 'Campaign or workstream is required.';
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }

    const linkedCamp = formState.linkedCampaignId
      ? campaignById.get(formState.linkedCampaignId)
      : undefined;
    const payload: Omit<ExecutionTask, 'id'> = {
      title: formState.title.trim(),
      owner: formState.owner.trim(),
      dueDate: formState.dueDate.trim(),
      campaign: linkedCamp ? linkedCamp.campaign_name : formState.campaign.trim(),
      linkedCampaignId: formState.linkedCampaignId || undefined,
      status: formState.status,
      impactNotes: formState.impactNotes.trim(),
    };

    if (editingTaskId) {
      onUpdateTask(editingTaskId, payload);
    } else {
      onAddTask(payload);
    }

    closeForm();
  };

  return (
    <div className="space-y-6">
      {/* Header & Primary Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">
            Execution Tracker
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Manage owners, deadlines, and task statuses — completion % updates Overview KPIs live
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateForm}
          className="self-start sm:self-auto inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-md transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span>Add Task</span>
        </button>
      </div>

      {/* Live Completion Progress Strip */}
      <section className="bg-white border border-slate-200 rounded-md p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-baseline gap-3">
          <span className="font-mono-num text-2xl font-semibold text-slate-900">
            {taskCompletionPct}%
          </span>
          <span className="text-xs text-slate-600">
            Execution Complete (<span className="font-mono-num">{completedTasks}</span> of{' '}
            <span className="font-mono-num">{tasks.length}</span> tasks done)
          </span>
        </div>
        <div className="flex-1 max-w-md w-full">
          <div
            className="w-full h-2 bg-slate-100 rounded-full overflow-hidden"
            role="progressbar"
            aria-valuenow={taskCompletionPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Task completion progress"
          >
            <div
              className="h-full bg-[#1D4ED8] transition-all duration-200"
              style={{ width: `${taskCompletionPct}%` }}
            />
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 font-mono-num">
            <span>To Do: {countsByStatus['To Do']}</span>
            <span>In Progress: {countsByStatus['In Progress']}</span>
            <span>Done: {countsByStatus.Done}</span>
            <span>Blocked: {countsByStatus.Blocked}</span>
          </div>
        </div>
      </section>

      {/* Add / Edit Task Form Panel */}
      {showAddForm && (
        <section
          aria-label={editingTaskId ? `Edit task ${editingTaskId}` : 'Create new execution task'}
          className="bg-white border border-slate-300 rounded-md p-5"
        >
          <div className="flex items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-200">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              {editingTaskId ? `Edit Task ${editingTaskId}` : 'New Execution Task'}
            </h3>
            <button
              type="button"
              onClick={closeForm}
              aria-label="Close task form"
              className="p-1 text-slate-400 hover:text-slate-700 rounded"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="md:col-span-2">
                <label
                  htmlFor="task-title-input"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Task Title <span className="text-[#B91C1C]">*</span>
                </label>
                <input
                  id="task-title-input"
                  type="text"
                  value={formState.title}
                  onChange={(e) => {
                    setFormState({ ...formState, title: e.target.value });
                    if (formErrors.title) setFormErrors({ ...formErrors, title: undefined });
                  }}
                  placeholder="e.g., Confirm 15 college fest coordinators in South Mumbai"
                  className="w-full h-9 px-3 text-sm text-slate-900 bg-white border border-slate-300 rounded focus:outline-none focus:border-[#1D4ED8] focus:ring-1 focus:ring-[#1D4ED8]"
                />
                {formErrors.title && (
                  <p className="mt-1 text-xs text-[#B91C1C]" role="alert">
                    {formErrors.title}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="task-owner-input"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Owner <span className="text-[#B91C1C]">*</span>
                </label>
                <input
                  id="task-owner-input"
                  type="text"
                  value={formState.owner}
                  onChange={(e) => {
                    setFormState({ ...formState, owner: e.target.value });
                    if (formErrors.owner) setFormErrors({ ...formErrors, owner: undefined });
                  }}
                  placeholder="e.g., Meera Iyer"
                  className="w-full h-9 px-3 text-sm text-slate-900 bg-white border border-slate-300 rounded focus:outline-none focus:border-[#1D4ED8] focus:ring-1 focus:ring-[#1D4ED8]"
                />
                {formErrors.owner && (
                  <p className="mt-1 text-xs text-[#B91C1C]" role="alert">
                    {formErrors.owner}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="task-due-input"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Due Date <span className="text-[#B91C1C]">*</span>
                </label>
                <input
                  id="task-due-input"
                  type="date"
                  value={formState.dueDate}
                  onChange={(e) => {
                    setFormState({ ...formState, dueDate: e.target.value });
                    if (formErrors.dueDate)
                      setFormErrors({ ...formErrors, dueDate: undefined });
                  }}
                  className="w-full h-9 px-3 text-sm font-mono-num text-slate-900 bg-white border border-slate-300 rounded focus:outline-none focus:border-[#1D4ED8] focus:ring-1 focus:ring-[#1D4ED8]"
                />
                {formErrors.dueDate && (
                  <p className="mt-1 text-xs text-[#B91C1C]" role="alert">
                    {formErrors.dueDate}
                  </p>
                )}
              </div>

              {activeCampaigns.length > 0 && (
                <div>
                  <label
                    htmlFor="task-linked-campaign-select"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Linked Active Campaign
                  </label>
                  <select
                    id="task-linked-campaign-select"
                    value={formState.linkedCampaignId}
                    onChange={(e) => {
                      const cid = e.target.value;
                      const matched = cid ? campaignById.get(cid) : undefined;
                      setFormState({
                        ...formState,
                        linkedCampaignId: cid,
                        campaign: matched ? matched.campaign_name : formState.campaign,
                      });
                      if (matched && formErrors.campaign) {
                        setFormErrors({ ...formErrors, campaign: undefined });
                      }
                    }}
                    className="w-full h-9 px-3 text-sm text-slate-900 bg-white border border-slate-300 rounded focus:outline-none focus:border-[#1D4ED8] focus:ring-1 focus:ring-[#1D4ED8]"
                  >
                    <option value="">None / General workstream</option>
                    {activeCampaigns.map((c) => (
                      <option key={c.campaign_id} value={c.campaign_id}>
                        {c.campaign_name} ({c.channel})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label
                  htmlFor="task-campaign-input"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Campaign / Channel <span className="text-[#B91C1C]">*</span>
                </label>
                <input
                  id="task-campaign-input"
                  type="text"
                  list="campaign-options"
                  value={formState.campaign}
                  onChange={(e) => {
                    setFormState({ ...formState, campaign: e.target.value });
                    if (formErrors.campaign)
                      setFormErrors({ ...formErrors, campaign: undefined });
                  }}
                  placeholder="e.g., C04 / C05 or Operations"
                  className="w-full h-9 px-3 text-sm text-slate-900 bg-white border border-slate-300 rounded focus:outline-none focus:border-[#1D4ED8] focus:ring-1 focus:ring-[#1D4ED8]"
                />
                <datalist id="campaign-options">
                  {CAMPAIGN_SUGGESTIONS.map((opt) => (
                    <option key={opt} value={opt} />
                  ))}
                </datalist>
                {formErrors.campaign && (
                  <p className="mt-1 text-xs text-[#B91C1C]" role="alert">
                    {formErrors.campaign}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="task-status-input"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Status
                </label>
                <select
                  id="task-status-input"
                  value={formState.status}
                  onChange={(e) =>
                    setFormState({ ...formState, status: e.target.value as TaskStatus })
                  }
                  className="w-full h-9 px-3 text-sm text-slate-900 bg-white border border-slate-300 rounded focus:outline-none focus:border-[#1D4ED8] focus:ring-1 focus:ring-[#1D4ED8]"
                >
                  {TASK_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <label
                  htmlFor="task-impact-input"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Impact Notes
                </label>
                <input
                  id="task-impact-input"
                  type="text"
                  value={formState.impactNotes}
                  onChange={(e) =>
                    setFormState({ ...formState, impactNotes: e.target.value })
                  }
                  placeholder="Expected lift or risk mitigation impact"
                  className="w-full h-9 px-3 text-sm text-slate-900 bg-white border border-slate-300 rounded focus:outline-none focus:border-[#1D4ED8] focus:ring-1 focus:ring-[#1D4ED8]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={closeForm}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-md"
              >
                {editingTaskId ? 'Save Changes' : 'Create Task'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Campaign Filter Banner */}
      {campaignFilterId && (
        <div className="bg-blue-50 border border-blue-200 rounded-md px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-slate-800">
          <span>
            Showing tasks linked to{' '}
            <strong>{campaignById.get(campaignFilterId)?.campaign_name ?? campaignFilterId}</strong>
          </span>
          {onClearCampaignFilter && (
            <button
              type="button"
              onClick={onClearCampaignFilter}
              className="font-medium text-[#1D4ED8] hover:underline"
            >
              Show all tasks
            </button>
          )}
        </div>
      )}

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Filter tasks by status"
          className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md border border-slate-200"
        >
          {FILTER_STATUSES.map((st) => {
            const active = statusFilter === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                aria-pressed={active}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#1D4ED8] ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st} ({countsByStatus[st] ?? 0})
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-72">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <label htmlFor="task-search" className="sr-only">
            Search tasks
          </label>
          <input
            id="task-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by title, owner, or campaign..."
            className="w-full h-9 pl-9 pr-3 text-xs bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1D4ED8] focus:ring-1 focus:ring-[#1D4ED8]"
          />
        </div>
      </div>

      {/* Tasks Table */}
      {filteredTasks.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-md p-10 text-center">
          <p className="text-sm font-medium text-slate-800">
            {tasks.length === 0
              ? 'No execution tasks scheduled yet.'
              : 'No tasks match your current filters.'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {tasks.length === 0
              ? 'Add your first growth execution task to track launch readiness.'
              : 'Clear your filters or add a new task.'}
          </p>
          <div className="mt-4 flex items-center justify-center gap-2">
            {tasks.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('All');
                  setSearchQuery('');
                }}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md"
              >
                Clear Filters
              </button>
            )}
            <button
              type="button"
              onClick={openCreateForm}
              className="px-3.5 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-md"
            >
              Add Task
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
                  <th className="py-2.5 pl-5 pr-3 whitespace-nowrap">Task</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Owner</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Due Date</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Campaign</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Impact Notes</th>
                  <th className="py-2.5 pl-3 pr-5 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredTasks.map((task) => {
                  const statusSelectId = `task-row-status-${task.id}`;
                  return (
                    <tr
                      key={task.id}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="py-3 pl-5 pr-3 min-w-[240px]">
                        <div className="flex items-start gap-2">
                          <span className="font-mono-num text-xs text-slate-400 mt-0.5 shrink-0">
                            {task.id}
                          </span>
                          <div className="min-w-0">
                            <span
                              className={`font-medium ${
                                task.status === 'Done'
                                  ? 'line-through text-slate-400'
                                  : 'text-slate-900'
                              }`}
                            >
                              {task.title}
                            </span>
                            {(task.linkedExperimentId || task.isSimulatedSource) && (
                              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                                {task.linkedExperimentId && (
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono-num">
                                    {task.linkedExperimentId}
                                  </span>
                                )}
                                {task.isSimulatedSource && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-100 text-[#B45309] font-medium">
                                    Simulated evidence
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-700 whitespace-nowrap">
                        {task.owner}
                      </td>
                      <td className="py-3 px-3 font-mono-num text-xs text-slate-700 whitespace-nowrap">
                        {task.dueDate}
                      </td>
                      <td className="py-3 px-3 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                        {resolveTaskCampaignLabel(task)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <label htmlFor={statusSelectId} className="sr-only">
                          Status for {task.id} {task.title}
                        </label>
                        <select
                          id={statusSelectId}
                          value={task.status}
                          onChange={(e) =>
                            onUpdateTask(task.id, {
                              status: e.target.value as TaskStatus,
                            })
                          }
                          className={`h-8 px-2 text-xs font-semibold bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-[#1D4ED8] focus:ring-1 focus:ring-[#1D4ED8] ${getTaskStatusColor(
                            task.status
                          )}`}
                        >
                          {TASK_STATUSES.map((st) => (
                            <option key={st} value={st} className="text-slate-900">
                              {st}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600 min-w-[180px]">
                        {task.impactNotes || '—'}
                      </td>
                      <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditForm(task)}
                            aria-label={`Edit task ${task.id} ${task.title}`}
                            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteTask(task.id)}
                            aria-label={`Delete task ${task.id} ${task.title}`}
                            className="p-1.5 text-slate-500 hover:text-[#B91C1C] hover:bg-red-50 rounded transition-colors focus-visible:outline-2 focus-visible:outline-[#B91C1C]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
