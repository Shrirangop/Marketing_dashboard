import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Loader2,
  Maximize2,
  MessageSquare,
  Minimize2,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CopilotChatMessage,
  CopilotProviderId,
  CopilotServerStatus,
  CopilotTaskDraft,
} from '../types/copilot';
import type { ActiveCampaignMeta } from '../types/dataFoundation';
import type { DatasetMode, ExecutionTask, Experiment, NavView } from '../types/growth';
import { HISTORICAL_SYNTHETIC_FIDELITY_LABEL } from '../data/originalWorkbookFixture';
import { fetchCopilotStatus, runCopilotQuestion } from '../utils/copilotClient';
import {
  validateAndCommitTaskDraft,
  type CopilotWorkspaceSnapshot,
} from '../utils/copilotTools';

export const STARTER_QUESTIONS: string[] = [
  'Identify our biggest funnel bottleneck.',
  'Which channels deserve more budget, and why?',
  'Compare Base and Stretch scenarios.',
  'Which experiments need attention?',
];

interface CopilotPanelProps {
  open: boolean;
  onClose: () => void;
  getSnapshot: () => CopilotWorkspaceSnapshot;
  activeDatasetId: string;
  activeDatasetName: string;
  isHistoricalSynthetic?: boolean;
  datasetMode: DatasetMode;
  activeAsOfDate: string;
  activeScenarioName: string;
  activeCampaigns: ActiveCampaignMeta[];
  experiments: Experiment[];
  knownOwners: string[];
  onAddTask: (task: Omit<ExecutionTask, 'id'>) => string | void;
  onNavigate: (view: NavView) => void;
}

function renderInlineMarkdown(text: string) {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return (
        <strong key={i} className="font-semibold text-slate-900">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code
          key={i}
          className="px-1 py-0.5 rounded bg-slate-100 text-slate-800 font-mono-num text-[11px]"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    return <Fragment key={i}>{tok}</Fragment>;
  });
}

