import { z } from "zod";

// Sheet product-code rule (deterministic, no guessing):
// 1. Split only on a comma, semicolon, slash, pipe, newline, or the word "and".
// 2. An empty token, a token with a space, a duplicate token, or a token that is
//    not a single code flags the whole cell. Spaces are not separators.
// 3. Each accepted code is uppercased and becomes its own schedule key:
//    client id + product code + coverage start + coverage end
//    (the database unique key). One product name on several rows is not ambiguous.
// 4. Exception: if one existing row for the same client and the same coverage
//    has a product code that splits to the same set, that one row is updated.
//    The split codes are not inserted. Any other cell keeps rule 3.

export const SYNC_ADJUSTMENT_REASON = "Synced from APR Sheet as written";
export const DATA_SUBMISSION_PREFIX = "Data Submission to Validation: ";
export const CYCLE_END_FROM = "2026-10-31";
export const CYCLE_END_TO = "2027-10-31";
export const SOP_COMMITMENT_DAYS = 90;
const MAX_ACTIONS = 2000;

const CODE_RE = /^[A-Z0-9][A-Z0-9._-]{0,40}$/;
const HASH_RE = /^[0-9a-f]{64}$/;

export const LOGICAL_FIELDS = [
  "client",
  "product_name",
  "product_code",
  "review_coverage",
  "months_reviewed",
  "stability_pull_out",
  "apqr_generation",
  "commitment",
  "data_submission",
] as const;

export type LogicalField = (typeof LOGICAL_FIELDS)[number];

const ALIASES: Record<LogicalField, string[]> = {
  client: ["client", "client name"],
  product_name: ["product name"],
  product_code: ["product code"],
  review_coverage: ["review coverage"],
  months_reviewed: ["no of months reviewed", "number of months reviewed", "months reviewed"],
  stability_pull_out: ["stability pull-out date", "stability pull out date", "stability pull-out", "stability pull out"],
  apqr_generation: ["drafting month/apqr generation date", "drafting month", "apqr generation date", "apqr generation"],
  commitment: ["deadline/commitment date", "commitment date", "deadline", "commitment schedule"],
  data_submission: ["data submission to validation date", "data submission to validation", "data submission"],
};

const FLAG_DETAIL: Record<string, string> = {
  unknown_client: "No active client has this name. The row was not added.",
  ambiguous_client: "More than one active client has this name. The row was not added.",
  ambiguous_product_code: "The product-code cell does not split into a single clear code. The row was not added.",
  unparsed_coverage: "Review coverage is not a start and end date. The row was not added.",
  months_mismatch: "No. of Months Reviewed does not match the coverage dates. The row was not added.",
  months_unparsed: "No. of Months Reviewed is not a whole number. The row was not added.",
  missing_commitment: "The deadline or commitment date is missing. The row was not added.",
  ambiguous_date: "A date cell is not a single day. The row was not added.",
  missing_product_name: "Product name is empty. The row was not added.",
  duplicate_sheet_row: "Another sheet row has this client, code, and coverage. Neither row was written.",
  ambiguous_coverage: "This coverage does not map to one schedule row. Nothing was written.",
  coverage_key_conflict: "The shortened coverage matches a different existing row. Nothing was written.",
  ambiguous_combined_code: "More than one schedule row has this client, coverage, and product-code set. Nothing was written.",
  completed_record: "The schedule row is completed. It was not changed.",
  completed_coverage_change: "The full-year row is completed. Coverage was not shortened.",
  inactive_entry: "The schedule row is inactive. It was not changed.",
  missing_from_sheet: "This schedule row is in the cycle and is not on the sheet. It was not deleted.",
  invalid_cell: "A cell has characters this sync does not accept. The row was not added.",
};

const cellValue = z.union([z.string().max(500), z.number().finite(), z.null()]);

export const previewInput = z.object({
  source_ref: z.string().trim().min(1).max(200),
  header_rows: z.number().int().min(0).max(10).optional(),
  headers: z.array(z.string().trim().min(1).max(120)).max(40).optional(),
  columns: z.object({
    client: z.string().trim().min(1).max(120).optional(),
    product_name: z.string().trim().min(1).max(120).optional(),
    product_code: z.string().trim().min(1).max(120).optional(),
    review_coverage: z.string().trim().min(1).max(120).optional(),
    months_reviewed: z.string().trim().min(1).max(120).optional(),
    stability_pull_out: z.string().trim().min(1).max(120).optional(),
    apqr_generation: z.string().trim().min(1).max(120).optional(),
    commitment: z.string().trim().min(1).max(120).optional(),
    data_submission: z.string().trim().min(1).max(120).optional(),
  }).strict().optional(),
  rows: z.array(z.record(z.string().trim().min(1).max(120), cellValue)).max(1000),
}).strict();

export const applyInput = previewInput.extend({
  preview_run_id: z.string().uuid(),
  confirm: z.literal(true),
}).strict();

export const listFlagsInput = z.object({
  status: z.enum(["open", "resolved", "all"]).default("open"),
  run_id: z.string().uuid().optional(),
  limit: z.number().int().min(1).max(50).default(20),
  offset: z.number().int().min(0).max(200).default(0),
}).strict();

export type PreviewInput = z.infer<typeof previewInput>;
export type ApplyInput = z.infer<typeof applyInput>;

export interface SyncClient {
  id: string;
  client_name: string;
  status: string;
}

