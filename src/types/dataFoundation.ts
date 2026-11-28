export type DataProvenance =
  | 'supplied_historical_synthetic'
  | 'imported_workbook'
  | 'simulated_active'
  | 'user_observed';

export interface EventRecord {
  event_name: string;
  history_start: string;
  history_end: string;
  event_starts_at: string;
  event_ends_at: string;
  timezone: string;
  currency: string;
  fictional: boolean | string;
}

export interface TargetRecord {
  effective_at: string;
  identified_external_people_goal: number;
  registration_goal: number;
  unique_external_visitors_goal: number;
  marketing_budget_inr: number;
  target_version: string;
}

export interface CampaignRecord {
  campaign_id: string;
  campaign_name: string;
  channel: string;
  target_audience: string;
  objective: string;
  owner_name: string;
  created_at: string;
  planned_start_at: string;
  planned_end_at: string;
  owner_id: string;
}

export interface DailyMarketingRecord {
  activity_id: string;
  campaign_id: string;
  campaign_name: string;
  owner_name: string;
  activity_date: string;
  impressions: number;
  clicks: number;
  reported_reach: number;
  landing_page_sessions: number;
  registration_starts: number;
  marketing_spend_inr: number;
  platform: string;
  owner_id: string;
}

export interface PersonRecord {
  person_id: string;
  person_name: string;
  person_type: string;
  first_seen_at: string;
  first_touch_source: string;
  first_campaign_name: string;
  first_campaign_id: string | null;
  owner_name: string;
  owner_id: string;
}

export interface EngagementRecord {
  interaction_id: string;
  person_id: string;
  campaign_id: string | null;
  person_name: string;
  campaign_name: string;
  owner_name: string;
  occurred_at: string;
  event_type: string;
  detail: string;
  owner_id: string;
}

export interface RegistrationRecord {
  registration_id: string;
  person_id: string;
  campaign_id: string | null;
  person_name: string;
  campaign_name: string;
  owner_name: string;
  registered_at: string;
  owner_id: string;
}

export interface RegistrationHistoryRecord {
  history_id: string;
  registration_id: string;
  person_id: string;
  campaign_id: string | null;
  person_name: string;
  campaign_name: string;
  owner_name: string;
  effective_at: string;
  status: string;
  owner_id: string;
}

export interface CheckInRecord {
  event_id: string;
  person_id: string;
  registration_id: string | null;
  campaign_id: string | null;
  person_name: string;
  campaign_name: string;
  owner_name: string;
  occurred_at: string;
  result: string;
  verification: string;
  source: string;
  owner_id: string;
}

export type OperationalSheetName =
  | 'Event'
  | 'Targets'
  | 'Campaigns'
  | 'Daily Marketing'
  | 'People'
  | 'Interest and Engagement'
  | 'Registrations'
  | 'Registration History'
  | 'Check-ins';

export interface SheetDeduplicationStat {
  sheet: OperationalSheetName;
  rawCount: number;
  uniqueCount: number;
  duplicatesRemoved: number;
}

export interface ImportIssue {
  severity: 'error' | 'warning';
  sheet: string;
  column?: string;
  row?: number;
  recordId?: string;
  message: string;
}

export interface NormalizedWorkbookDataset {
  datasetId: string;
  eventId: string;
  sourceLabel: string;
  isProtectedOriginal: boolean;
  isReadOnly: boolean;
  provenance: DataProvenance;
  importedAt: string;
  event: EventRecord;
  targets: TargetRecord[];
  campaigns: CampaignRecord[];
  dailyMarketing: DailyMarketingRecord[];
  people: PersonRecord[];
  engagement: EngagementRecord[];
  registrations: RegistrationRecord[];
  registrationHistory: RegistrationHistoryRecord[];
  checkIns: CheckInRecord[];
  deduplicationReport: SheetDeduplicationStat[];
  warnings: ImportIssue[];
  extraSheets: string[];
}

export interface StagedWorkbookImport {
  valid: boolean;
  fileName: string;
  eventName: string;
  historyStart: string;
  historyEnd: string;
  eventStartsAt: string;
  eventEndsAt: string;
  timezone: string;
  currency: string;
  campaignCount: number;
  channelCount: number;
  channelNames: string[];
  deduplicationReport: SheetDeduplicationStat[];
  totalDuplicatesRemoved: number;
  warnings: ImportIssue[];
  criticalErrors: ImportIssue[];
  extraSheets: string[];
  stagedDataset: NormalizedWorkbookDataset | null;
}

