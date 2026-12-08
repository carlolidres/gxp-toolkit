import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { accountBlockReason } from "../src/access.ts";
import { accessTokenTtlSeconds, openJson, sealJson } from "../src/session.ts";
import type { ReadDb, SelectSpec } from "../src/supabase.ts";
import { escapeHtml, presentRow, summarizeArgs } from "../src/text.ts";
import { executeTool, TOOLS } from "../src/tools.ts";

const USER = "11111111-1111-4111-8111-111111111111";
const DOC = "22222222-2222-4222-8222-222222222222";
const ACTOR = { userId: USER, email: "ada@example.com" };

describe("tools", () => {
  test("exposes only the read-only set", () => {
    assert.deepEqual(TOOLS.map((tool) => tool.name), [
      "whoami",
      "list_documents",
      "get_document",
      "list_validations",
      "search",
    ]);
    for (const tool of TOOLS) {
      assert.equal(tool.annotations.readOnlyHint, true);
      assert.equal(tool.annotations.destructiveHint, false);
    }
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
});

function text(result: { content: Array<{ text: string }> }): string {
  return result.content.map((part) => part.text).join("");
}

function fake(rows: Record<string, unknown>[]): { db: ReadDb; calls: SelectSpec[] } {
  const calls: SelectSpec[] = [];
  return {
    calls,
    db: {
      async select(spec) {
        calls.push(spec);
        return rows;
      },
      async currentUser() {
        return { id: USER, email: "ada@example.com" };
      },
    },
  };
}
