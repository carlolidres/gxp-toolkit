import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, test } from "node:test";
import {
  CYCLE_END_FROM,
  CYCLE_END_TO,
  DATA_SUBMISSION_PREFIX,
  SYNC_ADJUSTMENT_REASON,
  inCycle,
  isStandardOneYearCoverage,
  parseCoverageText,
  planApqrSync,
  splitProductCodes,
  type PreviewInput,
  type SyncAction,
  type SyncContext,
  type SyncEntry,
  type SyncPlan,
} from "../src/apqrSync.ts";
import type { SelectSpec, UserDb } from "../src/supabase.ts";
import { executeTool } from "../src/tools.ts";

const CLIENT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER = "11111111-1111-4111-8111-111111111111";
const ACTOR = { userId: USER, email: "ada@example.com" };

const BASE_ROW = {
  Client: "Synthetic Client",
  "Product Name": "Synthetic Tablet",
  "Product Code": "SYN1",
  "Review Coverage": "01 11 2026 to 31 10 2027",
  "No. of Months Reviewed": "12",
  "Stability Pull-out Date": "01 09 2027",
  "Drafting Month/APQR Generation Date": "30 11 2027",
  "Deadline/Commitment Date": "29 01 2028",
  "Data Submission to Validation": "15 09 2027",
};