export type ActiveCampaignStatus = 'Planned' | 'Running' | 'Paused' | 'Completed';

export interface ActiveCampaignMeta extends CampaignRecord {
  status?: ActiveCampaignStatus;
  planned_budget_inr?: number;
  registration_target?: number | null;
  attendance_target?: number | null;
}

export interface ActiveCampaignAggregateRecord {
  campaign_id: string;
  reporting_date: string;
  net_spend_inr: number | null;
  impressions: number | null;
  clicks: number | null;
  reported_reach: number | null;
  new_leads: number | null;
  new_registrations: number | null;
  confirmed_count_eod: number | null;
  new_verified_attendees: number | null;
  provenance: Extract<DataProvenance, 'simulated_active' | 'user_observed'>;
  source_note?: string;
  updated_at: string;
}

export interface ActiveCampaignDataset {
  projectId: string;
  activeEventId: string;
  historicalEventId: string;
  eventName: string;
  eventStartsAt?: string;
  eventEndsAt?: string;
  timezone: string;
  currency: string;
  provenance: Extract<DataProvenance, 'simulated_active' | 'user_observed'>;
  isSimulated: boolean;
  planningReference: {
    marketingEnvelopeInr: number;
    baseTarget: number;
    stretchTarget: number;
    note: string;
  };
  updatedAt: string;
  campaigns: ActiveCampaignMeta[];
  aggregateRecords?: ActiveCampaignAggregateRecord[];
  dailyMarketing: (DailyMarketingRecord & { provenance: DataProvenance })[];
  people: (PersonRecord & { provenance: DataProvenance })[];
  engagement: (EngagementRecord & { provenance: DataProvenance })[];
  registrations: (RegistrationRecord & { provenance: DataProvenance })[];
  registrationHistory: (RegistrationHistoryRecord & { provenance: DataProvenance })[];
  checkIns: (CheckInRecord & { provenance: DataProvenance })[];
}

export interface MetricAvailability<T = number> {
  value: T | null;
  status: 'ok' | 'unavailable';
  reason: string | null;
}

export interface ChannelAnalyticsBreakdown {
  channelId: string;
  channelName: string;
  sourceKey: string;
  campaignIds: string[];
  campaignNames: string[];
  spendInr: number;
  impressions: number;
  clicks: number;
  reportedReach: number;
  landingPageSessions: number;
  registrationStarts: number;
  identifiedExternalPeople: number;
  uniqueRegisteredExternalPeople: number;
  confirmedExternalPeople: number;
  cancelledExternalPeople: number;
  waitlistedExternalPeople: number;
  interestedExternalPeople: number;
  verifiedRegisteredAttendees: number;
  gateLosses: number;
  unresolvedWaitlist: number;
  cpaInr: MetricAvailability<number>;
  leadToRegPct: MetricAvailability<number>;
  regToConfirmPct: MetricAvailability<number>;
  confirmToAttendPct: MetricAvailability<number>;
}

export interface HistoricalSnapshotMetrics {
  datasetId: string;
  eventId: string;
  eventName: string;
  timezone: string;
  currency: string;
  provenance: DataProvenance;
  asOfDate: string;
  activeTarget: TargetRecord | null;
  targetAvailabilityReason: string | null;
  campaignsCount: number;
  channelsCount: number;
  campaignIdentifiedExternalPeople: number;
  totalExternalPeople: number;
  internalOrStaffPeopleExcluded: number;
  uniqueRegisteredExternalPeople: number;
  distinctRegistrationIds: number;
  currentlyConfirmedExternalPeople: number;
  currentlyCancelledExternalPeople: number;
  currentlyWaitlistedExternalPeople: number;
  currentlyInterestedExternalPeople: number;
  everConfirmedExternalPeople: number;
  registeredVerifiedAttendees: number;
  walkInVerifiedAttendees: number;
  totalUniqueExternalAttendees: number;
  reconciledWalkInLabelCount: number;
  inconsistentWalkInCases: number;
  resolvedDeniedThenAdmittedCount: number;
  finalDeniedWithoutAdmittedCount: number;
  netMarketingSpendInr: number;
  reportedImpressions: number;
  reportedClicks: number;
  reportedReachSum: number;
  reportedReachNote: string;
  landingPageSessions: number;
  registrationStarts: number;
  engagementEventsCount: number;
  blendedCpaInr: MetricAvailability<number>;
  leadToRegistrationRatePct: MetricAvailability<number>;
  registrationToConfirmationRatePct: MetricAvailability<number>;
  confirmationToVerifiedAttendanceRatePct: MetricAvailability<number>;
  channels: ChannelAnalyticsBreakdown[];
  warnings: string[];
}

