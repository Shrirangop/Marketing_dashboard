import * as XLSX from 'xlsx';
import type {
  CampaignRecord,
  CheckInRecord,
  DailyMarketingRecord,
  EngagementRecord,
  EventRecord,
  ImportIssue,
  NormalizedWorkbookDataset,
  OperationalSheetName,
  PersonRecord,
  RegistrationHistoryRecord,
  RegistrationRecord,
  SheetDeduplicationStat,
  StagedWorkbookImport,
  TargetRecord,
} from '../types/dataFoundation';

export const REQUIRED_SHEETS: Record<OperationalSheetName, string[]> = {
  Event: [
    'event_name',
    'history_start',
    'history_end',
    'event_starts_at',
    'event_ends_at',
    'timezone',
    'currency',
    'fictional',
  ],
  Targets: [
    'effective_at',
    'identified_external_people_goal',
    'registration_goal',
    'unique_external_visitors_goal',
    'marketing_budget_inr',
    'target_version',
  ],
  Campaigns: [
    'campaign_name',
    'channel',
    'target_audience',
    'objective',
    'owner_name',
    'created_at',
    'planned_start_at',
    'planned_end_at',
    'campaign_id',
    'owner_id',
  ],
  'Daily Marketing': [
    'campaign_name',
    'owner_name',
    'activity_date',
    'impressions',
    'clicks',
    'reported_reach',
    'landing_page_sessions',
    'registration_starts',
    'marketing_spend_inr',
    'platform',
    'activity_id',
    'campaign_id',
    'owner_id',
  ],
  People: [
    'person_name',
    'person_type',
    'first_seen_at',
    'first_touch_source',
    'first_campaign_name',
    'owner_name',
    'person_id',
    'first_campaign_id',
    'owner_id',
  ],
  'Interest and Engagement': [
    'person_name',
    'campaign_name',
    'owner_name',
    'occurred_at',
    'event_type',
    'detail',
    'interaction_id',
    'person_id',
    'campaign_id',
    'owner_id',
  ],
  Registrations: [
    'person_name',
    'campaign_name',
    'owner_name',
    'registered_at',
    'registration_id',
    'person_id',
    'campaign_id',
    'owner_id',
  ],
  'Registration History': [
    'person_name',
    'campaign_name',
    'owner_name',
    'effective_at',
    'status',
    'history_id',
    'registration_id',
    'person_id',
    'campaign_id',
    'owner_id',
  ],
  'Check-ins': [
    'person_name',
    'campaign_name',
    'owner_name',
    'occurred_at',
    'result',
    'verification',
    'source',
    'event_id',
    'person_id',
    'registration_id',
    'campaign_id',
    'owner_id',
  ],
};

const DOCUMENTATION_SHEETS = new Set(['Read me', 'Field guide']);
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isValidTimeZone(tz: string): boolean {
  try {
    Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function getTimeZoneOffsetMinutes(dateUtc: Date, timeZone: string): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = dtf.formatToParts(dateUtc);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hour = map.hour === '24' ? '00' : map.hour;
  const asUtc = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(hour),
    Number(map.minute),
    Number(map.second)
  );
  return Math.round((asUtc - dateUtc.getTime()) / 60_000);
}

function formatOffset(offsetMinutes: number): string {
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `${sign}${hh}:${mm}`;
}

