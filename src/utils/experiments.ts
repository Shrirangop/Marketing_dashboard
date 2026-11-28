import type {
  CampaignRecordSnapshot,
  ChannelComputed,
  Experiment,
  ExperimentDecision,
  ExperimentDecisionLogEntry,
  ExperimentEvaluation,
  ExperimentKpiKind,
  ExperimentMeasurement,
  ExperimentRecommendation,
  ExecutionTask,
  OperationalAssumptions,
  SimulatorChangeRecord,
  ThresholdDirection,
  UserDecisionAction,
} from '../types/growth';

const BOUNDARY_EPS = 1e-9;

export function validateThresholds(
  direction: ThresholdDirection,
  scaleThreshold: number,
  stopBoundary: number
): { valid: boolean; reason: string | null } {
  if (!Number.isFinite(scaleThreshold) || !Number.isFinite(stopBoundary)) {
    return { valid: false, reason: 'Thresholds must be valid finite numbers.' };
  }
  if (direction === 'higher_is_better') {
    if (scaleThreshold <= stopBoundary) {
      return {
        valid: false,
        reason: 'For higher-is-better KPIs, Scale threshold must be strictly greater than Stop boundary.',
      };
    }
  } else {
    if (scaleThreshold >= stopBoundary) {
      return {
        valid: false,
        reason: 'For lower-is-better KPIs, Scale threshold must be strictly less than Stop boundary.',
      };
    }
  }
  return { valid: true, reason: null };
}

export function formatThresholdCriteria(
  direction: ThresholdDirection,
  scaleThreshold: number,
  stopBoundary: number,
  unit: string
): { scaleCriteria: string; stopCriteria: string } {
  const u = unit ? (unit === '%' ? '%' : ` ${unit}`) : '';
  if (direction === 'higher_is_better') {
    return {
      scaleCriteria: `Scale >= ${scaleThreshold}${u}`,
      stopCriteria: `Modify ${stopBoundary} to <${scaleThreshold}${u} · Stop < ${stopBoundary}${u}`,
    };
  }
  return {
    scaleCriteria: `Scale <= ${scaleThreshold}${u}`,
    stopCriteria: `Modify >${scaleThreshold} to ${stopBoundary}${u} · Stop > ${stopBoundary}${u}`,
  };
}

export function classifyKpi(
  kpiValue: number,
  direction: ThresholdDirection,
  scaleThreshold: number,
  stopBoundary: number
): 'Scale' | 'Modify' | 'Stop' {
  if (direction === 'higher_is_better') {
    if (kpiValue >= scaleThreshold - BOUNDARY_EPS) return 'Scale';
    if (kpiValue >= stopBoundary - BOUNDARY_EPS) return 'Modify';
    return 'Stop';
  }
  if (kpiValue <= scaleThreshold + BOUNDARY_EPS) return 'Scale';
  if (kpiValue <= stopBoundary + BOUNDARY_EPS) return 'Modify';
  return 'Stop';
}

export function formatKpiDisplay(value: number | null, unit: string): string {
  if (value === null || !Number.isFinite(value)) return 'Unavailable';
  const rounded = Math.abs(value - Math.round(value)) < 1e-6 ? Math.round(value).toString() : value.toFixed(1);
  if (!unit) return rounded;
  return unit === '%' ? `${rounded}%` : `${rounded} ${unit}`;
}

export function getSuggestedActionForExperiment(
  kind: ExperimentKpiKind,
  recommendation: ExperimentRecommendation
): string {
  if (recommendation === 'Scale') {
    switch (kind) {
      case 'budget_optimisation':
        return 'Maintain allocation direction within 0.75x–2.0x guardrails and monitor marginal efficiency.';
      case 'early_launch':
        return 'Expand early-launch outreach across active College Partnerships and Student Referrals pipelines.';
      case 'volunteers':
        return 'Scale active volunteer onboarding within Campus Ambassadors lead cap.';
      case 'gate_verification':
        return 'Lock pre-verification & scanner stress-test protocol for event day.';
      case 'waitlist_hygiene':
        return 'Continue weekly automated waitlist clearance up to final cutoff.';
      case 'creative_refresh':
        return 'Roll winning creative variation across Paid Social bursts while monitoring fatigue.';
      default:
        return 'Scale experiment rollout and document verified outcome.';
    }
  }

  switch (kind) {
    case 'budget_optimisation':
      return 'Investigate acquisition efficiency, model assumptions and channel execution; review allocation within fixed bounds.';
    case 'early_launch':
      return 'Review inactive college partners and prioritise stronger early-launch pipelines.';
    case 'volunteers':
      return 'Investigate duplication and productivity, improve volunteer onboarding materials, and reconsider expansion.';
    case 'gate_verification':
      return 'Investigate gate denials, pre-verification flow and manual override workflow.';
    case 'waitlist_hygiene':
      return 'Investigate stale eligible registrations and clearance bottlenecks; communicate rejection reasons.';
    case 'creative_refresh':
      return 'Refresh Paid Social creative, review targeting or retest rather than stopping the entire channel.';
    default:
      return 'Investigate underlying cohort execution and review corrective options before scaling.';
  }
}

export function getScenarioModelledMarginalReturn(
  channels: ChannelComputed[],
  channelId?: string
): number | null {
  if (!channels.length) return null;
  if (channelId) {
    const ch = channels.find((c) => c.id === channelId);
    return ch && Number.isFinite(ch.marginalReturnPer1k) && ch.marginalReturnPer1k > 0
      ? ch.marginalReturnPer1k
      : null;
  }
  const totalSpend = channels.reduce((s, c) => s + c.currentSpend, 0);
  if (totalSpend <= 0) return null;
  const weighted = channels.reduce(
    (s, c) => s + c.marginalReturnPer1k * c.currentSpend,
    0
  );
  const avg = weighted / totalSpend;
  return Number.isFinite(avg) && avg > 0 ? avg : null;
}