describe("APQR schedule sync planner", () => {
  test("parses coverage text and keeps 31 Oct 2026 inside the cycle", () => {
    assert.deepEqual(parseCoverageText("01 11 2025 to 31 10 2026"), {
      start: "2025-11-01",
      end: "2026-10-31",
    });
    assert.equal(inCycle("2026-10-31"), true);
    assert.equal(inCycle("2027-10-31"), true);
    assert.equal(inCycle("2026-10-30"), false);
    assert.equal(inCycle("2027-11-01"), false);
    assert.equal(isStandardOneYearCoverage("2026-11-01", "2027-10-31"), true);
    assert.equal(CYCLE_END_FROM, "2026-10-31");
    assert.equal(CYCLE_END_TO, "2027-10-31");
  });

  test("splits explicit multi-code cells and flags spaced cells", () => {
    assert.deepEqual(splitProductCodes("syn1, syn2"), { codes: ["SYN1", "SYN2"] });
    assert.deepEqual(splitProductCodes("SYN1 and SYN2"), { codes: ["SYN1", "SYN2"] });
    assert.deepEqual(splitProductCodes("SYN1 SYN2"), { ambiguous: true });
    assert.deepEqual(splitProductCodes("SYN1,,SYN2"), { ambiguous: true });
  });

  test("inserts one row per clear code and stores the validation date in remarks", async () => {
    const plan = await planApqrSync(input([{
      ...BASE_ROW,
      "Product Code": "syn1, SYN2",
    }]), emptyContext());
    assert.equal(plan.blocking, null);
    assert.equal(plan.counts.insert, 2);
    assert.equal(plan.counts.flag, 0);
    const inserts = plan.actions.filter((action) => action.op === "insert");
    assert.deepEqual(inserts.map((action) => action.op === "insert" ? action.product_code : ""), ["SYN1", "SYN2"]);
    const remarks = inserts[0]?.op === "insert" ? inserts[0].scheduler_remarks : "";
    assert.match(remarks ?? "", /Data Submission to Validation: 2027-09-15/);
    assert.equal(inserts.every((action) => action.op !== "insert" || action.commitment_schedule === "2028-01-29"), true);
  });

  test("flags an ambiguous code and an unknown client instead of writing", async () => {
    const ambiguous = await planApqrSync(input([{ ...BASE_ROW, "Product Code": "SYN1 SYN2" }]), emptyContext());
    assert.equal(ambiguous.counts.insert, 0);
    assert.equal(ambiguous.actions.some((action) => action.op === "flag" && action.reason === "ambiguous_product_code"), true);

    const unknown = await planApqrSync(input([{ ...BASE_ROW, Client: "Nobody" }]), emptyContext());
    assert.equal(unknown.counts.insert, 0);
    assert.equal(unknown.actions.some((action) => action.op === "flag" && action.reason === "unknown_client"), true);
    assert.equal(unknown.actions.some((action) => action.op === "insert"), false);
  });

  test("does not update a completed row and does not insert a duplicate coverage", async () => {
    const existing = entry({
      product_name: "Previous Name",
      report_status: "Client Approved",
    });
    const plan = await planApqrSync(input([BASE_ROW]), context([existing]));
    assert.equal(plan.counts.update, 0);
    assert.equal(plan.counts.insert, 0);
    assert.equal(plan.actions.some((action) => action.op === "flag" && action.reason === "completed_record"), true);

    const signed = entry({ date_client_signed: "2027-02-01", product_name: "Previous Name" });
    const signedPlan = await planApqrSync(input([BASE_ROW]), context([signed]));
    assert.equal(signedPlan.counts.update, 0);
    assert.equal(signedPlan.actions.some((action) => action.op === "flag" && action.reason === "completed_record"), true);
  });

  test("shortens one full-year row instead of inserting a second coverage", async () => {
    const fullYear = entry({
      review_coverage_start: "2026-11-01",
      review_coverage_end: "2027-10-31",
      commitment_schedule: "2028-01-29",
      commitment_schedule_adjustment_reason: SYNC_ADJUSTMENT_REASON,
    });
    const plan = await planApqrSync(input([{
      ...BASE_ROW,
      "Review Coverage": "01 01 2027 to 31 10 2027",
      "No. of Months Reviewed": "10",
    }]), context([fullYear]));
    assert.equal(plan.counts.insert, 0);
    assert.equal(plan.counts.update, 1);
    const update = plan.actions.find((action) => action.op === "update");
    assert.equal(update?.op === "update" ? update.id : "", fullYear.id);
    assert.equal(update?.op === "update" ? update.fields.review_coverage_start : "", "2027-01-01");
    assert.equal(plan.actions.some((action) => action.op === "insert"), false);
  });

  test("flags a completed full-year row instead of shortening it", async () => {
    const fullYear = entry({ report_status: "Client Approved" });
    const plan = await planApqrSync(input([{
      ...BASE_ROW,
      "Review Coverage": "01 01 2027 to 31 10 2027",
      "No. of Months Reviewed": "10",
    }]), context([fullYear]));
    assert.equal(plan.counts.insert, 0);
    assert.equal(plan.counts.update, 0);
    assert.equal(plan.actions.some((action) => action.op === "flag" && action.reason === "completed_coverage_change"), true);
  });

  test("flags an app row missing from the sheet and never deletes", async () => {
    const plan = await planApqrSync(input([BASE_ROW]), context([
      entry({ product_code: "SYN9", apqr_id: "APQR-2026-0009" }),
    ]));
    assert.equal(plan.actions.some((action) => action.op === "flag" && action.reason === "missing_from_sheet"), true);
    assert.equal(plan.actions.some((action) => action.op !== "insert" && action.op !== "update" && action.op !== "flag"), false);
    assert.equal(plan.reconcile.app_only, 1);
    assert.equal(plan.reconcile.sheet_rows, 1);
  });

  test("warns when the commitment is not coverage end plus 90 days and keeps the sheet date", async () => {
    const plan = await planApqrSync(input([{
      ...BASE_ROW,
      "Deadline/Commitment Date": "31 01 2028",
    }]), emptyContext());
    assert.equal(plan.counts.insert, 1);
    assert.equal(plan.warnings.some((warning) => warning.code === "sop_10_1_280"), true);
    const insert = plan.actions.find((action) => action.op === "insert");
    assert.equal(insert?.op === "insert" ? insert.commitment_schedule : "", "2028-01-31");
  });

  test("a second plan of the same rows does not insert or update again", async () => {
    const first = await planApqrSync(input([BASE_ROW]), context([
      entry({ product_code: "SYN9", apqr_id: "APQR-2026-0009" }),
    ]));
    const second = await planApqrSync(input([BASE_ROW]), context(materialize(first, [
      entry({ product_code: "SYN9", apqr_id: "APQR-2026-0009" }),
    ])));
    assert.equal(second.counts.insert, 0);
    assert.equal(second.counts.update, 0);
    assert.equal(second.counts.unchanged, 1);
    assert.equal(second.counts.flag, first.counts.flag);
    assert.equal(second.planHash, (await planApqrSync(input([BASE_ROW]), context(materialize(first, [
      entry({ product_code: "SYN9", apqr_id: "APQR-2026-0009" }),
    ])))).planHash);
  });

  test("reads a renamed client header from the column map", async () => {
    const row = { ...BASE_ROW, Customer: "Synthetic Client" };
    delete (row as { Client?: string }).Client;
    const plan = await planApqrSync({
      source_ref: "2027 Sched",
      header_rows: 2,
      columns: { client: "Customer" },
      rows: [{ row_number: 4, ...row }],
    }, emptyContext());
    assert.equal(plan.blocking, null);
    assert.equal(plan.counts.insert, 1);
  });

  test("skips a coverage that ends before 31 Oct 2026", async () => {
    const plan = await planApqrSync(input([{
      ...BASE_ROW,
      "Review Coverage": "01 11 2024 to 30 10 2026",
      "No. of Months Reviewed": "24",
    }]), emptyContext());
    assert.equal(plan.counts.insert, 0);
    assert.equal(plan.reconcile.outside_cycle, 1);
  });

  test("migration stays invoker-only and the completed-record policy stays off", async () => {
    const migration = await readFile(new URL("../../supabase/migrations/20261212000000_apqr_schedule_sync.sql", import.meta.url), "utf8");
    const optional = await readFile(new URL("../../supabase/scripts/optional_apqr_completed_record_rls.sql", import.meta.url), "utf8");
    assert.match(migration, /SECURITY INVOKER/);
    assert.doesNotMatch(migration, /SECURITY DEFINER/i);
    assert.doesNotMatch(migration, /GRANT[^;]*TO service_role/i);
    assert.match(migration, /scheduler_remarks|source_hash/);
    assert.match(migration, /apqr_sync_runs/);
    assert.match(migration, /apqr_sync_flags/);
    assert.doesNotMatch(executableSql(optional), /CREATE POLICY/i);
    assert.match(DATA_SUBMISSION_PREFIX, /Data Submission to Validation/);
  });
});