export interface ActiveCampaignSummaryMetrics {
  projectId: string;
  activeEventId: string;
  eventName: string;
  provenance: Extract<DataProvenance, 'simulated_active' | 'user_observed'>;
  isSimulated: boolean;
  asOfDate: string;
  netMarketingSpendInr: number;
  campaignIdentifiedExternalPeople: number;
  uniqueRegisteredExternalPeople: number;
  currentlyConfirmedExternalPeople: number;
  registeredVerifiedAttendees: number;
  walkInVerifiedAttendees: number;
  totalUniqueExternalAttendees: number;
  reportedReachSum: number;
  reportedReachNote: string;
  engagementEventsCount: number;
  planningEnvelopeInr: number;
  baseTarget: number;
  stretchTarget: number;
  channels: ChannelAnalyticsBreakdown[];
  warnings: string[];
}

export interface GranularQueryFilter {
  scope: 'historical' | 'active';
  asOfDate?: string;
  startDate?: string;
  endDate?: string;
  channel?: string;
  campaignId?: string;
  personType?: string;
  eventType?: string;
}

export interface GranularQueryResult {
  scope: 'historical' | 'active';
  provenance: DataProvenance;
  isSimulated: boolean;
  filter: GranularQueryFilter;
  dailyMarketingRows: DailyMarketingRecord[];
  peopleRows: PersonRecord[];
  engagementRows: EngagementRecord[];
  registrationRows: RegistrationRecord[];
  registrationHistoryRows: RegistrationHistoryRecord[];
  checkInRows: CheckInRecord[];
  aggregates: {
    netSpendInr: number;
    impressions: number;
    clicks: number;
    reportedReachSum: number;
    uniquePeopleCount: number;
    uniqueRegistrationsCount: number;
    engagementCount: number;
    verifiedAdmittedPeopleCount: number;
    leadToEngagementRatePct: MetricAvailability<number>;
  };
}

export type EventStage = 'pre_event' | 'during_event' | 'post_event';

export interface RateMetric {
  numerator: number;
  denominator: number;
  value: number | null;
  status: 'ok' | 'unavailable';
  reason: string | null;
}

export interface TargetComparisonRow {
  key: 'identified_people' | 'registrations' | 'attendance' | 'budget';
  label: string;
  target: number;
  actual: number;
  gap: number;
  remaining: number | null;
  attainmentPct: MetricAvailability<number>;
  measurable: boolean;
  note: string | null;
}

export interface HistoricalFunnelStage {
  id: 'leads' | 'registered' | 'confirmed' | 'attended';
  label: string;
  shortLabel: string;
  count: number;
  conversionFromLeadsPct: RateMetric;
  stepConversionPct: RateMetric;
  dropOffFromPrevious: number | null;
  note: string | null;
}

export interface HistoricalLeakageBreakdown {
  totalRegisteredInScope: number;
  campaignAttributedRegistered: number;
  nonCampaignRegistered: number;
  notConfirmedTotal: number;
  cancelled: number;
  waitlisted: number;
  waitlistedOlderThan7Days: number;
  interested: number;
  otherStatus: number;
  otherStatusLabels: Record<string, number>;
  currentlyConfirmed: number;
  confirmedAndVerified: number;
  nonConfirmedVerifiedAttendees: number;
  confirmedWithoutAttendance: number;
  noRecordedAttempt: number;
  unresolvedAttempts: number;
  unresolvedDeniedAttempts: number;
  unresolvedPendingOrOtherAttempts: number;
  resolvedDeniedThenAdmitted: number;
  attendanceOutcomeMeasurable: boolean;
  attendanceOutcomeLabel: string;
}

