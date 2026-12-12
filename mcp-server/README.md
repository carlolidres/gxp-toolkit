# GxP Toolkit MCP (production)

Remote MCP server for the GxP Toolkit production database. ChatGPT, n8n, and Grok Bot sign in as a real app user. Every read and write uses that user's Supabase JWT and the anon key, so the existing row-level security decides what that user can see or change.

The React app is unchanged. Schedule sync adds a migration file the owner applies; this worker does not apply it. Existing RLS policies are not weakened. The worker appends a new audit row for each saved edit and does not edit or delete existing audit rows. It does not use a service-role key.

## Why Cloudflare Workers

ChatGPT, n8n, and Grok Bot expect a remote MCP server: Streamable HTTP plus OAuth 2.1 (PKCE, dynamic client registration, and client metadata documents). Cloudflare's `workers-oauth-provider` already implements that, and `agents` serves the stateless Streamable HTTP handler. Both run on the Workers free tier with one KV namespace. A Supabase Edge Function would mean rebuilding that OAuth server, so the Worker is the smaller fit.

The Worker does not use Durable Objects. It does not use the Supabase service role key.

## Cost

$0 when the Cloudflare account stays on the Workers Free plan.

Included limits that matter here: 100,000 Worker requests per day, 10 ms of CPU per request, and KV at 100,000 reads, 1,000 writes, and 1,000 deletes per day. Past a free-plan limit, that operation fails until the next UTC day. It does not add a charge. Do not upgrade the account to Workers Paid for this server. Do not add a paid log destination, Durable Object, or other paid binding.

Tool-call logs are Workers Logs in the Cloudflare dashboard (Observability on this Worker). Traces are off. No extra service.

## Tools

Read results are capped (default 20, max 50, offset max 200). Search max 20 per kind. Long text is shortened to 400 characters. Ordinary write tools change one row and return that same non-sensitive metadata. The APQR schedule sync posts up to 1,000 sheet rows and applies them in one database call. Unknown columns are rejected. There is no delete tool.

| Tool | Access | Notes |
|---|---|---|
| `whoami` | Read `auth` user + `profiles` | Looks up `profiles.auth_user_id`. No signature image or avatar |
| `list_documents` | Read `edoc_documents` | Metadata only: number, title, type, status, dates |
| `get_document` | Read `edoc_documents` | One row by `id`. Description is shortened |
| `list_validations` | Read `routing_documents` | VRMS protocol/report routing. Optional `routing_tracker` or `doc_tracer` returns that row. No signatory tracker |
| `search` | Read `edoc_documents`, `routing_documents`, `apqr_scheduler_entries` | APQR hits are active schedule rows (product, code, APQR id). No billing columns |
| `create_document` | Insert `edoc_documents` | Draft metadata only. See editable fields below |
| `update_document` | Update `edoc_documents` | Ordinary metadata on one id |
| `update_validation` | Update `routing_documents` | Ordinary text on one routing tracker. No insert |
| `preview_apqr_schedule_sync` | Read schedule rows; insert one `apqr_sync_runs` row | Dry run for the 2027 cycle. Writes no schedule row |
| `apply_apqr_schedule_sync` | `apqr_apply_schedule_sync` | Requires the preview run id, the same rows, and `confirm: true` |
| `list_apqr_sync_flags` | Read `apqr_sync_flags` | Open review flags. Read-only |

### Editable fields

`create_document` requires `document_number` and `title`. It sets `organization_id` and `owner_id` from the signed-in profile. The account must have exactly one active eDoc organization. This connector does not create an organization. It does not send `status`, so the database default `draft` applies. The billing trigger that consumes a document send runs only when status is `ready_for_routing`, so this insert does not consume one. No file, version, route, or sign-off row is created.

`update_document` accepts any of these, at least one: `document_number`, `title`, `description`, `document_type`, `category`, `department_name`, `business_unit_name`, `confidentiality`, `priority` (`low`, `normal`, `high`, `urgent`), `due_at` (date or timestamp, or null), `retention_class`, `tags` (up to 20 short strings).

The existing eDoc update policy still applies. A change is saved only when the caller is the owner or an admin and the current status is `draft`, `preparing`, or `returned`. The tool never sends a new status. If no row comes back, nothing was changed.

`update_validation` accepts any of these, at least one: `equipment_product`, `category`, `il_tag` (or null), `report_protocol`, `batch_no`, `client_name`, `department`, `target_completion_date` (`YYYY-MM-DD` or null), `remarks`. The server sets `updated_at` and `updated_by` from the signed-in email. `report_protocol` is the report or protocol label, not a routing action.

### Excluded fields

