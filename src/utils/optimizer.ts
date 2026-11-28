import type {
  BenchmarkDataset,
  ChannelBenchmark,
  HaloSensitivityRow,
  OptimisationResult,
} from '../types/growth';
import { BUDGET_CONSTANTS } from '../data/seedData';

export interface HaloCoefficients {
  valid: boolean;
  unsupportedReason: string | null;
  haloFraction: number;
  directBase: Record<string, number>;
  haloBase: Record<string, number>;
  sourceGroupIds: Set<string>;
  recipientGroupIds: Set<string>;
  totalSourceHistAtt: number;
  totalRecipientHistAtt: number;
}

export interface ManualRedistributionResult {
  accepted: boolean;
  reason: string | null;
  maxFeasibleSpend: number;
  minFeasibleSpend: number;
  budgets: Record<string, number>;
  rebalancedAmount: number;
  unallocatedSpend: number;
}

export function getChannelBounds(ch: Pick<ChannelBenchmark, 'histSpend' | 'minMultiplier' | 'maxMultiplier'>): {
  minSpend: number;
  maxSpend: number;
} {
  if (!Number.isFinite(ch.histSpend) || ch.histSpend <= 0) {
    return { minSpend: 0, maxSpend: 0 };
  }
  return {
    minSpend: Math.ceil(ch.histSpend * ch.minMultiplier - 1e-9),
    maxSpend: Math.floor(ch.histSpend * ch.maxMultiplier + 1e-9),
  };
}

export function validateBenchmarkDataset(
  dataset: BenchmarkDataset,
  elasticities: Record<string, number>
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!dataset.channels.length) {
    errors.push('Benchmark dataset contains no channels.');
    return { valid: false, errors };
  }

  for (const ch of dataset.channels) {
    if (!Number.isFinite(ch.histSpend) || ch.histSpend <= 0) {
      errors.push(`${ch.name}: historical spend must be positive (got ${ch.histSpend}).`);
    }
    if (!Number.isFinite(ch.histAttendees) || ch.histAttendees < 0) {
      errors.push(`${ch.name}: historical attributed attendance must be non-negative.`);
    }
    const beta = elasticities[ch.id] ?? ch.defaultElasticity;
    if (!Number.isFinite(beta) || beta <= 0 || beta > 1) {
      errors.push(`${ch.name}: elasticity must satisfy 0 < beta <= 1 (got ${beta}).`);
    }
    if (!Number.isFinite(ch.minMultiplier) || !Number.isFinite(ch.maxMultiplier) || ch.minMultiplier < 0 || ch.maxMultiplier < ch.minMultiplier) {
      errors.push(`${ch.name}: invalid spending bound multipliers.`);
    }
  }

  return { valid: errors.length === 0, errors };
}

export function validateHaloPct(haloPct: number): { valid: boolean; reason: string | null; isHighAssumption: boolean } {
  if (!Number.isFinite(haloPct) || haloPct < 0 || haloPct > 100) {
    return {
      valid: false,
      reason: 'Halo percentage must be between 0% and 100%.',
      isHighAssumption: false,
    };
  }
  return {
    valid: true,
    reason: null,
    isHighAssumption: haloPct > BUDGET_CONSTANTS.HALO_SENSITIVITY_MAX_PCT,
  };
}

export function computeHaloDecomposition(
  channels: ChannelBenchmark[],
  haloPct: number
): HaloCoefficients {
  const haloCheck = validateHaloPct(haloPct);
  const directBase: Record<string, number> = {};
  const haloBase: Record<string, number> = {};
  const sourceGroupIds = new Set<string>();
  const recipientGroupIds = new Set<string>();

  let totalSourceHistAtt = 0;
  let totalRecipientHistAtt = 0;

  for (const ch of channels) {
    if (ch.haloRole === 'source') {
      sourceGroupIds.add(ch.id);
      totalSourceHistAtt += ch.histAttendees;
    } else {
      recipientGroupIds.add(ch.id);
      totalRecipientHistAtt += ch.histAttendees;
    }
    directBase[ch.id] = ch.histAttendees;
    haloBase[ch.id] = 0;
  }

  if (!haloCheck.valid) {
    return {
      valid: false,
      unsupportedReason: haloCheck.reason,
      haloFraction: 0,
      directBase,
      haloBase,
      sourceGroupIds,
      recipientGroupIds,
      totalSourceHistAtt,
      totalRecipientHistAtt,
    };
  }

  const h = haloPct / 100;

  if (h > 0 && (sourceGroupIds.size === 0 || totalSourceHistAtt <= 0 || recipientGroupIds.size === 0)) {
    return {
      valid: false,
      unsupportedReason:
        'Nonzero halo requires at least one halo-source channel with positive historical attendance and one recipient channel. Set halo to 0% or map channel halo roles.',
      haloFraction: h,
      directBase,
      haloBase,
      sourceGroupIds,
      recipientGroupIds,
      totalSourceHistAtt,
      totalRecipientHistAtt,
    };
  }

  const transfer = h * totalRecipientHistAtt;
  for (const ch of channels) {
    if (ch.haloRole === 'source') {
      directBase[ch.id] = ch.histAttendees;
      haloBase[ch.id] =
        h > 0 && totalSourceHistAtt > 0 ? transfer * (ch.histAttendees / totalSourceHistAtt) : 0;
    } else {
      directBase[ch.id] = (1 - h) * ch.histAttendees;
      haloBase[ch.id] = 0;
    }
  }

  return {
    valid: true,
    unsupportedReason: null,
    haloFraction: h,
    directBase,
    haloBase,
    sourceGroupIds,
    recipientGroupIds,
    totalSourceHistAtt,
    totalRecipientHistAtt,
  };
}