export interface HistoricalChannelRow {
  channelId: string;
  channelName: string;
  campaignCount: number;
  campaignNames: string[];
  spendInr: number;
  spendSharePct: MetricAvailability<number>;
  impressions: number;
  clicks: number;
  ctrPct: RateMetric;
  identifiedLeads: number;
  registeredPeople: number;
  confirmedPeople: number;
  cancelledPeople: number;
  waitlistedPeople: number;
  waitlistedOlderThan7Days: number;
  interestedPeople: number;
  otherStatusPeople: number;
  verifiedAttendees: number;
  confirmedAndVerifiedAttendees: number;
  nonConfirmedVerifiedAttendees: number;
  attendanceShareOfTotalPct: RateMetric;
  attendanceShareOfCampaignPct: RateMetric;
  cpaInr: RateMetric;
  cplInr: RateMetric;
  cprInr: RateMetric;
  leadToRegPct: RateMetric;
  regToConfirmPct: RateMetric;
  confirmToAttendPct: RateMetric;
  leadToAttendPct: RateMetric;
  noRecordedAttempt: number;
  unresolvedAttempts: number;
}

export interface HistoricalOverviewAnalysis {
  datasetId: string;
  eventName: string;
  provenance: DataProvenance;
  timezone: string;
  currency: string;
  historyStart: string;
  historyEnd: string;
  eventStartDate: string;
  eventEndDate: string;
  asOfDate: string;
  eventStage: EventStage;
  selectedChannel: string | null;
  availableChannels: string[];
  headline: {
    verifiedExternalAttendance: number;
    netMarketingSpendInr: number;
    uniqueRegistrations: number;
    cpaInr: RateMetric;
  };
  supporting: {
    identifiedExternalPeople: number;
    identifiedCampaignLeads: number;
    unlinkedIdentifiedPeople: number;
    currentlyConfirmed: number;
    everConfirmed: number;
    registeredVerifiedAttendees: number;
    walkInVerifiedAttendees: number;
    totalEventVerifiedAttendance: number;
    campaignAttributedVerifiedAttendance: number;
    eventNetSpendInr: number;
    spendSharePct: RateMetric;
    attendanceShareOfTotalPct: RateMetric;
    attendanceShareOfCampaignPct: RateMetric;
    cplInr: RateMetric;
    cprInr: RateMetric;
    impressions: number;
    clicks: number;
    ctrPct: RateMetric;
    leadToRegPct: RateMetric;
    regToConfirmPct: RateMetric;
    confirmToAttendPct: RateMetric;
    leadToAttendPct: RateMetric;
    internalOrStaffExcluded: number;
  };
  targets: {
    activeTarget: TargetRecord | null;
    targetAvailabilityReason: string | null;
    budgetUtilisationPct: RateMetric;
    budgetRemainingInr: number | null;
    comparisons: TargetComparisonRow[];
  };
  funnelStages: HistoricalFunnelStage[];
  leakage: HistoricalLeakageBreakdown;
  channels: HistoricalChannelRow[];
  reconciliationNotes: string[];
}

export type TrendMetricKey =
  | 'spend'
  | 'leads'
  | 'registrations'
  | 'confirmations'
  | 'attendance'
  | 'ctr'
  | 'cpr';

export type TrendGranularity = 'daily' | 'weekly';
export type TrendSeriesMode = 'period' | 'cumulative';

export interface HistoricalTrendPoint {
  key: string;
  label: string;
  startDate: string;
  endDate: string;
  isPartial: boolean;
  value: number | null;
  numerator: number;
  denominator: number;
  status: 'ok' | 'unavailable';
  reason: string | null;
}

export interface HistoricalTrendSeries {
  metric: TrendMetricKey;
  granularity: TrendGranularity;
  mode: TrendSeriesMode;
  channel: string | null;
  startDate: string;
  endDate: string;
  points: HistoricalTrendPoint[];
  finalTargetGoal: {
    value: number;
    label: string;
    targetVersion: string;
  } | null;
  unit: 'INR' | 'people' | 'pct';
  note: string;
}

export type HistoricalInsightCategory =
  | 'acquisition_cost'
  | 'spend_imbalance'
  | 'funnel_bottleneck'
  | 'efficiency_trend'
  | 'waitlist_backlog'
  | 'admission_issue'
  | 'target_gap';

export interface HistoricalInsight {
  id: string;
  category: HistoricalInsightCategory;
  severity: 'warning' | 'info' | 'positive';
  title: string;
  scopeLabel: string;
  observation: string;
  evidence: string;
  investigationSuggestion: string;
}