export interface SyncEntry {
  id: string;
  apqr_id: string;
  client_id: string;
  product_name: string;
  product_code: string;
  review_coverage_start: string;
  review_coverage_end: string;
  stability_pull_out_date: string | null;
  commitment_schedule: string;
  apqr_generation_date: string | null;
  scheduler_remarks: string | null;
  review_coverage_adjustment_reason: string | null;
  commitment_schedule_adjustment_reason: string | null;
  stability_pull_out_adjustment_reason: string | null;
  apqr_generation_adjustment_reason: string | null;
  commitment_schedule_status: string;
  is_active: boolean;
  archived_at: string | null;
  source_hash: string | null;
  report_status: string | null;
  date_client_signed: string | null;
}

export interface SyncContext {
  clients: SyncClient[];
  entries: SyncEntry[];
}

export interface FieldChange {
  field: string;
  from: string | null;
  to: string | null;
}

export interface SyncWarning {
  row_ref: string;
  code: string;
  message: string;
}

export interface SyncDiff {
  row_ref: string;
  outcome: "insert" | "update" | "unchanged" | "flag" | "outside_cycle";
  entry_key: string;
  reason?: string;
  changes: FieldChange[];
  warnings: SyncWarning[];
}

interface InsertAction {
  op: "insert";
  row_ref: string;
  entry_key: string;
  client_id: string;
  product_name: string;
  product_code: string;
  review_coverage_start: string;
  review_coverage_end: string;
  commitment_schedule: string;
  stability_pull_out_date: string | null;
  apqr_generation_date: string | null;
  scheduler_remarks: string | null;
  set_coverage_reason: boolean;
  source_hash: string;
}

interface UpdateAction {
  op: "update";
  row_ref: string;
  entry_key: string;
  id: string;
  client_id: string;
  product_code: string;
  source_hash: string;
  fields: {
    product_name?: string;
    review_coverage_start?: string;
    review_coverage_end?: string;
    commitment_schedule?: string;
    stability_pull_out_date?: string | null;
    apqr_generation_date?: string | null;
    scheduler_remarks?: string | null;
    set_coverage_reason?: boolean;
  };
}

interface FlagAction {
  op: "flag";
  row_ref: string;
  entry_key: string;
  reason: string;
  payload_hash: string;
  detail: string;
}

export type SyncAction = InsertAction | UpdateAction | FlagAction;

export interface SyncCounts {
  insert: number;
  update: number;
  unchanged: number;
  flag: number;
  warning: number;
}

export interface SyncReconcile {
  sheet_rows: number;
  sheet_rows_in_cycle: number;
  app_entries_in_cycle: number;
  blank_rows: number;
  outside_cycle: number;
  matched: number;
  sheet_only: number;
  app_only: number;
}

export interface SyncPlan {
  blocking: string | null;
  payloadHash: string;
  planHash: string | null;
  actions: SyncAction[];
  diffs: SyncDiff[];
  warnings: SyncWarning[];
  counts: SyncCounts;
  reconcile: SyncReconcile;
}

interface Desired {
  product_name: string;
  product_code: string;
  review_coverage_start: string;
  review_coverage_end: string;
  commitment_schedule: string;
  stability_pull_out_date: string | null;
  apqr_generation_date: string | null;
  scheduler_remarks: string | null;
  review_coverage_adjustment_reason: string | null;
  commitment_schedule_adjustment_reason: string | null;
  stability_pull_out_adjustment_reason: string | null;
  apqr_generation_adjustment_reason: string | null;
}

const DESIRED_FIELDS = [
  "product_name",
  "product_code",
  "review_coverage_start",
  "review_coverage_end",
  "commitment_schedule",
  "stability_pull_out_date",
  "apqr_generation_date",
  "scheduler_remarks",
  "review_coverage_adjustment_reason",
  "commitment_schedule_adjustment_reason",
  "stability_pull_out_adjustment_reason",
  "apqr_generation_adjustment_reason",
] as const;

interface ParsedRow {
  rowNumber: number;
  rowRef: string;
  payloadHash: string;
  clientId: string;
  clientName: string;
  productName: string;
  productCode: string;
  start: string;
  end: string;
  pullOut: string | null;
  generation: string | null;
  generationDayAssumed: boolean;
  commitment: string;
  dataSubmission: string | null;
  warnings: SyncWarning[];
  codes: string[];
}

interface SheetRow {
  rowNumber: number;
  values: Record<string, string>;
  numericDate: boolean;
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5,
  jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

export function addCalendarDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function addCalendarMonths(isoDate: string, months: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) return isoDate;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1 + months;
  const day = Number(match[3]);
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const clamped = Math.min(day, lastDay);
  return new Date(Date.UTC(year, monthIndex, clamped)).toISOString().slice(0, 10);
}

export function isStandardOneYearCoverage(start: string, end: string): boolean {
  return end === addCalendarDays(addCalendarDays(start, 365), -1);
}

export function inCycle(end: string): boolean {
  return end >= CYCLE_END_FROM && end <= CYCLE_END_TO;
}

export function splitProductCodes(raw: string): { codes: string[] } | { ambiguous: true } {
  const text = raw.trim();
  if (!text) return { ambiguous: true };
  const separated = /[,;\n\r/|]|\sand\s/i.test(text);
  const parts = separated
    ? text.split(/\s*(?:,|;|\/|\||\n|\r|\sand\s)\s*/i).map((part) => part.trim())
    : [text];
  if (parts.some((part) => !part) || parts.length === 0) return { ambiguous: true };
  if (parts.some((part) => /\s/.test(part))) return { ambiguous: true };
  const codes = parts.map((part) => part.toUpperCase());
  if (codes.some((code) => !CODE_RE.test(code))) return { ambiguous: true };
  if (new Set(codes).size !== codes.length) return { ambiguous: true };
  return { codes };
}