export function resolveExperimentWithCampaignRecords(
  experiment: Experiment,
  campaignRecords: CampaignRecordSnapshot[] = []
): Experiment {
  if (experiment.measurement.dataOrigin === 'manual') {
    return experiment;
  }
  const match = campaignRecords.find(
    (rec) => rec.datasetId === experiment.datasetId && rec.experimentKind === experiment.kind
  );
  if (!match) return experiment;

  return {
    ...experiment,
    measurement: {
      ...experiment.measurement,
      ...match.fields,
      period: match.period || experiment.measurement.period,
      source: match.source || 'Campaign records',
      dataOrigin: 'campaign_records',
      isSimulated: Boolean(match.fields.isSimulated),
      recordedAt: match.updatedAt,
    },
  };
}

function isNonNegFinite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

function isPosFinite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

function isAnyFinite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function hasAnyMeasurementInput(exp: Experiment): boolean {
  const m = exp.measurement;
  if (m.useDirectKpi && m.directKpiValue !== null && m.directKpiValue !== undefined) return true;
  switch (exp.kind) {
    case 'budget_optimisation':
      return (
        m.incrementalSpend !== null ||
        m.incrementalAttendees !== null ||
        m.observedMarginalReturnPer1k !== null ||
        m.modelledMarginalReturnPer1k !== null
      );
    case 'early_launch':
      return (
        m.controlLeads !== null ||
        m.controlRegistrations !== null ||
        m.testLeads !== null ||
        m.testRegistrations !== null
      );
    case 'volunteers':
      return (
        m.activeVolunteers !== null ||
        m.netIncrementalLeads !== null ||
        m.grossVolunteerLeads !== null ||
        m.duplicateVolunteerLeads !== null
      );
    case 'gate_verification':
      return (
        m.baselineConfirmedPop !== null ||
        m.baselineFinalFailed !== null ||
        m.testConfirmedPop !== null ||
        m.testFinalFailed !== null
      );
    case 'waitlist_hygiene':
      return m.eligibleWaitlisted !== null || m.recoveredConfirmed !== null;
    case 'creative_refresh':
      return (
        m.controlSpend !== null ||
        m.controlAttributedLeads !== null ||
        m.testSpend !== null ||
        m.testAttributedLeads !== null
      );
    case 'manual_numeric':
      return m.customNumericValue !== null;
    case 'ratio':
      return m.customNumerator !== null || m.customDenominator !== null;
    case 'relative_uplift':
      return (
        m.customControlNumerator !== null ||
        m.customControlDenominator !== null ||
        m.customTestNumerator !== null ||
        m.customTestDenominator !== null
      );
    case 'count_per_unit':
      return m.customCount !== null || m.customUnits !== null;
    default:
      return false;
  }
}

function extractSecondaryMetrics(m: ExperimentMeasurement, exp: Experiment): { label: string; value: string }[] {
  const list: { label: string; value: string }[] = [];
  const sec = m.secondaryIndicators ?? {};

  if (isAnyFinite(sec.costPerRegistration)) {
    list.push({ label: 'Cost per registration', value: `₹${sec.costPerRegistration.toFixed(0)}` });
  }
  if (isAnyFinite(sec.activeCollegePartners)) {
    list.push({ label: 'Active college partners', value: `${sec.activeCollegePartners}` });
  }
  if (isAnyFinite(sec.registrationPacePerDay)) {
    list.push({ label: 'Registration pace', value: `${sec.registrationPacePerDay.toFixed(1)}/day` });
  }
  if (exp.kind === 'volunteers') {
    if (isPosFinite(m.activeVolunteers)) {
      list.push({ label: 'Active volunteer count', value: `${m.activeVolunteers}` });
    }
    if (
      m.volunteerInputMode === 'gross_and_duplicates' &&
      isPosFinite(m.grossVolunteerLeads) &&
      isNonNegFinite(m.duplicateVolunteerLeads)
    ) {
      const share = (100 * m.duplicateVolunteerLeads) / m.grossVolunteerLeads;
      list.push({ label: 'Duplicate share', value: `${share.toFixed(1)}%` });
    } else if (isPosFinite(m.grossVolunteerLeads) && isNonNegFinite(m.netIncrementalLeads)) {
      const dup = m.grossVolunteerLeads - m.netIncrementalLeads;
      if (dup >= 0) {
        const share = (100 * dup) / m.grossVolunteerLeads;
        list.push({ label: 'Duplicate share', value: `${share.toFixed(1)}%` });
      }
    }
  }
  if (isAnyFinite(sec.verificationCompletionPct)) {
    list.push({ label: 'Verification completion', value: `${sec.verificationCompletionPct.toFixed(1)}%` });
  }
  if (isAnyFinite(sec.deniedScanClusters)) {
    list.push({ label: 'Denied-scan clusters', value: `${sec.deniedScanClusters}` });
  }
  if (isAnyFinite(sec.subsequentVerifiedShowUps)) {
    list.push({
      label: 'Subsequent verified show-ups',
      value: `${sec.subsequentVerifiedShowUps}`,
    });
  }
  if (isAnyFinite(sec.unresolvedOlderThan7Days)) {
    list.push({ label: 'Unresolved >7 days', value: `${sec.unresolvedOlderThan7Days}` });
  }
  if (isAnyFinite(sec.ctrPct)) {
    list.push({ label: 'CTR (diagnostic)', value: `${sec.ctrPct.toFixed(2)}%` });
  }
  if (sec.customSecondaryLabel && sec.customSecondaryValue) {
    list.push({ label: sec.customSecondaryLabel, value: sec.customSecondaryValue });
  }
  return list;
}

