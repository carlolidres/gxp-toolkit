import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { describe, test } from "node:test";
import { ALLOWED_TABLES, assertAllowedTable, assertAuthTokenRequest, assertRestRead } from "../src/access.ts";
import { restGet, signInWithPassword } from "../src/supabase.ts";

const ROOT = new URL("../src/", import.meta.url);
const BLOCKED = /paymongo|paddle_|signature_data_url|avatar_data_url|service_role|SERVICE_ROLE|edoc_billing|edoc_subscription|billing_reference|\bsignatories\b/i;

describe("no write paths", () => {
  test("source never mutates database rows or reads secrets", async () => {
    const files = (await readdir(ROOT)).filter((name) => name.endsWith(".ts"));
    assert.ok(files.length > 0);
    for (const name of files) {
      const source = (await readFile(new URL(name, ROOT), "utf8")).replaceAll("OAUTH_KV.delete", "OAUTH_KV.drop");
      assert.doesNotMatch(source, /\.(insert|update|upsert|delete|rpc)\s*\(/);
      assert.doesNotMatch(source, /service_role|SERVICE_ROLE|@supabase\/supabase-js/i);
      assert.doesNotMatch(source, /method:\s*"(PUT|PATCH|DELETE)"/);
      assert.doesNotMatch(source, BLOCKED);
      if (name !== "supabase.ts") assert.doesNotMatch(source, /method:\s*"POST"/);
    }
    const supabase = await readFile(new URL("supabase.ts", ROOT), "utf8");
    assert.equal(supabase.match(/method:\s*"POST"/g)?.length, 1);
    assert.match(supabase, /assertAuthTokenRequest/);
    for (const table of ALLOWED_TABLES) {
      assert.equal(/billing|paymongo|signature|subscription/i.test(table), false);
    }
  });

  test("database helper rejects writes and remote calls stay on GET", async () => {
    assert.throws(() => assertRestRead("POST", "/rest/v1/routing_documents"));
    assert.throws(() => assertRestRead("GET", "/rest/v1/rpc/edoc_advance_route"));
    assert.throws(() => assertAuthTokenRequest("POST", "/rest/v1/routing_documents"));
    assert.throws(() => assertAllowedTable("edoc_subscriptions"));
    assert.throws(() => assertAllowedTable("edoc_signature_fields"));
    assert.throws(() => assertAllowedTable("edoc_billing_events"));

    const seen: Array<{ method: string; href: string }> = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const href = input instanceof Request ? input.url : String(input);
      seen.push({ method: init?.method ?? "GET", href });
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
      return json([{ routing_tracker: "API8" }]);
    }) as typeof fetch;

    try {
      await restGet(config, "access", "routing_documents", { select: "routing_tracker", limit: "1" });
      await signInWithPassword(config, "ada@example.com", "secret");
    } finally {
      globalThis.fetch = original;
    }

    assert.ok(seen.length >= 2);
    for (const call of seen) {
      const url = new URL(call.href);
      if (call.method === "POST") assert.equal(url.pathname, "/auth/v1/token");
      else {
        assert.equal(call.method, "GET");
        assert.ok(url.pathname === "/auth/v1/user" || url.pathname.startsWith("/rest/v1/"));
        assert.equal(url.pathname.includes("/rpc"), false);
      }
    }
    assert.equal(seen.some((call) => call.href.includes("service_role")), false);
  });
});

const config = {
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_ANON_KEY: "anon-public",
};

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}