export function parseCoverageText(raw: string): { start: string; end: string } | null {
  const parts = raw.trim().replace(/\s+/g, " ").split(/\s+to\s+/i);
  if (parts.length !== 2) return null;
  const start = parseDay(parts[0] ?? "");
  const end = parseDay(parts[1] ?? "");
  if (!start || !end || start > end) return null;
  return { start, end };
}

export function parseSchedulerRemarkList(raw: string | null | undefined): string[] {
  if (!raw?.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed) && parsed.every((item) => typeof item === "string")) {
      return parsed.map((item) => item.trim()).filter(Boolean);
    }
  } catch {
    // Plain text stored before the JSON list.
  }
  return [raw.trim()];
}

export function mergeDataSubmission(existing: string | null, iso: string | null): string | null {
  const kept = parseSchedulerRemarkList(existing).filter((line) => !line.startsWith(DATA_SUBMISSION_PREFIX));
  if (!iso) return kept.length ? JSON.stringify(kept) : null;
  return JSON.stringify([...kept, `${DATA_SUBMISSION_PREFIX}${iso}`]);
}

export function isCompletedEntry(entry: Pick<SyncEntry, "commitment_schedule_status" | "report_status" | "date_client_signed">): boolean {
  return entry.commitment_schedule_status === "Client Approved"
    || entry.report_status === "Client Approved"
    || Boolean(entry.date_client_signed);
}

