import {
  createDefaultBudgetSettings,
  createOperationalPreset,
} from '../data/seedData';
import type {
  BenchmarkDataset,
  BudgetModelSettings,
  ExecutionTask,
  OperationalAssumptions,
  SavedScenario,
  ScenarioAllocationStrategy,
} from '../types/growth';
import { computeScenarioDashboard, solveOptimalAllocation } from './calculations';

export const PRESET_BASE_ID = 'preset_base';
export const PRESET_STRETCH_ID = 'preset_stretch';

export interface ScenarioWorkingSnapshot {
  channelBudgets: Record<string, number>;
  budgetSettings: BudgetModelSettings;
  operationalAssumptions: OperationalAssumptions;
}

export function computeBenchmarkSignature(dataset: BenchmarkDataset): string {
  const channelsSig = dataset.channels
    .map(
      (c) =>
        `${c.id}:${c.histSpend}:${c.histLeads}:${c.histRegistrations}:${c.histConfirmations}:${c.histAttendees}:${c.histGateLosses}:${c.histUnresolvedWaitlist}`
    )
    .join('|');
  return `${dataset.id}::${dataset.histWalkIns}::${channelsSig}`;
}

export function createPresetWorkingState(
  dataset: BenchmarkDataset,
  preset: 'base' | 'stretch'
): ScenarioWorkingSnapshot {
  const budgetSettings = createDefaultBudgetSettings(dataset);
  const operationalAssumptions = createOperationalPreset(preset, dataset.channels);
  const marketingBudget = Math.max(0, budgetSettings.totalBudget - budgetSettings.reserve);

  const opt = solveOptimalAllocation({
    dataset,
    marketingBudget,
    haloPct: budgetSettings.haloPct,
    elasticities: budgetSettings.elasticities,
    lockedChannels: budgetSettings.lockedChannels,
    leadCaps: operationalAssumptions.channelLeadCaps,
    enforceLeadCaps: operationalAssumptions.enforceLeadCaps,
    roundToRupees: true,
  });

  const fallback = Object.fromEntries(
    dataset.channels.map((c) => [c.id, Math.round(c.histSpend)])
  );

  return {
    channelBudgets: opt.feasible ? opt.allocations : fallback,
    budgetSettings,
    operationalAssumptions,
  };
}

export function detectAllocationStrategy(params: {
  dataset: BenchmarkDataset;
  channelBudgets: Record<string, number>;
  budgetSettings: BudgetModelSettings;
  operationalAssumptions: OperationalAssumptions;
}): ScenarioAllocationStrategy {
  const { dataset, channelBudgets, budgetSettings, operationalAssumptions } = params;
  if (Object.values(budgetSettings.lockedChannels).some(Boolean)) {
    return 'manual';
  }
  const marketingBudget = Math.max(0, budgetSettings.totalBudget - budgetSettings.reserve);
  const opt = solveOptimalAllocation({
    dataset,
    marketingBudget,
    haloPct: budgetSettings.haloPct,
    elasticities: budgetSettings.elasticities,
    lockedChannels: {},
    currentAllocations: channelBudgets,
    leadCaps: operationalAssumptions.channelLeadCaps,
    enforceLeadCaps: operationalAssumptions.enforceLeadCaps,
    roundToRupees: true,
  });
  if (!opt.feasible) return 'manual';
  const differs = dataset.channels.some(
    (ch) => Math.abs((channelBudgets[ch.id] ?? 0) - (opt.allocations[ch.id] ?? 0)) > 1
  );
  return differs ? 'manual' : 'optimised';
}