function MarkdownMessage({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);
  const blocks: { type: 'table' | 'ul' | 'ol' | 'heading' | 'p'; lines: string[] }[] = [];

  let idx = 0;
  while (idx < lines.length) {
    const line = lines[idx];
    const trimmed = line.trim();
    if (!trimmed) {
      idx++;
      continue;
    }

    // Markdown table
    if (
      trimmed.startsWith('|') &&
      idx + 1 < lines.length &&
      /^\s*\|?[\s:|-]+\|/.test(lines[idx + 1])
    ) {
      const tableLines: string[] = [trimmed];
      idx += 2; // skip header + separator
      while (idx < lines.length && lines[idx].trim().startsWith('|')) {
        tableLines.push(lines[idx].trim());
        idx++;
      }
      blocks.push({ type: 'table', lines: tableLines });
      continue;
    }

    if (/^#{1,3}\s+/.test(trimmed)) {
      blocks.push({ type: 'heading', lines: [trimmed.replace(/^#{1,3}\s+/, '')] });
      idx++;
      continue;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (idx < lines.length && /^[-*•]\s+/.test(lines[idx].trim())) {
        items.push(lines[idx].trim().replace(/^[-*•]\s+/, ''));
        idx++;
      }
      blocks.push({ type: 'ul', lines: items });
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (idx < lines.length && /^\d+\.\s+/.test(lines[idx].trim())) {
        items.push(lines[idx].trim().replace(/^\d+\.\s+/, ''));
        idx++;
      }
      blocks.push({ type: 'ol', lines: items });
      continue;
    }

    const pLines: string[] = [];
    while (
      idx < lines.length &&
      lines[idx].trim() &&
      !/^#{1,3}\s+/.test(lines[idx].trim()) &&
      !/^[-*•]\s+/.test(lines[idx].trim()) &&
      !/^\d+\.\s+/.test(lines[idx].trim()) &&
      !(
        lines[idx].trim().startsWith('|') &&
        idx + 1 < lines.length &&
        /^\s*\|?[\s:|-]+\|/.test(lines[idx + 1])
      )
    ) {
      pLines.push(lines[idx].trim());
      idx++;
    }
    if (pLines.length > 0) {
      blocks.push({ type: 'p', lines: pLines });
    }
  }

  return (
    <div className="space-y-2.5 text-xs sm:text-[13px] text-slate-700 leading-relaxed">
      {blocks.map((block, bIdx) => {
        if (block.type === 'heading') {
          return (
            <h4 key={bIdx} className="font-display text-xs sm:text-sm font-semibold text-slate-900 pt-1">
              {renderInlineMarkdown(block.lines[0])}
            </h4>
          );
        }
        if (block.type === 'ul') {
          return (
            <ul key={bIdx} className="list-disc pl-4 space-y-1">
              {block.lines.map((item, i) => (
                <li key={i}>{renderInlineMarkdown(item)}</li>
              ))}
            </ul>
          );
        }
        if (block.type === 'ol') {
          return (
            <ol key={bIdx} className="list-decimal pl-4 space-y-1">
              {block.lines.map((item, i) => (
                <li key={i}>{renderInlineMarkdown(item)}</li>
              ))}
            </ol>
          );
        }
        if (block.type === 'table') {
          const parseRow = (row: string) =>
            row
              .replace(/^\|/, '')
              .replace(/\|$/, '')
              .split('|')
              .map((c) => c.trim());
          const headers = parseRow(block.lines[0]);
          const rows = block.lines.slice(1).map(parseRow);
          return (
            <div key={bIdx} className="overflow-x-auto border border-slate-200 rounded-md bg-white">
              <table className="min-w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200">
                    {headers.map((h, i) => (
                      <th key={i} className="px-2.5 py-1.5 font-semibold text-slate-700 whitespace-nowrap">
                        {renderInlineMarkdown(h)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((cells, rIdx) => (
                    <tr key={rIdx} className="hover:bg-slate-50/70">
                      {cells.map((cell, cIdx) => (
                        <td
                          key={cIdx}
                          className={`px-2.5 py-1.5 text-slate-700 ${
                            /^[+\-₹\d.,%×x/ ]+$/.test(cell) ? 'font-mono-num whitespace-nowrap' : ''
                          }`}
                        >
                          {renderInlineMarkdown(cell)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return (
          <p key={bIdx}>
            {block.lines.map((l, i) => (
              <Fragment key={i}>
                {i > 0 && <br />}
                {renderInlineMarkdown(l)}
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}

interface TaskDraftCardProps {
  draft: CopilotTaskDraft;
  currentDatasetId: string;
  activeCampaigns: ActiveCampaignMeta[];
  experiments: Experiment[];
  knownOwners: string[];
  onUpdateDraft: (draftId: string, patch: Partial<CopilotTaskDraft>) => void;
  onConfirmDraft: (draft: CopilotTaskDraft) => { ok: boolean; error?: string };
  onCancelDraft: (draftId: string) => void;
  onGoToTracker: () => void;
}

function TaskDraftCard({
  draft,
  currentDatasetId,
  activeCampaigns,
  experiments,
  knownOwners,
  onUpdateDraft,
  onConfirmDraft,
  onCancelDraft,
  onGoToTracker,
}: TaskDraftCardProps) {
  const [validationError, setValidationError] = useState<string | null>(null);
  const isStale = draft.status === 'stale' || (draft.status === 'pending' && draft.datasetId !== currentDatasetId);
  const isEditable = draft.status === 'pending' && !isStale;
  const datalistId = `copilot-owners-${draft.draftId}`;

  const handleConfirmClick = () => {
    setValidationError(null);
    const res = onConfirmDraft(draft);
    if (!res.ok && res.error) {
      setValidationError(res.error);
    }
  };

  return (
    <div className="mt-2.5 border border-slate-200 rounded-md bg-slate-50/80 p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold text-slate-900">
          Proposed Execution Task (Review &amp; Confirm)
        </div>
        <span
          className={`px-2 py-0.5 rounded text-[11px] font-medium ${
            draft.status === 'confirmed'
              ? 'bg-[#15803D]/10 text-[#15803D]'
              : draft.status === 'cancelled'
              ? 'bg-slate-200 text-slate-600'
              : isStale
              ? 'bg-[#B45309]/10 text-[#B45309]'
              : 'bg-[#1D4ED8]/10 text-[#1D4ED8]'
          }`}
        >
          {draft.status === 'confirmed'
            ? `Saved (${draft.createdTaskId ?? 'Tracker'})`
            : draft.status === 'cancelled'
            ? 'Cancelled'
            : isStale
            ? 'Stale (Project Changed)'
            : 'Pending Confirmation'}
        </span>
      </div>

      <div className="text-[11px] text-slate-500">
        Target Project: <span className="font-medium text-slate-700">{draft.datasetName}</span>
      </div>

      {isStale && (
        <div className="flex items-start gap-2 p-2 rounded bg-[#FEF3C7] border border-[#F59E0B]/40 text-xs text-[#92400E]">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>
            Active project changed since this draft was proposed. Ask Copilot in the current project to propose a fresh task instead.
          </span>
        </div>
      )}

      {draft.status === 'confirmed' && (
        <div className="flex items-center justify-between gap-2 p-2 rounded bg-[#ECFDF5] border border-[#15803D]/30 text-xs text-[#15803D]">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>
              Created task <span className="font-mono-num font-semibold">{draft.createdTaskId ?? ''}</span> in Execution Tracker.
            </span>
          </span>
          <button
            type="button"
            onClick={onGoToTracker}
            className="inline-flex items-center gap-1 font-medium text-[#1D4ED8] hover:underline whitespace-nowrap"
          >
            <span>Open Tracker</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
        <div className="sm:col-span-2">
          <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
            Task Title *
          </label>
          <input
            type="text"
            value={draft.title}
            disabled={!isEditable}
            onChange={(e) => onUpdateDraft(draft.draftId, { title: e.target.value })}
            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-2 focus:outline-[#1D4ED8] disabled:bg-slate-100 disabled:text-slate-500"
          />
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
            Owner *
          </label>
          <input
            type="text"
            list={datalistId}
            placeholder="Select or enter owner"
            value={draft.owner}
            disabled={!isEditable}
            onChange={(e) => onUpdateDraft(draft.draftId, { owner: e.target.value })}
            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-2 focus:outline-[#1D4ED8] disabled:bg-slate-100 disabled:text-slate-500"
          />
          <datalist id={datalistId}>
            {knownOwners.map((o) => (
              <option key={o} value={o} />
            ))}
          </datalist>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
            Due Date *
          </label>
          <input
            type="date"
            value={draft.dueDate}
            disabled={!isEditable}
            onChange={(e) => onUpdateDraft(draft.draftId, { dueDate: e.target.value })}
            className="w-full px-2.5 py-1.5 text-xs font-mono-num bg-white border border-slate-300 rounded focus:outline-2 focus:outline-[#1D4ED8] disabled:bg-slate-100 disabled:text-slate-500"
          />
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
            Linked Campaign
          </label>
          <select
            value={draft.linkedCampaignId ?? ''}
            disabled={!isEditable}
            onChange={(e) => {
              const cid = e.target.value;
              const matched = activeCampaigns.find((c) => c.campaign_id === cid);
              onUpdateDraft(draft.draftId, {
                linkedCampaignId: cid || undefined,
                campaign: matched ? matched.campaign_name : draft.campaign || 'Operations',
              });
            }}
            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-2 focus:outline-[#1D4ED8] disabled:bg-slate-100 disabled:text-slate-500"
          >
            <option value="">{draft.campaign || 'Operations (Unlinked)'}</option>
            {activeCampaigns.map((c) => (
              <option key={c.campaign_id} value={c.campaign_id}>
                {c.campaign_name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
            Linked Experiment
          </label>
          <select
            value={draft.linkedExperimentId ?? ''}
            disabled={!isEditable}
            onChange={(e) =>
              onUpdateDraft(draft.draftId, { linkedExperimentId: e.target.value || undefined })
            }
            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-2 focus:outline-[#1D4ED8] disabled:bg-slate-100 disabled:text-slate-500"
          >
            <option value="">None</option>
            {experiments.map((exp) => (
              <option key={exp.id} value={exp.id}>
                {exp.id}: {exp.name}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-2">
          <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
            Evidence &amp; Expected Outcome
          </label>
          <textarea
            rows={2}
            value={draft.impactNotes}
            disabled={!isEditable}
            onChange={(e) => onUpdateDraft(draft.draftId, { impactNotes: e.target.value })}
            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-2 focus:outline-[#1D4ED8] disabled:bg-slate-100 disabled:text-slate-500"
          />
        </div>
      </div>

      {validationError && (
        <div className="text-xs text-[#B91C1C] flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{validationError}</span>
        </div>
      )}

      {isEditable && (
        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => onCancelDraft(draft.draftId)}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirmClick}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Confirm &amp; Create Task</span>
          </button>
        </div>
      )}
    </div>
  );
}

export function CopilotPanel({
  open,
  onClose,
  getSnapshot,
  activeDatasetId,
  activeDatasetName,
  isHistoricalSynthetic = false,
  datasetMode,
  activeAsOfDate,
  activeScenarioName,
  activeCampaigns,
  experiments,
  knownOwners,
  onAddTask,
  onNavigate,
}: CopilotPanelProps) {
  const [serverStatus, setServerStatus] = useState<CopilotServerStatus | null>(null);
  const [selectedModelKey, setSelectedModelKey] = useState<string>('auto');
  const [messages, setMessages] = useState<CopilotChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [progressLabel, setProgressLabel] = useState<string>('');
  const [expandedWidth, setExpandedWidth] = useState(false);
  const [expandedToolsMsgIds, setExpandedToolsMsgIds] = useState<Record<string, boolean>>({});

  const committedDraftIdsRef = useRef<Set<string>>(new Set());
  const prevDatasetRef = useRef<{ id: string; name: string }>({
    id: activeDatasetId,
    name: activeDatasetName,
  });
  const scrollAnchorRef = useRef<HTMLDivElement | null>(null);

  const loadStatus = async () => {
    const st = await fetchCopilotStatus();
    setServerStatus(st);
  };

  useEffect(() => {
    if (open && !serverStatus) {
      loadStatus();
    }
  }, [open, serverStatus]);

  useEffect(() => {
    scrollAnchorRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isSending, open]);

  // Detect dataset/project switch: mark prior pending drafts stale & add context switch notice (AI21)
  useEffect(() => {
    const prev = prevDatasetRef.current;
    if (prev.id !== activeDatasetId) {
      prevDatasetRef.current = { id: activeDatasetId, name: activeDatasetName };
      setMessages((curr) => {
        if (curr.length === 0) return curr;
        const updated = curr.map((msg) => {
          if (!msg.taskDrafts || msg.taskDrafts.length === 0) return msg;
          return {
            ...msg,
            taskDrafts: msg.taskDrafts.map((d) =>
              d.status === 'pending' && d.datasetId !== activeDatasetId
                ? { ...d, status: 'stale' as const }
                : d
            ),
          };
        });
        return [
          ...updated,
          {
            id: `sys-switch-${Date.now()}`,
            role: 'assistant',
            content: `**Context switched** from **${prev.name}** to **${activeDatasetName}**. Subsequent answers will fetch live data from **${activeDatasetName}**; earlier figures and pending task drafts from **${prev.name}** are no longer active.`,
            createdAt: new Date().toISOString(),
            datasetId: activeDatasetId,
            datasetName: activeDatasetName,
          },
        ];
      });
    } else if (prev.name !== activeDatasetName) {
      prevDatasetRef.current = { id: activeDatasetId, name: activeDatasetName };
    }
  }, [activeDatasetId, activeDatasetName]);

  const activeProviderAndModel = useMemo<{
    provider?: CopilotProviderId | 'auto';
    model?: string;
  }>(() => {
    if (selectedModelKey === 'auto' || !selectedModelKey.includes('::')) {
      return {
        provider: 'auto',
        model: undefined,
      };
    }
    const [prov, mdl] = selectedModelKey.split('::');
    return {
      provider: prov as CopilotProviderId,
      model: mdl,
    };
  }, [selectedModelKey]);

  const handleSendPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || isSending) return;

    const userMsg: CopilotChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: trimmed,
      createdAt: new Date().toISOString(),
      datasetId: activeDatasetId,
      datasetName: activeDatasetName,
    };

    const historyForRequest = messages
      .filter((m) => !m.error)
      .map((m) => ({
        role: m.role,
        content:
          m.id.startsWith('sys-switch-') || !m.datasetName
            ? m.content
            : `[Dataset: ${m.datasetName}] ${m.content}`,
      }));

    setMessages((prev) => [...prev, userMsg]);
    setInputText('');
    setIsSending(true);
    setProgressLabel('Connecting to Growth Analyst Copilot...');

    try {
      const res = await runCopilotQuestion({
        userMessage: trimmed,
        history: historyForRequest,
        getSnapshot,
        provider: activeProviderAndModel.provider,
        model: activeProviderAndModel.model,
        onStepProgress: setProgressLabel,
      });

      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: 'assistant',
            content: '',
            createdAt: new Date().toISOString(),
            datasetId: activeDatasetId,
            datasetName: activeDatasetName,
            toolTraces: res.toolTraces,
            sources: res.sources,
            error: res.error ?? {
              code: 'UNKNOWN_ERROR',
              message: 'Copilot failed to complete the request.',
              retryable: true,
            },
          },
        ]);
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `asst-${Date.now()}`,
          role: 'assistant',
          content: res.answer ?? '',
          createdAt: new Date().toISOString(),
          datasetId: activeDatasetId,
          datasetName: activeDatasetName,
          provider: res.provider,
          model: res.model,
          keySlot: res.keySlot,
          fallbackUsed: res.fallbackUsed,
          toolTraces: res.toolTraces,
          sources: res.sources,
          taskDrafts: res.taskDrafts,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: '',
          createdAt: new Date().toISOString(),
          datasetId: activeDatasetId,
          datasetName: activeDatasetName,
          error: {
            code: 'UNEXPECTED_COPILOT_ERROR',
            message:
              err instanceof Error
                ? `Copilot hit an unexpected error (${err.message}). Please retry.`
                : 'Copilot hit an unexpected error. Please retry.',
            retryable: true,
          },
        },
      ]);
    } finally {
      setIsSending(false);
      setProgressLabel('');
    }
  };

  const handleRetryFailed = (errMsgIndex: number) => {
    if (isSending) return;
    // Find preceding user message
    for (let i = errMsgIndex - 1; i >= 0; i--) {
      if (messages[i].role === 'user') {
        const promptToRetry = messages[i].content;
        setMessages((prev) => prev.filter((_, idx) => idx !== errMsgIndex && idx !== i));
        void handleSendPrompt(promptToRetry);
        return;
      }
    }
  };

  const handleUpdateDraft = (draftId: string, patch: Partial<CopilotTaskDraft>) => {
    setMessages((prev) =>
      prev.map((m) => {
        if (!m.taskDrafts) return m;
        return {
          ...m,
          taskDrafts: m.taskDrafts.map((d) =>
            d.draftId === draftId ? { ...d, ...patch } : d
          ),
        };
      })
    );
  };

  const handleConfirmDraft = (draft: CopilotTaskDraft) => {
    const res = validateAndCommitTaskDraft({
      draft,
      currentDatasetId: activeDatasetId,
      activeCampaigns,
      committedDraftIds: committedDraftIdsRef.current,
      onAddTask,
    });
    if (res.ok) {
      handleUpdateDraft(draft.draftId, {
        status: 'confirmed',
        createdTaskId: res.createdTaskId ?? draft.createdTaskId,
      });
    }
    return res;
  };

  const handleCancelDraft = (draftId: string) => {
    handleUpdateDraft(draftId, { status: 'cancelled' });
  };

  const handleFreshChat = () => {
    if (isSending) return;
    setMessages([]);
    setExpandedToolsMsgIds({});
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="RISA AI Growth Analyst & Copilot"
    >
      <div
        className="fixed inset-0 bg-slate-900/35"
        onClick={onClose}
        aria-hidden="true"
      />

      <section
        className={`relative z-10 h-full w-full bg-white border-l border-slate-200 shadow-2xl flex flex-col transition-all duration-150 ${
          expandedWidth ? 'max-w-3xl' : 'max-w-lg'
        }`}
      >
        {/* Top Header */}
        <header className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0 bg-white">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-md bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
              <MessageSquare className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm font-semibold text-slate-900 truncate">
                Growth Copilot
              </h2>
              <div className="text-[11px] text-slate-500 truncate">
                Read-only workspace analyst
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleFreshChat}
                disabled={isSending}
                title="Start fresh chat"
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">New Chat</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setExpandedWidth((v) => !v)}
              aria-label={expandedWidth ? 'Collapse Copilot width' : 'Expand Copilot width'}
              title={expandedWidth ? 'Compact width' : 'Expand width'}
              className="hidden sm:inline-flex p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors"
            >
              {expandedWidth ? (
                <Minimize2 className="w-4 h-4" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close AI Copilot"
              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Active Context & Provenance Bar */}
        <div className="px-4 py-2.5 bg-[#F7F8FA] border-b border-slate-200 space-y-1.5 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-slate-200 font-medium text-slate-800">
              <Database className="w-3 h-3 text-[#1D4ED8]" />
              <span>{activeDatasetName}</span>
            </span>
            <span
              className={`px-2 py-0.5 rounded font-medium ${
                datasetMode === 'historical_2025'
                  ? 'bg-slate-200 text-slate-800'
                  : 'bg-[#1D4ED8]/10 text-[#1D4ED8]'
              }`}
            >
              {datasetMode === 'historical_2025' ? 'Historical Mode' : 'Active Plan Mode'}
            </span>
            <span className="px-2 py-0.5 rounded bg-white border border-slate-200 font-mono-num text-slate-700">
              As-of {activeAsOfDate}
            </span>
            <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
              Scenario: <span className="font-medium">{activeScenarioName}</span>
            </span>
            {isHistoricalSynthetic && (
              <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-[#B45309] font-medium">
                {HISTORICAL_SYNTHETIC_FIDELITY_LABEL}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>
              {isHistoricalSynthetic
                ? `Historical fixture: ${HISTORICAL_SYNTHETIC_FIDELITY_LABEL}. Active observations and planning forecasts remain separated.`
                : 'Historical actuals, active observations, and planning forecasts are clearly separated.'}
            </span>
            {serverStatus && serverStatus.models.length > 0 && (
              <select
                aria-label="Free-tier AI model"
                value={selectedModelKey}
                onChange={(e) => setSelectedModelKey(e.target.value)}
                className="px-2 py-0.5 text-[11px] bg-white border border-slate-200 rounded text-slate-700 focus:outline-2 focus:outline-[#1D4ED8]"
              >
                <option value="auto">
                  Auto Waterfall (Gemini {serverStatus.keyCounts?.gemini ?? 0} → Groq{' '}
                  {serverStatus.keyCounts?.groq ?? 0})
                </option>
                {serverStatus.models.map((m) => (
                  <option key={`${m.provider}::${m.id}`} value={`${m.provider}::${m.id}`}>
                    {m.label}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Server availability warning (non-blocking) */}
        {serverStatus && !serverStatus.available && (
          <div className="mx-4 mt-3 p-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start justify-between gap-2 shrink-0">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">Copilot Free-Tier API Not Configured</div>
                <p className="mt-0.5 text-amber-800 leading-relaxed">{serverStatus.message}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={loadStatus}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-white border border-amber-300 rounded hover:bg-amber-100 shrink-0"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Recheck</span>
            </button>
          </div>
        )}

        {/* Messages Thread */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
          {messages.length === 0 && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70 text-xs text-slate-600 leading-relaxed">
                <div className="font-semibold text-slate-900 mb-1">
                  Ask across workbooks, active campaigns, simulator scenarios, experiments, and tasks
                </div>
                Every answer retrieves live saved state via validated analytical tools, reports denominators and caveats, and never alters budgets or assumptions without your UI action.
              </div>

              <div>
                <div className="text-xs font-medium text-slate-600 mb-2">
                  Starter questions
                </div>
                <div className="grid grid-cols-1 gap-2">
                  {STARTER_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={isSending}
                      onClick={() => void handleSendPrompt(q)}
                      className="text-left px-3 py-2.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 hover:border-[#1D4ED8]/40 text-xs font-medium text-slate-800 transition-colors flex items-center justify-between gap-2"
                    >
                      <span>{q}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {messages.map((msg, msgIdx) => {
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[85%] px-3.5 py-2.5 rounded-lg bg-[#1D4ED8] text-white text-xs sm:text-[13px] leading-relaxed shadow-xs">
                    {msg.content}
                  </div>
                </div>
              );
            }

            const toolsOpen = Boolean(expandedToolsMsgIds[msg.id]);
            return (
              <div key={msg.id} className="space-y-2">
                <div className="p-3.5 rounded-lg border border-slate-200 bg-white shadow-2xs space-y-2.5">
                  {msg.error ? (
                    <div className="space-y-2">
                      <div className="flex items-start gap-2 text-xs text-[#B91C1C]">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-semibold">
                            Copilot Unavailable ({msg.error.code})
                          </div>
                          <p className="mt-0.5 text-slate-700 leading-relaxed">
                            {msg.error.message}
                          </p>
                        </div>
                      </div>
                      {msg.error.retryable && (
                        <button
                          type="button"
                          onClick={() => handleRetryFailed(msgIdx)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1D4ED8] bg-[#1D4ED8]/8 hover:bg-[#1D4ED8]/15 rounded transition-colors"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Retry Question</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <MarkdownMessage content={msg.content} />
                  )}

                  {/* Reviewable Task Drafts */}
                  {msg.taskDrafts &&
                    msg.taskDrafts.map((draft) => (
                      <TaskDraftCard
                        key={draft.draftId}
                        draft={draft}
                        currentDatasetId={activeDatasetId}
                        activeCampaigns={activeCampaigns}
                        experiments={experiments}
                        knownOwners={knownOwners}
                        onUpdateDraft={handleUpdateDraft}
                        onConfirmDraft={handleConfirmDraft}
                        onCancelDraft={handleCancelDraft}
                        onGoToTracker={() => {
                          onNavigate('tasks');
                          onClose();
                        }}
                      />
                    ))}

                  {/* Concise Sources & Tool Trace Disclosure */}
                  {((msg.sources && msg.sources.length > 0) ||
                    (msg.toolTraces && msg.toolTraces.length > 0)) && (
                    <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-500 space-y-1">
                      {msg.sources && msg.sources.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          <span className="font-medium text-slate-600">Sources:</span>
                          <span>{msg.sources.join(' · ')}</span>
                        </div>
                      )}
                      {msg.toolTraces && msg.toolTraces.length > 0 && (
                        <div>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedToolsMsgIds((prev) => ({
                                ...prev,
                                [msg.id]: !prev[msg.id],
                              }))
                            }
                            className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800 font-medium"
                          >
                            {toolsOpen ? (
                              <ChevronUp className="w-3 h-3" />
                            ) : (
                              <ChevronDown className="w-3 h-3" />
                            )}
                            <span>
                              {msg.toolTraces.length} analytical tool call
                              {msg.toolTraces.length > 1 ? 's' : ''}
                              {msg.model ? ` · ${msg.model}` : ''}
                              {msg.provider
                                ? ` (${msg.provider} #${msg.keySlot ?? 1}${
                                    msg.fallbackUsed ? ' · fallback' : ''
                                  })`
                                : ''}
                            </span>
                          </button>
                          {toolsOpen && (
                            <ul className="mt-1.5 space-y-1 pl-3 border-l border-slate-200">
                              {msg.toolTraces.map((tr) => (
                                <li key={tr.id} className="text-[11px]">
                                  <span className="font-mono-num font-medium text-slate-700">
                                    {tr.name}
                                  </span>
                                  : {tr.summary}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {isSending && (
            <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 flex items-center gap-2.5 text-xs text-slate-700">
              <Loader2 className="w-4 h-4 text-[#1D4ED8] animate-spin shrink-0" />
              <span>{progressLabel || 'Analysing current workspace data...'}</span>
            </div>
          )}

          <div ref={scrollAnchorRef} />
        </div>

        {/* Input Composer */}
        <footer className="p-3.5 border-t border-slate-200 bg-white shrink-0">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSendPrompt(inputText);
            }}
            className="flex items-end gap-2"
          >
            <textarea
              rows={2}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSendPrompt(inputText);
                }
              }}
              placeholder="Ask about funnels, channel CPA, what-if budgets, experiments, or propose a task..."
              aria-label="Ask AI Growth Analyst"
              className="flex-1 resize-none px-3 py-2 text-xs sm:text-[13px] bg-white border border-slate-300 rounded-md focus:outline-2 focus:outline-[#1D4ED8] placeholder:text-slate-400"
            />
            <button
              type="submit"
              disabled={!inputText.trim() || isSending}
              aria-label="Send message"
              className="h-9 px-3.5 inline-flex items-center justify-center gap-1.5 rounded-md bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Ask</span>
            </button>
          </form>
        </footer>
      </section>
    </div>
  );
}