export async function planApqrSync(input: PreviewInput, context: SyncContext): Promise<SyncPlan> {
  const headerRows = input.header_rows ?? 2;
  const sheetRows = input.rows.map((row, index) => normalizeRow(row, index, headerRows));
  const payloadHash = await sha256(canonicalJson({
    source_ref: input.source_ref.trim(),
    header_rows: headerRows,
    headers: input.headers ?? [],
    columns: input.columns ?? {},
    rows: sheetRows.map((row) => ({ row_number: row.rowNumber, values: row.values })),
  }));
  const available = input.headers?.length
    ? input.headers.map((header) => header.trim()).filter(Boolean)
    : [...new Set(sheetRows.flatMap((row) => Object.keys(row.values)))];
  const resolved = resolveColumns(available, input.columns);
  const activeEntryCount = context.entries.filter((entry) => entry.is_active && !entry.archived_at).length;
  if ("blocking" in resolved) return emptyPlan(payloadHash, resolved.blocking, sheetRows.length, activeEntryCount);

  const diffs: SyncDiff[] = [];
  const warnings: SyncWarning[] = [];
  const earlyFlags: FlagAction[] = [];
  const parsed: ParsedRow[] = [];
  let blankRows = 0;
  let outsideCycle = 0;
  let inCycleSheetRows = 0;

  for (const row of sheetRows) {
    const read = (field: LogicalField) => cell(row, resolved.map[field]);
    if (hasControlValues(row.values)) {
      earlyFlags.push(flagFor(String(row.rowNumber), `row:${row.rowNumber}`, "invalid_cell", await sha256(canonicalJson(row.values))));
      diffs.push({ row_ref: String(row.rowNumber), outcome: "flag", entry_key: `row:${row.rowNumber}`, reason: "invalid_cell", changes: [], warnings: [] });
      continue;
    }
    const identity = [read("client"), read("product_name"), read("product_code"), read("review_coverage")];
    if (identity.every((value) => !value.trim())) {
      blankRows += 1;
      continue;
    }
    const coverage = parseCoverageText(read("review_coverage"));
    if (!coverage) {
      const hash = await sha256(canonicalJson(row.values));
      earlyFlags.push(flagFor(String(row.rowNumber), `row:${row.rowNumber}`, "unparsed_coverage", hash));
      diffs.push(flagDiff(String(row.rowNumber), `row:${row.rowNumber}`, "unparsed_coverage"));
      continue;
    }
    if (!inCycle(coverage.end)) {
      outsideCycle += 1;
      diffs.push({
        row_ref: String(row.rowNumber),
        outcome: "outside_cycle",
        entry_key: `${coverage.start}|${coverage.end}`,
        changes: [],
        warnings: [],
      });
      continue;
    }
    inCycleSheetRows += 1;
    const built = await buildParsed(row, read, coverage);
    if ("flag" in built) {
      earlyFlags.push(built.flag);
      diffs.push(flagDiff(built.flag.row_ref, built.flag.entry_key, built.flag.reason, built.warnings));
      warnings.push(...built.warnings);
      continue;
    }
    const sample = built.rows[0];
    if (!sample) continue;
    const linked = attachClient(sample, context.clients);
    if ("op" in linked) {
      earlyFlags.push(linked);
      diffs.push(flagDiff(linked.row_ref, linked.entry_key, linked.reason, sample.warnings));
      warnings.push(...sample.warnings);
      continue;
    }
    warnings.push(...sample.warnings);
    for (const item of built.rows) parsed.push({ ...item, clientId: linked.clientId });
  }

  const uniqueParsed: ParsedRow[] = [];
  const seen = new Map<string, ParsedRow[]>();
  for (const row of parsed) {
    const key = scheduleKey(row.clientId, row.productCode, row.start, row.end);
    const group = seen.get(key) ?? [];
    group.push(row);
    seen.set(key, group);
  }
  const duplicateFlags: FlagAction[] = [];
  for (const [key, group] of seen) {
    if (group.length > 1) {
      for (const row of group) {
        duplicateFlags.push(flagFor(row.rowRef, key, "duplicate_sheet_row", row.payloadHash));
        diffs.push(flagDiff(row.rowRef, key, "duplicate_sheet_row", row.warnings));
      }
    } else {
      const only = group[0];
      if (only) uniqueParsed.push(only);
    }
  }

  const actions: SyncAction[] = [...earlyFlags, ...duplicateFlags];
  const matchedIds = new Set<string>();
  const assignments: Array<{ row: ParsedRow; entry: SyncEntry | null; mode: "insert" | "exact" | "shorten" }> = [];
  const rowsForMatch = collapseCombined(uniqueParsed, context.entries, matchedIds, actions, diffs);

  for (const row of rowsForMatch) {
    const exact = context.entries.find((entry) => sameKey(entry, row));
    const fullYear = context.entries.filter((entry) =>
      entry.client_id === row.clientId
      && entry.product_code.toUpperCase() === row.productCode
      && isStandardOneYearCoverage(entry.review_coverage_start, entry.review_coverage_end));
    if (exact) {
      matchedIds.add(exact.id);
      const decision = classifyExisting(row, exact, "exact");
      if (decision === "write") assignments.push({ row, entry: exact, mode: "exact" });
      else {
        actions.push(flagFor(row.rowRef, scheduleKey(row.clientId, row.productCode, row.start, row.end), decision, row.payloadHash));
        diffs.push(flagDiff(row.rowRef, scheduleKey(row.clientId, row.productCode, exact.review_coverage_start, exact.review_coverage_end), decision, row.warnings));
      }
      continue;
    }
    const containers = fullYear.filter((entry) => contains(entry, row));
    const partial = fullYear.filter((entry) => overlaps(entry, row) && !contains(entry, row));
    if (containers.length === 1 && partial.length === 0) {
      const target = containers[0];
      if (!target) continue;
      matchedIds.add(target.id);
      const clash = context.entries.find((entry) => entry.id !== target.id && sameKey(entry, row));
      if (clash) {
        matchedIds.add(clash.id);
        actions.push(flagFor(row.rowRef, scheduleKey(row.clientId, row.productCode, row.start, row.end), "coverage_key_conflict", row.payloadHash));
        diffs.push(flagDiff(row.rowRef, scheduleKey(row.clientId, row.productCode, row.start, row.end), "coverage_key_conflict", row.warnings));
        continue;
      }
      const decision = classifyExisting(row, target, "shorten");
      if (decision === "write") assignments.push({ row, entry: target, mode: "shorten" });
      else {
        const reason = decision === "completed_record" ? "completed_coverage_change" : decision;
        actions.push(flagFor(row.rowRef, scheduleKey(row.clientId, row.productCode, target.review_coverage_start, target.review_coverage_end), reason, row.payloadHash));
        diffs.push(flagDiff(row.rowRef, scheduleKey(row.clientId, row.productCode, target.review_coverage_start, target.review_coverage_end), reason, row.warnings));
      }
      continue;
    }
    if (containers.length > 1 || partial.length > 0) {
      for (const entry of [...containers, ...partial]) matchedIds.add(entry.id);
      actions.push(flagFor(row.rowRef, scheduleKey(row.clientId, row.productCode, row.start, row.end), "ambiguous_coverage", row.payloadHash));
      diffs.push(flagDiff(row.rowRef, scheduleKey(row.clientId, row.productCode, row.start, row.end), "ambiguous_coverage", row.warnings));
      continue;
    }
    assignments.push({ row, entry: null, mode: "insert" });
  }

  const targeted = new Map<string, typeof assignments>();
  for (const assignment of assignments) {
    if (!assignment.entry) continue;
    const group = targeted.get(assignment.entry.id) ?? [];
    group.push(assignment);
    targeted.set(assignment.entry.id, group);
  }
  const accepted = assignments.filter((assignment) => {
    if (!assignment.entry) return true;
    const group = targeted.get(assignment.entry.id) ?? [];
    if (group.length < 2) return true;
    const key = scheduleKey(assignment.row.clientId, assignment.row.productCode, assignment.row.start, assignment.row.end);
    actions.push(flagFor(assignment.row.rowRef, key, "ambiguous_coverage", assignment.row.payloadHash));
    diffs.push(flagDiff(assignment.row.rowRef, key, "ambiguous_coverage", assignment.row.warnings));
    return false;
  });

  let inserts = 0;
  let updates = 0;
  let unchanged = 0;
  const generationWarned = new Set<string>();
  for (const assignment of accepted) {
    const desired = desiredFrom(assignment.row, assignment.entry);
    const hash = await sha256(canonicalJson(desired));
    const key = scheduleKey(assignment.row.clientId, assignment.row.productCode, desired.review_coverage_start, desired.review_coverage_end);
    const changed = fieldChanges(assignment.entry, desired);
    if (assignment.entry && changed.length === 0) {
      unchanged += 1;
      matchedIds.add(assignment.entry.id);
      diffs.push({ row_ref: assignment.row.rowRef, outcome: "unchanged", entry_key: key, changes: [], warnings: assignment.row.warnings });
      continue;
    }
    if (!assignment.entry) {
      inserts += 1;
      const rowWarnings = warningsForInsert(assignment.row, generationWarned, warnings);
      actions.push(insertAction(assignment.row, desired, hash));
      diffs.push({ row_ref: assignment.row.rowRef, outcome: "insert", entry_key: key, changes: changed, warnings: rowWarnings });
      continue;
    }
    updates += 1;
    matchedIds.add(assignment.entry.id);
    actions.push(updateAction(assignment.row, assignment.entry, desired, changed, hash));
    diffs.push({ row_ref: assignment.row.rowRef, outcome: "update", entry_key: key, changes: changed, warnings: assignment.row.warnings });
  }

  const activeEntries = context.entries.filter((entry) => entry.is_active && !entry.archived_at);
  let appOnly = 0;
  for (const entry of activeEntries) {
    if (matchedIds.has(entry.id)) continue;
    appOnly += 1;
    const key = scheduleKey(entry.client_id, entry.product_code.toUpperCase(), entry.review_coverage_start, entry.review_coverage_end);
    const rowRef = `app:${entry.apqr_id}`;
    actions.push(flagFor(rowRef, key, "missing_from_sheet", await sha256(key)));
    diffs.push(flagDiff(rowRef, key, "missing_from_sheet"));
  }

  if (actions.length > MAX_ACTIONS) {
    return emptyPlan(payloadHash, "too_many_actions", sheetRows.length, activeEntries.length);
  }
  actions.sort((a, b) => actionSort(a).localeCompare(actionSort(b)));
  diffs.sort((a, b) => `${a.row_ref}|${a.entry_key}`.localeCompare(`${b.row_ref}|${b.entry_key}`));
  const planHash = await sha256(canonicalJson(actions.map(actionProjection)));
  const flagCount = actions.filter((action) => action.op === "flag").length;
  return {
    blocking: null,
    payloadHash,
    planHash,
    actions,
    diffs,
    warnings,
    counts: { insert: inserts, update: updates, unchanged, flag: flagCount, warning: warnings.length },
    reconcile: {
      sheet_rows: sheetRows.length,
      sheet_rows_in_cycle: inCycleSheetRows,
      app_entries_in_cycle: activeEntries.length,
      blank_rows: blankRows,
      outside_cycle: outsideCycle,
      matched: matchedIds.size,
      sheet_only: inserts,
      app_only: appOnly,
    },
  };
}

