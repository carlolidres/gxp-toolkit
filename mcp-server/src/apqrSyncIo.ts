import { accountBlockReason } from "./access";
import {
  CYCLE_END_FROM,
  CYCLE_END_TO,
  planApqrSync,
  type ApplyInput,
  type PreviewInput,
  type SyncClient,
  type SyncEntry,
  type SyncPlan,
} from "./apqrSync";
import type { UserDb } from "./supabase";

const PAGE = 200;
const ENTRY_SELECT = [
  "id",
  "apqr_id",
  "client_id",
  "product_name",
  "product_code",
  "review_coverage_start",
  "review_coverage_end",
  "stability_pull_out_date",
  "commitment_schedule",
  "apqr_generation_date",
  "scheduler_remarks",
  "review_coverage_adjustment_reason",
  "commitment_schedule_adjustment_reason",
  "stability_pull_out_adjustment_reason",
  "apqr_generation_adjustment_reason",
  "commitment_schedule_status",
  "is_active",
  "archived_at",
  "source_hash",
  "apqr_records(apqr_report_status,date_client_signed)",
].join(",");

const RUN_SELECT = "id,status,actor_user_id,payload_hash,plan_hash,blocking_error,insert_count,update_count,unchanged_count,flag_count,warning_count,error_count";

export async function previewApqrScheduleSync(
  input: PreviewInput,
  db: UserDb,
  actor: { userId: string },
): Promise<Record<string, unknown>> {
  const profileId = await requireProfile(db, actor.userId);
  const context = await loadContext(db);
  const plan = await planApqrSync(input, context);
  const rows = await db.insert({
    table: "apqr_sync_runs",
    select: "id,status",
    body: runBody(input.source_ref, profileId, actor.userId, plan),
  });
  const runId = rows[0]?.id;
  if (rows.length !== 1 || typeof runId !== "string") throw new Error("The preview run was not saved.");
  return { run_id: runId, status: "preview", ...publicPlan(plan) };
}

export async function applyApqrScheduleSync(
  input: ApplyInput,
  db: UserDb,
  actor: { userId: string },
): Promise<Record<string, unknown>> {
  await requireProfile(db, actor.userId);
  const runs = await db.select({
    table: "apqr_sync_runs",
    select: RUN_SELECT,
    filters: { id: `eq.${input.preview_run_id}` },
    limit: 1,
    offset: 0,
  });
  const run = runs[0];
  if (!run) throw new Error("Preview run was not found.");
  if (run.actor_user_id !== actor.userId) throw new Error("This preview belongs to another user.");
  const plan = await planApqrSync(input, await loadContext(db));
  if (run.payload_hash !== plan.payloadHash || run.plan_hash !== plan.planHash) {
    throw new Error("This preview does not match these rows.");
  }
  if (typeof run.blocking_error === "string" && run.blocking_error) {
    throw new Error("This preview cannot be applied.");
  }
  if (run.status === "applied") {
    return { run_id: input.preview_run_id, status: "applied", idempotent: true, ...storedCounts(run) };
  }
  if (run.status !== "preview" || !plan.planHash) throw new Error("This preview cannot be applied.");
  const applied = await db.applyApqrScheduleSync({
    runId: input.preview_run_id,
    payloadHash: plan.payloadHash,
    planHash: plan.planHash,
    unchanged: plan.counts.unchanged,
    actions: plan.actions,
  });
  return {
    run_id: input.preview_run_id,
    status: "applied",
    idempotent: applied.idempotent === true,
    ...publicPlan(plan),
    results: Array.isArray(applied.results) ? applied.results : [],
  };
}

export async function listApqrSyncFlags(
  input: { status: "open" | "resolved" | "all"; run_id?: string; limit: number; offset: number },
  db: UserDb,
): Promise<Record<string, unknown>> {
  const filters: Record<string, string> = {};
  if (input.status !== "all") filters.status = `eq.${input.status}`;
  if (input.run_id) filters.run_id = `eq.${input.run_id}`;
  const rows = await db.select({
    table: "apqr_sync_flags",
    select: "id,run_id,row_ref,entry_key,reason,payload_hash,detail,status,created_at",
    filters,
    limit: input.limit,
    offset: input.offset,
    order: "created_at.desc",
  });
  return {
    limit: input.limit,
    offset: input.offset,
    returned: rows.length,
    truncated: rows.length === input.limit,
    rows: rows.map(publicFlag),
  };
}

async function requireProfile(db: UserDb, actorId: string): Promise<string> {
  const user = await db.currentUser();
  if (user.id !== actorId) throw new Error("Sign-in could not be confirmed.");
  const profiles = await db.select({
    table: "profiles",
    select: "id,active",
    filters: { auth_user_id: `eq.${user.id}` },
    limit: 2,
    offset: 0,
  });
  const profile = profiles.length === 1 ? profiles[0] : null;
  const blocked = accountBlockReason(profile ? { active: profile.active === true } : null);
  if (!profile || blocked || typeof profile.id !== "string") {
    throw new Error(blocked ?? "No GxP Toolkit profile exists for this user.");
  }
  return profile.id;
}

async function loadContext(db: UserDb): Promise<{ clients: SyncClient[]; entries: SyncEntry[] }> {
  const [clientRows, entryRows] = await Promise.all([
    selectAll(db, "apqr_clients", "id,client_name,status", { status: "eq.active" }),
    selectAll(db, "apqr_scheduler_entries", ENTRY_SELECT, {
      and: `(review_coverage_end.gte.${CYCLE_END_FROM},review_coverage_end.lte.${CYCLE_END_TO})`,
    }),
  ]);
  return {
    clients: clientRows.map(asClient),
    entries: entryRows.map(asEntry),
  };
}