export function saveNewCustomScenario(params: {
  name: string;
  dataset: BenchmarkDataset;
  working: ScenarioWorkingSnapshot;
  baselinePreset?: 'base' | 'stretch';
  existingScenarios: SavedScenario[];
}): {
  ok: boolean;
  error?: string;
  scenario?: SavedScenario;
  nextScenarios: SavedScenario[];
} {
  const trimmed = params.name.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: 'Scenario name is required.',
      nextScenarios: params.existingScenarios,
    };
  }
  const lower = trimmed.toLowerCase();
  if (lower === 'base' || lower === 'stretch') {
    return {
      ok: false,
      error: 'Cannot overwrite default Base or Stretch presets; choose a custom scenario name.',
      nextScenarios: params.existingScenarios,
    };
  }
  const duplicate = params.existingScenarios.some(
    (s) => s.datasetId === params.dataset.id && s.name.trim().toLowerCase() === lower
  );
  if (duplicate) {
    return {
      ok: false,
      error: `A scenario named "${trimmed}" already exists for this project.`,
      nextScenarios: params.existingScenarios,
    };
  }

  const maxNum = params.existingScenarios.reduce((max, s) => {
    const m = /^SCN-(\d+)$/.exec(s.id);
    return m ? Math.max(max, Number(m[1])) : max;
  }, 0);
  const id = `SCN-${String(maxNum + 1).padStart(2, '0')}`;
  const nowIso = new Date().toISOString();

  const strategy = detectAllocationStrategy({
    dataset: params.dataset,
    channelBudgets: params.working.channelBudgets,
    budgetSettings: params.working.budgetSettings,
    operationalAssumptions: params.working.operationalAssumptions,
  });

  const baselinePreset =
    params.baselinePreset ??
    (params.working.operationalAssumptions.preset === 'stretch' ? 'stretch' : 'base');

  const scenario: SavedScenario = {
    id,
    name: trimmed,
    datasetId: params.dataset.id,
    baselinePreset,
    allocationStrategy: strategy,
    benchmarkSignature: computeBenchmarkSignature(params.dataset),
    channelBudgets: { ...params.working.channelBudgets },
    budgetSettings: JSON.parse(JSON.stringify(params.working.budgetSettings)) as BudgetModelSettings,
    operationalAssumptions: JSON.parse(
      JSON.stringify(params.working.operationalAssumptions)
    ) as OperationalAssumptions,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return {
    ok: true,
    scenario,
    nextScenarios: [...params.existingScenarios, scenario],
  };
}

export function updateCustomScenario(params: {
  scenarioId: string;
  name?: string;
  dataset: BenchmarkDataset;
  working: ScenarioWorkingSnapshot;
  existingScenarios: SavedScenario[];
}): {
  ok: boolean;
  error?: string;
  scenario?: SavedScenario;
  nextScenarios: SavedScenario[];
} {
  if (params.scenarioId === PRESET_BASE_ID || params.scenarioId === PRESET_STRETCH_ID) {
    return {
      ok: false,
      error: 'Default Base and Stretch presets cannot be overwritten; use Save as New.',
      nextScenarios: params.existingScenarios,
    };
  }
  const existing = params.existingScenarios.find(
    (s) => s.id === params.scenarioId && s.datasetId === params.dataset.id
  );
  if (!existing) {
    return {
      ok: false,
      error: 'Selected custom scenario not found in current project.',
      nextScenarios: params.existingScenarios,
    };
  }
  const nextName = params.name !== undefined ? params.name.trim() : existing.name;
  if (!nextName) {
    return {
      ok: false,
      error: 'Scenario name cannot be blank.',
      nextScenarios: params.existingScenarios,
    };
  }
  if (nextName.toLowerCase() === 'base' || nextName.toLowerCase() === 'stretch') {
    return {
      ok: false,
      error: 'Cannot rename a custom scenario to Base or Stretch.',
      nextScenarios: params.existingScenarios,
    };
  }

  const strategy = detectAllocationStrategy({
    dataset: params.dataset,
    channelBudgets: params.working.channelBudgets,
    budgetSettings: params.working.budgetSettings,
    operationalAssumptions: params.working.operationalAssumptions,
  });

  const updated: SavedScenario = {
    ...existing,
    name: nextName,
    allocationStrategy: strategy,
    benchmarkSignature: computeBenchmarkSignature(params.dataset),
    channelBudgets: { ...params.working.channelBudgets },
    budgetSettings: JSON.parse(JSON.stringify(params.working.budgetSettings)) as BudgetModelSettings,
    operationalAssumptions: JSON.parse(
      JSON.stringify(params.working.operationalAssumptions)
    ) as OperationalAssumptions,
    updatedAt: new Date().toISOString(),
  };

  return {
    ok: true,
    scenario: updated,
    nextScenarios: params.existingScenarios.map((s) =>
      s.id === params.scenarioId ? updated : s
    ),
  };
}