export function apqrApplyBody(input: {
  runId: string;
  payloadHash: string;
  planHash: string;
  unchanged: number;
  actions: SyncAction[];
}): Record<string, unknown> {
  return {
    p_run_id: input.runId,
    p_payload_hash: input.payloadHash,
    p_plan_hash: input.planHash,
    p_confirm: true,
    p_unchanged: input.unchanged,
    p_actions: input.actions,
  };
}

export async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
}

function emptyPlan(payloadHash: string, blocking: string, sheetRows: number, appEntries: number): SyncPlan {
  return {
    blocking,
    payloadHash,
    planHash: null,
    actions: [],
    diffs: [],
    warnings: [],
    counts: { insert: 0, update: 0, unchanged: 0, flag: 0, warning: 0 },
    reconcile: {
      sheet_rows: sheetRows,
      sheet_rows_in_cycle: 0,
      app_entries_in_cycle: appEntries,
      blank_rows: 0,
      outside_cycle: 0,
      matched: 0,
      sheet_only: 0,
      app_only: 0,
    },
  };
}

function normalizeRow(row: Record<string, string | number | null>, index: number, headerRows: number): SheetRow {
  const rawNumber = row.row_number;
  const rowNumber = typeof rawNumber === "number" && Number.isInteger(rawNumber) && rawNumber > 0 && rawNumber < 200_000
    ? rawNumber
    : index + headerRows + 1;
  const values: Record<string, string> = {};
  let numericDate = false;
  for (const key of Object.keys(row)) {
    if (key === "row_number" || key === "__proto__" || key === "constructor" || key === "prototype") continue;
    const trimmed = key.trim();
    if (!trimmed) continue;
    const value = row[key];
    if (value === null || value === undefined) continue;
    if (typeof value === "number") numericDate = true;
    values[trimmed] = String(value).trim();
  }
  return { rowNumber, values, numericDate };
}

function resolveColumns(
  available: string[],
  override: PreviewInput["columns"],
): { map: Record<LogicalField, string> } | { blocking: string } {
  const map = {} as Record<LogicalField, string>;
  const used = new Map<string, LogicalField>();
  for (const field of LOGICAL_FIELDS) {
    const wanted = override?.[field];
    if (wanted) {
      const found = findHeader(available, wanted);
      if (!found) return { blocking: `missing_column:${field}` };
      const previous = used.get(normHeader(found));
      if (previous) return { blocking: `ambiguous_header:${field}` };
      used.set(normHeader(found), field);
      map[field] = found;
      continue;
    }
    const matches = available.filter((header) => ALIASES[field].some((alias) => headerMatches(normHeader(header), normHeader(alias))));
    const unique = [...new Set(matches.map((header) => normHeader(header)))];
    if (unique.length !== 1) return { blocking: unique.length === 0 ? `missing_column:${field}` : `ambiguous_header:${field}` };
    const found = matches[0];
    if (!found) return { blocking: `missing_column:${field}` };
    const previous = used.get(normHeader(found));
    if (previous) return { blocking: `ambiguous_header:${field}` };
    used.set(normHeader(found), field);
    map[field] = found;
  }
  return { map };
}

function findHeader(available: string[], wanted: string): string | null {
  return available.find((header) => header.trim() === wanted.trim())
    ?? available.find((header) => normHeader(header) === normHeader(wanted))
    ?? null;
}

function headerMatches(header: string, alias: string): boolean {
  if (header === alias) return true;
  if (header.startsWith(`${alias} `) || header.endsWith(` ${alias}`)) return true;
  return alias.includes(" ") && header.includes(alias);
}

