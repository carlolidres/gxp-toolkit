import assert from "node:assert/strict";
import { test } from "node:test";
import { createProvider } from "../src/worker.ts";

const urls = {
  issuer: "https://gxp-toolkit-mcp.example",
  resource: "https://gxp-toolkit-mcp.example/mcp",
};

test("unauthenticated MCP calls are rejected", async () => {
  const provider = createProvider(urls);
  const env = {
    OAUTH_KV: new MemoryKv(),
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_ANON_KEY: "anon-public",
    TOKEN_ENCRYPTION_KEY: "a".repeat(32),
    ISSUER: urls.issuer,
    MCP_RESOURCE: urls.resource,
    OAUTH_PROVIDER: undefined,
  };
  const ctx = {
    waitUntil() {},
    passThroughOnException() {},
    props: {},
  };

  const missing = await provider.fetch(new Request(urls.resource, { method: "POST", body: "{}" }), env as never, ctx as never);
  assert.equal(missing.status, 401);
  assert.match(missing.headers.get("WWW-Authenticate") ?? "", /Bearer/i);

  const bearer = await provider.fetch(new Request(urls.resource, {
    method: "POST",
    headers: { Authorization: "Bearer not-a-token" },
    body: "{}",
  }), env as never, ctx as never);
  assert.equal(bearer.status, 401);

  const shaped = await provider.fetch(new Request(urls.resource, {
    method: "POST",
    headers: { Authorization: "Bearer user:grant:secret" },
    body: "{}",
  }), env as never, ctx as never);
  assert.equal(shaped.status, 401);

  const home = await provider.fetch(new Request(`${urls.issuer}/`), env as never, ctx as never);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /cannot be deleted/);
});

class MemoryKv {
  values = new Map<string, string>();

  async get(key: string): Promise<string | null> {
    return this.values.get(key) ?? null;
  }

  async put(key: string, value: string): Promise<void> {
    this.values.set(key, value);
  }

  async delete(key: string): Promise<void> {
    this.values.delete(key);
  }

  async list(): Promise<{ keys: []; list_complete: true }> {
    return { keys: [], list_complete: true };
  }
}
