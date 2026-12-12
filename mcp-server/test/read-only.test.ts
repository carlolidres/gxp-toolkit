import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { describe, test } from "node:test";
import { ALLOWED_TABLES, assertAllowedTable, assertAuditAppend, assertAuthTokenRequest, assertRestRead, assertRestWrite, assertSyncApply } from "../src/access.ts";
import { edocAuditBody } from "../src/audit.ts";
import { assertWriteBody } from "../src/fields.ts";
import { createReadDb, restGet, signInWithPassword } from "../src/supabase.ts";

const ROOT = new URL("../src/", import.meta.url);
const BLOCKED = /paymongo|paddle_|signature_data_url|avatar_data_url|service_role|SERVICE_ROLE|edoc_billing|edoc_subscription|billing_reference|\bsignatories\b/i;

describe("database access", () => {
  test("source never deletes or opens a workflow function", async () => {
    const files = (await readdir(ROOT)).filter((name) => name.endsWith(".ts"));
    assert.ok(files.length > 0);
    const rpcs: string[] = [];
    for (const name of files) {
      const source = (await readFile(new URL(name, ROOT), "utf8")).replaceAll("OAUTH_KV.delete", "OAUTH_KV.drop");
      rpcs.push(...source.match(/\/rest\/v1\/rpc\/[A-Za-z0-9_]+/g) ?? []);
      assert.doesNotMatch(source, /edoc_advance_route|edoc_start_route|edoc_return_document|edoc_admin_delete/);
      assert.doesNotMatch(source, /\.(upsert|delete|rpc)\s*\(/);
      assert.doesNotMatch(source, /service_role|SERVICE_ROLE|@supabase\/supabase-js/i);
      assert.doesNotMatch(source, /method:\s*"(PUT|DELETE)"/);
      assert.doesNotMatch(source, /["']DELETE["']/);
      if (name !== "supabase.ts" && name !== "tools.ts" && name !== "apqrSyncIo.ts") {
        assert.doesNotMatch(source, /\.(insert|update)\s*\(/);
      }
      if (name === "fields.ts") {
        assert.match(source, /"signatories"/);
        assert.match(source, /"status"/);
        assert.doesNotMatch(source, /paymongo|service_role|signature_data_url|edoc_billing/i);
      } else {
        assert.doesNotMatch(source, BLOCKED);
      }
      if (name !== "supabase.ts") {
        assert.doesNotMatch(source, /method:\s*"POST"/);
        assert.doesNotMatch(source, /method:\s*"PATCH"/);
      }
    }
    assert.deepEqual([...new Set(rpcs)].sort(), [
      "/rest/v1/rpc/apqr_apply_schedule_sync",
      "/rest/v1/rpc/edoc_create_audit_event",
    ]);
    const supabase = await readFile(new URL("supabase.ts", ROOT), "utf8");
    assert.equal(supabase.match(/method:\s*"POST"/g)?.length, 3);
    assert.equal(supabase.match(/method:\s*"PATCH"/g)?.length, 1);
    assert.match(supabase, /assertAuthTokenRequest/);
    assert.match(supabase, /assertRestWrite/);
    for (const table of ALLOWED_TABLES) {
      assert.equal(/billing|paymongo|signature|subscription/i.test(table), false);
    }
  });

  test("reads stay on GET and ordinary writes cannot delete or set workflow fields", async () => {
    assert.throws(() => assertRestRead("POST", "/rest/v1/routing_documents"));
    assert.throws(() => assertRestRead("GET", "/rest/v1/rpc/edoc_advance_route"));
    assert.throws(() => assertAuthTokenRequest("POST", "/rest/v1/routing_documents"));
    assert.throws(() => assertAllowedTable("edoc_subscriptions"));
    assert.throws(() => assertAllowedTable("edoc_signature_fields"));
    assert.throws(() => assertAllowedTable("edoc_billing_events"));
    assert.throws(() => assertRestWrite("DELETE", "/rest/v1/edoc_documents"));
    assert.throws(() => assertRestWrite("PUT", "/rest/v1/edoc_documents"));
    assert.throws(() => assertRestWrite("POST", "/rest/v1/routing_documents"));
    assert.throws(() => assertRestWrite("POST", "/rest/v1/audit_events"));
    assert.throws(() => assertRestWrite("PATCH", "/rest/v1/edoc_audit_events"));
    assert.throws(() => assertRestWrite("POST", "/rest/v1/rpc/edoc_advance_route"));
    assert.throws(() => assertRestWrite("PATCH", "/rest/v1/audit_events"));
    assert.throws(() => assertRestWrite("DELETE", "/rest/v1/audit_events"));
    assert.throws(() => assertRestWrite("DELETE", "/rest/v1/edoc_audit_events"));
    assert.throws(() => assertAuditAppend("PATCH", "/rest/v1/audit_events"));
    assert.throws(() => assertAuditAppend("DELETE", "/rest/v1/rpc/edoc_create_audit_event"));
    assert.throws(() => assertAuditAppend("POST", "/rest/v1/rpc/edoc_advance_route"));
    assert.throws(() => assertSyncApply("POST", "/rest/v1/rpc/apqr_next_id"));
    assert.throws(() => assertRestWrite("POST", "/rest/v1/apqr_scheduler_entries"));
    assert.throws(() => assertRestWrite("PATCH", "/rest/v1/apqr_records"));
    assert.throws(() => assertRestWrite("POST", "/rest/v1/apqr_clients"));
    assert.throws(() => assertRestWrite("DELETE", "/rest/v1/apqr_sync_runs"));
    assertSyncApply("POST", "/rest/v1/rpc/apqr_apply_schedule_sync");
    assert.throws(() => edocAuditBody({
      organizationId: "44444444-4444-4444-8444-444444444444",
      eventType: "approve_completed",
      documentId: "22222222-2222-4222-8222-222222222222",
      reason: "no",
      previous: null,
      next: { title: "A" },
    }));
    assert.throws(() => edocAuditBody({
      organizationId: "44444444-4444-4444-8444-444444444444",
      eventType: "document_updated",
      documentId: "22222222-2222-4222-8222-222222222222",
      reason: "no",
      previous: null,
      next: { status: "completed" },
    }));
    assert.throws(() => assertWriteBody("edoc_documents", "insert", {
      title: "A",
      document_number: "N",
      organization_id: "44444444-4444-4444-8444-444444444444",
      owner_id: "p-333333333333",
      updated_at: "2026-12-08T00:00:00.000Z",
      status: "ready_for_routing",
    }));
    assert.throws(() => assertWriteBody("routing_documents", "insert", { remarks: "nope" }));
    assert.throws(() => assertWriteBody("routing_documents", "update", {
      remarks: "ok",
      updated_at: "2026-12-08T00:00:00.000Z",
      signatories: [],
    }));

    const seen: Array<{ method: string; href: string; init?: RequestInit }> = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const href = input instanceof Request ? input.url : String(input);
      seen.push({ method: init?.method ?? "GET", href, init });
      if (href.includes("/auth/v1/token")) {
        return json({
          access_token: "access",
          refresh_token: "refresh",
          expires_in: 3600,
          user: { id: "11111111-1111-4111-8111-111111111111", email: "ada@example.com" },
        });
      }
      if (href.includes("/auth/v1/user")) {
        return json({ id: "11111111-1111-4111-8111-111111111111", email: "ada@example.com" });
      }
      if (href.includes("/rpc/edoc_create_audit_event")) return json("event-1");
      if (href.includes("/rest/v1/audit_events")) return json([{ id: "audit-1" }]);
      return json([{ routing_tracker: "API8" }]);
    }) as typeof fetch;

    const db = createReadDb(config, "access-token");
    try {
      await restGet(config, "access", "routing_documents", { select: "routing_tracker", limit: "1" });
      await signInWithPassword(config, "ada@example.com", "secret");
      await db.insert({
        table: "edoc_documents",
        select: "id,title",
        body: {
          document_number: "SOP-1",
          title: "A",
          organization_id: "44444444-4444-4444-8444-444444444444",
          owner_id: "p-333333333333",
          updated_at: "2026-12-08T00:00:00.000Z",
        },
      });
      await db.update({
        table: "routing_documents",
        select: "routing_tracker,remarks",
        filters: { routing_tracker: "eq.API8" },
        body: {
          remarks: "ok",
          updated_at: "2026-12-08T00:00:00.000Z",
          updated_by: "ada@example.com",
        },
      });
      await assert.rejects(async () => db.insert({
        table: "routing_documents",
        select: "routing_tracker",
        body: { equipment_product: "Tank" },
      }));
      await assert.rejects(async () => db.update({
        table: "edoc_documents",
        select: "id",
        filters: { id: "eq.22222222-2222-4222-8222-222222222222" },
        body: { title: "A", status: "completed", updated_at: "2026-12-08T00:00:00.000Z" },
      }));
      await db.appendValidationAudit({
        userEmail: "ada@example.com",
        routingTracker: "API8",
        docTracer: "DT-1",
        details: "Remarks was set to \"ok\". Updated by ada@example.com.",
      });
      await db.appendEdocAudit({
        organizationId: "44444444-4444-4444-8444-444444444444",
        eventType: "document_created",
        documentId: "22222222-2222-4222-8222-222222222222",
        reason: "Title was set to \"A\". Updated by ada@example.com.",
        previous: null,
        next: { title: "A" },
      });
      await assert.rejects(async () => db.appendEdocAudit({
        organizationId: "44444444-4444-4444-8444-444444444444",
        eventType: "document_updated",
        documentId: "22222222-2222-4222-8222-222222222222",
        reason: "no",
        previous: null,
        next: { status: "completed" },
      }));
    } finally {
      globalThis.fetch = original;
    }

    assert.deepEqual(seen.map((call) => call.method), ["GET", "POST", "GET", "POST", "PATCH", "POST", "POST"]);
    const paths = seen.map((call) => new URL(call.href).pathname);
    assert.deepEqual(paths, [
      "/rest/v1/routing_documents",
      "/auth/v1/token",
      "/auth/v1/user",
      "/rest/v1/edoc_documents",
      "/rest/v1/routing_documents",
      "/rest/v1/audit_events",
      "/rest/v1/rpc/edoc_create_audit_event",
    ]);
    assert.deepEqual(paths.filter((path) => path.includes("/rpc")), ["/rest/v1/rpc/edoc_create_audit_event"]);
    assert.equal(seen.some((call) => call.method === "DELETE" || call.href.includes("service_role")), false);
    const writes = seen.slice(3);
    for (const call of writes) {
      const headers = new Headers(call.init?.headers);
      assert.equal(headers.get("apikey"), "anon-public");
      assert.equal(headers.get("authorization"), "Bearer access-token");
      assert.equal(headers.get("prefer"), "return=representation");
      const body = typeof call.init?.body === "string" ? call.init.body : "";
      assert.equal(body.includes("status"), false);
      assert.equal(body.includes("signatories"), false);
    }
  });
});

const config = {
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_ANON_KEY: "anon-public",
};

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}