export function formatUtcMsInTimeZone(utcMs: number, timeZone: string): string {
  const d = new Date(utcMs);
  const offsetMin = getTimeZoneOffsetMinutes(d, timeZone);
  const local = new Date(utcMs + offsetMin * 60_000);
  const yyyy = local.getUTCFullYear();
  const mm = String(local.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(local.getUTCDate()).padStart(2, '0');
  const hh = String(local.getUTCHours()).padStart(2, '0');
  const mi = String(local.getUTCMinutes()).padStart(2, '0');
  const ss = String(local.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}${formatOffset(offsetMin)}`;
}

export function extractLocalDateInTimeZone(isoOrDate: string, timeZone: string): string {
  const trimmed = isoOrDate.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return trimmed.slice(0, 10);
  const d = new Date(ms);
  const offsetMin = getTimeZoneOffsetMinutes(d, timeZone);
  const local = new Date(ms + offsetMin * 60_000);
  const yyyy = local.getUTCFullYear();
  const mm = String(local.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(local.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Parses a workbook timestamp or Excel serial date into an ISO-8601 string in `timeZone`.
 * Returns null if unparseable.
 */
export function parseTimestampInTimeZone(
  raw: unknown,
  timeZone: string,
  endOfDayIfDateOnly = false
): string | null {
  if (raw === null || raw === undefined) return null;

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Excel serial date (days since 1899-12-30)
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (!parsed || !parsed.y || !parsed.m || !parsed.d) return null;
    const hh = parsed.H ?? 0;
    const mi = parsed.M ?? 0;
    const ss = Math.floor(parsed.S ?? 0);
    const hasTime = hh !== 0 || mi !== 0 || ss !== 0;
    const dateStr = `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    const timeStr = hasTime
      ? `${String(hh).padStart(2, '0')}:${String(mi).padStart(2, '0')}:${String(ss).padStart(2, '0')}`
      : endOfDayIfDateOnly
      ? '23:59:59'
      : '00:00:00';
    return parseTimestampInTimeZone(`${dateStr} ${timeStr}`, timeZone, endOfDayIfDateOnly);
  }

  if (raw instanceof Date) {
    if (!Number.isFinite(raw.getTime())) return null;
    return formatUtcMsInTimeZone(raw.getTime(), timeZone);
  }

  const text = String(raw).trim();
  if (!text) return null;

  // Explicit timezone offset or Z
  if (/(Z|[+-]\d{2}:?\d{2})$/i.test(text)) {
    const ms = Date.parse(text);
    if (!Number.isFinite(ms)) return null;
    return formatUtcMsInTimeZone(ms, timeZone);
  }

  // Date-only YYYY-MM-DD
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (dateOnly) {
    const [, y, m, d] = dateOnly;
    const timePart = endOfDayIfDateOnly ? '23:59:59' : '00:00:00';
    const approxUtc = Date.UTC(
      Number(y),
      Number(m) - 1,
      Number(d),
      endOfDayIfDateOnly ? 23 : 0,
      endOfDayIfDateOnly ? 59 : 0,
      endOfDayIfDateOnly ? 59 : 0
    );
    const offsetMin = getTimeZoneOffsetMinutes(new Date(approxUtc), timeZone);
    const actualUtc = approxUtc - offsetMin * 60_000;
    const checkOffset = getTimeZoneOffsetMinutes(new Date(actualUtc), timeZone);
    const finalUtc = approxUtc - checkOffset * 60_000;
    return `${y}-${m}-${d}T${timePart}${formatOffset(
      getTimeZoneOffsetMinutes(new Date(finalUtc), timeZone)
    )}`;
  }

  // Local datetime YYYY-MM-DD[ T]HH:MM(:SS)?
  const localDt = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/.exec(
    text
  );
  if (localDt) {
    const [, y, m, d, hh, mi, ss = '00'] = localDt;
    const yr = Number(y);
    const mo = Number(m);
    const dy = Number(d);
    const hr = Number(hh);
    const mn = Number(mi);
    const sc = Number(ss);
    if (mo < 1 || mo > 12 || dy < 1 || dy > 31 || hr > 23 || mn > 59 || sc > 59) return null;
    const approxUtc = Date.UTC(yr, mo - 1, dy, hr, mn, sc);
    const offsetMin = getTimeZoneOffsetMinutes(new Date(approxUtc), timeZone);
    const actualUtc = approxUtc - offsetMin * 60_000;
    const verifiedOffset = getTimeZoneOffsetMinutes(new Date(actualUtc), timeZone);
    const finalUtc = approxUtc - verifiedOffset * 60_000;
    return formatUtcMsInTimeZone(finalUtc, timeZone);
  }

  // Fallback parse
  const parsed = Date.parse(text);
  if (!Number.isFinite(parsed)) return null;
  return formatUtcMsInTimeZone(parsed, timeZone);
}

function asTrimmedText(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val).trim();
}

function asNullableText(val: unknown): string | null {
  const s = asTrimmedText(val);
  return s.length > 0 ? s : null;
}

function parseNumeric(val: unknown): number | null {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  const s = asTrimmedText(val);
  if (!s) return null;
  const cleaned = s.replace(/,/g, '');
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function sanitizeRow(rawRow: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rawRow)) {
    const trimmedKey = k.trim();
    if (!trimmedKey || UNSAFE_KEYS.has(trimmedKey)) continue;
    out[trimmedKey] = v;
  }
  return out;
}

function readSheetRows(
  workbook: XLSX.WorkBook,
  sheetName: string
): { headers: string[]; rows: { rowNumber: number; data: Record<string, unknown> }[] } {
  const ws = workbook.Sheets[sheetName];
  if (!ws) return { headers: [], rows: [] };

  const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    defval: null,
    raw: true,
    blankrows: false,
  });

  if (matrix.length === 0) return { headers: [], rows: [] };

  const rawHeaders = (matrix[0] ?? []).map((cell) => asTrimmedText(cell));
  const headers = rawHeaders.filter((h) => h.length > 0 && !UNSAFE_KEYS.has(h));
  const rows: { rowNumber: number; data: Record<string, unknown> }[] = [];

  for (let i = 1; i < matrix.length; i++) {
    const rowArr = matrix[i] ?? [];
    const obj: Record<string, unknown> = {};
    let hasValue = false;
    for (let c = 0; c < rawHeaders.length; c++) {
      const header = rawHeaders[c];
      if (!header || UNSAFE_KEYS.has(header)) continue;
      const val = c < rowArr.length ? rowArr[c] : null;
      if (val !== null && val !== undefined && String(val).trim() !== '') {
        hasValue = true;
      }
      obj[header] = val ?? null;
    }
    if (hasValue) {
      rows.push({ rowNumber: i + 1, data: sanitizeRow(obj) });
    }
  }

  return { headers, rows };
}

function stableRecordEqual<T extends object>(a: T, b: T): boolean {
  const recA = a as Record<string, unknown>;
  const recB = b as Record<string, unknown>;
  const keysA = Object.keys(recA).sort();
  const keysB = Object.keys(recB).sort();
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i++) {
    if (keysA[i] !== keysB[i]) return false;
    const va = recA[keysA[i]];
    const vb = recB[keysB[i]];
    if (va !== vb) return false;
  }
  return true;
}

function deduplicateById<T extends object>(
  sheet: OperationalSheetName,
  items: { rowNumber: number; id: string; record: T }[],
  criticalErrors: ImportIssue[]
): { records: T[]; stat: SheetDeduplicationStat } {
  const seen = new Map<string, { rowNumber: number; record: T }>();
  const records: T[] = [];
  let duplicatesRemoved = 0;

  for (const item of items) {
    const existing = seen.get(item.id);
    if (!existing) {
      seen.set(item.id, { rowNumber: item.rowNumber, record: item.record });
      records.push(item.record);
      continue;
    }

    if (stableRecordEqual(existing.record, item.record)) {
      duplicatesRemoved += 1;
    } else {
      criticalErrors.push({
        severity: 'error',
        sheet,
        row: item.rowNumber,
        recordId: item.id,
        message: `Conflicting duplicate record for ID "${item.id}" (conflicts with row ${existing.rowNumber}).`,
      });
    }
  }

  return {
    records,
    stat: {
      sheet,
      rawCount: items.length,
      uniqueCount: records.length,
      duplicatesRemoved,
    },
  };
}