export function evaluateExperiment(
  experiment: Experiment,
  options?: { simulatorChannels?: ChannelComputed[] }
): ExperimentEvaluation {
  const m = experiment.measurement;
  const thresholdValidation = validateThresholds(
    experiment.direction,
    experiment.scaleThreshold,
    experiment.stopBoundary
  );

  if (experiment.unavailableReason) {
    return {
      kpiValue: null,
      provisionalKpiValue: null,
      recommendation: 'Insufficient evidence',
      reason: experiment.unavailableReason,
      formulaText: experiment.baselineDefinition,
      inputsSummary: [],
      insufficientReasons: [experiment.unavailableReason],
      observedSampleCount: null,
      secondaryMetrics: extractSecondaryMetrics(m, experiment),
      suggestedAction: getSuggestedActionForExperiment(experiment.kind, 'Insufficient evidence'),
    };
  }

  if (!thresholdValidation.valid) {
    return {
      kpiValue: null,
      provisionalKpiValue: null,
      recommendation: 'Insufficient evidence',
      reason: thresholdValidation.reason ?? 'Invalid thresholds.',
      formulaText: experiment.baselineDefinition,
      inputsSummary: [],
      insufficientReasons: [thresholdValidation.reason ?? 'Invalid thresholds.'],
      observedSampleCount: null,
      secondaryMetrics: extractSecondaryMetrics(m, experiment),
      suggestedAction: getSuggestedActionForExperiment(experiment.kind, 'Insufficient evidence'),
    };
  }

  if (!hasAnyMeasurementInput(experiment)) {
    return {
      kpiValue: null,
      provisionalKpiValue: null,
      recommendation: 'Not evaluated',
      reason: 'No measurement observations recorded yet.',
      formulaText: experiment.baselineDefinition,
      inputsSummary: [],
      insufficientReasons: [],
      observedSampleCount: null,
      secondaryMetrics: extractSecondaryMetrics(m, experiment),
      suggestedAction: getSuggestedActionForExperiment(experiment.kind, 'Not evaluated'),
    };
  }

  let kpiValue: number | null = null;
  let observedSampleCount: number | null = null;
  let formulaText = '';
  const inputsSummary: string[] = [];
  const insufficientReasons: string[] = [];

  if (m.useDirectKpi) {
    formulaText = `Manual direct KPI (${m.directKpiDefinition || 'labelled definition'})`;
    if (!isAnyFinite(m.directKpiValue)) {
      insufficientReasons.push('Direct KPI value is missing.');
    } else {
      kpiValue = m.directKpiValue;
      inputsSummary.push(`Direct KPI: ${kpiValue}`);
    }
    if (!m.directKpiDefinition?.trim()) {
      insufficientReasons.push('Manual direct KPI requires a documented definition.');
    }
    if (!m.source?.trim()) {
      insufficientReasons.push('Manual direct KPI requires a documented data source.');
    }
    observedSampleCount = isNonNegFinite(m.directSampleCount) ? m.directSampleCount : null;
  } else {
    switch (experiment.kind) {
      case 'budget_optimisation': {
        formulaText = '100 × observed marginal attendees per ₹1k / modelled marginal attendees per ₹1k';
        const modelled =
          m.modelledMarginalReturnPer1k ??
          getScenarioModelledMarginalReturn(options?.simulatorChannels ?? [], m.budgetChannelId);
        let observed: number | null = null;

        if (m.budgetInputMode === 'direct_return') {
          if (!isAnyFinite(m.observedMarginalReturnPer1k)) {
            insufficientReasons.push('Observed marginal return (att/₹1,000) is missing.');
          } else {
            observed = m.observedMarginalReturnPer1k;
            inputsSummary.push(`Observed return: ${observed.toFixed(2)} att/₹1k`);
          }
          if (isPosFinite(m.incrementalSpend)) {
            observedSampleCount = m.incrementalSpend / 1000;
          }
        } else {
          if (!isPosFinite(m.incrementalSpend)) {
            insufficientReasons.push('Incremental spend must be positive (> ₹0).');
          }
          if (!isAnyFinite(m.incrementalAttendees)) {
            insufficientReasons.push('Incremental verified registered attendees count is missing.');
          }
          if (isPosFinite(m.incrementalSpend) && isAnyFinite(m.incrementalAttendees)) {
            observed = (1000 * m.incrementalAttendees) / m.incrementalSpend;
            observedSampleCount = m.incrementalSpend / 1000;
            inputsSummary.push(
              `ΔSpend: ₹${m.incrementalSpend.toLocaleString('en-US')}`,
              `ΔAttendees: ${m.incrementalAttendees}`,
              `Observed return: ${observed.toFixed(2)} att/₹1k`
            );
          }
        }

        if (!isPosFinite(modelled)) {
          insufficientReasons.push('Modelled marginal return must be positive (> 0).');
        } else {
          inputsSummary.push(`Modelled return: ${modelled.toFixed(2)} att/₹1k`);
        }

        if (observed !== null && isPosFinite(modelled)) {
          kpiValue = (100 * observed) / modelled;
        }
        break;
      }

      case 'early_launch': {
        formulaText = '100 × (test registration rate / control registration rate − 1)';
        if (!isPosFinite(m.controlLeads) || !isPosFinite(m.testLeads)) {
          insufficientReasons.push('Both control and test eligible lead denominators must be positive.');
        }
        if (!isNonNegFinite(m.controlRegistrations) || !isNonNegFinite(m.testRegistrations)) {
          insufficientReasons.push('Control and test registration counts are required (non-negative).');
        }
        if (
          isPosFinite(m.controlLeads) &&
          isNonNegFinite(m.controlRegistrations) &&
          m.controlRegistrations > m.controlLeads
        ) {
          insufficientReasons.push('Control registrations cannot exceed control eligible leads.');
        }
        if (
          isPosFinite(m.testLeads) &&
          isNonNegFinite(m.testRegistrations) &&
          m.testRegistrations > m.testLeads
        ) {
          insufficientReasons.push('Test registrations cannot exceed test eligible leads.');
        }
        if (isNonNegFinite(m.controlRegistrations) && m.controlRegistrations === 0) {
          insufficientReasons.push('Control registration rate is zero; relative uplift is undefined.');
        }
        if (isPosFinite(m.testLeads)) {
          observedSampleCount = m.testLeads;
        }
        if (
          insufficientReasons.length === 0 &&
          isPosFinite(m.controlLeads) &&
          isPosFinite(m.testLeads) &&
          isPosFinite(m.controlRegistrations) &&
          isNonNegFinite(m.testRegistrations)
        ) {
          kpiValue =
            (100 * (m.testRegistrations * m.controlLeads - m.controlRegistrations * m.testLeads)) /
            (m.controlRegistrations * m.testLeads);
          inputsSummary.push(
            `Control: ${m.controlRegistrations}/${m.controlLeads} (${((100 * m.controlRegistrations) / m.controlLeads).toFixed(1)}%)`,
            `Test: ${m.testRegistrations}/${m.testLeads} (${((100 * m.testRegistrations) / m.testLeads).toFixed(1)}%)`
          );
        }
        break;
      }

      case 'volunteers': {
        formulaText = 'net incremental unique leads / active volunteers';
        if (!isPosFinite(m.activeVolunteers)) {
          insufficientReasons.push('Active volunteer count must be positive (> 0).');
        } else {
          observedSampleCount = m.activeVolunteers;
        }

        let netLeads: number | null = null;
        if (m.volunteerInputMode === 'gross_and_duplicates') {
          if (!isNonNegFinite(m.grossVolunteerLeads) || !isNonNegFinite(m.duplicateVolunteerLeads)) {
            insufficientReasons.push('Gross leads and duplicate leads are required.');
          } else if (m.duplicateVolunteerLeads > m.grossVolunteerLeads) {
            insufficientReasons.push('Duplicate leads cannot exceed gross leads.');
          } else {
            netLeads = m.grossVolunteerLeads - m.duplicateVolunteerLeads;
            inputsSummary.push(
              `Gross: ${m.grossVolunteerLeads}`,
              `Duplicates: ${m.duplicateVolunteerLeads}`,
              `Net unique: ${netLeads}`
            );
          }
        } else {
          if (!isNonNegFinite(m.netIncrementalLeads)) {
            insufficientReasons.push('Net incremental unique leads must be non-negative.');
          } else if (
            isNonNegFinite(m.grossVolunteerLeads) &&
            m.netIncrementalLeads > m.grossVolunteerLeads
          ) {
            insufficientReasons.push('Net unique leads cannot exceed gross leads.');
          } else {
            netLeads = m.netIncrementalLeads;
            inputsSummary.push(`Net unique leads: ${netLeads}`);
          }
        }

        if (isPosFinite(m.activeVolunteers) && netLeads !== null) {
          kpiValue = netLeads / m.activeVolunteers;
          inputsSummary.push(`Active volunteers: ${m.activeVolunteers}`);
        }
        break;
      }

      case 'gate_verification': {
        formulaText = '100 × (baseline failure rate − test failure rate) / baseline failure rate';
        if (!isPosFinite(m.baselineConfirmedPop) || !isPosFinite(m.testConfirmedPop)) {
          insufficientReasons.push('Baseline and test confirmed external populations must be positive.');
        }
        if (!isNonNegFinite(m.baselineFinalFailed) || !isNonNegFinite(m.testFinalFailed)) {
          insufficientReasons.push('Baseline and test final gate-failure counts are required.');
        }
        if (
          isPosFinite(m.baselineConfirmedPop) &&
          isNonNegFinite(m.baselineFinalFailed) &&
          m.baselineFinalFailed > m.baselineConfirmedPop
        ) {
          insufficientReasons.push('Baseline final failures cannot exceed baseline confirmed population.');
        }
        if (
          isPosFinite(m.testConfirmedPop) &&
          isNonNegFinite(m.testFinalFailed) &&
          m.testFinalFailed > m.testConfirmedPop
        ) {
          insufficientReasons.push('Test final failures cannot exceed test confirmed population.');
        }
        if (isNonNegFinite(m.baselineFinalFailed) && m.baselineFinalFailed === 0) {
          insufficientReasons.push('Baseline failure rate is zero; relative reduction is undefined.');
        }
        if (isPosFinite(m.testConfirmedPop)) {
          observedSampleCount = m.testConfirmedPop;
        }
        if (
          insufficientReasons.length === 0 &&
          isPosFinite(m.baselineConfirmedPop) &&
          isPosFinite(m.testConfirmedPop) &&
          isPosFinite(m.baselineFinalFailed) &&
          isNonNegFinite(m.testFinalFailed)
        ) {
          kpiValue =
            (100 *
              (m.baselineFinalFailed * m.testConfirmedPop -
                m.testFinalFailed * m.baselineConfirmedPop)) /
            (m.baselineFinalFailed * m.testConfirmedPop);
          inputsSummary.push(
            `Baseline loss: ${m.baselineFinalFailed}/${m.baselineConfirmedPop} (${((100 * m.baselineFinalFailed) / m.baselineConfirmedPop).toFixed(2)}%)`,
            `Test loss: ${m.testFinalFailed}/${m.testConfirmedPop} (${((100 * m.testFinalFailed) / m.testConfirmedPop).toFixed(2)}%)`
          );
        }
        break;
      }

      case 'waitlist_hygiene': {
        formulaText = '100 × eligible waitlisted recovered to confirmed / eligible waitlisted';
        if (m.eligibilityKnown === false) {
          insufficientReasons.push('Waitlist eligibility is marked unknown.');
        }
        if (!isPosFinite(m.eligibleWaitlisted)) {
          insufficientReasons.push('Eligible waitlisted denominator must be positive (> 0).');
        } else {
          observedSampleCount = m.eligibleWaitlisted;
        }
        if (!isNonNegFinite(m.recoveredConfirmed)) {
          insufficientReasons.push('Recovered-to-confirmed count must be non-negative.');
        }
        if (
          isPosFinite(m.eligibleWaitlisted) &&
          isNonNegFinite(m.recoveredConfirmed) &&
          m.recoveredConfirmed > m.eligibleWaitlisted
        ) {
          insufficientReasons.push('Recovered count cannot exceed eligible waitlisted cohort.');
        }
        if (
          insufficientReasons.length === 0 &&
          isPosFinite(m.eligibleWaitlisted) &&
          isNonNegFinite(m.recoveredConfirmed)
        ) {
          kpiValue = (100 * m.recoveredConfirmed) / m.eligibleWaitlisted;
          inputsSummary.push(
            `Recovered: ${m.recoveredConfirmed}/${m.eligibleWaitlisted} eligible`
          );
        }
        break;
      }

      case 'creative_refresh': {
        formulaText = '100 × (test leads per ₹ / control leads per ₹ − 1)';
        if (!isPosFinite(m.controlSpend) || !isPosFinite(m.testSpend)) {
          insufficientReasons.push('Control and test attributable spend must both be positive.');
        }
        if (!isNonNegFinite(m.controlAttributedLeads) || !isNonNegFinite(m.testAttributedLeads)) {
          insufficientReasons.push('Control and test attributed unique lead counts are required.');
        }
        if (isNonNegFinite(m.controlAttributedLeads) && m.controlAttributedLeads === 0) {
          insufficientReasons.push('Control acquisition efficiency is zero; relative uplift is undefined.');
        }
        if (isNonNegFinite(m.testAttributedLeads)) {
          observedSampleCount = m.testAttributedLeads;
        }
        if (
          insufficientReasons.length === 0 &&
          isPosFinite(m.controlSpend) &&
          isPosFinite(m.testSpend) &&
          isPosFinite(m.controlAttributedLeads) &&
          isNonNegFinite(m.testAttributedLeads)
        ) {
          kpiValue =
            (100 *
              (m.testAttributedLeads * m.controlSpend -
                m.controlAttributedLeads * m.testSpend)) /
            (m.controlAttributedLeads * m.testSpend);
          inputsSummary.push(
            `Control: ${m.controlAttributedLeads} leads / ₹${m.controlSpend.toLocaleString('en-US')}`,
            `Test: ${m.testAttributedLeads} leads / ₹${m.testSpend.toLocaleString('en-US')}`
          );
        }
        break;
      }

      case 'manual_numeric': {
        formulaText = `Manual numeric KPI (${experiment.kpiUnit || 'units'})`;
        if (!isAnyFinite(m.customNumericValue)) {
          insufficientReasons.push('Numeric KPI value is missing.');
        } else {
          kpiValue = m.customNumericValue;
          inputsSummary.push(`Observed value: ${kpiValue}`);
        }
        observedSampleCount = isNonNegFinite(m.customSampleCount) ? m.customSampleCount : null;
        break;
      }

      case 'ratio': {
        const mult = m.customRatioAsPercent !== false ? 100 : 1;
        formulaText =
          m.customRatioAsPercent !== false
            ? '100 × numerator / denominator'
            : 'numerator / denominator';
        if (!isAnyFinite(m.customNumerator)) {
          insufficientReasons.push('Numerator is missing.');
        }
        if (!isPosFinite(m.customDenominator)) {
          insufficientReasons.push('Denominator must be positive (> 0).');
        } else {
          observedSampleCount = m.customDenominator;
        }
        if (isAnyFinite(m.customNumerator) && isPosFinite(m.customDenominator)) {
          kpiValue = (mult * m.customNumerator) / m.customDenominator;
          inputsSummary.push(`${m.customNumerator} / ${m.customDenominator}`);
        }
        break;
      }

      case 'relative_uplift': {
        formulaText = '100 × (test rate / control rate − 1)';
        if (!isPosFinite(m.customControlDenominator) || !isPosFinite(m.customTestDenominator)) {
          insufficientReasons.push('Control and test denominators must be positive (> 0).');
        }
        if (!isPosFinite(m.customControlNumerator)) {
          insufficientReasons.push('Control numerator must be positive for nonzero baseline rate.');
        }
        if (!isNonNegFinite(m.customTestNumerator)) {
          insufficientReasons.push('Test numerator must be non-negative.');
        }
        if (isPosFinite(m.customTestDenominator)) {
          observedSampleCount = m.customTestDenominator;
        }
        if (
          insufficientReasons.length === 0 &&
          isPosFinite(m.customControlNumerator) &&
          isPosFinite(m.customControlDenominator) &&
          isNonNegFinite(m.customTestNumerator) &&
          isPosFinite(m.customTestDenominator)
        ) {
          kpiValue =
            (100 *
              (m.customTestNumerator * m.customControlDenominator -
                m.customControlNumerator * m.customTestDenominator)) /
            (m.customControlNumerator * m.customTestDenominator);
          inputsSummary.push(
            `Control: ${m.customControlNumerator}/${m.customControlDenominator}`,
            `Test: ${m.customTestNumerator}/${m.customTestDenominator}`
          );
        }
        break;
      }

      case 'count_per_unit': {
        formulaText = 'count / units';
        if (!isNonNegFinite(m.customCount)) {
          insufficientReasons.push('Observed count must be non-negative.');
        }
        if (!isPosFinite(m.customUnits)) {
          insufficientReasons.push('Unit denominator must be positive (> 0).');
        } else {
          observedSampleCount = m.customUnits;
        }
        if (isNonNegFinite(m.customCount) && isPosFinite(m.customUnits)) {
          kpiValue = m.customCount / m.customUnits;
          inputsSummary.push(`${m.customCount} across ${m.customUnits} units`);
        }
        break;
      }
    }
  }

  // Evidence controls: comparison credibility, maturity confirmation, minimum sample size
  if (!m.comparisonCredible) {
    insufficientReasons.push('Comparison cohort/baseline not marked credible.');
  }
  if (!m.maturityConfirmed) {
    insufficientReasons.push('Observation maturity has not been confirmed.');
  }
  if (
    isPosFinite(experiment.minSampleSize) &&
    (observedSampleCount === null || observedSampleCount < experiment.minSampleSize)
  ) {
    const obsLabel = observedSampleCount === null ? 'unavailable' : `${observedSampleCount}`;
    insufficientReasons.push(
      `Observed sample (${obsLabel} ${experiment.minSampleUnit}) is below configured minimum (${experiment.minSampleSize}).`
    );
  }

  const secondaryMetrics = extractSecondaryMetrics(m, experiment);

  if (insufficientReasons.length > 0 || kpiValue === null) {
    return {
      kpiValue: null,
      provisionalKpiValue: kpiValue,
      recommendation: 'Insufficient evidence',
      reason: insufficientReasons.join(' '),
      formulaText,
      inputsSummary,
      insufficientReasons,
      observedSampleCount,
      secondaryMetrics,
      suggestedAction: getSuggestedActionForExperiment(experiment.kind, 'Insufficient evidence'),
    };
  }

  const recommendation = classifyKpi(
    kpiValue,
    experiment.direction,
    experiment.scaleThreshold,
    experiment.stopBoundary
  );

  const u = experiment.kpiUnit === '%' ? '%' : experiment.kpiUnit ? ` ${experiment.kpiUnit}` : '';
  const dirLabel =
    experiment.direction === 'higher_is_better'
      ? `Scale >= ${experiment.scaleThreshold}${u}, Modify >= ${experiment.stopBoundary}${u}`
      : `Scale <= ${experiment.scaleThreshold}${u}, Modify <= ${experiment.stopBoundary}${u}`;

  return {
    kpiValue,
    provisionalKpiValue: kpiValue,
    recommendation,
    reason: `Calculated KPI ${formatKpiDisplay(kpiValue, experiment.kpiUnit)} classified as ${recommendation} (${dirLabel}).`,
    formulaText,
    inputsSummary,
    insufficientReasons: [],
    observedSampleCount,
    secondaryMetrics,
    suggestedAction: getSuggestedActionForExperiment(experiment.kind, recommendation),
  };
}