describe("APQR schedule sync tools", () => {
  test("preview writes a run log and apply sends the planned actions once", async () => {
    const state = toolState();
    const preview = await executeTool("preview_apqr_schedule_sync", {
      source_ref: "2027 Sched",
      rows: [{ row_number: 3, ...BASE_ROW }],
    }, state.db, ACTOR, () => undefined, true);
    assert.equal(preview.isError, undefined);
    assert.equal(state.inserts.length, 1);
    assert.equal(state.inserts[0]?.table, "apqr_sync_runs");
    assert.equal(state.inserts[0]?.body.status, "preview");
    assert.equal(state.applies.length, 0);
    assert.equal(JSON.stringify(state.inserts[0]?.body).includes("Synthetic"), false);

    const denied = await executeTool("preview_apqr_schedule_sync", {
      source_ref: "2027 Sched",
      rows: [{ row_number: 3, ...BASE_ROW }],
    }, state.db, ACTOR, () => undefined, false);
    assert.equal(denied.isError, true);

    const runId = text(JSON.parse(textOf(preview)).run_id);
    state.run = {
      id: runId,
      status: "preview",
      actor_user_id: USER,
      payload_hash: state.inserts[0]?.body.payload_hash,
      plan_hash: state.inserts[0]?.body.plan_hash,
      blocking_error: null,
      insert_count: 1,
      update_count: 0,
      unchanged_count: 0,
      flag_count: 0,
      warning_count: 0,
      error_count: 0,
    };
    const applied = await executeTool("apply_apqr_schedule_sync", {
      source_ref: "2027 Sched",
      preview_run_id: runId,
      confirm: true,
      rows: [{ row_number: 3, ...BASE_ROW }],
    }, state.db, ACTOR, () => undefined, true);
    assert.equal(applied.isError, undefined);
    assert.equal(state.applies.length, 1);
    assert.equal(state.applies[0]?.runId, runId);
    assert.equal(state.applies[0]?.actions.some((action) => action.op === "insert"), true);

    state.run = { ...state.run, status: "applied" };
    state.applies.length = 0;
    const again = await executeTool("apply_apqr_schedule_sync", {
      source_ref: "2027 Sched",
      preview_run_id: runId,
      confirm: true,
      rows: [{ row_number: 3, ...BASE_ROW }],
    }, state.db, ACTOR, () => undefined, true);
    assert.equal(again.isError, undefined);
    assert.equal(JSON.parse(textOf(again)).idempotent, true);
    assert.equal(state.applies.length, 0);

    const listed = await executeTool("list_apqr_sync_flags", {}, state.db, ACTOR, () => undefined, false);
    assert.equal(listed.isError, undefined);
    assert.match(textOf(listed), /missing_from_sheet/);
  });
});