export function slugifyKey(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function parseAndValidateWorkbook(
  buffer: ArrayBuffer | Uint8Array,
  fileName: string
): StagedWorkbookImport {
  const criticalErrors: ImportIssue[] = [];
  const warnings: ImportIssue[] = [];

  if (!fileName.toLowerCase().endsWith('.xlsx')) {
    criticalErrors.push({
      severity: 'error',
      sheet: 'Workbook',
      message: `Unsupported file "${fileName}". Only .xlsx workbooks with the attendee schema are accepted.`,
    });
    return {
      valid: false,
      fileName,
      eventName: 'Invalid file',
      historyStart: '',
      historyEnd: '',
      eventStartsAt: '',
      eventEndsAt: '',
      timezone: '',
      currency: '',
      campaignCount: 0,
      channelCount: 0,
      channelNames: [],
      deduplicationReport: [],
      totalDuplicatesRemoved: 0,
      warnings,
      criticalErrors,
      extraSheets: [],
      stagedDataset: null,
    };
  }

  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, {
      type: 'array',
      cellFormula: false,
      cellHTML: false,
      cellNF: false,
      cellDates: false,
    });
  } catch (err) {
    criticalErrors.push({
      severity: 'error',
      sheet: 'Workbook',
      message: `Unreadable or corrupted .xlsx workbook: ${
        err instanceof Error ? err.message : String(err)
      }`,
    });
    return {
      valid: false,
      fileName,
      eventName: 'Unreadable workbook',
      historyStart: '',
      historyEnd: '',
      eventStartsAt: '',
      eventEndsAt: '',
      timezone: '',
      currency: '',
      campaignCount: 0,
      channelCount: 0,
      channelNames: [],
      deduplicationReport: [],
      totalDuplicatesRemoved: 0,
      warnings,
      criticalErrors,
      extraSheets: [],
      stagedDataset: null,
    };
  }

  const sheetNames = workbook.SheetNames ?? [];
  const requiredSheetNames = Object.keys(REQUIRED_SHEETS) as OperationalSheetName[];
  const extraSheets = sheetNames.filter(
    (s) => !requiredSheetNames.includes(s as OperationalSheetName) && !DOCUMENTATION_SHEETS.has(s)
  );

  for (const sheet of requiredSheetNames) {
    if (!sheetNames.includes(sheet)) {
      criticalErrors.push({
        severity: 'error',
        sheet,
        message: `Missing required operational sheet "${sheet}".`,
      });
    }
  }

  if (criticalErrors.length > 0) {
    return {
      valid: false,
      fileName,
      eventName: 'Missing sheets',
      historyStart: '',
      historyEnd: '',
      eventStartsAt: '',
      eventEndsAt: '',
      timezone: '',
      currency: '',
      campaignCount: 0,
      channelCount: 0,
      channelNames: [],
      deduplicationReport: [],
      totalDuplicatesRemoved: 0,
      warnings,
      criticalErrors,
      extraSheets,
      stagedDataset: null,
    };
  }

  const parsedSheets = new Map<
    OperationalSheetName,
    { headers: string[]; rows: { rowNumber: number; data: Record<string, unknown> }[] }
  >();

  for (const sheet of requiredSheetNames) {
    const content = readSheetRows(workbook, sheet);
    parsedSheets.set(sheet, content);
    const headerSet = new Set(content.headers);
    for (const requiredCol of REQUIRED_SHEETS[sheet]) {
      if (!headerSet.has(requiredCol)) {
        criticalErrors.push({
          severity: 'error',
          sheet,
          column: requiredCol,
          message: `Sheet "${sheet}" is missing required column "${requiredCol}".`,
        });
      }
    }
  }

  if (criticalErrors.length > 0) {
    return {
      valid: false,
      fileName,
      eventName: 'Missing required columns',
      historyStart: '',
      historyEnd: '',
      eventStartsAt: '',
      eventEndsAt: '',
      timezone: '',
      currency: '',
      campaignCount: 0,
      channelCount: 0,
      channelNames: [],
      deduplicationReport: [],
      totalDuplicatesRemoved: 0,
      warnings,
      criticalErrors,
      extraSheets,
      stagedDataset: null,
    };
  }

  // 1. Parse Event sheet
  const eventRows = parsedSheets.get('Event')!.rows;
  if (eventRows.length !== 1) {
    criticalErrors.push({
      severity: 'error',
      sheet: 'Event',
      message: `Event sheet must contain exactly 1 event configuration row (found ${eventRows.length}).`,
    });
    return {
      valid: false,
      fileName,
      eventName: 'Invalid Event sheet',
      historyStart: '',
      historyEnd: '',
      eventStartsAt: '',
      eventEndsAt: '',
      timezone: '',
      currency: '',
      campaignCount: 0,
      channelCount: 0,
      channelNames: [],
      deduplicationReport: [],
      totalDuplicatesRemoved: 0,
      warnings,
      criticalErrors,
      extraSheets,
      stagedDataset: null,
    };
  }

  const evRaw = eventRows[0].data;
  const eventName = asTrimmedText(evRaw.event_name);
  const timezone = asTrimmedText(evRaw.timezone);
  const currency = asTrimmedText(evRaw.currency).toUpperCase();

  if (!eventName) {
    criticalErrors.push({
      severity: 'error',
      sheet: 'Event',
      column: 'event_name',
      row: eventRows[0].rowNumber,
      message: 'Event.event_name is required.',
    });
  }
  if (!timezone || !isValidTimeZone(timezone)) {
    criticalErrors.push({
      severity: 'error',
      sheet: 'Event',
      column: 'timezone',
      row: eventRows[0].rowNumber,
      message: `Invalid or missing Event.timezone ("${timezone}").`,
    });
  }
  if (currency !== 'INR') {
    criticalErrors.push({
      severity: 'error',
      sheet: 'Event',
      column: 'currency',
      row: eventRows[0].rowNumber,
      message: `Unsupported currency "${currency || 'empty'}". Only INR workbooks are supported.`,
    });
  }

  const effectiveTz = isValidTimeZone(timezone) ? timezone : 'Asia/Kolkata';
  const historyStart = parseTimestampInTimeZone(evRaw.history_start, effectiveTz, false);
  const historyEnd = parseTimestampInTimeZone(evRaw.history_end, effectiveTz, true);
  const eventStartsAt = parseTimestampInTimeZone(evRaw.event_starts_at, effectiveTz, false);
  const eventEndsAt = parseTimestampInTimeZone(evRaw.event_ends_at, effectiveTz, true);

  if (!historyStart) {
    criticalErrors.push({
      severity: 'error',
      sheet: 'Event',
      column: 'history_start',
      row: eventRows[0].rowNumber,
      message: 'Invalid or missing Event.history_start timestamp.',
    });
  }
  if (!historyEnd) {
    criticalErrors.push({
      severity: 'error',
      sheet: 'Event',
      column: 'history_end',
      row: eventRows[0].rowNumber,
      message: 'Invalid or missing Event.history_end timestamp.',
    });
  }
  if (!eventStartsAt) {
    criticalErrors.push({
      severity: 'error',
      sheet: 'Event',
      column: 'event_starts_at',
      row: eventRows[0].rowNumber,
      message: 'Invalid or missing Event.event_starts_at timestamp.',
    });
  }
  if (!eventEndsAt) {
    criticalErrors.push({
      severity: 'error',
      sheet: 'Event',
      column: 'event_ends_at',
      row: eventRows[0].rowNumber,
      message: 'Invalid or missing Event.event_ends_at timestamp.',
    });
  }

  const eventRecord: EventRecord = {
    event_name: eventName || 'Unnamed Event',
    history_start: historyStart ?? '',
    history_end: historyEnd ?? '',
    event_starts_at: eventStartsAt ?? '',
    event_ends_at: eventEndsAt ?? '',
    timezone: effectiveTz,
    currency: currency || 'INR',
    fictional:
      typeof evRaw.fictional === 'boolean'
        ? evRaw.fictional
        : asTrimmedText(evRaw.fictional).toLowerCase() === 'true' ||
          asTrimmedText(evRaw.fictional).toLowerCase() === 'yes',
  };

  // 2. Parse Targets
  const targetItems: { rowNumber: number; id: string; record: TargetRecord }[] = [];
  for (const row of parsedSheets.get('Targets')!.rows) {
    const d = row.data;
    const effectiveAt = parseTimestampInTimeZone(d.effective_at, effectiveTz, false);
    const peopleGoal = parseNumeric(d.identified_external_people_goal);
    const regGoal = parseNumeric(d.registration_goal);
    const visitorsGoal = parseNumeric(d.unique_external_visitors_goal);
    const budgetInr = parseNumeric(d.marketing_budget_inr);
    const targetVersion = asTrimmedText(d.target_version);

    if (!effectiveAt) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Targets',
        column: 'effective_at',
        row: row.rowNumber,
        message: 'Missing or invalid Targets.effective_at timestamp.',
      });
      continue;
    }
    if (
      peopleGoal === null ||
      regGoal === null ||
      visitorsGoal === null ||
      budgetInr === null
    ) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Targets',
        row: row.rowNumber,
        message: 'Targets row has missing or non-numeric goal/budget metric.',
      });
      continue;
    }
    if (!targetVersion) {
      warnings.push({
        severity: 'warning',
        sheet: 'Targets',
        column: 'target_version',
        row: row.rowNumber,
        message: 'Targets.target_version is blank.',
      });
    }

    const record: TargetRecord = {
      effective_at: effectiveAt,
      identified_external_people_goal: peopleGoal,
      registration_goal: regGoal,
      unique_external_visitors_goal: visitorsGoal,
      marketing_budget_inr: budgetInr,
      target_version: targetVersion || effectiveAt,
    };
    targetItems.push({ rowNumber: row.rowNumber, id: effectiveAt, record });
  }
  const dedupTargets = deduplicateById('Targets', targetItems, criticalErrors);

  // 3. Parse Campaigns
  const campaignItems: { rowNumber: number; id: string; record: CampaignRecord }[] = [];
  for (const row of parsedSheets.get('Campaigns')!.rows) {
    const d = row.data;
    const campaignId = asTrimmedText(d.campaign_id);
    const campaignName = asTrimmedText(d.campaign_name);
    const channel = asTrimmedText(d.channel);
    const createdAt = parseTimestampInTimeZone(d.created_at, effectiveTz, false);
    const plannedStart = parseTimestampInTimeZone(d.planned_start_at, effectiveTz, false);
    const plannedEnd = parseTimestampInTimeZone(d.planned_end_at, effectiveTz, true);

    if (!campaignId) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Campaigns',
        column: 'campaign_id',
        row: row.rowNumber,
        message: 'Campaigns.campaign_id is required.',
      });
      continue;
    }
    if (!channel) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Campaigns',
        column: 'channel',
        row: row.rowNumber,
        recordId: campaignId,
        message: `Campaign "${campaignId}" is missing required channel.`,
      });
      continue;
    }
    if (!createdAt || !plannedStart || !plannedEnd) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Campaigns',
        row: row.rowNumber,
        recordId: campaignId,
        message: `Campaign "${campaignId}" has invalid or missing created/planned timestamps.`,
      });
      continue;
    }
    if (!campaignName) {
      warnings.push({
        severity: 'warning',
        sheet: 'Campaigns',
        column: 'campaign_name',
        row: row.rowNumber,
        recordId: campaignId,
        message: `Campaign "${campaignId}" has blank campaign_name.`,
      });
    }
    const ownerName = asTrimmedText(d.owner_name);
    if (!ownerName) {
      warnings.push({
        severity: 'warning',
        sheet: 'Campaigns',
        column: 'owner_name',
        row: row.rowNumber,
        recordId: campaignId,
        message: `Campaign "${campaignId}" is missing optional owner_name.`,
      });
    }

    campaignItems.push({
      rowNumber: row.rowNumber,
      id: campaignId,
      record: {
        campaign_id: campaignId,
        campaign_name: campaignName || campaignId,
        channel,
        target_audience: asTrimmedText(d.target_audience),
        objective: asTrimmedText(d.objective),
        owner_name: ownerName,
        created_at: createdAt,
        planned_start_at: plannedStart,
        planned_end_at: plannedEnd,
        owner_id: asTrimmedText(d.owner_id),
      },
    });
  }
  const dedupCampaigns = deduplicateById('Campaigns', campaignItems, criticalErrors);
  const validCampaignIds = new Set(dedupCampaigns.records.map((c) => c.campaign_id));

  // 4. Parse Daily Marketing
  const dailyItems: { rowNumber: number; id: string; record: DailyMarketingRecord }[] = [];
  for (const row of parsedSheets.get('Daily Marketing')!.rows) {
    const d = row.data;
    const activityId = asTrimmedText(d.activity_id);
    const campaignId = asTrimmedText(d.campaign_id);
    const activityDate = parseTimestampInTimeZone(d.activity_date, effectiveTz, false);
    const spend = parseNumeric(d.marketing_spend_inr);

    if (!activityId) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Daily Marketing',
        column: 'activity_id',
        row: row.rowNumber,
        message: 'Daily Marketing.activity_id is required.',
      });
      continue;
    }
    if (!campaignId || !validCampaignIds.has(campaignId)) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Daily Marketing',
        column: 'campaign_id',
        row: row.rowNumber,
        recordId: activityId,
        message: `Daily Marketing "${activityId}" references unknown or missing campaign_id "${campaignId}".`,
      });
      continue;
    }
    if (!activityDate) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Daily Marketing',
        column: 'activity_date',
        row: row.rowNumber,
        recordId: activityId,
        message: `Daily Marketing "${activityId}" has invalid or missing activity_date.`,
      });
      continue;
    }
    if (spend === null) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Daily Marketing',
        column: 'marketing_spend_inr',
        row: row.rowNumber,
        recordId: activityId,
        message: `Daily Marketing "${activityId}" is missing numeric marketing_spend_inr.`,
      });
      continue;
    }

    const impressions = parseNumeric(d.impressions) ?? 0;
    const clicks = parseNumeric(d.clicks) ?? 0;
    const reportedReach = parseNumeric(d.reported_reach) ?? 0;
    const landingPageSessions = parseNumeric(d.landing_page_sessions) ?? 0;
    const registrationStarts = parseNumeric(d.registration_starts) ?? 0;

    if (!asTrimmedText(d.platform)) {
      warnings.push({
        severity: 'warning',
        sheet: 'Daily Marketing',
        column: 'platform',
        row: row.rowNumber,
        recordId: activityId,
        message: `Daily Marketing "${activityId}" is missing optional platform.`,
      });
    }

    dailyItems.push({
      rowNumber: row.rowNumber,
      id: activityId,
      record: {
        activity_id: activityId,
        campaign_id: campaignId,
        campaign_name: asTrimmedText(d.campaign_name),
        owner_name: asTrimmedText(d.owner_name),
        activity_date: extractLocalDateInTimeZone(activityDate, effectiveTz),
        impressions,
        clicks,
        reported_reach: reportedReach,
        landing_page_sessions: landingPageSessions,
        registration_starts: registrationStarts,
        marketing_spend_inr: spend,
        platform: asTrimmedText(d.platform),
        owner_id: asTrimmedText(d.owner_id),
      },
    });
  }
  const dedupDaily = deduplicateById('Daily Marketing', dailyItems, criticalErrors);

  // 5. Parse People
  const peopleItems: { rowNumber: number; id: string; record: PersonRecord }[] = [];
  for (const row of parsedSheets.get('People')!.rows) {
    const d = row.data;
    const personId = asTrimmedText(d.person_id);
    const personType = asTrimmedText(d.person_type).toLowerCase();
    const firstSeenAt = parseTimestampInTimeZone(d.first_seen_at, effectiveTz, false);
    const firstCampaignId = asNullableText(d.first_campaign_id);

    if (!personId) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'People',
        column: 'person_id',
        row: row.rowNumber,
        message: 'People.person_id is required.',
      });
      continue;
    }
    if (!personType) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'People',
        column: 'person_type',
        row: row.rowNumber,
        recordId: personId,
        message: `Person "${personId}" is missing required person_type.`,
      });
      continue;
    }
    if (!firstSeenAt) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'People',
        column: 'first_seen_at',
        row: row.rowNumber,
        recordId: personId,
        message: `Person "${personId}" has invalid or missing first_seen_at timestamp.`,
      });
      continue;
    }
    if (firstCampaignId && !validCampaignIds.has(firstCampaignId)) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'People',
        column: 'first_campaign_id',
        row: row.rowNumber,
        recordId: personId,
        message: `Person "${personId}" references unknown first_campaign_id "${firstCampaignId}".`,
      });
      continue;
    }
    if (!asTrimmedText(d.person_name)) {
      warnings.push({
        severity: 'warning',
        sheet: 'People',
        column: 'person_name',
        row: row.rowNumber,
        recordId: personId,
        message: `Person "${personId}" is missing optional person_name.`,
      });
    }

    peopleItems.push({
      rowNumber: row.rowNumber,
      id: personId,
      record: {
        person_id: personId,
        person_name: asTrimmedText(d.person_name),
        person_type: personType,
        first_seen_at: firstSeenAt,
        first_touch_source: asTrimmedText(d.first_touch_source),
        first_campaign_name: asTrimmedText(d.first_campaign_name),
        first_campaign_id: firstCampaignId,
        owner_name: asTrimmedText(d.owner_name),
        owner_id: asTrimmedText(d.owner_id),
      },
    });
  }
  const dedupPeople = deduplicateById('People', peopleItems, criticalErrors);
  const validPersonIds = new Set(dedupPeople.records.map((p) => p.person_id));

  // 6. Parse Interest and Engagement
  const engagementItems: { rowNumber: number; id: string; record: EngagementRecord }[] = [];
  for (const row of parsedSheets.get('Interest and Engagement')!.rows) {
    const d = row.data;
    const interactionId = asTrimmedText(d.interaction_id);
    const personId = asTrimmedText(d.person_id);
    const campaignId = asNullableText(d.campaign_id);
    const occurredAt = parseTimestampInTimeZone(d.occurred_at, effectiveTz, false);
    const eventType = asTrimmedText(d.event_type);

    if (!interactionId) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Interest and Engagement',
        column: 'interaction_id',
        row: row.rowNumber,
        message: 'Interest and Engagement.interaction_id is required.',
      });
      continue;
    }
    if (!personId || !validPersonIds.has(personId)) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Interest and Engagement',
        column: 'person_id',
        row: row.rowNumber,
        recordId: interactionId,
        message: `Interaction "${interactionId}" references unknown person_id "${personId}".`,
      });
      continue;
    }
    if (campaignId && !validCampaignIds.has(campaignId)) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Interest and Engagement',
        column: 'campaign_id',
        row: row.rowNumber,
        recordId: interactionId,
        message: `Interaction "${interactionId}" references unknown campaign_id "${campaignId}".`,
      });
      continue;
    }
    if (!occurredAt) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Interest and Engagement',
        column: 'occurred_at',
        row: row.rowNumber,
        recordId: interactionId,
        message: `Interaction "${interactionId}" has invalid or missing occurred_at timestamp.`,
      });
      continue;
    }
    if (!eventType) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Interest and Engagement',
        column: 'event_type',
        row: row.rowNumber,
        recordId: interactionId,
        message: `Interaction "${interactionId}" is missing required event_type.`,
      });
      continue;
    }

    engagementItems.push({
      rowNumber: row.rowNumber,
      id: interactionId,
      record: {
        interaction_id: interactionId,
        person_id: personId,
        campaign_id: campaignId,
        person_name: asTrimmedText(d.person_name),
        campaign_name: asTrimmedText(d.campaign_name),
        owner_name: asTrimmedText(d.owner_name),
        occurred_at: occurredAt,
        event_type: eventType,
        detail: asTrimmedText(d.detail),
        owner_id: asTrimmedText(d.owner_id),
      },
    });
  }
  const dedupEngagement = deduplicateById(
    'Interest and Engagement',
    engagementItems,
    criticalErrors
  );

  // 7. Parse Registrations
  const regItems: { rowNumber: number; id: string; record: RegistrationRecord }[] = [];
  for (const row of parsedSheets.get('Registrations')!.rows) {
    const d = row.data;
    const regId = asTrimmedText(d.registration_id);
    const personId = asTrimmedText(d.person_id);
    const campaignId = asNullableText(d.campaign_id);
    const registeredAt = parseTimestampInTimeZone(d.registered_at, effectiveTz, false);

    if (!regId) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Registrations',
        column: 'registration_id',
        row: row.rowNumber,
        message: 'Registrations.registration_id is required.',
      });
      continue;
    }
    if (!personId || !validPersonIds.has(personId)) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Registrations',
        column: 'person_id',
        row: row.rowNumber,
        recordId: regId,
        message: `Registration "${regId}" references unknown person_id "${personId}".`,
      });
      continue;
    }
    if (campaignId && !validCampaignIds.has(campaignId)) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Registrations',
        column: 'campaign_id',
        row: row.rowNumber,
        recordId: regId,
        message: `Registration "${regId}" references unknown campaign_id "${campaignId}".`,
      });
      continue;
    }
    if (!registeredAt) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Registrations',
        column: 'registered_at',
        row: row.rowNumber,
        recordId: regId,
        message: `Registration "${regId}" has invalid or missing registered_at timestamp.`,
      });
      continue;
    }

    regItems.push({
      rowNumber: row.rowNumber,
      id: regId,
      record: {
        registration_id: regId,
        person_id: personId,
        campaign_id: campaignId,
        person_name: asTrimmedText(d.person_name),
        campaign_name: asTrimmedText(d.campaign_name),
        owner_name: asTrimmedText(d.owner_name),
        registered_at: registeredAt,
        owner_id: asTrimmedText(d.owner_id),
      },
    });
  }
  const dedupRegistrations = deduplicateById('Registrations', regItems, criticalErrors);
  const regPersonByRegId = new Map(
    dedupRegistrations.records.map((r) => [r.registration_id, r.person_id])
  );

  // 8. Parse Registration History
  const histItems: { rowNumber: number; id: string; record: RegistrationHistoryRecord }[] = [];
  for (const row of parsedSheets.get('Registration History')!.rows) {
    const d = row.data;
    const historyId = asTrimmedText(d.history_id);
    const regId = asTrimmedText(d.registration_id);
    const personId = asTrimmedText(d.person_id);
    const campaignId = asNullableText(d.campaign_id);
    const effectiveAt = parseTimestampInTimeZone(d.effective_at, effectiveTz, false);
    const status = asTrimmedText(d.status).toLowerCase();

    if (!historyId) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Registration History',
        column: 'history_id',
        row: row.rowNumber,
        message: 'Registration History.history_id is required.',
      });
      continue;
    }
    if (!regId || !regPersonByRegId.has(regId)) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Registration History',
        column: 'registration_id',
        row: row.rowNumber,
        recordId: historyId,
        message: `Registration History "${historyId}" references unknown registration_id "${regId}".`,
      });
      continue;
    }
    if (!personId || !validPersonIds.has(personId)) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Registration History',
        column: 'person_id',
        row: row.rowNumber,
        recordId: historyId,
        message: `Registration History "${historyId}" references unknown person_id "${personId}".`,
      });
      continue;
    }
    if (regPersonByRegId.get(regId) !== personId) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Registration History',
        column: 'person_id',
        row: row.rowNumber,
        recordId: historyId,
        message: `Registration History "${historyId}" person_id "${personId}" does not match registration "${regId}" owner "${regPersonByRegId.get(regId)}".`,
      });
      continue;
    }
    if (campaignId && !validCampaignIds.has(campaignId)) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Registration History',
        column: 'campaign_id',
        row: row.rowNumber,
        recordId: historyId,
        message: `Registration History "${historyId}" references unknown campaign_id "${campaignId}".`,
      });
      continue;
    }
    if (!effectiveAt) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Registration History',
        column: 'effective_at',
        row: row.rowNumber,
        recordId: historyId,
        message: `Registration History "${historyId}" has invalid or missing effective_at timestamp.`,
      });
      continue;
    }
    if (!status) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Registration History',
        column: 'status',
        row: row.rowNumber,
        recordId: historyId,
        message: `Registration History "${historyId}" is missing required status.`,
      });
      continue;
    }

    histItems.push({
      rowNumber: row.rowNumber,
      id: historyId,
      record: {
        history_id: historyId,
        registration_id: regId,
        person_id: personId,
        campaign_id: campaignId,
        person_name: asTrimmedText(d.person_name),
        campaign_name: asTrimmedText(d.campaign_name),
        owner_name: asTrimmedText(d.owner_name),
        effective_at: effectiveAt,
        status,
        owner_id: asTrimmedText(d.owner_id),
      },
    });
  }
  const dedupHistory = deduplicateById('Registration History', histItems, criticalErrors);

  // 9. Parse Check-ins
  const checkInItems: { rowNumber: number; id: string; record: CheckInRecord }[] = [];
  for (const row of parsedSheets.get('Check-ins')!.rows) {
    const d = row.data;
    const eventId = asTrimmedText(d.event_id);
    const personId = asTrimmedText(d.person_id);
    const regId = asNullableText(d.registration_id);
    const campaignId = asNullableText(d.campaign_id);
    const occurredAt = parseTimestampInTimeZone(d.occurred_at, effectiveTz, false);
    const result = asTrimmedText(d.result).toLowerCase();
    const verification = asTrimmedText(d.verification).toLowerCase();

    if (!eventId) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Check-ins',
        column: 'event_id',
        row: row.rowNumber,
        message: 'Check-ins.event_id is required.',
      });
      continue;
    }
    if (!personId || !validPersonIds.has(personId)) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Check-ins',
        column: 'person_id',
        row: row.rowNumber,
        recordId: eventId,
        message: `Check-in "${eventId}" references unknown person_id "${personId}".`,
      });
      continue;
    }
    if (regId) {
      if (!regPersonByRegId.has(regId)) {
        criticalErrors.push({
          severity: 'error',
          sheet: 'Check-ins',
          column: 'registration_id',
          row: row.rowNumber,
          recordId: eventId,
          message: `Check-in "${eventId}" references unknown registration_id "${regId}".`,
        });
        continue;
      }
      if (regPersonByRegId.get(regId) !== personId) {
        criticalErrors.push({
          severity: 'error',
          sheet: 'Check-ins',
          column: 'person_id',
          row: row.rowNumber,
          recordId: eventId,
          message: `Check-in "${eventId}" person_id "${personId}" does not match registration "${regId}" owner "${regPersonByRegId.get(regId)}".`,
        });
        continue;
      }
    }
    if (campaignId && !validCampaignIds.has(campaignId)) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Check-ins',
        column: 'campaign_id',
        row: row.rowNumber,
        recordId: eventId,
        message: `Check-in "${eventId}" references unknown campaign_id "${campaignId}".`,
      });
      continue;
    }
    if (!occurredAt) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Check-ins',
        column: 'occurred_at',
        row: row.rowNumber,
        recordId: eventId,
        message: `Check-in "${eventId}" has invalid or missing occurred_at timestamp.`,
      });
      continue;
    }
    if (!result || !verification) {
      criticalErrors.push({
        severity: 'error',
        sheet: 'Check-ins',
        row: row.rowNumber,
        recordId: eventId,
        message: `Check-in "${eventId}" is missing required result or verification value.`,
      });
      continue;
    }

    checkInItems.push({
      rowNumber: row.rowNumber,
      id: eventId,
      record: {
        event_id: eventId,
        person_id: personId,
        registration_id: regId,
        campaign_id: campaignId,
        person_name: asTrimmedText(d.person_name),
        campaign_name: asTrimmedText(d.campaign_name),
        owner_name: asTrimmedText(d.owner_name),
        occurred_at: occurredAt,
        result,
        verification,
        source: asTrimmedText(d.source),
        owner_id: asTrimmedText(d.owner_id),
      },
    });
  }
  const dedupCheckIns = deduplicateById('Check-ins', checkInItems, criticalErrors);

  const channelNames = Array.from(new Set(dedupCampaigns.records.map((c) => c.channel)));
  const deduplicationReport: SheetDeduplicationStat[] = [
    { sheet: 'Event', rawCount: 1, uniqueCount: 1, duplicatesRemoved: 0 },
    dedupTargets.stat,
    dedupCampaigns.stat,
    dedupDaily.stat,
    dedupPeople.stat,
    dedupEngagement.stat,
    dedupRegistrations.stat,
    dedupHistory.stat,
    dedupCheckIns.stat,
  ];
  const totalDuplicatesRemoved = deduplicationReport.reduce(
    (s, r) => s + r.duplicatesRemoved,
    0
  );

  const valid = criticalErrors.length === 0;
  const datasetId = `imported_${slugifyKey(eventRecord.event_name) || 'dataset'}_${Date.now()}`;

  const stagedDataset: NormalizedWorkbookDataset | null = valid
    ? {
        datasetId,
        eventId: `hist_${slugifyKey(eventRecord.event_name) || 'event'}`,
        sourceLabel: fileName,
        isProtectedOriginal: false,
        isReadOnly: true,
        provenance: 'imported_workbook',
        importedAt: new Date().toISOString(),
        event: eventRecord,
        targets: dedupTargets.records.sort((a, b) =>
          a.effective_at.localeCompare(b.effective_at)
        ),
        campaigns: dedupCampaigns.records,
        dailyMarketing: dedupDaily.records,
        people: dedupPeople.records,
        engagement: dedupEngagement.records,
        registrations: dedupRegistrations.records,
        registrationHistory: dedupHistory.records,
        checkIns: dedupCheckIns.records,
        deduplicationReport,
        warnings,
        extraSheets,
      }
    : null;

  return {
    valid,
    fileName,
    eventName: eventRecord.event_name,
    historyStart: eventRecord.history_start,
    historyEnd: eventRecord.history_end,
    eventStartsAt: eventRecord.event_starts_at,
    eventEndsAt: eventRecord.event_ends_at,
    timezone: eventRecord.timezone,
    currency: eventRecord.currency,
    campaignCount: dedupCampaigns.records.length,
    channelCount: channelNames.length,
    channelNames,
    deduplicationReport,
    totalDuplicatesRemoved,
    warnings,
    criticalErrors,
    extraSheets,
    stagedDataset,
  };
}