export function buildDecisionLogEntry(params: {
  experiment: Experiment;
  evaluation: ExperimentEvaluation;
  userDecision: UserDecisionAction | null;
  rationale: string;
  timestamp?: string;
  linkedTaskId?: string;
  simulatorChange?: string;
}): ExperimentDecisionLogEntry {
  const { experiment, evaluation, userDecision, rationale } = params;
  return {
    id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: params.timestamp ?? new Date().toISOString(),
    kpiValue: evaluation.kpiValue,
    kpiUnit: experiment.kpiUnit,
    scaleThreshold: experiment.scaleThreshold,
    stopBoundary: experiment.stopBoundary,
    direction: experiment.direction,
    evidenceSource: experiment.measurement.source || 'Manual entry',
    isSimulated: experiment.measurement.isSimulated,
    recommendation: evaluation.recommendation,
    userDecision,
    rationale,
    linkedTaskId: params.linkedTaskId,
    simulatorChange: params.simulatorChange,
  };
}

export function recordExperimentDecision(params: {
  experiment: Experiment;
  evaluation: ExperimentEvaluation;
  action: UserDecisionAction;
  rationale: string;
  decidedBy?: string;
  timestamp?: string;
}): Experiment {
  const timestamp = params.timestamp ?? new Date().toISOString();
  const overrides =
    params.evaluation.recommendation !== 'Not evaluated' &&
    params.evaluation.recommendation !== 'Insufficient evidence' &&
    params.action !== params.evaluation.recommendation;

  const latestDecision: ExperimentDecision = {
    action: params.action,
    overridesRecommendation: overrides,
    recommendedAtDecision: params.evaluation.recommendation,
    rationale: params.rationale.trim(),
    decidedAt: timestamp,
    decidedBy: params.decidedBy ?? params.experiment.owner ?? 'Growth Lead',
  };

  const logEntry = buildDecisionLogEntry({
    experiment: params.experiment,
    evaluation: params.evaluation,
    userDecision: params.action,
    rationale: params.rationale.trim(),
    timestamp,
  });

  return {
    ...params.experiment,
    latestDecision,
    decisionLog: [logEntry, ...params.experiment.decisionLog],
  };
}