export function deleteCustomScenario(
  scenarios: SavedScenario[],
  scenarioId: string
): SavedScenario[] {
  if (scenarioId === PRESET_BASE_ID || scenarioId === PRESET_STRETCH_ID) {
    return scenarios;
  }
  return scenarios.filter((s) => s.id !== scenarioId);
}

export function loadScenarioWorkingState(params: {
  scenarioId: string;
  dataset: BenchmarkDataset;
  savedScenarios: SavedScenario[];
}): {
  ok: boolean;
  error?: string;
  working: ScenarioWorkingSnapshot;
  benchmarkMismatch: boolean;
  mismatchMessage: string | null;
} {
  if (params.scenarioId === PRESET_BASE_ID) {
    return {
      ok: true,
      working: createPresetWorkingState(params.dataset, 'base'),
      benchmarkMismatch: false,
      mismatchMessage: null,
    };
  }
  if (params.scenarioId === PRESET_STRETCH_ID) {
    return {
      ok: true,
      working: createPresetWorkingState(params.dataset, 'stretch'),
      benchmarkMismatch: false,
      mismatchMessage: null,
    };
  }

  const found = params.savedScenarios.find(
    (s) => s.id === params.scenarioId && s.datasetId === params.dataset.id
  );
  if (!found) {
    return {
      ok: false,
      error: 'Saved scenario not found for active dataset.',
      working: createPresetWorkingState(params.dataset, 'base'),
      benchmarkMismatch: false,
      mismatchMessage: null,
    };
  }

  const currentSig = computeBenchmarkSignature(params.dataset);
  const benchmarkMismatch = found.benchmarkSignature !== currentSig;
  const mismatchMessage = benchmarkMismatch
    ? `Underlying historical benchmarks changed since "${found.name}" was saved; review channel bounds and re-save or re-optimise explicitly.`
    : null;

  const budgetSettings = JSON.parse(JSON.stringify(found.budgetSettings)) as BudgetModelSettings;
  const operationalAssumptions = JSON.parse(
    JSON.stringify(found.operationalAssumptions)
  ) as OperationalAssumptions;

  // Manual allocation retains saved channel budgets & locks without silent re-optimisation (S03)
  if (found.allocationStrategy === 'manual') {
    return {
      ok: true,
      working: {
        channelBudgets: { ...found.channelBudgets },
        budgetSettings,
        operationalAssumptions,
      },
      benchmarkMismatch,
      mismatchMessage,
    };
  }

  // Optimised scenario recalculates using its inputs & matching benchmarks (§2.2)
  const marketingBudget = Math.max(0, budgetSettings.totalBudget - budgetSettings.reserve);
  const opt = solveOptimalAllocation({
    dataset: params.dataset,
    marketingBudget,
    haloPct: budgetSettings.haloPct,
    elasticities: budgetSettings.elasticities,
    lockedChannels: budgetSettings.lockedChannels,
    currentAllocations: found.channelBudgets,
    leadCaps: operationalAssumptions.channelLeadCaps,
    enforceLeadCaps: operationalAssumptions.enforceLeadCaps,
    roundToRupees: true,
  });

  return {
    ok: true,
    working: {
      channelBudgets: opt.feasible ? opt.allocations : { ...found.channelBudgets },
      budgetSettings,
      operationalAssumptions,
    },
    benchmarkMismatch,
    mismatchMessage,
  };
}

