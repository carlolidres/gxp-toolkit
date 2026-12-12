import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { accountBlockReason } from "../src/access.ts";
import { accessTokenTtlSeconds, grantPropsFrom, nextGrantProps, openJson, parseGrantProps, sealJson } from "../src/session.ts";
import type { EdocAuditSpec, PasswordSession, SelectSpec, UserDb, ValidationAuditSpec } from "../src/supabase.ts";
import { escapeHtml, presentRow, summarizeArgs } from "../src/text.ts";
import { executeTool, TOOLS } from "../src/tools.ts";

const USER = "11111111-1111-4111-8111-111111111111";
const DOC = "22222222-2222-4222-8222-222222222222";
const ACTOR = { userId: USER, email: "ada@example.com" };

const PROFILE = "p-333333333333";
const ORG = "44444444-4444-4444-8444-444444444444";

describe("tools", () => {
  test("keeps the read tools and adds ordinary writes", () => {
    assert.deepEqual(TOOLS.map((tool) => tool.name), [
      "whoami",
      "list_documents",
      "get_document",
      "list_validations",
      "search",
      "create_document",
      "update_document",
      "update_validation",
      "preview_apqr_schedule_sync",
      "apply_apqr_schedule_sync",
      "list_apqr_sync_flags",
    ]);
    for (const tool of TOOLS) {
      assert.equal(tool.annotations.destructiveHint, false);
      assert.equal(tool.annotations.readOnlyHint, !tool.writes);
    }
    assert.equal(TOOLS.filter((tool) => tool.writes).length, 5);
  });

  test("whoami reads the signed-in profile by auth user id", async () => {
    const { db, calls } = fake([{ id: "p-ada", email: "ada@example.com", role: "user", active: true }]);
    const result = await executeTool("whoami", {}, db, ACTOR, () => undefined);
    assert.equal(result.isError, undefined);
    assert.equal(calls[0]?.table, "profiles");
    assert.equal(calls[0]?.filters.auth_user_id, `eq.${USER}`);
    assert.equal(calls[0]?.select.includes("signature"), false);
    assert.match(text(result), /ada@example.com/);
  });

  test("list_documents pages metadata and caps the limit", async () => {
    const { db, calls } = fake([{ id: DOC, document_number: "SOP-1", title: "Cleaning" }]);
    const result = await executeTool("list_documents", { status: "in_routing" }, db, ACTOR, () => undefined);
    assert.equal(calls[0]?.table, "edoc_documents");
    assert.equal(calls[0]?.filters.status, "eq.in_routing");
    assert.equal(calls[0]?.limit, 20);
    assert.equal(calls[0]?.select.includes("sha256"), false);
    assert.match(text(result), /SOP-1/);

    const rejected = fake([]);
    const invalid = await executeTool("list_documents", { limit: 500 }, rejected.db, ACTOR, () => undefined);
    assert.equal(invalid.isError, true);
    assert.equal(rejected.calls.length, 0);
  });

  test("get_document fetches one id and shortens long text", async () => {
    const { db, calls } = fake([{ id: DOC, description: "x".repeat(500) }]);
    const result = await executeTool("get_document", { id: DOC }, db, ACTOR, () => undefined);
    assert.equal(calls[0]?.filters.id, `eq.${DOC}`);
    assert.equal(calls[0]?.limit, 1);
    assert.ok(text(result).length < 800);

    const injected = await executeTool("get_document", { id: "not-a-uuid" }, fake([]).db, ACTOR, () => undefined);
    assert.equal(injected.isError, true);
  });

  test("list_validations filters protocol rows and omits the signatory tracker", async () => {
    const { db, calls } = fake([{ routing_tracker: "API8", report_protocol: "Endorsement", remarks: "y".repeat(500) }]);
    const result = await executeTool("list_validations", {
      report_protocol: "Endorsement",
      routing_tracker: "API8",
      limit: 5,
    }, db, ACTOR, () => undefined);
    assert.equal(calls[0]?.table, "routing_documents");
    assert.equal(calls[0]?.filters.report_protocol, 'eq."Endorsement"');
    assert.equal(calls[0]?.filters.routing_tracker, "eq.API8");
    assert.equal(calls[0]?.select.includes("signatories"), false);
    assert.ok(text(result).includes("API8"));
    assert.ok(text(result).length < 900);

    const injected = await executeTool(
      "list_validations",
      { routing_tracker: "API8,status.eq.Draft" },
      fake([]).db,
      ACTOR,
      () => undefined,
    );
    assert.equal(injected.isError, true);
  });

  test("search reads documents, validations, and APQR schedules without raw wildcards", async () => {
    const { db, calls } = fake([{ document_number: "SOP-9" }]);
    const result = await executeTool("search", { query: "batch*,()" }, db, ACTOR, () => undefined);
    assert.deepEqual(calls.map((call) => call.table), [
      "edoc_documents",
      "routing_documents",
      "apqr_scheduler_entries",
    ]);
    assert.equal(calls[2]?.filters.is_active, "eq.true");
    assert.match(calls[1]?.filters.or ?? "", /ilike\."\*batch\*"/);
    assert.equal((calls[1]?.filters.or ?? "").includes("*,"), false);
    assert.equal(calls[2]?.select.includes("billing"), false);
    assert.equal(result.isError, undefined);

    const empty = await executeTool("search", { query: "*" }, fake([]).db, ACTOR, () => undefined);
    assert.equal(empty.isError, true);
  });

  test("logs the caller and redacts secrets", async () => {
    const entries: Array<{ args: unknown; tool: string; userId: string }> = [];
    await executeTool("list_documents", { password: "hunter2", limit: "nope" }, fake([]).db, ACTOR, (entry) => {
      entries.push(entry);
    });
    assert.equal(entries[0]?.tool, "list_documents");
    assert.equal(entries[0]?.userId, USER);
    assert.equal(JSON.stringify(entries[0]?.args).includes("hunter2"), false);
    assert.deepEqual(summarizeArgs({ supabaseAccessToken: "abc", signature_data_url: "png", search: "tablet" }), {
      supabaseAccessToken: "[redacted]",
      signature_data_url: "[redacted]",
      search: "tablet",
    });
    assert.equal("signature_data_url" in presentRow({ signature_data_url: "png", title: "Doc" }), false);
  });
});

