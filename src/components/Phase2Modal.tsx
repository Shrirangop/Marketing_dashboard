import { RotateCcw, Sparkles, X } from 'lucide-react';

interface Phase2ModalProps {
  open: boolean;
  onClose: () => void;
}

export function Phase2Modal({ open, onClose }: Phase2ModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40"
      role="dialog"
      aria-modal="true"
      aria-labelledby="phase2-modal-title"
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg shadow-lg p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-5 h-5 text-[#1D4ED8] shrink-0" />
            <h2
              id="phase2-modal-title"
              className="font-display text-base font-semibold text-slate-900"
            >
              AI Copilot (Next Step — Phase 2)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Phase 2 dialog"
            className="p-1 text-slate-400 hover:text-slate-700 rounded focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="mt-3 text-sm text-slate-600 leading-relaxed">
          This workspace slot is reserved for the Phase 2 AI Copilot integration. No
          chatbot or external model is active in Phase 1.
        </p>

        <div className="mt-4 pt-4 border-t border-slate-200 space-y-2 text-xs text-slate-600">
          <div className="font-medium text-slate-800">Planned Phase 2 Scope</div>
          <p>· Automated budget reallocation proposals within 0.75x–2.0x guardrails</p>
          <p>· Natural-language diagnostics across 2025 actuals and 2026 scenarios</p>
          <p>· Weekly experiment Scale / Change / Stop briefs from live tracker state</p>
        </div>

        <div className="mt-6 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-md transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

interface ConfirmResetModalProps {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmResetModal({ open, onCancel, onConfirm }: ConfirmResetModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reset-modal-title"
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg shadow-lg p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <RotateCcw className="w-5 h-5 text-slate-700 shrink-0" />
            <h2
              id="reset-modal-title"
              className="font-display text-base font-semibold text-slate-900"
            >
              Reset Dashboard Data
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel reset"
            className="p-1 text-slate-400 hover:text-slate-700 rounded focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="mt-3 text-sm text-slate-600 leading-relaxed">
          Restore all channel budgets, experiment statuses, decision notes, and
          execution tasks back to the original Mumbai 2026 Growth Plan and 2025
          Baseline seed dataset?
        </p>

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="px-4 py-2 text-xs font-medium text-white bg-[#B91C1C] hover:bg-[#991B1B] rounded-md transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B91C1C]"
          >
            Restore Seed Data
          </button>
        </div>
      </div>
    </div>
  );
}