function normHeader(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

function cell(row: SheetRow, header: string): string {
  if (row.values[header] !== undefined) return row.values[header];
  const key = Object.keys(row.values).find((item) => normHeader(item) === normHeader(header));
  return key ? row.values[key] ?? "" : "";
}

async function buildParsed(
  row: SheetRow,
  read: (field: LogicalField) => string,
  coverage: { start: string; end: string },
): Promise<{ rows: ParsedRow[] } | { flag: FlagAction; warnings: SyncWarning[] }> {
  const rowRef = String(row.rowNumber);
  const hash = await sha256(canonicalJson(row.values));
  const warnings: SyncWarning[] = [];
  const fail = (reason: string) => ({ flag: flagFor(rowRef, `row:${row.rowNumber}`, reason, hash), warnings });
  if (row.numericDate && [read("review_coverage"), read("stability_pull_out"), read("apqr_generation"), read("commitment"), read("data_submission")].some((value) => /^\d+(\.\d+)?$/.test(value))) {
    return fail("ambiguous_date");
  }
  const clientName = read("client").trim();
  const productName = read("product_name").trim();
  if (!productName) return fail("missing_product_name");
  const split = splitProductCodes(read("product_code"));
  if ("ambiguous" in split || split.codes.length === 0) return fail("ambiguous_product_code");
  const productCodes = split.codes;
  const months = parseMonths(read("months_reviewed"));
  if (months === "invalid") return fail("months_unparsed");
  if (months === "blank") warnings.push(warn(rowRef, "months_blank", "No. of Months Reviewed is blank. The coverage dates were used."));
  else if (monthsSpanned(coverage.start, coverage.end) !== months) return fail("months_mismatch");
  const pullRaw = read("stability_pull_out");
  const pullOut = parseOptionalDay(pullRaw);
  if (pullRaw && !pullOut) return fail("ambiguous_date");
  const generationRaw = read("apqr_generation");
  const generation = parseGeneration(generationRaw);
  if (generationRaw && !generation) return fail("ambiguous_date");
  const commitmentRaw = read("commitment");
  if (!commitmentRaw) return fail("missing_commitment");
  const commitment = parseDay(commitmentRaw);
  if (!commitment) return fail("ambiguous_date");
  const submissionRaw = read("data_submission");
  const dataSubmission = submissionRaw ? parseDay(submissionRaw) : null;
  if (submissionRaw && !dataSubmission) return fail("ambiguous_date");
  const expected = addCalendarDays(coverage.end, SOP_COMMITMENT_DAYS);
  if (commitment !== expected) {
    warnings.push(warn(
      rowRef,
      "sop_10_1_280",
      `Sheet commitment ${commitment} is not coverage end ${coverage.end} plus 90 days (${expected}). SOP 10.1.280. The sheet date is kept.`,
    ));
  }
  return {
    rows: productCodes.map((productCode) => ({
      rowNumber: row.rowNumber,
      rowRef,
      payloadHash: hash,
      clientId: "",
      clientName,
      productName,
      productCode,
      start: coverage.start,
      end: coverage.end,
      pullOut,
      generation: generation?.iso ?? null,
      generationDayAssumed: generation?.assumedDay === true,
      commitment,
      dataSubmission,
      warnings,
      codes: productCodes,
    })),
  };
}

function attachClient(row: ParsedRow, clients: SyncClient[]): ParsedRow | FlagAction {
  const name = normHeader(row.clientName);
  const matches = clients.filter((client) => client.status === "active" && normHeader(client.client_name) === name);
  if (matches.length !== 1) {
    return flagFor(row.rowRef, `row:${row.rowNumber}|${name.slice(0, 160)}`, matches.length === 0 ? "unknown_client" : "ambiguous_client", row.payloadHash);
  }
  const client = matches[0];
  if (!client) return flagFor(row.rowRef, `row:${row.rowNumber}`, "unknown_client", row.payloadHash);
  return { ...row, clientId: client.id };
}

function classifyExisting(row: ParsedRow, entry: SyncEntry, mode: "exact" | "shorten"): "write" | "inactive_entry" | "completed_record" {
  const desired = desiredFrom(row, entry);
  const changed = fieldChanges(entry, desired).length > 0;
  if (!entry.is_active || entry.archived_at) return changed || mode === "shorten" ? "inactive_entry" : "write";
  if (!isCompletedEntry(entry)) return "write";
  if (!changed && mode === "exact") return "write";
  return "completed_record";
}

function desiredFrom(row: ParsedRow, existing: SyncEntry | null): Desired {
  const commitment = lockDate(existing?.commitment_schedule ?? null, existing?.commitment_schedule_adjustment_reason ?? null, row.commitment);
  const pull = lockDate(existing?.stability_pull_out_date ?? null, existing?.stability_pull_out_adjustment_reason ?? null, row.pullOut);
  const generation = existing
    ? { date: existing.apqr_generation_date, reason: existing.apqr_generation_adjustment_reason }
    : { date: row.generation, reason: row.generation ? SYNC_ADJUSTMENT_REASON : null };
  const coverageChanged = !existing || existing.review_coverage_start !== row.start || existing.review_coverage_end !== row.end;
  let coverageReason = existing?.review_coverage_adjustment_reason ?? null;
  if (!existing) coverageReason = isStandardOneYearCoverage(row.start, row.end) ? null : SYNC_ADJUSTMENT_REASON;
  else if (coverageChanged || (!isStandardOneYearCoverage(row.start, row.end) && !coverageReason)) coverageReason = SYNC_ADJUSTMENT_REASON;
  return {
    product_name: row.productName,
    product_code: row.productCode,
    review_coverage_start: row.start,
    review_coverage_end: row.end,
    commitment_schedule: commitment.date ?? row.commitment,
    stability_pull_out_date: pull.date,
    apqr_generation_date: generation.date,
    scheduler_remarks: row.dataSubmission
      ? mergeDataSubmission(existing?.scheduler_remarks ?? null, row.dataSubmission)
      : canonicalRemarks(existing?.scheduler_remarks ?? null),
    review_coverage_adjustment_reason: coverageReason,
    commitment_schedule_adjustment_reason: commitment.reason,
    stability_pull_out_adjustment_reason: pull.reason,
    apqr_generation_adjustment_reason: generation.reason,
  };
}

function lockDate(existingDate: string | null, existingReason: string | null, sheetDate: string | null): { date: string | null; reason: string | null } {
  if (!sheetDate) return { date: existingDate, reason: existingReason };
  if (existingDate === sheetDate && existingReason) return { date: existingDate, reason: existingReason };
  return { date: sheetDate, reason: SYNC_ADJUSTMENT_REASON };
}

function fieldChanges(existing: SyncEntry | null, desired: Desired): FieldChange[] {
  const changes: FieldChange[] = [];
  for (const field of DESIRED_FIELDS) {
    if (existing && (field === "apqr_generation_date" || field === "apqr_generation_adjustment_reason")) continue;
    const from = existing ? canonicalField(existing, field) : null;
    const to = desired[field];
    if ((from ?? null) !== (to ?? null)) changes.push({ field, from, to });
  }
  return changes;
}

function canonicalField(entry: SyncEntry, field: (typeof DESIRED_FIELDS)[number]): string | null {
  if (field === "scheduler_remarks") return canonicalRemarks(entry.scheduler_remarks);
  if (field === "product_code") return entry.product_code.toUpperCase();
  return entry[field] ?? null;
}

function canonicalRemarks(raw: string | null): string | null {
  const lines = parseSchedulerRemarkList(raw);
  return lines.length ? JSON.stringify(lines) : null;
}

function insertAction(row: ParsedRow, desired: Desired, hash: string): InsertAction {
  return {
    op: "insert",
    row_ref: row.rowRef,
    entry_key: scheduleKey(row.clientId, row.productCode, desired.review_coverage_start, desired.review_coverage_end),
    client_id: row.clientId,
    product_name: desired.product_name,
    product_code: desired.product_code,
    review_coverage_start: desired.review_coverage_start,
    review_coverage_end: desired.review_coverage_end,
    commitment_schedule: desired.commitment_schedule,
    stability_pull_out_date: desired.stability_pull_out_date,
    apqr_generation_date: desired.apqr_generation_date,
    scheduler_remarks: desired.scheduler_remarks,
    set_coverage_reason: desired.review_coverage_adjustment_reason === SYNC_ADJUSTMENT_REASON,
    source_hash: hash,
  };
}

function updateAction(row: ParsedRow, entry: SyncEntry, desired: Desired, changes: FieldChange[], hash: string): UpdateAction {
  const changed = new Set(changes.map((change) => change.field));
  const fields: UpdateAction["fields"] = {};
  if (changed.has("product_name")) fields.product_name = desired.product_name;
  if (changed.has("review_coverage_start")) fields.review_coverage_start = desired.review_coverage_start;
  if (changed.has("review_coverage_end")) fields.review_coverage_end = desired.review_coverage_end;
  if (changed.has("commitment_schedule") || changed.has("commitment_schedule_adjustment_reason")) {
    fields.commitment_schedule = desired.commitment_schedule;
  }
  if (changed.has("stability_pull_out_date") || changed.has("stability_pull_out_adjustment_reason")) {
    fields.stability_pull_out_date = desired.stability_pull_out_date;
  }
  if (changed.has("scheduler_remarks")) fields.scheduler_remarks = desired.scheduler_remarks;
  if (changed.has("review_coverage_adjustment_reason")) fields.set_coverage_reason = true;
  return {
    op: "update",
    row_ref: row.rowRef,
    entry_key: scheduleKey(row.clientId, row.productCode, desired.review_coverage_start, desired.review_coverage_end),
    id: entry.id,
    client_id: entry.client_id,
    product_code: desired.product_code,
    source_hash: hash,
    fields,
  };
}

function flagFor(rowRef: string, entryKey: string, reason: string, payloadHash: string): FlagAction {
  return {
    op: "flag",
    row_ref: rowRef,
    entry_key: entryKey.slice(0, 300),
    reason,
    payload_hash: HASH_RE.test(payloadHash) ? payloadHash : payloadHash.slice(0, 64).padEnd(64, "0"),
    detail: FLAG_DETAIL[reason] ?? "This row needs review.",
  };
}

function flagDiff(rowRef: string, entryKey: string, reason: string, rowWarnings: SyncWarning[] = []): SyncDiff {
  return { row_ref: rowRef, outcome: "flag", entry_key: entryKey, reason, changes: [], warnings: rowWarnings };
}

function warn(rowRef: string, code: string, message: string): SyncWarning {
  return { row_ref: rowRef, code, message };
}

function warningsForInsert(row: ParsedRow, warned: Set<string>, planWarnings: SyncWarning[]): SyncWarning[] {
  if (!row.generationDayAssumed) return row.warnings;
  const warning = warn(row.rowRef, "generation_day_assumed", "Drafting month has no day. The last day of that month is stored.");
  if (!warned.has(row.rowRef)) {
    warned.add(row.rowRef);
    planWarnings.push(warning);
  }
  return [...row.warnings, warning];
}

function scheduleKey(clientId: string, productCode: string, start: string, end: string): string {
  return `${clientId}|${productCode}|${start}|${end}`;
}

function collapseCombined(
  rows: ParsedRow[],
  entries: SyncEntry[],
  matchedIds: Set<string>,
  actions: SyncAction[],
  diffs: SyncDiff[],
): ParsedRow[] {
  const collapsed: ParsedRow[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.rowRef)) continue;
    seen.add(row.rowRef);
    const group = rows.filter((item) => item.rowRef === row.rowRef);
    const sample = group[0];
    if (!sample || sample.codes.length < 2 || group.length !== sample.codes.length) {
      collapsed.push(...group);
      continue;
    }
    const matches = entries.filter((entry) => combinedCodeMatch(entry, sample));
    if (matches.length === 1 && matches[0]) {
      collapsed.push({ ...sample, productCode: matches[0].product_code.toUpperCase() });
      continue;
    }
    if (matches.length > 1) {
      const key = scheduleKey(sample.clientId, [...sample.codes].sort().join("/"), sample.start, sample.end);
      actions.push(flagFor(sample.rowRef, key, "ambiguous_combined_code", sample.payloadHash));
      diffs.push(flagDiff(sample.rowRef, key, "ambiguous_combined_code", sample.warnings));
      for (const entry of matches) matchedIds.add(entry.id);
      continue;
    }
    collapsed.push(...group);
  }
  return collapsed;
}