describe("writes", () => {
  test("creates draft document metadata and updates ordinary fields", async () => {
    const created = fake([{ id: PROFILE }], [[{ organization_id: ORG, status: "active" }]], true);
    const result = await executeTool("create_document", {
      document_number: "SOP-2",
      title: "Gowning",
      description: "Ordinary note",
      due_at: "2026-12-08",
      priority: "high",
    }, created.db, ACTOR, () => undefined, true);
    assert.equal(result.isError, undefined);
    assert.equal(created.calls[0]?.table, "profiles");
    assert.equal(created.calls[0]?.select, "id");
    assert.equal(created.calls[0]?.filters.auth_user_id, `eq.${USER}`);
    assert.equal(created.calls[1]?.table, "edoc_organization_members");
    assert.equal(created.calls[1]?.select, "organization_id,status");
    assert.equal(created.calls[1]?.select.includes("role"), false);
    assert.equal(created.writes[0]?.op, "insert");
    assert.equal(created.writes[0]?.table, "edoc_documents");
    assert.equal(created.writes[0]?.body.document_number, "SOP-2");
    assert.equal(created.writes[0]?.body.title, "Gowning");
    assert.equal(created.writes[0]?.body.organization_id, ORG);
    assert.equal(created.writes[0]?.body.owner_id, PROFILE);
    assert.equal(created.writes[0]?.body.due_at, "2026-12-08T00:00:00.000Z");
    assert.equal(created.writes[0]?.body.priority, "high");
    assert.equal(Object.hasOwn(created.writes[0]?.body ?? {}, "status"), false);
    assert.equal(created.writes[0]?.select.includes("sha256"), false);
    assert.equal(text(result).includes("Gowning"), true);
    assert.equal(text(result).includes(ORG), false);
    assert.equal(text(result).includes(PROFILE), false);
    assert.equal(text(result).includes("SIGNED-SENTINEL"), false);
    assert.equal(text(result).includes("signature_data_url"), false);
    assert.equal(created.audits[0]?.kind, "edoc");
    assert.equal(created.audits[0]?.edoc?.eventType, "document_created");
    assert.equal(created.audits[0]?.edoc?.organizationId, ORG);
    assert.equal(created.audits[0]?.edoc?.documentId, DOC);
    assert.equal(created.audits[0]?.edoc?.previous, null);
    assert.equal(created.audits[0]?.edoc?.next?.title, "Gowning");
    assert.equal(Object.hasOwn(created.audits[0]?.edoc?.next ?? {}, "status"), false);
    assert.match(text(result), /document_created/);

    const updated = fake([{
      id: DOC,
      organization_id: ORG,
      title: "Gowning",
      description: "Ordinary note",
    }], [], true);
    const revision = await executeTool("update_document", {
      id: DOC,
      fields: { title: "Gowning revised", description: "Shorter note" },
    }, updated.db, ACTOR, () => undefined, true);
    assert.equal(revision.isError, undefined);
    assert.equal(updated.writes[0]?.op, "update");
    assert.equal(updated.writes[0]?.table, "edoc_documents");
    assert.deepEqual(updated.writes[0]?.filters, { id: `eq.${DOC}` });
    assert.equal(updated.writes[0]?.body.title, "Gowning revised");
    assert.match(String(updated.writes[0]?.body.updated_at), /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(Object.hasOwn(updated.writes[0]?.body ?? {}, "status"), false);
    assert.equal(text(revision).includes("SIGNED-SENTINEL"), false);
    assert.equal(updated.audits[0]?.edoc?.eventType, "document_updated");
    assert.equal(updated.audits[0]?.edoc?.organizationId, ORG);
    assert.equal(updated.audits[0]?.edoc?.previous?.title, "Gowning");
    assert.equal(updated.audits[0]?.edoc?.next?.title, "Gowning revised");
    assert.equal(Object.hasOwn(updated.audits[0]?.edoc?.next ?? {}, "status"), false);

    const validation = fake([{
      routing_tracker: "API8",
      doc_tracer: "DT-1",
      remarks: "note",
      batch_no: "B-1",
    }], [], true);
    const held = await executeTool("update_validation", {
      routing_tracker: "API8",
      fields: { remarks: "Hold one lot", batch_no: "B-9", target_completion_date: "2026-12-20" },
    }, validation.db, ACTOR, () => undefined, true);
    assert.equal(held.isError, undefined);
    assert.equal(validation.writes[0]?.table, "routing_documents");
    assert.deepEqual(validation.writes[0]?.filters, { routing_tracker: "eq.API8" });
    assert.equal(validation.writes[0]?.body.remarks, "Hold one lot");
    assert.equal(validation.writes[0]?.body.batch_no, "B-9");
    assert.equal(validation.writes[0]?.body.updated_by, "ada@example.com");
    assert.equal(Object.hasOwn(validation.writes[0]?.body ?? {}, "status"), false);
    assert.equal(validation.writes[0]?.select.includes("signatories"), false);
    assert.equal(text(held).includes("Hold one lot"), true);
    assert.equal(text(held).includes("SIGNED-SENTINEL"), false);
    assert.equal(validation.audits[0]?.kind, "validation");
    assert.equal(validation.audits[0]?.validation?.userEmail, "ada@example.com");
    assert.equal(validation.audits[0]?.validation?.routingTracker, "API8");
    assert.equal(validation.audits[0]?.validation?.docTracer, "DT-1");
    assert.match(validation.audits[0]?.validation?.details ?? "", /Remarks was changed from "note" to "Hold one lot"/);
    assert.match(validation.audits[0]?.validation?.details ?? "", /Updated by ada@example.com/);
    assert.match(text(held), /Updated document/);
  });

  test("rejects workflow, permission, audit, and delete writes", async () => {
    const denied = [
      "status",
      "signatories",
      "sent_routing_to",
      "prepared_by",
      "checked_by",
      "date_prepared",
      "date_checked",
      "routing_completed_at",
      "role",
      "updated_by",
      "owner_id",
      "organization_id",
      "doc_tracer",
      "routing_tracker",
      "approve",
      "reject",
      "sign",
      "close",
      "cancel",
      "archive",
      "permission_level",
      "signature_data_url",
    ];
    for (const key of denied) {
      const validation = fake([{ routing_tracker: "API8" }], [], true);
      const result = await executeTool("update_validation", {
        routing_tracker: "API8",
        fields: { remarks: "ok", [key]: "changed" },
      }, validation.db, ACTOR, () => undefined, true);
      assert.equal(result.isError, true, key);
      assert.equal(validation.writes.length, 0, key);

      const document = fake([{ id: DOC }], [], true);
      const docResult = await executeTool("update_document", {
        id: DOC,
        fields: { title: "Still draft", [key]: "changed" },
      }, document.db, ACTOR, () => undefined, true);
      assert.equal(docResult.isError, true, key);
      assert.equal(document.writes.length, 0, key);
    }

    const created = fake([{ id: PROFILE }], [[{ organization_id: ORG, status: "active" }]], true);
    const withStatus = await executeTool("create_document", {
      document_number: "SOP-3",
      title: "Should not save",
      status: "completed",
    }, created.db, ACTOR, () => undefined, true);
    assert.equal(withStatus.isError, true);
    assert.match(text(withStatus), /status/);
    assert.equal(created.writes.length, 0);

    for (const name of ["delete_document", "delete_validation", "approve_document", "sign_document"]) {
      const harness = fake([{ id: DOC }], [], true);
      const result = await executeTool(name, { id: DOC }, harness.db, ACTOR, () => undefined, true);
      assert.equal(result.isError, true, name);
      assert.equal(harness.writes.length, 0, name);
    }
  });

  test("refuses writes from a read-only grant and ambiguous organizations", async () => {
    const readonly = fake([{ id: DOC }], [], true);
    const blocked = await executeTool("update_document", {
      id: DOC,
      fields: { title: "Nope" },
    }, readonly.db, ACTOR, () => undefined, false);
    assert.match(text(blocked), /read-only/);
    assert.equal(readonly.writes.length, 0);

    const many = fake([{ id: PROFILE }], [[
      { organization_id: ORG, status: "active" },
      { organization_id: "55555555-5555-4555-8555-555555555555", status: "active" },
    ]], true);
    const ambiguous = await executeTool("create_document", {
      document_number: "SOP-4",
      title: "Two orgs",
    }, many.db, ACTOR, () => undefined, true);
    assert.match(text(ambiguous), /more than one organization/);
    assert.equal(many.writes.length, 0);

    const none = fake([{ id: PROFILE }], [[]], true);
    const missing = await executeTool("create_document", {
      document_number: "SOP-5",
      title: "No org",
    }, none.db, ACTOR, () => undefined, true);
    assert.match(text(missing), /no active eDoc organization/);
    assert.equal(none.writes.length, 0);

    const unchanged = fake([], [], true, []);
    const empty = await executeTool("update_validation", {
      routing_tracker: "API8",
      fields: { remarks: "Missing row" },
    }, unchanged.db, ACTOR, () => undefined, true);
    assert.match(text(empty), /No record was changed/);
    assert.equal(unchanged.writes.length, 1);
    assert.equal(unchanged.audits.length, 0);
  });

  test("reports an audit miss after the field change is saved", async () => {
    const failed = fake([{
      id: DOC,
      organization_id: ORG,
      title: "Old title",
    }], [], true, undefined, true);
    const result = await executeTool("update_document", {
      id: DOC,
      fields: { title: "New title" },
    }, failed.db, ACTOR, () => undefined, true);
    assert.equal(result.isError, true);
    assert.match(text(result), /The field change was saved, but the audit record was not written/);
    assert.match(text(result), /New title/);
    assert.equal(failed.writes.length, 1);
    assert.equal(failed.writes[0]?.body.title, "New title");
    assert.equal(failed.audits.length, 0);
  });

  test("cannot update or delete an audit record", async () => {
    const harness = fake([{ id: DOC, organization_id: ORG, title: "Old" }], [], true);
    for (const name of ["update_audit", "delete_audit", "delete_audit_event"]) {
      const result = await executeTool(name, { id: "audit-1", details: "tamper" }, harness.db, ACTOR, () => undefined, true);
      assert.equal(result.isError, true, name);
    }
    assert.equal(harness.writes.length, 0);
    assert.equal(harness.audits.length, 0);

    const unsigned = fake([{ routing_tracker: "API8", doc_tracer: "DT-1", remarks: "note" }], [], true);
    const blocked = await executeTool("update_validation", {
      routing_tracker: "API8",
      fields: { remarks: "Later" },
    }, unsigned.db, { userId: USER, email: "" }, () => undefined, true);
    assert.equal(blocked.isError, true);
    assert.match(text(blocked), /no email/);
    assert.equal(unsigned.writes.length, 0);
    assert.equal(unsigned.audits.length, 0);
  });
});

describe("guards", () => {
  test("inactive accounts are blocked before a grant", () => {
    assert.equal(accountBlockReason(null), "No GxP Toolkit profile exists for this user.");
    assert.match(accountBlockReason({ active: false }) ?? "", /not active/);
    assert.equal(accountBlockReason({ active: true }), null);
  });

  test("access tokens expire before the Supabase session", () => {
    const now = 1_000_000;
    assert.equal(accessTokenTtlSeconds(now + 1000, now), 880);
    assert.equal(accessTokenTtlSeconds(now + 30, now), 60);
  });

  test("sealed sign-in round-trips", async () => {
    const secret = "a".repeat(32);
    const sealed = await sealJson(secret, { userId: USER, supabaseRefreshToken: "refresh" });
    const opened = await openJson<{ userId: string }>(secret, sealed);
    assert.equal(opened.userId, USER);
    assert.equal(sealed.includes("refresh"), false);
  });

  test("escapes consent text", () => {
    assert.equal(escapeHtml(`<script>"'`), "&#60;script&#62;&#34;&#39;");
  });

  test("refresh does not grant edits to an older connection", () => {
    const session: PasswordSession = {
      accessToken: "access",
      refreshToken: "refresh",
      expiresAt: 2_000_000,
      userId: USER,
      email: "ada@example.com",
    };
    const legacy = parseGrantProps({
      userId: USER,
      email: "ada@example.com",
      supabaseAccessToken: "access",
      supabaseRefreshToken: "refresh",
      supabaseExpiresAt: 2_000_000,
    });
    assert.equal(legacy.edits, false);
    assert.equal(nextGrantProps(legacy, session).edits, false);
    assert.equal(nextGrantProps(grantPropsFrom(session, {}, true), session).edits, true);
  });
});

function text(result: { content: Array<{ text: string }> }): string {
  return result.content.map((part) => part.text).join("");
}

function fake(
  rows: Record<string, unknown>[],
  next: Record<string, unknown>[][] = [],
  allowWrite = false,
  writeResult?: Record<string, unknown>[],
  auditFails = false,
): { db: UserDb; calls: SelectSpec[]; writes: WriteCall[]; audits: AuditCall[] } {
  const calls: SelectSpec[] = [];
  const writes: WriteCall[] = [];
  const audits: AuditCall[] = [];
  const selects = [rows, ...next];
  let index = 0;
  return {
    calls,
    writes,
    audits,
    db: {
      async select(spec) {
        calls.push(spec);
        const page = selects[Math.min(index, selects.length - 1)] ?? [];
        index += 1;
        return page;
      },
      async insert(spec) {
        if (!allowWrite) throw new Error("Unexpected write.");
        writes.push({ op: "insert", table: spec.table, body: spec.body, select: spec.select });
        return writeResult ?? echo(spec.body);
      },
      async update(spec) {
        if (!allowWrite) throw new Error("Unexpected write.");
        writes.push({ op: "update", table: spec.table, body: spec.body, select: spec.select, filters: spec.filters });
        return writeResult ?? echo(spec.body);
      },
      async appendEdocAudit(spec) {
        if (!allowWrite || auditFails) throw new Error("permission denied for audit");
        audits.push({ kind: "edoc", edoc: spec });
      },
      async appendValidationAudit(spec) {
        if (!allowWrite || auditFails) throw new Error("permission denied for audit");
        audits.push({ kind: "validation", validation: spec });
      },
      async currentUser() {
        return { id: USER, email: "ada@example.com" };
      },
      async applyApqrScheduleSync() {
        throw new Error("Unexpected sync.");
      },
    },
  };
}

interface AuditCall {
  kind: "edoc" | "validation";
  edoc?: EdocAuditSpec;
  validation?: ValidationAuditSpec;
}

interface WriteCall {
  op: "insert" | "update";
  table: string;
  body: Record<string, unknown>;
  select: string;
  filters?: Record<string, string>;
}

function echo(body: Record<string, unknown>): Record<string, unknown>[] {
  return [{
    ...body,
    id: DOC,
    document_number: typeof body.document_number === "string" ? body.document_number : "SOP-1",
    title: typeof body.title === "string" ? body.title : "Cleaning",
    status: "draft",
    routing_tracker: "API8",
    remarks: typeof body.remarks === "string" ? body.remarks : "note",
    signatories: "SIGNED-SENTINEL",
    signature_data_url: "png",
  }];
}