export function computeChannelDirectAndHalo(
  ch: ChannelBenchmark,
  spend: number,
  beta: number,
  halo: HaloCoefficients
): { directCredit: number; haloCredit: number; modelCredit: number; marginalReturnPer1k: number } {
  if (!Number.isFinite(spend) || spend <= 0 || ch.histSpend <= 0) {
    return { directCredit: 0, haloCredit: 0, modelCredit: 0, marginalReturnPer1k: 0 };
  }
  const m = spend / ch.histSpend;
  const d0 = halo.directBase[ch.id] ?? ch.histAttendees;
  const h0 = halo.haloBase[ch.id] ?? 0;
  const directCredit = d0 * Math.pow(m, beta);
  const haloCredit = h0 * Math.pow(m, BUDGET_CONSTANTS.HALO_ELASTICITY);
  const mrDirect = (d0 * beta * Math.pow(m, beta - 1)) / ch.histSpend;
  const mrHalo =
    h0 > 0
      ? (h0 * BUDGET_CONSTANTS.HALO_ELASTICITY * Math.pow(m, BUDGET_CONSTANTS.HALO_ELASTICITY - 1)) /
        ch.histSpend
      : 0;
  return {
    directCredit,
    haloCredit,
    modelCredit: directCredit + haloCredit,
    marginalReturnPer1k: (mrDirect + mrHalo) * 1000,
  };
}

/**
 * Computes physical pre-intervention cohort attendance P_i(S).
 * Source channels keep D_i; recipient channels receive D_j + sum(H_g) * (A0_j / sum(A0_r)).
 */
export function computePhysicalCohortAttendance(
  channels: ChannelBenchmark[],
  spends: Record<string, number>,
  elasticities: Record<string, number>,
  halo: HaloCoefficients
): {
  directCredit: Record<string, number>;
  haloCredit: Record<string, number>;
  modelCredit: Record<string, number>;
  physicalAttendance: Record<string, number>;
  totalModelCredit: number;
} {
  const directCredit: Record<string, number> = {};
  const haloCredit: Record<string, number> = {};
  const modelCredit: Record<string, number> = {};
  const physicalAttendance: Record<string, number> = {};

  let totalHaloPool = 0;
  let totalModelCredit = 0;

  for (const ch of channels) {
    const beta = elasticities[ch.id] ?? ch.defaultElasticity;
    const spend = spends[ch.id] ?? ch.histSpend;
    const res = computeChannelDirectAndHalo(ch, spend, beta, halo);
    directCredit[ch.id] = res.directCredit;
    haloCredit[ch.id] = res.haloCredit;
    modelCredit[ch.id] = res.modelCredit;
    totalHaloPool += res.haloCredit;
    totalModelCredit += res.modelCredit;
  }

  for (const ch of channels) {
    if (ch.haloRole === 'source') {
      physicalAttendance[ch.id] = directCredit[ch.id];
    } else {
      const share =
        halo.totalRecipientHistAtt > 0
          ? ch.histAttendees / halo.totalRecipientHistAtt
          : 0;
      physicalAttendance[ch.id] = directCredit[ch.id] + totalHaloPool * share;
    }
  }

  return { directCredit, haloCredit, modelCredit, physicalAttendance, totalModelCredit };
}