export function buildPrefilledTaskDraft(
  experiment: Experiment,
  evaluation: ExperimentEvaluation
): Omit<ExecutionTask, 'id'> {
  const simPrefix = experiment.measurement.isSimulated ? '[Simulated evidence] ' : '';
  const kpiContext =
    evaluation.kpiValue !== null
      ? `Observed ${formatKpiDisplay(evaluation.kpiValue, experiment.kpiUnit)} (${evaluation.recommendation})`
      : evaluation.recommendation;

  return {
    title: `${experiment.name}: ${evaluation.suggestedAction}`,
    owner: experiment.owner || 'Growth Lead',
    dueDate: experiment.reviewDate || experiment.endDate || '2026-02-20',
    campaign: experiment.linkedChannels || 'Operations',
    status: 'To Do',
    impactNotes: `${simPrefix}${experiment.id} · ${kpiContext}. Target: ${experiment.scaleCriteria}.`,
    linkedExperimentId: experiment.id,
    isSimulatedSource: experiment.measurement.isSimulated,
  };
}

export interface SimulatorProposal {
  supported: boolean;
  reason: string | null;
  targetScenario: string;
  parameterLabel: string;
  previousValueLabel: string;
  proposedValueLabel: string;
  requiresSimulatedAcknowledgement: boolean;
  sourceLabel: string;
  patchSummary: string;
  applyToAssumptions: (ops: OperationalAssumptions) => OperationalAssumptions;
}