function input(rows: Array<Record<string, string | number>>): PreviewInput {
  return { source_ref: "2027 Sched", header_rows: 2, rows };
}

function emptyContext(): SyncContext {
  return { clients: [{ id: CLIENT, client_name: "Synthetic Client", status: "active" }], entries: [] };
}

function context(entries: SyncEntry[]): SyncContext {
  return { clients: [{ id: CLIENT, client_name: "Synthetic Client", status: "active" }], entries };
}

function entry(overrides: Partial<SyncEntry>): SyncEntry {
  return {
    id: "entry-1",
    apqr_id: "APQR-2026-0001",
    client_id: CLIENT,
    product_name: "Synthetic Tablet",
    product_code: "SYN1",
    review_coverage_start: "2026-11-01",
    review_coverage_end: "2027-10-31",
    stability_pull_out_date: "2027-09-01",
    commitment_schedule: "2028-01-29",
    apqr_generation_date: "2027-11-30",
    scheduler_remarks: null,
    review_coverage_adjustment_reason: null,
    commitment_schedule_adjustment_reason: null,
    stability_pull_out_adjustment_reason: null,
    apqr_generation_adjustment_reason: null,
    commitment_schedule_status: "Planned",
    is_active: true,
    archived_at: null,
    source_hash: null,
    report_status: null,
    date_client_signed: null,
    ...overrides,
  };
}

function materialize(plan: SyncPlan, entries: SyncEntry[]): SyncEntry[] {
  const next = entries.map((item) => ({ ...item }));
  for (const action of plan.actions) {
    if (action.op === "insert") {
      next.push(entry({
        id: `new-${action.product_code}`,
        apqr_id: `APQR-2026-${action.product_code}`,
        client_id: action.client_id,
        product_name: action.product_name,
        product_code: action.product_code,
        review_coverage_start: action.review_coverage_start,
        review_coverage_end: action.review_coverage_end,
        commitment_schedule: action.commitment_schedule,
        stability_pull_out_date: action.stability_pull_out_date,
        apqr_generation_date: action.apqr_generation_date,
        scheduler_remarks: action.scheduler_remarks,
        review_coverage_adjustment_reason: action.set_coverage_reason ? SYNC_ADJUSTMENT_REASON : null,
        commitment_schedule_adjustment_reason: SYNC_ADJUSTMENT_REASON,
        stability_pull_out_adjustment_reason: action.stability_pull_out_date ? SYNC_ADJUSTMENT_REASON : null,
        apqr_generation_adjustment_reason: action.apqr_generation_date ? SYNC_ADJUSTMENT_REASON : null,
        source_hash: action.source_hash,
      }));
    }
    if (action.op === "update") {
      const current = next.find((item) => item.id === action.id);
      if (!current) continue;
      const fields = action.fields;
      if (fields.product_name) current.product_name = fields.product_name;
      if (fields.review_coverage_start) current.review_coverage_start = fields.review_coverage_start;
      if (fields.review_coverage_end) current.review_coverage_end = fields.review_coverage_end;
      if (fields.commitment_schedule) {
        current.commitment_schedule = fields.commitment_schedule;
        current.commitment_schedule_adjustment_reason = SYNC_ADJUSTMENT_REASON;
      }
      if ("stability_pull_out_date" in fields) {
        current.stability_pull_out_date = fields.stability_pull_out_date ?? null;
        current.stability_pull_out_adjustment_reason = fields.stability_pull_out_date ? SYNC_ADJUSTMENT_REASON : null;
      }
      if ("apqr_generation_date" in fields) {
        current.apqr_generation_date = fields.apqr_generation_date ?? null;
        current.apqr_generation_adjustment_reason = fields.apqr_generation_date ? SYNC_ADJUSTMENT_REASON : null;
      }
      if ("scheduler_remarks" in fields) current.scheduler_remarks = fields.scheduler_remarks ?? null;
      if (fields.set_coverage_reason) current.review_coverage_adjustment_reason = SYNC_ADJUSTMENT_REASON;
      current.source_hash = action.source_hash;
    }
  }
  return next;
}