function solveChannelSpendForMarginalReturn(
  ch: ChannelBenchmark,
  beta: number,
  halo: HaloCoefficients,
  lambdaPerRupee: number,
  minSpend: number,
  maxSpend: number
): number {
  const d0 = halo.directBase[ch.id] ?? ch.histAttendees;
  const h0 = halo.haloBase[ch.id] ?? 0;

  const mrAt = (s: number) => {
    const m = s / ch.histSpend;
    const mrD = (d0 * beta * Math.pow(m, beta - 1)) / ch.histSpend;
    const mrH =
      h0 > 0
        ? (h0 * BUDGET_CONSTANTS.HALO_ELASTICITY * Math.pow(m, BUDGET_CONSTANTS.HALO_ELASTICITY - 1)) /
          ch.histSpend
        : 0;
    return mrD + mrH;
  };

  if (mrAt(minSpend) <= lambdaPerRupee) return minSpend;
  if (mrAt(maxSpend) >= lambdaPerRupee) return maxSpend;

  let lo = minSpend;
  let hi = maxSpend;
  for (let iter = 0; iter < 64; iter++) {
    const mid = 0.5 * (lo + hi);
    if (mrAt(mid) > lambdaPerRupee) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return 0.5 * (lo + hi);
}

/**
 * Rounds continuous channel spends to integer rupees while strictly preserving
 * locked channels, [minSpend, maxSpend] bounds, and exact integer budget total.
 */
function roundAllocationsToRupees(
  channels: ChannelBenchmark[],
  continuous: Record<string, number>,
  lockedChannels: Record<string, boolean>,
  targetAllocatedBudget: number,
  marginalValueAt: (ch: ChannelBenchmark, spend: number) => number
): Record<string, number> {
  const rounded: Record<string, number> = {};
  const unlocked: ChannelBenchmark[] = [];

  for (const ch of channels) {
    const { minSpend, maxSpend } = getChannelBounds(ch);
    if (lockedChannels[ch.id]) {
      rounded[ch.id] = Math.min(maxSpend, Math.max(minSpend, Math.round(continuous[ch.id] ?? ch.histSpend)));
    } else {
      rounded[ch.id] = Math.min(maxSpend, Math.max(minSpend, Math.floor(continuous[ch.id] ?? ch.histSpend)));
      unlocked.push(ch);
    }
  }

  const targetInt = Math.round(targetAllocatedBudget);
  let currentSum = Object.values(rounded).reduce((s, v) => s + v, 0);
  let diff = targetInt - currentSum;

  while (diff > 0 && unlocked.length > 0) {
    let bestCh: ChannelBenchmark | null = null;
    let bestScore = -Infinity;
    for (const ch of unlocked) {
      const { maxSpend } = getChannelBounds(ch);
      if (rounded[ch.id] < maxSpend) {
        const mr = marginalValueAt(ch, rounded[ch.id] + 0.5);
        if (mr > bestScore) {
          bestScore = mr;
          bestCh = ch;
        }
      }
    }
    if (!bestCh) break;
    rounded[bestCh.id] += 1;
    diff -= 1;
  }

  while (diff < 0 && unlocked.length > 0) {
    let worstCh: ChannelBenchmark | null = null;
    let lowestScore = Infinity;
    for (const ch of unlocked) {
      const { minSpend } = getChannelBounds(ch);
      if (rounded[ch.id] > minSpend) {
        const mr = marginalValueAt(ch, rounded[ch.id] - 0.5);
        if (mr < lowestScore) {
          lowestScore = mr;
          worstCh = ch;
        }
      }
    }
    if (!worstCh) break;
    rounded[worstCh.id] -= 1;
    diff += 1;
  }

  return rounded;
}

export function computeLeadCapAttendanceLimits(
  channels: ChannelBenchmark[],
  leadCaps: Record<string, number | null> | null,
  enforceLeadCaps: boolean
): Record<string, number> {
  const limits: Record<string, number> = {};
  for (const ch of channels) {
    const cap = enforceLeadCaps && leadCaps ? leadCaps[ch.id] : null;
    if (cap !== null && cap !== undefined && Number.isFinite(cap) && ch.histLeads > 0) {
      // Baseline attendance cap = cap * (A0 / L0)
      const baselineConv = ch.histAttendees / ch.histLeads;
      limits[ch.id] = cap * baselineConv;
    } else {
      limits[ch.id] = Infinity;
    }
  }
  return limits;
}

function evaluateCappedObjective(
  channels: ChannelBenchmark[],
  spends: Record<string, number>,
  elasticities: Record<string, number>,
  halo: HaloCoefficients,
  attendanceLimits: Record<string, number>
): number {
  const { physicalAttendance } = computePhysicalCohortAttendance(channels, spends, elasticities, halo);
  let total = 0;
  for (const ch of channels) {
    total += Math.min(physicalAttendance[ch.id], attendanceLimits[ch.id] ?? Infinity);
  }
  return total;
}

/**
 * Solves the constrained marketing allocation problem.
 * Uses KKT water-filling when uncapped (or when lead caps do not bind), and
 * smoothed Frank-Wolfe + pairwise line-search polish when baseline lead caps bind.
 */
export function solveOptimalAllocation(params: {
  dataset: BenchmarkDataset;
  marketingBudget: number;
  haloPct: number;
  elasticities?: Record<string, number>;
  lockedChannels?: Record<string, boolean>;
  currentAllocations?: Record<string, number>;
  leadCaps?: Record<string, number | null> | null;
  enforceLeadCaps?: boolean;
  roundToRupees?: boolean;
}): OptimisationResult {
  const {
    dataset,
    marketingBudget,
    haloPct,
    elasticities = {},
    lockedChannels = {},
    currentAllocations = {},
    leadCaps = null,
    enforceLeadCaps = false,
    roundToRupees = true,
  } = params;

  const channels = dataset.channels;
  const dsValidation = validateBenchmarkDataset(dataset, elasticities);
  const halo = computeHaloDecomposition(channels, haloPct);

  const fallbackAlloc: Record<string, number> = {};
  for (const ch of channels) {
    const { minSpend, maxSpend } = getChannelBounds(ch);
    const val = currentAllocations[ch.id] ?? ch.histSpend;
    fallbackAlloc[ch.id] = Math.min(maxSpend, Math.max(minSpend, val));
  }

  if (!dsValidation.valid || !halo.valid) {
    const reason = [...dsValidation.errors, ...(halo.unsupportedReason ? [halo.unsupportedReason] : [])].join(' ');
    return {
      feasible: false,
      infeasibilityReason: null,
      unsupportedReason: reason,
      allocations: fallbackAlloc,
      optimalAllocations: fallbackAlloc,
      unconstrainedOptimalAllocations: fallbackAlloc,
      marketingBudget,
      allocatedSpend: Object.values(fallbackAlloc).reduce((s, v) => s + v, 0),
      unallocatedSpend: 0,
      minFeasibleMarketingBudget: 0,
      maxFeasibleMarketingBudget: 0,
      totalModelCredit: 0,
      optimalModelCredit: 0,
      unconstrainedOptimalModelCredit: 0,
      opportunityCostAttendees: 0,
    };
  }

  if (!Number.isFinite(marketingBudget) || marketingBudget < 0) {
    return {
      feasible: false,
      infeasibilityReason: 'Marketing budget must be a non-negative number.',
      unsupportedReason: null,
      allocations: fallbackAlloc,
      optimalAllocations: fallbackAlloc,
      unconstrainedOptimalAllocations: fallbackAlloc,
      marketingBudget,
      allocatedSpend: 0,
      unallocatedSpend: 0,
      minFeasibleMarketingBudget: 0,
      maxFeasibleMarketingBudget: 0,
      totalModelCredit: 0,
      optimalModelCredit: 0,
      unconstrainedOptimalModelCredit: 0,
      opportunityCostAttendees: 0,
    };
  }

  const solveWithLocks = (locks: Record<string, boolean>): {
    feasible: boolean;
    reason: string | null;
    allocs: Record<string, number>;
    minBudget: number;
    maxBudget: number;
    allocated: number;
  } => {
    let minBudget = 0;
    let maxBudget = 0;
    let lockedSum = 0;
    const unlocked: ChannelBenchmark[] = [];
    const baseAlloc: Record<string, number> = {};

    for (const ch of channels) {
      const { minSpend, maxSpend } = getChannelBounds(ch);
      if (locks[ch.id]) {
        const lockedVal = Math.min(maxSpend, Math.max(minSpend, currentAllocations[ch.id] ?? ch.histSpend));
        baseAlloc[ch.id] = lockedVal;
        minBudget += lockedVal;
        maxBudget += lockedVal;
        lockedSum += lockedVal;
      } else {
        baseAlloc[ch.id] = minSpend;
        minBudget += minSpend;
        maxBudget += maxSpend;
        unlocked.push(ch);
      }
    }

    if (marketingBudget + 1e-6 < minBudget) {
      return {
        feasible: false,
        reason: `Marketing budget (${Math.round(marketingBudget).toLocaleString('en-US')}) is below minimum required spend (${minBudget.toLocaleString('en-US')}) under active bounds and locks.`,
        allocs: fallbackAlloc,
        minBudget,
        maxBudget,
        allocated: 0,
      };
    }

    if (unlocked.length === 0) {
      return {
        feasible: true,
        reason: null,
        allocs: baseAlloc,
        minBudget,
        maxBudget,
        allocated: lockedSum,
      };
    }

    const effectiveTarget = Math.min(marketingBudget, maxBudget);
    const remainingBudgetForUnlocked = effectiveTarget - lockedSum;

    // Step 1: Solve uncapped separable KKT water-filling
    const cont: Record<string, number> = { ...baseAlloc };
    if (effectiveTarget >= maxBudget - 1e-6) {
      for (const ch of unlocked) {
        cont[ch.id] = getChannelBounds(ch).maxSpend;
      }
    } else if (effectiveTarget <= minBudget + 1e-6) {
      for (const ch of unlocked) {
        cont[ch.id] = getChannelBounds(ch).minSpend;
      }
    } else {
      let loLambda = 1e-9;
      let hiLambda = 0;
      for (const ch of unlocked) {
        const { minSpend } = getChannelBounds(ch);
        const beta = elasticities[ch.id] ?? ch.defaultElasticity;
        const { marginalReturnPer1k } = computeChannelDirectAndHalo(ch, minSpend, beta, halo);
        hiLambda = Math.max(hiLambda, (marginalReturnPer1k / 1000) * 2 + 1e-6);
      }

      for (let iter = 0; iter < 80; iter++) {
        const midLambda = 0.5 * (loLambda + hiLambda);
        let sumUnlocked = 0;
        for (const ch of unlocked) {
          const { minSpend, maxSpend } = getChannelBounds(ch);
          const beta = elasticities[ch.id] ?? ch.defaultElasticity;
          sumUnlocked += solveChannelSpendForMarginalReturn(ch, beta, halo, midLambda, minSpend, maxSpend);
        }
        if (sumUnlocked > remainingBudgetForUnlocked) {
          loLambda = midLambda;
        } else {
          hiLambda = midLambda;
        }
      }

      const finalLambda = 0.5 * (loLambda + hiLambda);
      for (const ch of unlocked) {
        const { minSpend, maxSpend } = getChannelBounds(ch);
        const beta = elasticities[ch.id] ?? ch.defaultElasticity;
        cont[ch.id] = solveChannelSpendForMarginalReturn(ch, beta, halo, finalLambda, minSpend, maxSpend);
      }
    }

    // Step 2: Check if lead caps bind on the uncapped KKT solution
    const attendanceLimits = computeLeadCapAttendanceLimits(channels, leadCaps, enforceLeadCaps);
    const { physicalAttendance } = computePhysicalCohortAttendance(channels, cont, elasticities, halo);
    const anyCapBinds = channels.some((ch) => physicalAttendance[ch.id] > (attendanceLimits[ch.id] ?? Infinity) + 1e-6);

    if (anyCapBinds) {
      // Smoothed Frank-Wolfe over bounded simplex followed by pairwise golden-section polish
      const taus = [2.0, 0.5, 0.1, 0.02];
      for (const tau of taus) {
        for (let iter = 0; iter < 40; iter++) {
          const { physicalAttendance: pCur } = computePhysicalCohortAttendance(channels, cont, elasticities, halo);
          const weights: Record<string, number> = {};
          for (const ch of channels) {
            const cap = attendanceLimits[ch.id] ?? Infinity;
            if (!Number.isFinite(cap)) {
              weights[ch.id] = 1;
            } else {
              const diff = (pCur[ch.id] - cap) / tau;
              weights[ch.id] = diff > 40 ? 0 : diff < -40 ? 1 : 1 / (1 + Math.exp(diff));
            }
          }

          let recipientWeightSum = 0;
          if (halo.totalRecipientHistAtt > 0) {
            for (const ch of channels) {
              if (ch.haloRole === 'recipient') {
                recipientWeightSum += weights[ch.id] * (ch.histAttendees / halo.totalRecipientHistAtt);
              }
            }
          }

          const grad: Record<string, number> = {};
          for (const ch of unlocked) {
            const s = cont[ch.id];
            const m = s / ch.histSpend;
            const beta = elasticities[ch.id] ?? ch.defaultElasticity;
            const d0 = halo.directBase[ch.id] ?? ch.histAttendees;
            const h0 = halo.haloBase[ch.id] ?? 0;
            const dDirect = (d0 * beta * Math.pow(m, beta - 1)) / ch.histSpend;
            const dHalo =
              h0 > 0
                ? (h0 * BUDGET_CONSTANTS.HALO_ELASTICITY * Math.pow(m, BUDGET_CONSTANTS.HALO_ELASTICITY - 1)) /
                  ch.histSpend
                : 0;
            grad[ch.id] =
              ch.haloRole === 'source'
                ? weights[ch.id] * dDirect + recipientWeightSum * dHalo
                : weights[ch.id] * dDirect;
          }

          // Linear maximization oracle over bounded simplex
          const direction: Record<string, number> = { ...cont };
          let rem = remainingBudgetForUnlocked;
          const sorted = [...unlocked].sort((a, b) => grad[b.id] - grad[a.id]);
          for (const ch of sorted) {
            const { minSpend } = getChannelBounds(ch);
            direction[ch.id] = minSpend;
            rem -= minSpend;
          }
          for (const ch of sorted) {
            if (rem <= 1e-9) break;
            if (grad[ch.id] <= 0) break;
            const { minSpend, maxSpend } = getChannelBounds(ch);
            const add = Math.min(rem, maxSpend - minSpend);
            direction[ch.id] += add;
            rem -= add;
          }

          const gamma = 2 / (iter + 2);
          for (const ch of unlocked) {
            cont[ch.id] = (1 - gamma) * cont[ch.id] + gamma * direction[ch.id];
          }
        }
      }

      // Pairwise golden-section polish on exact unsmoothed capped objective
      const phi = (Math.sqrt(5) - 1) / 2;
      for (let pass = 0; pass < 4; pass++) {
        for (let i = 0; i < unlocked.length; i++) {
          for (let j = i + 1; j < unlocked.length; j++) {
            const ci = unlocked[i];
            const cj = unlocked[j];
            const bi = getChannelBounds(ci);
            const bj = getChannelBounds(cj);
            const minDelta = -Math.min(cont[ci.id] - bi.minSpend, bj.maxSpend - cont[cj.id]);
            const maxDelta = Math.min(bi.maxSpend - cont[ci.id], cont[cj.id] - bj.minSpend);
            if (maxDelta - minDelta < 1e-3) continue;

            const evalShift = (delta: number) => {
              const probe = { ...cont, [ci.id]: cont[ci.id] + delta, [cj.id]: cont[cj.id] - delta };
              return evaluateCappedObjective(channels, probe, elasticities, halo, attendanceLimits);
            };

            let a = minDelta;
            let b = maxDelta;
            let c = b - phi * (b - a);
            let d = a + phi * (b - a);
            let fc = evalShift(c);
            let fd = evalShift(d);
            for (let step = 0; step < 26; step++) {
              if (fc > fd) {
                b = d;
                d = c;
                fd = fc;
                c = b - phi * (b - a);
                fc = evalShift(c);
              } else {
                a = c;
                c = d;
                fc = fd;
                d = a + phi * (b - a);
                fd = evalShift(d);
              }
            }
            const bestDelta = fc >= fd ? c : d;
            const currentObj = evalShift(0);
            if (evalShift(bestDelta) > currentObj + 1e-9) {
              cont[ci.id] += bestDelta;
              cont[cj.id] -= bestDelta;
            }
          }
        }
      }
    }

    if (!roundToRupees) {
      const allocated = Object.values(cont).reduce((s, v) => s + v, 0);
      return {
        feasible: true,
        reason: null,
        allocs: cont,
        minBudget,
        maxBudget,
        allocated,
      };
    }

    const rounded = roundAllocationsToRupees(channels, cont, locks, effectiveTarget, (ch, s) => {
      const beta = elasticities[ch.id] ?? ch.defaultElasticity;
      const baseMr = computeChannelDirectAndHalo(ch, s, beta, halo).marginalReturnPer1k;
      if (!anyCapBinds) return baseMr;
      const probePlus = { ...cont, [ch.id]: Math.min(getChannelBounds(ch).maxSpend, s + 1) };
      const probeMinus = { ...cont, [ch.id]: Math.max(getChannelBounds(ch).minSpend, s - 1) };
      return (
        evaluateCappedObjective(channels, probePlus, elasticities, halo, attendanceLimits) -
        evaluateCappedObjective(channels, probeMinus, elasticities, halo, attendanceLimits)
      );
    });

    const allocated = Object.values(rounded).reduce((s, v) => s + v, 0);
    return {
      feasible: true,
      reason: null,
      allocs: rounded,
      minBudget,
      maxBudget,
      allocated,
    };
  };

  const lockResult = solveWithLocks(lockedChannels);
  if (!lockResult.feasible) {
    return {
      feasible: false,
      infeasibilityReason: lockResult.reason,
      unsupportedReason: null,
      allocations: fallbackAlloc,
      optimalAllocations: fallbackAlloc,
      unconstrainedOptimalAllocations: fallbackAlloc,
      marketingBudget,
      allocatedSpend: 0,
      unallocatedSpend: 0,
      minFeasibleMarketingBudget: lockResult.minBudget,
      maxFeasibleMarketingBudget: lockResult.maxBudget,
      totalModelCredit: 0,
      optimalModelCredit: 0,
      unconstrainedOptimalModelCredit: 0,
      opportunityCostAttendees: 0,
    };
  }

  const anyLocked = Object.values(lockedChannels).some(Boolean);
  const unlockedResult = anyLocked ? solveWithLocks({}) : lockResult;

  const evalCredit = (allocs: Record<string, number>) => {
    const attendanceLimits = computeLeadCapAttendanceLimits(channels, leadCaps, enforceLeadCaps);
    if (enforceLeadCaps && leadCaps) {
      return evaluateCappedObjective(channels, allocs, elasticities, halo, attendanceLimits);
    }
    return computePhysicalCohortAttendance(channels, allocs, elasticities, halo).totalModelCredit;
  };

  const optCredit = evalCredit(lockResult.allocs);
  const uncCredit = evalCredit(unlockedResult.allocs);

  return {
    feasible: true,
    infeasibilityReason: null,
    unsupportedReason: null,
    allocations: lockResult.allocs,
    optimalAllocations: lockResult.allocs,
    unconstrainedOptimalAllocations: unlockedResult.allocs,
    marketingBudget,
    allocatedSpend: lockResult.allocated,
    unallocatedSpend: Math.max(0, marketingBudget - lockResult.allocated),
    minFeasibleMarketingBudget: lockResult.minBudget,
    maxFeasibleMarketingBudget: lockResult.maxBudget,
    totalModelCredit: optCredit,
    optimalModelCredit: optCredit,
    unconstrainedOptimalModelCredit: uncCredit,
    opportunityCostAttendees: 0,
  };
}

/**
 * Manual allocation redistribution:
 * - Never moves locked channels or breaks [0.75x, 2.0x] bounds.
 * - Uses unallocated budget first on increase, then draws from unlocked channels
 *   in proportion to remaining headroom above their minimum.
 * - Rejects infeasible increases with explicit max feasible spend and preserves last valid state.
 */
export function redistributeManualAllocation(params: {
  dataset: BenchmarkDataset;
  currentBudgets: Record<string, number>;
  channelId: string;
  requestedSpend: number;
  marketingBudget: number;
  lockedChannels: Record<string, boolean>;
}): ManualRedistributionResult {
  const { dataset, currentBudgets, channelId, requestedSpend, marketingBudget, lockedChannels } = params;
  const channels = dataset.channels;
  const target = channels.find((c) => c.id === channelId);

  const normalized: Record<string, number> = {};
  for (const ch of channels) {
    const { minSpend, maxSpend } = getChannelBounds(ch);
    normalized[ch.id] = Math.min(maxSpend, Math.max(minSpend, Math.round(currentBudgets[ch.id] ?? ch.histSpend)));
  }
  const currentTotal = Object.values(normalized).reduce((s, v) => s + v, 0);

  if (!target) {
    return {
      accepted: false,
      reason: 'Unknown channel.',
      maxFeasibleSpend: 0,
      minFeasibleSpend: 0,
      budgets: normalized,
      rebalancedAmount: 0,
      unallocatedSpend: Math.max(0, marketingBudget - currentTotal),
    };
  }

  const { minSpend, maxSpend } = getChannelBounds(target);

  if (lockedChannels[channelId]) {
    return {
      accepted: false,
      reason: `${target.name} is locked. Unlock it before editing its allocation.`,
      maxFeasibleSpend: normalized[channelId],
      minFeasibleSpend: normalized[channelId],
      budgets: normalized,
      rebalancedAmount: 0,
      unallocatedSpend: Math.max(0, marketingBudget - currentTotal),
    };
  }

  if (!Number.isFinite(requestedSpend)) {
    return {
      accepted: false,
      reason: 'Requested spend must be a valid number.',
      maxFeasibleSpend: maxSpend,
      minFeasibleSpend: minSpend,
      budgets: normalized,
      rebalancedAmount: 0,
      unallocatedSpend: Math.max(0, marketingBudget - currentTotal),
    };
  }

  const roundedReq = Math.round(requestedSpend);
  if (roundedReq < minSpend || roundedReq > maxSpend) {
    return {
      accepted: false,
      reason: `${target.name} must stay within its 0.75x–2.0x bounds (₹${minSpend.toLocaleString('en-US')}–₹${maxSpend.toLocaleString('en-US')}).`,
      maxFeasibleSpend: maxSpend,
      minFeasibleSpend: minSpend,
      budgets: normalized,
      rebalancedAmount: 0,
      unallocatedSpend: Math.max(0, marketingBudget - currentTotal),
    };
  }

  const diff = roundedReq - normalized[channelId];
  if (diff === 0) {
    return {
      accepted: true,
      reason: null,
      maxFeasibleSpend: maxSpend,
      minFeasibleSpend: minSpend,
      budgets: normalized,
      rebalancedAmount: 0,
      unallocatedSpend: Math.max(0, marketingBudget - currentTotal),
    };
  }

  const unallocated = Math.max(0, Math.round(marketingBudget) - currentTotal);
  const unlockedOthers = channels.filter((ch) => ch.id !== channelId && !lockedChannels[ch.id]);

  if (diff > 0) {
    // Increase: use unallocated funds first, then draw from unlocked donors above min
    const needFromOthers = Math.max(0, diff - unallocated);
    const donors = unlockedOthers.map((ch) => ({
      id: ch.id,
      room: Math.max(0, normalized[ch.id] - getChannelBounds(ch).minSpend),
    }));
    const totalRoom = donors.reduce((s, d) => s + d.room, 0);
    const maxFeasible = Math.min(maxSpend, normalized[channelId] + unallocated + totalRoom);

    if (needFromOthers > totalRoom) {
      return {
        accepted: false,
        reason: `Cannot raise ${target.name} to ₹${roundedReq.toLocaleString('en-US')}: unlocked channels only have ₹${totalRoom.toLocaleString('en-US')} above their minimums (plus ₹${unallocated.toLocaleString('en-US')} unallocated). Maximum feasible value is ₹${maxFeasible.toLocaleString('en-US')}.`,
        maxFeasibleSpend: maxFeasible,
        minFeasibleSpend: minSpend,
        budgets: normalized,
        rebalancedAmount: 0,
        unallocatedSpend: unallocated,
      };
    }

    const next = { ...normalized, [channelId]: roundedReq };
    let remainingToDeduct = needFromOthers;

    if (totalRoom > 0 && needFromOthers > 0) {
      for (const donor of donors) {
        if (donor.room <= 0 || remainingToDeduct <= 0) continue;
        const share = Math.min(donor.room, Math.floor((donor.room / totalRoom) * needFromOthers));
        next[donor.id] -= share;
        donor.room -= share;
        remainingToDeduct -= share;
      }
      for (const donor of donors) {
        if (remainingToDeduct <= 0) break;
        if (donor.room > 0) {
          const trim = Math.min(donor.room, remainingToDeduct);
          next[donor.id] -= trim;
          donor.room -= trim;
          remainingToDeduct -= trim;
        }
      }
    }

    const nextTotal = Object.values(next).reduce((s, v) => s + v, 0);
    return {
      accepted: true,
      reason: null,
      maxFeasibleSpend: maxFeasible,
      minFeasibleSpend: minSpend,
      budgets: next,
      rebalancedAmount: needFromOthers,
      unallocatedSpend: Math.max(0, Math.round(marketingBudget) - nextTotal),
    };
  }

  // Decrease: redistribute released amount up to available budget in proportion to headroom below max
  const released = -diff;
  const next = { ...normalized, [channelId]: roundedReq };
  const budgetAfterDecrease = currentTotal - released;
  const absorbableBudget = Math.max(0, Math.round(marketingBudget) - budgetAfterDecrease);
  const toDistribute = Math.min(released, absorbableBudget);

  const recipients = unlockedOthers.map((ch) => ({
    id: ch.id,
    room: Math.max(0, getChannelBounds(ch).maxSpend - normalized[ch.id]),
  }));
  const totalHeadroom = recipients.reduce((s, r) => s + r.room, 0);
  const actualDistributed = Math.min(toDistribute, totalHeadroom);
  let remainingToAdd = actualDistributed;

  if (totalHeadroom > 0 && actualDistributed > 0) {
    for (const rec of recipients) {
      if (rec.room <= 0 || remainingToAdd <= 0) continue;
      const share = Math.min(rec.room, Math.floor((rec.room / totalHeadroom) * actualDistributed));
      next[rec.id] += share;
      rec.room -= share;
      remainingToAdd -= share;
    }
    for (const rec of recipients) {
      if (remainingToAdd <= 0) break;
      if (rec.room > 0) {
        const add = Math.min(rec.room, remainingToAdd);
        next[rec.id] += add;
        rec.room -= add;
        remainingToAdd -= add;
      }
    }
  }

  const nextTotal = Object.values(next).reduce((s, v) => s + v, 0);
  return {
    accepted: true,
    reason: null,
    maxFeasibleSpend: maxSpend,
    minFeasibleSpend: minSpend,
    budgets: next,
    rebalancedAmount: actualDistributed,
    unallocatedSpend: Math.max(0, Math.round(marketingBudget) - nextTotal),
  };
}

export function computeHaloSensitivity(params: {
  dataset: BenchmarkDataset;
  marketingBudget: number;
  elasticities: Record<string, number>;
  leadCaps?: Record<string, number | null> | null;
  enforceLeadCaps?: boolean;
  haloPoints?: number[];
}): HaloSensitivityRow[] {
  const {
    dataset,
    marketingBudget,
    elasticities,
    leadCaps = null,
    enforceLeadCaps = false,
    haloPoints = [0, 5, 10, 15, 20, 25],
  } = params;

  const histTotalAtt = dataset.channels.reduce((s, c) => s + c.histAttendees, 0);

  return haloPoints.map((haloPct) => {
    const opt = solveOptimalAllocation({
      dataset,
      marketingBudget,
      haloPct,
      elasticities,
      leadCaps,
      enforceLeadCaps,
      roundToRupees: false,
    });

    if (!opt.feasible) {
      return {
        haloPct,
        isHighAssumption: haloPct > BUDGET_CONSTANTS.HALO_SENSITIVITY_MAX_PCT,
        optimalMarketingSpend: 0,
        campaignAttendees: 0,
        upliftVsHistorical: 0,
        sourceGroupSharePct: 0,
        feasible: false,
      };
    }

    const halo = computeHaloDecomposition(dataset.channels, haloPct);
    const { modelCredit } = computePhysicalCohortAttendance(
      dataset.channels,
      opt.allocations,
      elasticities,
      halo
    );
    let sourceCredit = 0;
    for (const ch of dataset.channels) {
      if (ch.haloRole === 'source') {
        sourceCredit += modelCredit[ch.id] ?? 0;
      }
    }

    return {
      haloPct,
      isHighAssumption: haloPct > BUDGET_CONSTANTS.HALO_SENSITIVITY_MAX_PCT,
      optimalMarketingSpend: opt.allocatedSpend,
      campaignAttendees: opt.totalModelCredit,
      upliftVsHistorical: opt.totalModelCredit - histTotalAtt,
      sourceGroupSharePct:
        opt.totalModelCredit > 0 ? (sourceCredit / opt.totalModelCredit) * 100 : 0,
      feasible: true,
    };
  });
}