export function proposeSimulatorUpdate(
  experiment: Experiment,
  evaluation: ExperimentEvaluation,
  ops: OperationalAssumptions
): SimulatorProposal {
  const baseFail = (reason: string): SimulatorProposal => ({
    supported: false,
    reason,
    targetScenario: 'Mumbai 2026 Plan',
    parameterLabel: 'None',
    previousValueLabel: '—',
    proposedValueLabel: '—',
    requiresSimulatedAcknowledgement: experiment.measurement.isSimulated,
    sourceLabel: experiment.measurement.source || 'Manual entry',
    patchSummary: '',
    applyToAssumptions: (o) => o,
  });

  if (
    evaluation.kpiValue === null ||
    evaluation.recommendation === 'Insufficient evidence' ||
    evaluation.recommendation === 'Not evaluated'
  ) {
    return baseFail('Cannot apply to simulator while evidence is insufficient or not evaluated.');
  }

  const kpi = evaluation.kpiValue;
  const sourceLabel = `${experiment.measurement.source || 'Manual entry'}${
    experiment.measurement.period ? ` (${experiment.measurement.period})` : ''
  }${experiment.measurement.isSimulated ? ' [Simulated]' : ''}`;

  switch (experiment.kind) {
    case 'budget_optimisation':
      return baseFail(
        'Budget optimisation ratio never automatically modifies elasticities or universal halo.'
      );

    case 'early_launch': {
      if (kpi < 0) {
        return baseFail(
          `Negative uplift (${kpi.toFixed(1)}%) is unsupported for automatic Update 02 assumption updates; review manually.`
        );
      }
      const nextVal = Number(kpi.toFixed(2));
      return {
        supported: true,
        reason: null,
        targetScenario: 'Mumbai 2026 Plan',
        parameterLabel: 'Early-launch registration uplift (%)',
        previousValueLabel: `${ops.earlyLaunch.registrationUpliftPct}%`,
        proposedValueLabel: `${nextVal}%`,
        requiresSimulatedAcknowledgement: experiment.measurement.isSimulated,
        sourceLabel,
        patchSummary: `Early-launch registration uplift: ${ops.earlyLaunch.registrationUpliftPct}% → ${nextVal}%`,
        applyToAssumptions: (prev) => ({
          ...prev,
          preset: 'custom',
          earlyLaunch: {
            enabled: true,
            registrationUpliftPct: nextVal,
          },
        }),
      };
    }

    case 'volunteers': {
      const m = experiment.measurement;
      const hasGrossAndNet =
        isPosFinite(m.activeVolunteers) &&
        isPosFinite(m.grossVolunteerLeads) &&
        ((m.volunteerInputMode === 'gross_and_duplicates' &&
          isNonNegFinite(m.duplicateVolunteerLeads) &&
          m.duplicateVolunteerLeads <= m.grossVolunteerLeads) ||
          (isNonNegFinite(m.netIncrementalLeads) && m.netIncrementalLeads <= m.grossVolunteerLeads));

      if (!hasGrossAndNet) {
        return baseFail(
          'Net leads/volunteer alone cannot determine gross productivity and duplication; provide matching gross and net observations or review manually.'
        );
      }

      const active = m.activeVolunteers!;
      const gross = m.grossVolunteerLeads!;
      const dupCount =
        m.volunteerInputMode === 'gross_and_duplicates'
          ? m.duplicateVolunteerLeads!
          : gross - m.netIncrementalLeads!;
      const grossPerVol = Number((gross / active).toFixed(2));
      const dupPct = Number(((100 * dupCount) / gross).toFixed(2));

      return {
        supported: true,
        reason: null,
        targetScenario: 'Mumbai 2026 Plan',
        parameterLabel: 'Volunteer gross leads/vol & duplicate deduction %',
        previousValueLabel: `${ops.volunteers.grossLeadsPerVolunteer} gross/vol, ${ops.volunteers.duplicateDeductionPct}% dup`,
        proposedValueLabel: `${grossPerVol} gross/vol, ${dupPct}% dup`,
        requiresSimulatedAcknowledgement: experiment.measurement.isSimulated,
        sourceLabel,
        patchSummary: `Volunteer assumptions: ${ops.volunteers.grossLeadsPerVolunteer}→${grossPerVol} gross/vol, ${ops.volunteers.duplicateDeductionPct}%→${dupPct}% dup`,
        applyToAssumptions: (prev) => ({
          ...prev,
          preset: 'custom',
          volunteers: {
            ...prev.volunteers,
            enabled: true,
            grossLeadsPerVolunteer: grossPerVol,
            duplicateDeductionPct: dupPct,
          },
        }),
      };
    }

    case 'gate_verification': {
      if (kpi < 0 || kpi > 100) {
        return baseFail(
          `Gate failure reduction (${kpi.toFixed(1)}%) is outside the valid [0%, 100%] Update 02 range; review manually.`
        );
      }
      const nextVal = Number(kpi.toFixed(2));
      return {
        supported: true,
        reason: null,
        targetScenario: 'Mumbai 2026 Plan',
        parameterLabel: 'Gate failures prevented (%)',
        previousValueLabel: `${ops.gateRecovery.preventionRatePct}%`,
        proposedValueLabel: `${nextVal}%`,
        requiresSimulatedAcknowledgement: experiment.measurement.isSimulated,
        sourceLabel,
        patchSummary: `Gate failures prevented: ${ops.gateRecovery.preventionRatePct}% → ${nextVal}%`,
        applyToAssumptions: (prev) => ({
          ...prev,
          preset: 'custom',
          gateRecovery: {
            enabled: true,
            preventionRatePct: nextVal,
          },
        }),
      };
    }

    case 'waitlist_hygiene': {
      if (kpi < 0 || kpi > 100) {
        return baseFail(
          `Waitlist recovery (${kpi.toFixed(1)}%) is outside the valid [0%, 100%] Update 02 range; review manually.`
        );
      }
      const nextVal = Number(kpi.toFixed(2));
      return {
        supported: true,
        reason: null,
        targetScenario: 'Mumbai 2026 Plan',
        parameterLabel: 'Waitlist recovery rate (%) (does not alter attendance conversion)',
        previousValueLabel: `${ops.waitlistRecovery.recoveryRatePct}%`,
        proposedValueLabel: `${nextVal}%`,
        requiresSimulatedAcknowledgement: experiment.measurement.isSimulated,
        sourceLabel,
        patchSummary: `Waitlist recovery rate: ${ops.waitlistRecovery.recoveryRatePct}% → ${nextVal}%`,
        applyToAssumptions: (prev) => ({
          ...prev,
          preset: 'custom',
          waitlistRecovery: {
            ...prev.waitlistRecovery,
            enabled: true,
            recoveryRatePct: nextVal,
          },
        }),
      };
    }

    case 'creative_refresh': {
      if (kpi < 0) {
        return baseFail(
          `Negative creative uplift (${kpi.toFixed(1)}%) is unsupported for automatic Update 02 assumption updates; review manually.`
        );
      }
      const nextVal = Number(kpi.toFixed(2));
      return {
        supported: true,
        reason: null,
        targetScenario: 'Mumbai 2026 Plan',
        parameterLabel: 'Paid Social direct acquisition uplift (%) (excludes halo credit)',
        previousValueLabel: `${ops.creativeRefresh.paidSocialUpliftPct}%`,
        proposedValueLabel: `${nextVal}%`,
        requiresSimulatedAcknowledgement: experiment.measurement.isSimulated,
        sourceLabel,
        patchSummary: `Paid Social direct uplift: ${ops.creativeRefresh.paidSocialUpliftPct}% → ${nextVal}%`,
        applyToAssumptions: (prev) => ({
          ...prev,
          preset: 'custom',
          creativeRefresh: {
            enabled: true,
            paidSocialUpliftPct: nextVal,
          },
        }),
      };
    }

    default:
      return baseFail('Custom experiments do not map automatically to a simulator parameter.');
  }
}

