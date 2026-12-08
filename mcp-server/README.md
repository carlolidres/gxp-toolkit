# GxP Toolkit MCP (production)

Read-only remote MCP server for the GxP Toolkit production database. ChatGPT, n8n, and Grok Bot sign in as a real app user. Every query uses that user's Supabase JWT and the anon key, so the existing row-level security decides what comes back.

This folder does not change the React app, Supabase schema, RLS policies, roles, approvals, e-signatures, or audit trail.

## Why Cloudflare Workers

ChatGPT, n8n, and Grok Bot expect a remote MCP server: Streamable HTTP plus OAuth 2.1 (PKCE, dynamic client registration, and client metadata documents). Cloudflare's `workers-oauth-provider` already implements that, and `agents` serves the stateless Streamable HTTP handler. Both run on the Workers free tier with one KV namespace. A Supabase Edge Function would mean rebuilding that OAuth server, so the Worker is the smaller fit.

The Worker does not use Durable Objects. It does not use the Supabase service role key.

## Cost

$0 when the Cloudflare account stays on the Workers Free plan.

Included limits that matter here: 100,000 Worker requests per day, 10 ms of CPU per request, and KV at 100,000 reads, 1,000 writes, and 1,000 deletes per day. Past a free-plan limit, that operation fails until the next UTC day. It does not add a charge. Do not upgrade the account to Workers Paid for this server. Do not add a paid log destination, Durable Object, or other paid binding.

Tool-call logs are Workers Logs in the Cloudflare dashboard (Observability on this Worker). No extra service.

## Tools

All five are read-only. Results are capped (default 20, max 50, offset max 200). Search max 20 per kind. Long text is shortened to 400 characters.

| Tool | Reads | Notes |
|---|---|---|
| `whoami` | `auth` user + `profiles` | Looks up `profiles.auth_user_id`. No signature image or avatar |
| `list_documents` | `edoc_documents` | Metadata only: number, title, type, status, dates |
| `get_document` | `edoc_documents` | One row by `id`. Description is shortened |
| `list_validations` | `routing_documents` | VRMS protocol/report routing. Optional `routing_tracker` or `doc_tracer` returns that row. No signatory tracker |
| `search` | `edoc_documents`, `routing_documents`, `apqr_scheduler_entries` | APQR hits are active schedule rows (product, code, APQR id). No billing columns |

Not included, because they are not in this production database or they are out of scope: CPV workbooks, VMP equipment sheets stored in the browser, PayMongo and other billing tables, e-signature images, PDF object keys, and certificate secrets.

Inactive accounts (`profiles.active` is not true) cannot finish sign-in. An existing connector keeps its Supabase session until that session ends. Row-level security still applies on every read.

## Secrets and settings the owner must add

Do not deploy until these are set. Do not put the service role key in any of them.

1. Cloudflare account on the **Workers Free** plan. From this folder: `npx wrangler login`.
2. KV namespace (free tier):

   ```bash
   npx wrangler kv namespace create OAUTH_KV
   ```

   Put the printed id in `wrangler.jsonc` → `kv_namespaces[0].id`. Replace the placeholder `00000000000000000000000000000000`.

3. `ISSUER` and `MCP_RESOURCE` are already set for this account:

   ```text
   https://gxp-toolkit-mcp.carlolidres.workers.dev
   https://gxp-toolkit-mcp.carlolidres.workers.dev/mcp
   ```

   Tokens are bound to that exact resource URL. Do not change them unless the Worker name or account subdomain changes.

4. Worker secrets. Copy `SUPABASE_URL` and `SUPABASE_ANON_KEY` from the **production** app public config: the same values as GitHub Actions `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` for https://carlolidres.github.io/gxp-toolkit/. The anon key is the public client key. It is not the service role key.

   ```bash
   openssl rand -base64 32
   npx wrangler secret put SUPABASE_URL
   npx wrangler secret put SUPABASE_ANON_KEY
   npx wrangler secret put TOKEN_ENCRYPTION_KEY
   ```

   `TOKEN_ENCRYPTION_KEY` is the `openssl` value (at least 32 characters). It encrypts the short-lived sign-in held between the password form and the Allow page. Supabase refresh tokens inside an OAuth grant are encrypted by `workers-oauth-provider`.

5. Deploy (owner only; this change set does not deploy):

   ```bash
   npx wrangler deploy
   ```

Local `npx wrangler dev` reads `.dev.vars` (copy from `.dev.vars.example`). OAuth clients should use the deployed `https` URL. The resource URL has to be https.

Nothing here is a GitHub Actions secret. The app's `.env.local` stays local.

## Connect a client

Server URL for every client:

```text
https://gxp-toolkit-mcp.carlolidres.workers.dev/mcp
```

The client follows the `401` to `/.well-known/oauth-protected-resource`, registers itself (dynamic client registration or a client metadata document), and opens the sign-in page. Sign in with a GxP Toolkit email and password, then choose **Allow read access**. The password is sent to Supabase Auth and is not stored.

### ChatGPT

In ChatGPT, open Plugins (or the workspace plugin screen) and add a custom MCP server. Name it GxP Toolkit. Set the server URL to the `/mcp` URL above. Choose OAuth, not "no authentication". Create the plugin, install it, and finish the GxP Toolkit sign-in when asked.

### n8n

On an AI Agent, add an MCP Client Tool.

- Endpoint: the `/mcp` URL
- Server Transport: HTTP Streamable
- Authentication: MCP OAuth2
- Register Client Automatically (or Use Dynamic Client Registration): on
- Resource URL: leave empty

Connect the credential and sign in as a GxP Toolkit user. Leave Bearer and header auth empty.

### Grok Bot

Grok Bot's remote MCP support is Streamable HTTP with OAuth 2.1, PKCE, refresh tokens, dynamic client registration, and client metadata documents. Add a custom connector with this server's `/mcp` URL and OAuth. Do not paste the anon key, a service role key, or a static bearer token.

On grok.com the same URL is a custom connector: Connectors → New Connector → Custom → the `/mcp` URL → complete the GxP Toolkit sign-in.

## Logs

Cloudflare dashboard → Workers & Pages → `gxp-toolkit-mcp` → Observability.

Each tool call is one JSON line:

```json
{"event":"mcp_tool_call","at":"…","userId":"…","email":"…","tool":"list_documents","ok":true,"args":{"limit":20}}
```

Passwords, tokens, and signature fields are redacted if they appear in an argument. Logs stay in Cloudflare. They are not written to Supabase.

## Checks

```bash
npm install
npm run lint
npm run typecheck
npm test
npm run build
```

`npm run build` bundles with Wrangler and does not deploy (`--dry-run`).

## Reuse later

The same folder shape can be copied for another app that already uses Supabase Auth and RLS. Point `SUPABASE_URL` at that project, keep the anon key, and replace the tool queries. Use a new KV namespace and a new `TOKEN_ENCRYPTION_KEY`. Do not share this Worker's secrets.