export function hasUnsavedScenarioEdits(params: {
  working: ScenarioWorkingSnapshot;
  activeScenarioId: string;
  dataset: BenchmarkDataset;
  savedScenarios: SavedScenario[];
}): boolean {
  const baseline = loadScenarioWorkingState({
    scenarioId: params.activeScenarioId,
    dataset: params.dataset,
    savedScenarios: params.savedScenarios,
  });
  if (!baseline.ok) return false;
  return (
    JSON.stringify(params.working.channelBudgets) !==
      JSON.stringify(baseline.working.channelBudgets) ||
    JSON.stringify(params.working.budgetSettings) !==
      JSON.stringify(baseline.working.budgetSettings) ||
    JSON.stringify(params.working.operationalAssumptions) !==
      JSON.stringify(baseline.working.operationalAssumptions)
  );
}

export interface ScenarioComparisonRow {
  id: string;
  name: string;
  isPreset: boolean;
  allocationStrategy: ScenarioAllocationStrategy;
  benchmarkMismatch: boolean;
  valid: boolean;
  unsupportedReasons: string[];
  totalBudget: number;
  marketingBudget: number;
  marketingSpend: number;
  demandAttendees: number;
  deliverableAttendees: number;
  venueCapacity: number | null;
  targetGapVsBase: number;
  targetGapVsStretch: number;
  totalBudgetCpa: number | null;
  marketingOnlyCpa: number | null;
  haloPct: number;
  presetLabel: string;
}

export function evaluateScenarioComparison(params: {
  scenarioIds: string[];
  dataset: BenchmarkDataset;
  savedScenarios: SavedScenario[];
  tasks: ExecutionTask[];
}): ScenarioComparisonRow[] {
  const { scenarioIds, dataset, savedScenarios, tasks } = params;
  const rows: ScenarioComparisonRow[] = [];

  for (const id of scenarioIds) {
    const loaded = loadScenarioWorkingState({
      scenarioId: id,
      dataset,
      savedScenarios,
    });
    if (!loaded.ok) continue;

    const isPreset = id === PRESET_BASE_ID || id === PRESET_STRETCH_ID;
    const saved = isPreset ? null : savedScenarios.find((s) => s.id === id) ?? null;
    const name =
      id === PRESET_BASE_ID
        ? 'Base (Preset)'
        : id === PRESET_STRETCH_ID
        ? 'Stretch (Preset)'
        : saved?.name ?? id;

    const computed = computeScenarioDashboard({
      mode: 'plan_2026',
      dataset,
      channelBudgets: loaded.working.channelBudgets,
      budgetSettings: loaded.working.budgetSettings,
      operationalAssumptions: loaded.working.operationalAssumptions,
      tasks,
    });

    const unsupportedReasons = [...computed.summary.unsupportedReasons];
    if (!computed.optimisation.feasible && computed.optimisation.infeasibilityReason) {
      unsupportedReasons.push(computed.optimisation.infeasibilityReason);
    }
    const valid = unsupportedReasons.length === 0;
    const deliverable = computed.summary.attendees;
    const totalBudget = loaded.working.budgetSettings.totalBudget;

    rows.push({
      id,
      name,
      isPreset,
      allocationStrategy:
        saved?.allocationStrategy ??
        detectAllocationStrategy({
          dataset,
          channelBudgets: loaded.working.channelBudgets,
          budgetSettings: loaded.working.budgetSettings,
          operationalAssumptions: loaded.working.operationalAssumptions,
        }),
      benchmarkMismatch: loaded.benchmarkMismatch,
      valid,
      unsupportedReasons,
      totalBudget,
      marketingBudget: computed.summary.marketingBudgetCap,
      marketingSpend: computed.summary.marketingSpend,
      demandAttendees: computed.summary.demandAttendees,
      deliverableAttendees: deliverable,
      venueCapacity: computed.summary.venueCapacity,
      targetGapVsBase: deliverable - dataset.baseTarget,
      targetGapVsStretch: deliverable - dataset.stretchTarget,
      totalBudgetCpa: valid && deliverable > 0 ? totalBudget / deliverable : null,
      marketingOnlyCpa:
        valid && deliverable > 0
          ? computed.summary.marketingSpend / deliverable
          : null,
      haloPct: loaded.working.budgetSettings.haloPct,
      presetLabel: loaded.working.operationalAssumptions.preset,
    });
  }

  return rows;
}