export function applyConfirmedSimulatorUpdate(params: {
  experiment: Experiment;
  evaluation: ExperimentEvaluation;
  ops: OperationalAssumptions;
  simulatedAcknowledged?: boolean;
  timestamp?: string;
}): {
  applied: boolean;
  reason: string | null;
  nextOps: OperationalAssumptions;
  nextExperiment: Experiment;
  changeRecord: SimulatorChangeRecord | null;
} {
  const proposal = proposeSimulatorUpdate(params.experiment, params.evaluation, params.ops);
  if (!proposal.supported) {
    return {
      applied: false,
      reason: proposal.reason,
      nextOps: params.ops,
      nextExperiment: params.experiment,
      changeRecord: null,
    };
  }
  if (proposal.requiresSimulatedAcknowledgement && !params.simulatedAcknowledged) {
    return {
      applied: false,
      reason: 'Simulated observations require explicit acknowledgement before updating the planning scenario.',
      nextOps: params.ops,
      nextExperiment: params.experiment,
      changeRecord: null,
    };
  }

  const timestamp = params.timestamp ?? new Date().toISOString();
  const nextOps = proposal.applyToAssumptions(params.ops);
  const changeRecord: SimulatorChangeRecord = {
    id: `SIM-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    appliedAt: timestamp,
    scenarioName: proposal.targetScenario,
    parameterLabel: proposal.parameterLabel,
    previousValue: proposal.previousValueLabel,
    newValue: proposal.proposedValueLabel,
    sourceLabel: proposal.sourceLabel,
    isSimulated: params.experiment.measurement.isSimulated,
    experimentId: params.experiment.id,
  };

  const logEntry = buildDecisionLogEntry({
    experiment: params.experiment,
    evaluation: params.evaluation,
    userDecision: params.experiment.latestDecision?.action ?? null,
    rationale: `Applied to ${proposal.targetScenario}: ${proposal.patchSummary}`,
    timestamp,
    simulatorChange: proposal.patchSummary,
  });

  return {
    applied: true,
    reason: null,
    nextOps,
    nextExperiment: {
      ...params.experiment,
      decisionLog: [logEntry, ...params.experiment.decisionLog],
    },
    changeRecord,
  };
}