function combinedCodeMatch(entry: SyncEntry, row: ParsedRow): boolean {
  if (row.codes.length < 2) return false;
  if (entry.client_id !== row.clientId) return false;
  if (entry.review_coverage_start !== row.start || entry.review_coverage_end !== row.end) return false;
  const split = splitProductCodes(entry.product_code);
  if ("ambiguous" in split || split.codes.length !== row.codes.length) return false;
  const stored = [...split.codes].sort();
  const sheet = [...row.codes].sort();
  return stored.every((code, index) => code === sheet[index]);
}

function sameKey(entry: SyncEntry, row: ParsedRow): boolean {
  return entry.client_id === row.clientId
    && entry.product_code.toUpperCase() === row.productCode
    && entry.review_coverage_start === row.start
    && entry.review_coverage_end === row.end;
}

function contains(outer: { review_coverage_start: string; review_coverage_end: string }, inner: { start: string; end: string }): boolean {
  return inner.start >= outer.review_coverage_start
    && inner.end <= outer.review_coverage_end
    && (inner.start !== outer.review_coverage_start || inner.end !== outer.review_coverage_end);
}

function overlaps(outer: { review_coverage_start: string; review_coverage_end: string }, inner: { start: string; end: string }): boolean {
  return outer.review_coverage_start <= inner.end && inner.start <= outer.review_coverage_end;
}