async function selectAll(
  db: UserDb,
  table: "apqr_clients" | "apqr_scheduler_entries",
  select: string,
  filters: Record<string, string>,
): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  let cursor = "";
  for (let page = 0; page < 10; page += 1) {
    const next = { ...filters };
    if (cursor) next.id = `gt.${cursor}`;
    const batch = await db.select({ table, select, filters: next, limit: PAGE, offset: 0, order: "id.asc" });
    rows.push(...batch);
    if (batch.length < PAGE) return rows;
    const last = batch[batch.length - 1]?.id;
    if (typeof last !== "string" || last === cursor) throw new Error("Could not read the full schedule.");
    cursor = last;
  }
  throw new Error("The schedule cycle is larger than this sync can read.");
}

function runBody(sourceRef: string, profileId: string, userId: string, plan: SyncPlan): Record<string, unknown> {
  return {
    source_ref: sourceRef.trim(),
    status: "preview",
    payload_hash: plan.payloadHash,
    plan_hash: plan.planHash,
    actor_user_id: userId,
    actor_profile_id: profileId,
    sheet_row_count: plan.reconcile.sheet_rows,
    app_entry_count: plan.reconcile.app_entries_in_cycle,
    insert_count: plan.counts.insert,
    update_count: plan.counts.update,
    unchanged_count: plan.counts.unchanged,
    flag_count: plan.counts.flag,
    warning_count: plan.counts.warning,
    error_count: plan.blocking ? 1 : 0,
    errors: plan.blocking ? [{ row_ref: "", reason: plan.blocking }] : [],
    blocking_error: plan.blocking,
    cycle_end_from: CYCLE_END_FROM,
    cycle_end_to: CYCLE_END_TO,
    started_at: new Date().toISOString(),
  };
}

function publicPlan(plan: SyncPlan): Record<string, unknown> {
  return {
    blocking: plan.blocking,
    counts: plan.counts,
    reconcile: plan.reconcile,
    warnings: plan.warnings,
    diffs: plan.diffs,
  };
}

function storedCounts(run: Record<string, unknown>): Record<string, unknown> {
  return {
    counts: {
      insert: numberOrZero(run.insert_count),
      update: numberOrZero(run.update_count),
      unchanged: numberOrZero(run.unchanged_count),
      flag: numberOrZero(run.flag_count),
      warning: numberOrZero(run.warning_count),
    },
  };
}

function publicFlag(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of ["id", "run_id", "row_ref", "entry_key", "reason", "payload_hash", "detail", "status", "created_at"]) {
    const value = row[key];
    out[key] = typeof value === "string" ? value.slice(0, 300) : value ?? null;
  }
  return out;
}

function asClient(row: Record<string, unknown>): SyncClient {
  return {
    id: text(row.id),
    client_name: text(row.client_name),
    status: text(row.status),
  };
}

function asEntry(row: Record<string, unknown>): SyncEntry {
  const record = linkedRecord(row.apqr_records);
  return {
    id: text(row.id),
    apqr_id: text(row.apqr_id),
    client_id: text(row.client_id),
    product_name: text(row.product_name),
    product_code: text(row.product_code),
    review_coverage_start: day(row.review_coverage_start),
    review_coverage_end: day(row.review_coverage_end),
    stability_pull_out_date: row.stability_pull_out_date ? day(row.stability_pull_out_date) : null,
    commitment_schedule: day(row.commitment_schedule),
    apqr_generation_date: row.apqr_generation_date ? day(row.apqr_generation_date) : null,
    scheduler_remarks: typeof row.scheduler_remarks === "string" ? row.scheduler_remarks : null,
    review_coverage_adjustment_reason: optionalText(row.review_coverage_adjustment_reason),
    commitment_schedule_adjustment_reason: optionalText(row.commitment_schedule_adjustment_reason),
    stability_pull_out_adjustment_reason: optionalText(row.stability_pull_out_adjustment_reason),
    apqr_generation_adjustment_reason: optionalText(row.apqr_generation_adjustment_reason),
    commitment_schedule_status: text(row.commitment_schedule_status),
    is_active: row.is_active !== false,
    archived_at: optionalText(row.archived_at),
    source_hash: optionalText(row.source_hash),
    report_status: record.report_status,
    date_client_signed: record.date_client_signed,
  };
}

function linkedRecord(value: unknown): { report_status: string | null; date_client_signed: string | null } {
  const rows = Array.isArray(value) ? value : value && typeof value === "object" ? [value] : [];
  let report: string | null = null;
  let signed: string | null = null;
  for (const item of rows) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    if (record.apqr_report_status === "Client Approved") report = "Client Approved";
    else if (!report && typeof record.apqr_report_status === "string") report = record.apqr_report_status;
    if (!signed && typeof record.date_client_signed === "string" && record.date_client_signed) {
      signed = record.date_client_signed.slice(0, 10);
    }
  }
  return { report_status: report, date_client_signed: signed };
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function optionalText(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function day(value: unknown): string {
  return text(value).slice(0, 10);
}

function numberOrZero(value: unknown): number {
  return typeof value === "number" ? value : 0;
}
