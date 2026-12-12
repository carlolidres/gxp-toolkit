import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, test } from "node:test";
import { shapeScheduleRows } from "../../docs/apqr-schedule-sync/shapeSheetRows.mjs";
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

  test("stores the last day of a drafting month on insert and leaves an existing date", async () => {
    const inserted = await planApqrSync(input([{
      ...BASE_ROW,
      "Drafting Month/APQR Generation Date": "Feb 2027",
    }]), emptyContext());
    const insert = inserted.actions.find((action) => action.op === "insert");
    assert.equal(insert?.op === "insert" ? insert.apqr_generation_date : "", "2027-02-28");
    const assumed = inserted.warnings.find((warning) => warning.code === "generation_day_assumed");
    assert.match(assumed?.message ?? "", /last day/);

    const leap = await planApqrSync(input([{
      ...BASE_ROW,
      "Drafting Month/APQR Generation Date": "February 2028",
    }]), emptyContext());
    const leapInsert = leap.actions.find((action) => action.op === "insert");
    assert.equal(leapInsert?.op === "insert" ? leapInsert.apqr_generation_date : "", "2028-02-29");

    const numeric = await planApqrSync(input([{
      ...BASE_ROW,
      "Drafting Month/APQR Generation Date": "2 2027",
    }]), emptyContext());
    const numericInsert = numeric.actions.find((action) => action.op === "insert");
    assert.equal(numericInsert?.op === "insert" ? numericInsert.apqr_generation_date : "", "2027-02-28");

    const explicit = await planApqrSync(input([{
      ...BASE_ROW,
      "Drafting Month/APQR Generation Date": "15 Feb 2027",
    }]), emptyContext());
    const explicitInsert = explicit.actions.find((action) => action.op === "insert");
    assert.equal(explicitInsert?.op === "insert" ? explicitInsert.apqr_generation_date : "", "2027-02-15");
    assert.equal(explicit.warnings.some((warning) => warning.code === "generation_day_assumed"), false);

    const remarks = JSON.stringify(["Data Submission to Validation: 2027-09-15"]);
    const kept = entry({
      apqr_generation_date: "2027-10-30",
      apqr_generation_adjustment_reason: "Drafted in the app",
      commitment_schedule_adjustment_reason: SYNC_ADJUSTMENT_REASON,
      stability_pull_out_adjustment_reason: SYNC_ADJUSTMENT_REASON,
      scheduler_remarks: remarks,
    });
    const quiet = await planApqrSync(input([{
      ...BASE_ROW,
      "Drafting Month/APQR Generation Date": "Nov 2027",
    }]), context([kept]));
    assert.equal(quiet.counts.unchanged, 1);
    assert.equal(quiet.counts.update, 0);
    assert.equal(quiet.counts.insert, 0);
    assert.equal(quiet.warnings.some((warning) => warning.code === "generation_day_assumed"), false);

    const renamed = await planApqrSync(input([{
      ...BASE_ROW,
      "Drafting Month/APQR Generation Date": "Nov 2027",
    }]), context([entry({
      ...kept,
      product_name: "Previous Name",
    })]));
    assert.equal(renamed.counts.update, 1);
    assert.equal(renamed.counts.insert, 0);
    const update = renamed.actions.find((action) => action.op === "update");
    assert.equal(update?.op === "update" ? update.fields.product_name : "", "Synthetic Tablet");
    assert.equal(update?.op === "update" ? "apqr_generation_date" in update.fields : true, false);
    const updateDiff = renamed.diffs.find((diff) => diff.outcome === "update");
    assert.equal(updateDiff?.changes.some((change) => change.field === "apqr_generation_date" || change.field === "apqr_generation_adjustment_reason"), false);
    assert.equal(renamed.warnings.some((warning) => warning.code === "generation_day_assumed"), false);

    const held = await planApqrSync(input([{
      ...BASE_ROW,
      "Drafting Month/APQR Generation Date": "Nov 2027",
    }]), context([entry({
      ...kept,
      report_status: "Client Approved",
    })]));
    assert.equal(held.counts.unchanged, 1);
    assert.equal(held.counts.update, 0);
    assert.equal(held.actions.some((action) => action.op === "flag"), false);
    assert.equal(held.warnings.some((warning) => warning.code === "generation_day_assumed"), false);

    const followUp = await readFile(new URL("../../supabase/migrations/20261212120000_apqr_keep_existing_generation_date.sql", import.meta.url), "utf8");
    const original = await readFile(new URL("../../supabase/migrations/20261212000000_apqr_schedule_sync.sql", import.meta.url), "utf8");
    assert.match(followUp, /CREATE OR REPLACE FUNCTION public\.apqr_apply_schedule_sync/);
    assert.match(followUp, /SECURITY INVOKER/);
    assert.doesNotMatch(followUp, /SECURITY DEFINER/i);
    assert.doesNotMatch(executableSql(followUp), /WHEN v_fields \? 'apqr_generation_date'/);
    assert.match(executableSql(original), /WHEN v_fields \? 'apqr_generation_date'/);
    assert.match(executableSql(followUp), /sync_insert', 'apqr_generation_date'/);
  });

  test("updates one existing row when its product code splits to the same set", async () => {
    const combined = entry({
      id: "entry-combined",
      product_code: "SYN2/SYN1",
      product_name: "Previous Name",
    });
    const plan = await planApqrSync(input([{
      ...BASE_ROW,
      "Product Code": "SYN1, SYN2",
    }]), context([combined]));
    assert.equal(plan.counts.insert, 0);
    assert.equal(plan.counts.update, 1);
    const update = plan.actions.find((action) => action.op === "update");
    assert.equal(update?.op === "update" ? update.id : "", combined.id);
    assert.equal(update?.op === "update" ? update.product_code : "", "SYN2/SYN1");
    assert.equal(update?.op === "update" ? update.fields.product_name : "", "Synthetic Tablet");
    assert.equal(update?.op === "update" ? "product_code" in update.fields : true, false);

    const same = await planApqrSync(input([{
      ...BASE_ROW,
      "Product Code": "syn1 / syn2",
      "Data Submission to Validation": "",
    }]), context([entry({
      product_code: "SYN1/SYN2",
      commitment_schedule_adjustment_reason: SYNC_ADJUSTMENT_REASON,
      stability_pull_out_adjustment_reason: SYNC_ADJUSTMENT_REASON,
      apqr_generation_adjustment_reason: SYNC_ADJUSTMENT_REASON,
    })]));
    assert.equal(same.counts.insert, 0);
    assert.equal(same.counts.update, 0);
    assert.equal(same.counts.unchanged, 1);

    const otherCoverage = await planApqrSync(input([{
      ...BASE_ROW,
      "Product Code": "SYN1, SYN2",
      "Review Coverage": "01 01 2027 to 31 10 2027",
      "No. of Months Reviewed": "10",
    }]), context([combined]));
    assert.equal(otherCoverage.counts.insert, 2);
    assert.equal(otherCoverage.actions.some((action) => action.op === "flag" && action.reason === "missing_from_sheet"), true);

    const done = entry({
      product_code: "SYN1 and SYN2",
      product_name: "Previous Name",
      report_status: "Client Approved",
    });
    const held = await planApqrSync(input([{
      ...BASE_ROW,
      "Product Code": "SYN2; SYN1",
    }]), context([done]));
    assert.equal(held.counts.insert, 0);
    assert.equal(held.counts.update, 0);
    assert.equal(held.actions.some((action) => action.op === "flag" && action.reason === "completed_record"), true);

    const first = entry({ id: "entry-a", apqr_id: "APQR-2026-0001", product_code: "SYN1/SYN2" });
    const second = entry({ id: "entry-b", apqr_id: "APQR-2026-0002", product_code: "SYN1 and SYN2" });
    const ambiguous = await planApqrSync(input([{
      ...BASE_ROW,
      "Product Code": "SYN1, SYN2",
    }]), context([first, second]));
    assert.equal(ambiguous.counts.insert, 0);
    assert.equal(ambiguous.actions.some((action) => action.op === "flag" && action.reason === "ambiguous_combined_code"), true);
  });

  test("a coverage difference updates, flags, or leaves the unique key alone", async () => {
    // Unique key: client_id + product_code + review_coverage_start + review_coverage_end.
    // A different end is not an exact match. The full-year row is updated in place
    // only when it is active and not completed, so the key moves with that id.
    // A completed row is flagged and keeps its key. A row whose key already equals
    // the sheet is unchanged. If another row already holds the destination key,
    // the sheet binds to that row and the full-year row is not updated.
    const sheet = (code: string, name: string) => ({
      ...BASE_ROW,
      "Product Code": code,
      "Product Name": name,
      "Review Coverage": "01 11 2026 to 31 08 2027",
      "No. of Months Reviewed": "10",
      "Data Submission to Validation": "",
    });
    const aligned = {
      commitment_schedule_adjustment_reason: SYNC_ADJUSTMENT_REASON,
      stability_pull_out_adjustment_reason: SYNC_ADJUSTMENT_REASON,
      apqr_generation_adjustment_reason: SYNC_ADJUSTMENT_REASON,
      review_coverage_adjustment_reason: SYNC_ADJUSTMENT_REASON,
      review_coverage_start: "2026-11-01",
      review_coverage_end: "2027-08-31",
    };
    const planned = entry({
      id: "entry-planned",
      apqr_id: "APQR-2026-0001",
      product_code: "SYN1",
      commitment_schedule_status: "Planned",
    });
    const completed = entry({
      id: "entry-done",
      apqr_id: "APQR-2026-0002",
      product_code: "SYN2",
      product_name: "Synthetic Capsule",
      commitment_schedule_status: "Planned",
      date_client_signed: "2027-03-01",
    });
    const exact = entry({
      id: "entry-exact",
      apqr_id: "APQR-2026-0003",
      product_code: "SYN3",
      product_name: "Synthetic Cream",
      ...aligned,
    });
    const fullYear = entry({
      id: "entry-full",
      apqr_id: "APQR-2026-0004",
      product_code: "SYN4",
      product_name: "Synthetic Lotion",
      commitment_schedule_status: "Planned",
    });
    const alreadyShort = entry({
      id: "entry-short",
      apqr_id: "APQR-2026-0005",
      product_code: "SYN4",
      product_name: "Synthetic Lotion",
      ...aligned,
    });
    const plan = await planApqrSync(input([
      sheet("SYN1", "Synthetic Tablet"),
      sheet("SYN2", "Synthetic Capsule"),
      sheet("SYN3", "Synthetic Cream"),
      sheet("SYN4", "Synthetic Lotion"),
    ]), context([planned, completed, exact, fullYear, alreadyShort]));

    assert.equal(plan.counts.insert, 0);
    assert.equal(plan.counts.update, 1);
    assert.equal(plan.counts.unchanged, 2);
    const update = plan.actions.find((action) => action.op === "update");
    assert.equal(update?.op === "update" ? update.id : "", planned.id);
    assert.equal(update?.op === "update" ? update.fields.review_coverage_end : "", "2027-08-31");
    assert.equal(update?.op === "update" ? update.fields.review_coverage_start : "", undefined);
    assert.match(update?.op === "update" ? update.entry_key : "", /SYN1\|2026-11-01\|2027-08-31/);

    const flagged = plan.actions.find((action) => action.op === "flag" && action.reason === "completed_coverage_change");
    assert.match(flagged?.op === "flag" ? flagged.entry_key : "", /SYN2\|2026-11-01\|2027-10-31/);
    assert.equal(plan.diffs.some((diff) => diff.outcome === "unchanged" && diff.entry_key.includes("SYN3")), true);
    assert.equal(plan.actions.some((action) => action.op === "update" && action.id === fullYear.id), false);
    assert.equal(plan.actions.some((action) => action.op === "flag" && action.reason === "missing_from_sheet" && action.entry_key.includes("SYN4|2026-11-01|2027-10-31")), true);
    assert.equal(plan.diffs.some((diff) => diff.outcome === "unchanged" && diff.entry_key.includes("SYN4|2026-11-01|2027-08-31")), true);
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

describe("APQR n8n sheet shaper", () => {
  test("reads the header by name, joins month and year, and stops at the footer", () => {
    const shaped = shapeScheduleRows([
      { json: { row_number: 1, Title: "2027 Schedule", col_1: "", col_2: "", col_3: "", col_4: "", col_5: "" } },
      { json: { row_number: 2, Title: "Client", col_1: "Product Name", col_2: "Product Code", col_3: "Review Coverage", col_4: "Month", col_5: "Year" } },
      { json: { row_number: 3, Title: "Synthetic Client", col_1: "Synthetic Tablet", col_2: "SYN1, SYN2", col_3: "01 11 2026 to 31 10 2027", col_4: "Feb", col_5: 2027 } },
      { json: { row_number: 5, Title: "", col_1: "Notes stay off the sync", col_2: "", col_3: "", col_4: "", col_5: "" } },
      { json: { row_number: 6, Title: "Synthetic Client", col_1: "Synthetic Capsule", col_2: "SYN9", col_3: "01 11 2026 to 31 10 2027", col_4: "Mar", col_5: "2027" } },
    ]);
    assert.equal(shaped.header_rows, 2);
    assert.equal(shaped.rows.length, 1);
    assert.equal(shaped.rows[0]?.row_number, 3);
    assert.equal(shaped.rows[0]?.["Product Code"], "SYN1, SYN2");
    assert.equal(shaped.rows[0]?.["Drafting Month/APQR Generation Date"], "Feb 2027");
    assert.equal("Month" in (shaped.rows[0] ?? {}), false);
    assert.equal(shaped.rows.some((row) => row["Product Code"] === "SYN9"), false);

    const named = shapeScheduleRows([
      { json: { row_number: 2, Client: "Client", "Product Name": "Product Name", "Product Code": "Product Code", Month: "Month", Year: "Year" } },
      { json: { row_number: 3, Client: "Synthetic Client", "Product Name": "Synthetic Tablet", "Product Code": "SYN1", Month: "February", Year: "2028" } },
    ]);
    assert.equal(named.header_rows, 2);
    assert.equal(named.rows.length, 1);
    assert.equal(named.rows[0]?.["Drafting Month/APQR Generation Date"], "Feb 2028");

    const direct = shapeScheduleRows([
      { json: { row_number: 4, Client: "Synthetic Client", "Product Code": "SYN3", Month: "Dec", Year: "2026" } },
    ]);
    assert.equal(direct.header_rows, 3);
    assert.equal(direct.rows[0]?.["Drafting Month/APQR Generation Date"], "Dec 2026");

    const drafting = shapeScheduleRows([
      { json: { row_number: 3, Client: "Synthetic Client", "Product Code": "SYN1", "Drafting Month": "Feb", Year: "2027" } },
    ]);
    assert.equal(drafting.rows[0]?.["Drafting Month"], "Feb 2027");
    assert.equal("Year" in (drafting.rows[0] ?? {}), false);
    assert.equal("Drafting Month/APQR Generation Date" in (drafting.rows[0] ?? {}), false);
  });

  test("the import keeps preview weekly and apply manual, and embeds the shaper", async () => {
    const source = await readFile(new URL("../../docs/apqr-schedule-sync/shapeSheetRows.mjs", import.meta.url), "utf8");
    const embedded = source.replace(/^export /m, "").trim();
    const workflow = JSON.parse(await readFile(new URL("../../docs/apqr-schedule-sync/n8n-apqr-schedule-sync.json", import.meta.url), "utf8"));
    const preview = workflow.nodes.find((node) => node.name === "Build preview payload");
    const apply = workflow.nodes.find((node) => node.name === "Build apply payload");
    assert.equal(preview.parameters.jsCode.includes(embedded), true);
    assert.equal(apply.parameters.jsCode.includes(embedded), true);
    assert.match(apply.parameters.jsCode, /PASTE_PREVIEW_RUN_ID/);
    assert.match(apply.parameters.jsCode, /confirm !== true/);
    assert.equal(workflow.nodes.find((node) => node.name === "Weekly preview").disabled, true);

    for (const name of ["Read 2027 Sched", "Read sheet again"]) {
      const node = workflow.nodes.find((item) => item.name === name);
      const location = node.parameters.options.dataLocationOnSheet.values;
      assert.equal(location.rangeDefinition, "specifyRange");
      assert.equal(location.headerRow, 1);
      assert.equal(location.firstDataRow, 1);
      assert.equal(node.parameters.options.headerRow, undefined);
      assert.equal(node.parameters.options.outputFormatting.values.general, "FORMATTED_VALUE");
      assert.equal(node.parameters.options.outputFormatting.values.date, "FORMATTED_STRING");
    }

    const seen = new Set();
    const walk = (node) => {
      if (seen.has(node)) return;
      seen.add(node);
      for (const link of workflow.connections[node]?.main?.[0] ?? []) walk(link.node);
    };
    walk("Weekly preview");
    assert.equal(seen.has("MCP preview"), true);
    assert.equal(seen.has("MCP apply"), false);
    assert.equal(seen.has("Apply after approval"), false);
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
