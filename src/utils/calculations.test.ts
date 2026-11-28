import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUDGET_CONSTANTS,
  CHANNEL_SEEDS,
  createInitialState,
  getInitialChannelBudgets,
} from '../data/seedData';
import {
  clampChannelSpend,
  computeDashboardSummary,
  fitBudgetsToMarketingCap,
  getChannelBounds,
  updateChannelBudgetWithGuardrails,
} from './calculations';

test('seed data totals match exact CampusFest 2025 baseline and Mumbai 2026 plan', () => {
  const state = createInitialState();

  // Historical 2025 verification
  const histResult = computeDashboardSummary('historical_2025', state.channelBudgets, state.tasks);
  assert.equal(histResult.summary.marketingSpend, 274_000);
  assert.equal(histResult.summary.attendees, 2_050);
  assert.equal(histResult.summary.registeredAttendees, 1_925);
  assert.equal(histResult.summary.walkInAttendees, 125);
  assert.equal(histResult.summary.blendedCpa, 134);
  assert.equal(histResult.funnel[0].count, 3_625);
  assert.equal(histResult.funnel[1].count, 2_800);
  assert.equal(histResult.funnel[2].count, 2_500);
  assert.equal(histResult.funnel[3].count, 2_050);

  // Mumbai 2026 Plan verification
  const planResult = computeDashboardSummary('plan_2026', state.channelBudgets, state.tasks);
  assert.equal(planResult.summary.marketingSpend, 295_000);
  assert.equal(planResult.summary.operationalReserve, 5_000);
  assert.equal(planResult.summary.totalBudgetUsed, 300_000);
  assert.equal(planResult.summary.attendees, 2_700);
  assert.equal(planResult.summary.budgetReallocationLift, 378);
  assert.equal(planResult.summary.operationalLift, 267);
  assert.equal(planResult.summary.walkInAdjustment, 5);
  assert.equal(planResult.summary.deltaVsHistorical, 650);
  assert.equal(planResult.summary.deltaVsBaseTarget, 0);
  assert.equal(planResult.summary.deltaVsStretchTarget, -300);

  // Check lift breakdown sums to +650
  const liftSum = planResult.liftBreakdown.reduce((sum, item) => sum + item.attendees, 0);
  assert.equal(liftSum, 650);
});

test('channel guardrails strictly enforce 0.75x to 2.0x bounds', () => {
  for (const ch of CHANNEL_SEEDS) {
    const { minSpend, maxSpend } = getChannelBounds(ch);
    assert.equal(minSpend, Math.round(ch.histSpend * 0.75));
    assert.equal(maxSpend, Math.round(ch.histSpend * 2.0));
    assert.equal(clampChannelSpend(ch, 0), minSpend);
    assert.equal(clampChannelSpend(ch, 999_999), maxSpend);
    // Initial plan spend must sit inside guardrails
    assert.ok(ch.planSpend >= minSpend && ch.planSpend <= maxSpend);
  }
});

test('budget cap enforcement keeps marketing spend <= ₹295,000 and rebalances from slack', () => {
  const budgets = getInitialChannelBudgets();
  // Increase Campus Ambassadors (C01) by +₹5,000 while cap enforcement is ON
  const result = updateChannelBudgetWithGuardrails(budgets, 'C01', 56_113, true);
  const newTotal = Object.values(result.budgets).reduce((s, v) => s + v, 0);

  assert.equal(result.budgets.C01, 56_113);
  assert.equal(newTotal, BUDGET_CONSTANTS.MARKETING_BUDGET_CAP);
  assert.equal(result.rebalancedAmount, 5_000);

  // Verify every channel remains within its 0.75x–2.0x guardrails
  for (const ch of CHANNEL_SEEDS) {
    const { minSpend, maxSpend } = getChannelBounds(ch);
    assert.ok(result.budgets[ch.id] >= minSpend, `${ch.id} dropped below min`);
    assert.ok(result.budgets[ch.id] <= maxSpend, `${ch.id} exceeded max`);
  }
});

test('fitBudgetsToMarketingCap brings under-allocated budget cleanly back to ₹295,000', () => {
  const budgets = getInitialChannelBudgets();
  budgets.C04 = 50_000; // ₹12,000 below cap
  const fitted = fitBudgetsToMarketingCap(budgets);
  const total = Object.values(fitted).reduce((s, v) => s + v, 0);
  assert.equal(total, BUDGET_CONSTANTS.MARKETING_BUDGET_CAP);
});

test('task completion updates live in dashboard summary', () => {
  const state = createInitialState();
  const initialSummary = computeDashboardSummary('plan_2026', state.channelBudgets, state.tasks);
  assert.equal(initialSummary.summary.taskCompletionPct, 0);
  assert.equal(initialSummary.summary.completedTasks, 0);
  assert.equal(initialSummary.summary.totalTasks, 4);

  const updatedTasks = state.tasks.map((t, i) =>
    i < 2 ? { ...t, status: 'Done' as const } : t
  );
  const updatedSummary = computeDashboardSummary('plan_2026', state.channelBudgets, updatedTasks);
  assert.equal(updatedSummary.summary.taskCompletionPct, 50);
  assert.equal(updatedSummary.summary.completedTasks, 2);
});
