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

export interface ActiveCampaignDataset {
  projectId: string;
  activeEventId: string;
  historicalEventId: string;
  eventName: string;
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
  campaigns: CampaignRecord[];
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
