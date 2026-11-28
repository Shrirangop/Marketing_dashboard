import {
  BarChart3,
  CheckSquare,
  FlaskConical,
  Megaphone,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react';
import type { NavView } from '../types/growth';

interface SidebarProps {
  activeView: NavView;
  onSelectView: (view: NavView) => void;
  onOpenCopilotSlot: () => void;
  completedTasks: number;
  totalTasks: number;
  activeExperimentsCount: number;
  activeCampaignsCount?: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: { id: NavView; label: string; icon: typeof BarChart3 }[] = [
  { id: 'overview', label: 'Overview', icon: BarChart3 },
  { id: 'campaigns', label: 'Campaigns', icon: Megaphone },
  { id: 'simulator', label: 'Budget Simulator', icon: Sliders },
  { id: 'experiments', label: 'Experiments', icon: FlaskConical },
  { id: 'tasks', label: 'Execution Tracker', icon: CheckSquare },
];

export function Sidebar({
  activeView,
  onSelectView,
  onOpenCopilotSlot,
  completedTasks,
  totalTasks,
  activeExperimentsCount,
  activeCampaignsCount = 0,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const handleNavClick = (view: NavView) => {
    onSelectView(view);
    onCloseMobile();
  };

  const navContent = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200">
      {/* Brand Lockup */}
      <div className="flex items-center justify-between px-5 h-16 border-b border-slate-200 shrink-0">
        <div className="min-w-0">
          <div className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            RISA Growth
          </div>
          <div className="text-xs text-slate-500 whitespace-nowrap truncate">
            CampusFest Mumbai
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-2 -mr-2 text-slate-500 hover:text-slate-900 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Primary Navigation */}
      <nav aria-label="Main navigation" className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
        <div className="px-2.5 pb-2 text-xs font-medium text-slate-500">
          Command Center
        </div>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;
          let countHint: string | null = null;
          if (item.id === 'campaigns' && activeCampaignsCount > 0) {
            countHint = `${activeCampaignsCount} active`;
          } else if (item.id === 'experiments') {
            countHint = `${activeExperimentsCount} running`;
          } else if (item.id === 'tasks') {
            countHint = `${completedTasks}/${totalTasks}`;
          }

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] ${
                isActive
                  ? 'bg-[#1D4ED8]/8 text-[#1D4ED8]'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive ? 'text-[#1D4ED8]' : 'text-slate-400'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {countHint && (
                <span
                  className={`font-mono-num text-xs shrink-0 ${
                    isActive ? 'text-[#1D4ED8]' : 'text-slate-400'
                  }`}
                >
                  {countHint}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Reserved Phase 2 Slot */}
      <div className="p-4 border-t border-slate-200 shrink-0">
        <button
          type="button"
          onClick={() => {
            onOpenCopilotSlot();
            onCloseMobile();
          }}
          className="w-full text-left p-3.5 rounded-md border border-dashed border-slate-300 bg-slate-50/70 hover:bg-slate-100/80 hover:border-slate-400 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
            <Sparkles className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span className="truncate">AI Copilot (Next Step)</span>
          </div>
          <div className="mt-1 font-mono-num text-[11px] text-slate-500">
            Phase 2 · Reserved Slot
          </div>
          <p className="mt-1.5 text-xs text-slate-500 leading-relaxed">
            Scenario synthesis and campaign anomaly Q&amp;A.
          </p>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 h-screen sticky top-0">
        {navContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative w-72 max-w-[85vw] h-full z-10 shadow-xl">
            {navContent}
          </div>
        </div>
      )}
    </>
  );
}