function executableSql(sql: string): string {
  return sql.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--.*$/gm, "");
}

function textOf(result: { content: Array<{ text: string }> }): string {
  return result.content.map((part) => part.text).join("");
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function toolState(): {
  db: UserDb;
  inserts: Array<{ table: string; body: Record<string, unknown> }>;
  applies: Array<{ runId: string; actions: SyncAction[] }>;
  run: Record<string, unknown> | null;
} {
  const inserts: Array<{ table: string; body: Record<string, unknown> }> = [];
  const applies: Array<{ runId: string; actions: SyncAction[] }> = [];
  const state: { run: Record<string, unknown> | null } = { run: null };
  const db: UserDb = {
    async select(spec: SelectSpec) {
      if (spec.table === "profiles") return [{ id: "p-sync", active: true }];
      if (spec.table === "apqr_clients") {
        return [{ id: CLIENT, client_name: "Synthetic Client", status: "active" }];
      }
      if (spec.table === "apqr_scheduler_entries") {
        return [{
          id: "entry-9",
          apqr_id: "APQR-2026-0009",
          client_id: CLIENT,
          product_name: "Other Tablet",
          product_code: "SYN9",
          review_coverage_start: "2026-11-01",
          review_coverage_end: "2027-10-31",
          commitment_schedule: "2028-01-29",
          commitment_schedule_status: "Planned",
          is_active: true,
          apqr_records: null,
        }];
      }
      if (spec.table === "apqr_sync_runs") return state.run ? [state.run] : [];
      if (spec.table === "apqr_sync_flags") {
        return [{
          id: "flag-1",
          run_id: "run-1",
          row_ref: "app:APQR-2026-0009",
          entry_key: `${CLIENT}|SYN9|2026-11-01|2027-10-31`,
          reason: "missing_from_sheet",
          payload_hash: "a".repeat(64),
          detail: "This schedule row is in the cycle and is not on the sheet. It was not deleted.",
          status: "open",
          created_at: "2026-12-12T00:00:00.000Z",
        }];
      }
      return [];
    },
    async insert(spec) {
      inserts.push({ table: spec.table, body: spec.body });
      return [{ id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", status: "preview" }];
    },
    async update() {
      throw new Error("Unexpected update.");
    },
    async currentUser() {
      return { id: USER, email: "ada@example.com" };
    },
    async appendEdocAudit() {
      throw new Error("Unexpected audit.");
    },
    async appendValidationAudit() {
      throw new Error("Unexpected audit.");
    },
    async applyApqrScheduleSync(spec) {
      applies.push({ runId: spec.runId, actions: spec.actions });
      return { idempotent: false, results: [{ op: "insert", row_ref: "3", ok: true }] };
    },
  };
  return { db, inserts, applies, get run() { return state.run; }, set run(value) { state.run = value; } };
}