function actionSort(action: SyncAction): string {
  return `${action.op}|${action.entry_key}|${action.row_ref}`;
}

function actionProjection(action: SyncAction): unknown {
  if (action.op === "flag") {
    return { op: action.op, row_ref: action.row_ref, entry_key: action.entry_key, reason: action.reason };
  }
  if (action.op === "insert") {
    return {
      op: action.op,
      row_ref: action.row_ref,
      entry_key: action.entry_key,
      client_id: action.client_id,
      product_name: action.product_name,
      product_code: action.product_code,
      review_coverage_start: action.review_coverage_start,
      review_coverage_end: action.review_coverage_end,
      commitment_schedule: action.commitment_schedule,
      stability_pull_out_date: action.stability_pull_out_date,
      apqr_generation_date: action.apqr_generation_date,
      scheduler_remarks: action.scheduler_remarks,
      set_coverage_reason: action.set_coverage_reason,
    };
  }
  return {
    op: action.op,
    row_ref: action.row_ref,
    entry_key: action.entry_key,
    id: action.id,
    client_id: action.client_id,
    product_code: action.product_code,
    fields: action.fields,
  };
}

function hasControlValues(values: Record<string, string>): boolean {
  return Object.values(values).some((value) => hasControl(value));
}

function hasControl(value: string): boolean {
  for (const char of value) {
    const code = char.charCodeAt(0);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

function parseMonths(value: string): number | "blank" | "invalid" {
  if (!value.trim()) return "blank";
  const match = /^(\d{1,2})(?:\s*months?)?$/i.exec(value.trim());
  if (!match) return "invalid";
  const months = Number(match[1]);
  return months >= 1 && months <= 36 ? months : "invalid";
}

function monthsSpanned(start: string, end: string): number | null {
  for (let months = 1; months <= 36; months += 1) {
    if (addCalendarDays(addCalendarMonths(start, months), -1) === end) return months;
  }
  return null;
}

function parseOptionalDay(value: string): string | null {
  if (!value.trim()) return null;
  return parseDay(value);
}

function parseGeneration(value: string): { iso: string; assumedDay: boolean } | null {
  if (!value.trim()) return null;
  const day = parseDay(value);
  if (day) return { iso: day, assumedDay: false };
  const month = parseMonth(value);
  if (!month) return null;
  return { iso: month, assumedDay: true };
}

function parseMonth(value: string): string | null {
  const text = value.trim().replace(/,/g, " ").replace(/\s+/g, " ");
  const named = /^([A-Za-z]+)\s+(\d{4})$/.exec(text);
  if (named) {
    const month = MONTHS[(named[1] ?? "").toLowerCase()];
    return month ? lastDayOfMonth(Number(named[2]), month) : null;
  }
  const numeric = /^(\d{1,2})\s+(\d{4})$/.exec(text);
  if (!numeric) return null;
  return lastDayOfMonth(Number(numeric[2]), Number(numeric[1]));
}

function lastDayOfMonth(year: number, month: number): string | null {
  if (month < 1 || month > 12) return null;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return isoDate(year, month, last);
}

function parseDay(value: string): string | null {
  const text = value.trim().replace(/,/g, " ").replace(/\s+/g, " ");
  if (/^\d+(\.\d+)?$/.test(text)) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (iso) return isoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const numeric = /^(\d{1,2})[./\s-](\d{1,2})[./\s-](\d{4})$/.exec(text);
  if (numeric) return isoDate(Number(numeric[3]), Number(numeric[2]), Number(numeric[1]));
  const named = /^(\d{1,2})[./\s-]([A-Za-z]+)[./\s-](\d{4})$/.exec(text);
  if (!named) return null;
  const month = MONTHS[(named[2] ?? "").toLowerCase()];
  return month ? isoDate(Number(named[3]), month, Number(named[1])) : null;
}

function isoDate(year: number, month: number, day: number): string | null {
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}