| Field | Why it is not writable |
|---|---|
| `status` on eDoc and validation records | Workflow state. Validation status has no default, so a new validation row cannot be added without writing it |
| `sent_routing_to`, `email`, `date_sent` | Who the validation is routed to, and when it was sent |
| `prepared_by`, `date_prepared`, `checked_by`, `date_checked` | Preparer and checker identity. Checking is approval-adjacent, not ordinary description |
| `signatories`, `total_routing_duration`, `routing_completed_at` | Sign-off tracker and closure |
| `routing_tracker`, `doc_tracer` | Validation identity. The tracker cannot change after creation, and the tracer stays unique |
| `owner_id`, `organization_id` | Permission and tenancy. The server sets them on document create. Callers cannot pass or change them |
| `role`, `active`, `permission_level`, `membership_role` | Account and membership permissions |
| `current_version_number`, `lock_version` | Version and concurrency counters |
| `id`, `created_at` | Identity and system timestamps. `updated_at` is set by the server, not the caller |
| `updated_by` | Server sets it from the signed-in email. Callers cannot pass it |
| Files, hashes, object keys, certificates, signature images | Out of scope, same as the read tools |
| Existing audit rows | Cannot be edited or deleted. A successful create or update appends one new row. See Audit below |
| APQR report status, client sign-off, product status, commitment status | The schedule sync does not write those fields. A completed row is flagged instead |
| `profiles` | Role and active flag are permissions |

Delete is not implemented. Approve, sign, reject, return, close, cancel, and archive are not tools, and those words are rejected if sent as fields.

## APQR 2027 schedule sync

The sheet is the source of truth for schedule fields only. n8n reads the `2027 Sched` tab and posts the rows as JSON. Column names come from the posted headers or from `columns`. Product names are not hardcoded.

Coverage end dates from 31 Oct 2026 through 31 Oct 2027 are in the cycle. A shorter coverage for the same client and product code updates the one full-year row it sits inside. It does not insert a second row. A completed row (`Client Approved` on the schedule or the report, or `date_client_signed`) is flagged and left unchanged. Rows in the app that are not on the sheet are flagged and are not deleted. Unknown client names are flagged. Clients are not created.

Product codes split only on a comma, semicolon, slash, pipe, newline, or the word `and`. A space is not a separator. An empty token, a spaced token, or a duplicate token flags the whole cell. If one existing row for the same client and the same coverage has a product code that splits to the same set, that one row is updated and the split codes are not inserted.

Deadline and pull-out dates are stored as written. A drafting month with no day is stored as the last day of that month on a new row, and that insert warns `generation_day_assumed`. An existing row keeps its generation date and adjustment reason. The adjustment reason `Synced from APR Sheet as written` keeps the scheduler from recalculating the dates the sync does store. A deadline that is not coverage end plus 90 days is a warning (SOP 10.1.280) and is not changed. `Data Submission to Validation` is merged into the existing `scheduler_remarks` JSON list. That column already exists.

`preview_apqr_schedule_sync` needs the limited-edits grant because it writes the run log. `apply_apqr_schedule_sync` calls one database function so the apply stays on the Workers free plan. Apply the migration before using the tools. Do not deploy the worker or apply the migration from this change.

The importable n8n workflow is `docs/apqr-schedule-sync/`.

## Audit

A successful change appends one audit row for the signed-in user. The field change and the audit row are two requests. They are not one database transaction. If the audit request fails after the field change is saved, the tool returns an error that says the field change was saved and the audit record was not written, and it includes the saved row.

| Change | Audit record |
|---|---|
| `create_document` | `edoc_create_audit_event` appends `edoc_audit_events` with event `document_created`. The function sets the actor from the caller's login. Direct insert into that table is blocked by row-level security |
| `update_document` | Same function, event `document_updated`, with the previous and new ordinary fields |
| `update_validation` | Insert into `audit_events` with action `Updated document`, the signed-in email, the routing tracker, and the field differences. Authenticated users can insert that table and cannot update or delete it |
| `apply_apqr_schedule_sync` | `apqr_apply_schedule_sync` calls `apqr_record_sync_audit`. Both are `SECURITY INVOKER`. The audit actor is the profile for `auth.uid()`, with the previous and new values. A failed row rolls back only that row, including its audit insert |

`document_created` is the event the app already writes when a document is created. The app has no separate event for a metadata-only edit, so an ordinary update uses `document_updated`. Validation updates use the same action name as the app, `Updated document`.

Not included, because they are not in this production database or they are out of scope: CPV workbooks, VMP equipment sheets stored in the browser, PayMongo and other billing tables, e-signature images, PDF object keys, and certificate secrets.

Inactive accounts (`profiles.active` is not true) cannot finish sign-in. Row-level security still applies on every read and write.

## Secrets and settings the owner must add

Do not deploy until these are set. Do not put the service role key in any of them.

1. Cloudflare account on the **Workers Free** plan. From this folder: `npx wrangler login`.
2. The free-tier KV namespace `OAUTH_KV` is already set in `wrangler.jsonc` to `148049a9b0d9401f98a8651888416cb2`.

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

5. The Worker is already deployed. A later config change is published with:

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

The client follows the `401` to `/.well-known/oauth-protected-resource`, registers itself (dynamic client registration or a client metadata document), and opens the sign-in page. Sign in with a GxP Toolkit email and password, then choose **Allow read and limited edits**. The password is sent to Supabase Auth and is not stored.

Connections approved before limited edits existed stay read-only. Refreshing a token does not add edit permission. Sign in again and allow limited edits. The OAuth scope name is still `mcp:read`. Edit permission is a flag stored on that grant.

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