export function exportDatasetToXlsxBuffer(
  dataset: NormalizedWorkbookDataset,
  options?: {
    includeReadMe?: boolean;
    extraSheets?: Record<string, Record<string, unknown>[]>;
    reverseColumns?: boolean;
    insertBlankRows?: boolean;
  }
): Uint8Array {
  const wb = XLSX.utils.book_new();

  const makeSheet = (rows: Record<string, unknown>[], headers: string[]) => {
    const orderedHeaders = options?.reverseColumns ? [...headers].reverse() : headers;
    const matrix: unknown[][] = [orderedHeaders];
    rows.forEach((row, idx) => {
      if (options?.insertBlankRows && idx === 0) {
        matrix.push(orderedHeaders.map(() => null));
      }
      matrix.push(orderedHeaders.map((h) => row[h] ?? null));
    });
    return XLSX.utils.aoa_to_sheet(matrix);
  };

  if (options?.includeReadMe) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet([{ note: 'Documentation sheet' }]),
      'Read me'
    );
  }

  XLSX.utils.book_append_sheet(
    wb,
    makeSheet([dataset.event as unknown as Record<string, unknown>], REQUIRED_SHEETS.Event),
    'Event'
  );
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(dataset.targets as unknown as Record<string, unknown>[], REQUIRED_SHEETS.Targets),
    'Targets'
  );
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(dataset.campaigns as unknown as Record<string, unknown>[], REQUIRED_SHEETS.Campaigns),
    'Campaigns'
  );
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      dataset.dailyMarketing as unknown as Record<string, unknown>[],
      REQUIRED_SHEETS['Daily Marketing']
    ),
    'Daily Marketing'
  );
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(dataset.people as unknown as Record<string, unknown>[], REQUIRED_SHEETS.People),
    'People'
  );
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      dataset.engagement as unknown as Record<string, unknown>[],
      REQUIRED_SHEETS['Interest and Engagement']
    ),
    'Interest and Engagement'
  );
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      dataset.registrations as unknown as Record<string, unknown>[],
      REQUIRED_SHEETS.Registrations
    ),
    'Registrations'
  );
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      dataset.registrationHistory as unknown as Record<string, unknown>[],
      REQUIRED_SHEETS['Registration History']
    ),
    'Registration History'
  );
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(dataset.checkIns as unknown as Record<string, unknown>[], REQUIRED_SHEETS['Check-ins']),
    'Check-ins'
  );

  if (options?.extraSheets) {
    for (const [name, rows] of Object.entries(options.extraSheets)) {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), name);
    }
  }

  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return new Uint8Array(out);
}
