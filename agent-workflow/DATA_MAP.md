# Data Map

Last Updated: `2026-12-12`

## Purpose

Use this file for SQLite, migration, API data flow, reporting, integrity, authorization, and schema-navigation work.

This is a concise human map. It does not replace executable SQL.

## SQLite Sources

| Path | Role | Editing rule |
|---|---|---|
| `database/sqlite/schema.sql` | Core SQLite schema (profiles incl. `signature_data_url`, `avatar_data_url`, `organization`, `job_title`, `profile_organization_options`, VMP, feedback) | Edit when core app models change |
| `database/sqlite/edoc_schema.sql` | eDoc SQLite reference (`edoc_*` tables including billing + reconcile runs) | Edit before Supabase eDoc migration changes |
| `database/sqlite/edoc_seed.sql` | eDoc pilot fixtures (non-production) | Pilot data only |
| `database/sqlite/seed.sql` | Placeholder SQLite seed template | Do not put regulated/production data here |
| `sqlite-out/` | Generated schema map used for fast navigation | Never edit manually |
| `workflow-app/database/schema.sql` | Local workflow app SQLite schema for approval records, versions, comments, approvals, audit events, and baseline snapshots | Edit only with the workflow app source |
| `workflow-app/data/` | Local generated workflow app database/runtime data | Gitignored; do not commit |

Current status: Core VMP tables, **eDoc reference schema**, APQR, and **CPV** (`database/sqlite/cpv_schema.sql`) are in `database/sqlite/`. Regenerate with `npm run db:map`. No Supabase CPV migration until SQLite validation (C16).

Workflow app status: `workflow-app/` uses its own local SQLite store for approval workflow tracking. It is not the VRMS application schema and is not deployed with the Vite app.

## Read-only MCP

`mcp-server/` is a separate Cloudflare Worker. Each caller signs in with Supabase Auth. Queries send that user's JWT plus the anon key. Existing policies still decide visibility. The worker does not apply migrations.

The worker may SELECT `profiles` (no signature image or avatar), `edoc_documents` (metadata, no files or hashes), `routing_documents` (no signatory tracker), `apqr_clients`, `apqr_scheduler_entries`, `apqr_records` (status and client sign-off date only, through the schedule embed), `apqr_sync_runs`, and `apqr_sync_flags`. PayMongo, subscription, billing, signature, and certificate tables are not queried.

`supabase/migrations/20261212000000_apqr_schedule_sync.sql` is not applied by this change. It adds `apqr_scheduler_entries.source_hash`, `apqr_sync_runs`, `apqr_sync_flags`, and invoker functions `apqr_record_sync_audit` and `apqr_apply_schedule_sync`. `scheduler_remarks` already exists and stores the JSON list the app edits. The optional completed-record policy in `supabase/scripts/optional_apqr_completed_record_rls.sql` is comments plus a notice and does not create a policy.

## Supabase Sources

| Path | Role | Editing rule |
|---|---|---|
| `supabase/migrations/20260616000000_initial_gxp_toolkit_schema.sql` through `20260627100000_app_feedback_messages.sql` | VRMS schema, auth profiles, grants, menu permissions, RLS fixes, feedback | Review before applying |
| `supabase/migrations/20260704100000_edoc_supabase_module.sql` | eDoc module: `edoc_*` tables, RLS, RPCs, storage buckets, inbox view | Applied staging 2026-07-04 |
| `supabase/migrations/20260818052757_edoc_billing.sql` | eDoc billing tables, RLS, sandbox plan seed (`paddle_price_id`) | Applied staging 2026-08-18 |
| `supabase/migrations/20260818185000_edoc_billing_entitlements.sql` | Document quota + billable seat triggers; `counts_toward_seat`; `edoc_billing_runtime` | Applied staging 2026-08-18 |
| `supabase/migrations/20260818191000_edoc_billing_reconcile.sql` | `edoc_billing_reconcile_runs` (counts only; service_role write) | Applied staging 2026-08-18 |
| `supabase/migrations/20260819000000_edoc_paymongo_billing.sql` | Additive PayMongo columns/flags (`paymongo_plan_id`, `php_amount_minor`, `PENDING`, `paymongo_checkout_enabled`). Default off. | Applied staging 2026-08-19 (`20260819111656`) |
| `supabase/migrations/20260724120000_profile_signature_png.sql` | `profiles.signature_data_url` for Account Settings PNG signature | Applied remote 2026-07-25 |
| `supabase/migrations/20260725120000_profile_organization.sql` | `profiles.organization` + `profile_organization_options` catalog | Applied remote 2026-07-25 |
| `supabase/migrations/20260725130000_profile_job_title.sql` | `profiles.job_title` for Account Settings Position/Title | Applied remote 2026-07-25 |
| `supabase/migrations/20260728140000_profile_avatar.sql` | `profiles.avatar_data_url` for Account Settings / chrome avatars | Applied remote 2026-07-28 |
| `supabase/migrations/20260728150000_edoc_external_auth_gate.sql` | `edoc_route_steps.step_kind`; external-auth gate in `edoc_create_and_start_route`; notify/list/warnings RPCs | Applied remote 2026-07-28 |
| `supabase/migrations/20260728151000_edoc_external_auth_advance.sql` | Inbox `step_kind`; `edoc_advance_route` external auth; DC nomination audit/self-assign | Applied remote 2026-07-28 |
| `supabase/migrations/20260801120000_edoc_signed_pdf_manifestation.sql` | Route `transaction_id`; signature event snapshots; certificate uniqueness + final hash/page count | Applied remote 2026-08-01 |
| `supabase/migrations/20260725140000_fix_edoc_profile_id_ambiguity.sql` | Rename PL/pgSQL `profile_id` → `v_profile_id` in `edoc_create_and_start_route` (Postgres 42702) | Applied remote 2026-07-25 |
| `supabase/migrations/20260727100000_edoc_send_inbox_pdf_access.sql` | Send returns file keys + active assignment; assignees become org members; owner storage upload policies | Applied remote 2026-07-27 |
| `supabase/migrations/20260727110000_fix_edoc_route_id_ambiguity.sql` | Rename PL/pgSQL vars (`v_route_id`, …) in `edoc_create_and_start_route` (Postgres ambiguous `route_id`) | Applied remote 2026-07-27 |
| `supabase/migrations/20260727120000_fix_edoc_audit_digest.sql` | `edoc_create_audit_event` uses `extensions.digest` + `search_path = public, extensions` | Applied remote 2026-07-27 |
| `supabase/migrations/20260713170000_registry_values_ci_unique_and_rls.sql` | Registry CI unique index + `has_registry_menu_action` RLS | Applied remote 2026-07-13 |
| `supabase/scripts/verify_edoc_rls.sql` | Static eDoc RLS/schema validation | Run after eDoc migration |
| `supabase/seed.vrms.generated.sql` | Local generated seed from `src/data/vrmsProductionData.json` | Generated and gitignored; review before applying |
| `scripts/generate-vrms-supabase-seed.mjs` | Generates the local Supabase seed SQL | Edit when data shape changes |
| `scripts/verify-vrms-csv-bundle.mjs` | Verifies CSV row counts and audit field alignment | Run before migration/export |
| `scripts/repair-vrms-audit-bundle.mjs` | Repairs audit fields from the source CSV export | Run only when regenerating from the audit CSV |

## CSV Source Coverage

The app data bundle is `src/data/vrmsProductionData.json`, exported by `src/data/vrmsProductionData.ts`.

Verification command:

```text
npm run verify:vrms-csv
```

Latest result: `PASSED` on `2026-06-21`.

| Source CSV | App target | CSV rows | App rows |
|---|---|---:|---:|
| `reference/VRMSdatabase/VRMS - AuditTrail.csv` | `auditEvents` | 791 | 791 |
| `reference/VRMSdatabase/VRMS - Documents.csv` | `routingDocuments` | 112 | 112 |
| `reference/VRMSdatabase/VRMS - Registry_Category.csv` | `registryValues: Category` | 6 | 6 |
| `reference/VRMSdatabase/VRMS - Registry_CheckedBy.csv` | `registryValues: Checked by` | 8 | 8 |
| `reference/VRMSdatabase/VRMS - Registry_Client.csv` | `registryValues: Client` | 38 | 38 |
| `reference/VRMSdatabase/VRMS - Registry_Department.csv` | `registryValues: Department` | 25 | 25 |
| `reference/VRMSdatabase/VRMS - Registry_PreparedBy.csv` | `registryValues: Prepared by` | 10 | 10 |
| `reference/VRMSdatabase/VRMS - Registry_ReportProtocol.csv` | `registryValues: Report / Protocol` | 20 | 20 |
| `reference/VRMSdatabase/VRMS - Registry_SentRouting.csv` | `registryValues: Sent / Routing` | 34 | 34 |
| `reference/VRMSdatabase/VRMS - Registry_Status.csv` | `registryValues: Status` | 7 | 7 |

Audit import note: the source audit CSV has misleading headers for document-related rows. `scripts/repair-vrms-audit-bundle.mjs` maps those rows by field shape so `routingTracker`, `docTracer`, and `details` are aligned before seed generation.

## Primary Entities

| Entity | Table or bundle key | Purpose | Primary Key | Source |
|---|---|---|---|---|
| Profile | `profiles` | Application profile and authorization metadata linked to optional Supabase Auth identity; includes `must_change_password`, `password_reset_requested_at`, `signature_data_url`, `avatar_data_url`, `organization`, and `job_title` for Account Settings | `id` text | `supabase/migrations/20260617000000_vrms_schema.sql`, `20260623200000_admin_default_password_reset.sql`, `20260709102630_admin_approved_password_reset.sql`, `20260724120000_profile_signature_png.sql`, `20260725120000_profile_organization.sql`, `20260725130000_profile_job_title.sql`, `20260728140000_profile_avatar.sql` |
| Profile organization option | `profile_organization_options` | Shared Organization autocomplete catalog (CI unique on trimmed value); authenticated insert, admin delete | `id` text | `database/sqlite/schema.sql`; `supabase/migrations/20260725120000_profile_organization.sql` |
| User menu permission | `user_menu_permissions` | Menu/action grants by profile | `(user_id, menu_id)` | `supabase/migrations/20260618100000_user_menu_permissions.sql` |
| Routing document | `routing_documents` / `routingDocuments` | VRMS document routing record and signatory tracker | `routing_tracker` | `reference/VRMSdatabase/VRMS - Documents.csv` |
| Registry value | `registry_values` / `registryValues` | Controlled values for status, routing recipients, report/protocol, client, category, department, prepared by, checked by | `id`; unique `(registry_type, value)` | Registry CSV exports |
| Audit event | `audit_events` / `auditEvents` | Append-only VRMS activity/audit history | `id` | `reference/VRMSdatabase/VRMS - AuditTrail.csv` |
| VMP masterlist record | `vmp_masterlist_records` / `VmpMasterlistRecord` | Validation masterlist entries (form + database) | `id` (internal UUID); unique `record_id` | `database/sqlite/schema.sql`; mock store `src/services/mockVmpMasterlistService.ts` |
| eDoc organization | `edoc_organizations` | Tenant boundary for eDoc documents and routing | `id` | `database/sqlite/edoc_schema.sql`; `supabase/migrations/20260704100000_edoc_supabase_module.sql` |
| eDoc document | `edoc_documents` | Controlled PDF document metadata and lifecycle status | `id`; unique `(organization_id, document_number)` | Same |
| eDoc route assignment | `edoc_route_step_assignees` / `edoc_assignment_inbox` view | Inbox tasks for review/approve/sign/acknowledge | `id` | Same |
| eDoc audit event | `edoc_audit_events` | Append-only eDoc workflow audit (trigger-protected on Supabase) | `id` | Same |
| eDoc subscription plan | `edoc_subscription_plans` | FREE + Personal + Professional + Business; `paddle_price_id` plus optional `paymongo_plan_id` / `php_amount_minor` | `id`; unique `code` | `database/sqlite/edoc_schema.sql`; `supabase/migrations/20260818052757_edoc_billing.sql`, `20260819000000_edoc_paymongo_billing.sql` |
| eDoc subscription | `edoc_subscriptions` | Org-level billing cache; webhook is source of paid status; `provider` is `paddle` or `paymongo` | `id`; unique `organization_id` | Same |
| eDoc billing event | `edoc_billing_events` | Webhook idempotency (`provider` + `provider_event_id`) | `id` | Same |
| eDoc billing runtime | `edoc_billing_runtime` | Server flag row (`billing_enabled`, free-limits, paddle/paymongo checkout). Default off (C9). | `id` = `default` | Same |
| eDoc billing reconcile run | `edoc_billing_reconcile_runs` | Daily Paddle drift job counts (no payloads) | `id` | `database/sqlite/edoc_schema.sql`; `supabase/migrations/20260818191000_edoc_billing_reconcile.sql` |
| CPV product | `cpv_products` | CPV workspace for an APQR product (`product_code` unique). Catalog comes from APQR Database rows, not a free-create list. Commercial batch size and unit (`Kg` or `L`) plus `alternate_batch_sizes` (JSON list of size and unit) live on the product. `report_entries` is a JSON list of report tracer number, issued date, and remarks; the sheet shows the latest issued date. `hold_entries` is a JSON list of BHT report reference, issued date, and hold-time note. `cpp_monitoring` stores the VMP report number, its issued date, and the CPP steps endorsed for BMR and BPR monitoring. | `id`; unique `product_code` | `database/sqlite/cpv_schema.sql` |
| CPV product batch | `cpv_product_batches` | Shared batch register; RM/PM/Equipment/IPC/AR reference this id | `id`; unique `(product_id, batch_number)` | Same |
| CPV packaging order | `cpv_packaging_orders` | Child PO records of one batch | `id`; unique `(batch_id, po_control_number)` | Same |
| CPV protocol | `cpv_protocols` | Versioned CPV protocol; approved versions immutable | `id`; unique `(protocol_number, version)` | Same |
| CPV report | `cpv_reports` | Versioned CPV report with frozen `snapshot_json` | `id`; unique `(report_number, version)` | Same |
| CPV audit event | `cpv_audit_events` | Append-only CPV audit (no localStorage) | `id` | Same |
| CPV material definition | `cpv_material_definitions` | RM/PM master per product | `id`; `(product_id, kind)` | Same |
| CPV material usage | `cpv_material_usages` | Actual lot/supplier on a Product Batch Register id (C3) | `id`; `batch_id` | Same |
| CPV asset | `cpv_assets` | Equipment / Room / Line definition | `id`; `(product_id, stage)` | Same |
| CPV asset use | `cpv_asset_uses` | Date-of-use qualification window (C8) | `id`; `batch_id` | Same |
| CPV test definition | `cpv_test_definitions` | IPC/AR parameter + effective spec | `id`; `(product_id, kind)` | Same |
| CPV test result | `cpv_test_results` | Batch result; official OOS/OOT needs investigation (C18) | `id`; `batch_id` | Same |
| CPV stability study | `cpv_stability_studies` | Independent study; optional product batch link (C20) | `id` | Same |
| CPV stability time point | `cpv_stability_time_points` | Condition + sequential months; results not copy-forwarded | `id`; `study_id` | Same |
| CPV hold-time requirement | `cpv_hold_time_requirements` | Transition + max duration + mandatory study/SOP (C21) | `id` | Same |
| CPV hold-time record | `cpv_hold_time_records` | Calculated duration vs requirement | `id` | Same |
| CPV linked event | `cpv_linked_events` + `cpv_event_batch_links` | CNF, complaint, or deviation with optional batch links | `id`; unique `(product_id, kind, number)` | Same |
| CPV improvement | `cpv_improvements` + `cpv_recommendations` | Endorsement report with child recommendations | `id` | Same |

## eDoc Create-and-Send Draft Flow

UI: `src/pages/edoc/EdocCreateDocumentPage.tsx` → service `edocService.createAndSendDraft` → RPC `edoc_create_and_start_route` (`p_payload`).

Payload type: `EdocCreateDraftInput` in `src/features/edoc/types.ts`.

| Wizard step | Collected fields | Persistence notes |
|---|---|---|
| Metadata | `documentNumber`, `title`, `priority`, `dueAt`, `description` | Required: number + title. Other metadata keys (`documentType`, `category`, `department`, `businessUnit`, `confidentiality`, `tags`, `retentionClass`) keep client defaults and are still sent in `p_payload`. |
| PDF upload | `file.name`, `sizeBytes`, `mimeType`, `sha256` | Client validates MIME/extension + PDF signature (`fileValidation`) before continue. In-memory `pdfBytes` drive placement preview via pdf.js (`usePdfDocument`); worker served from `public/pdf.worker.min.mjs` under Vite `base`. |
| Routing | `routing.mode`, `steps[]` (action, assignees, completion rule, minimum count, due, delegation) | Every step needs ≥1 assignee before send (unless no-signatories). |
| Field placement | `fields[]` (assignee draft id, type, page, normalized x/y/w/h, rotation, required) | One required field per assignee draft before send. Name / Position-Title / Signature overlays are filled from each assignee’s Account Settings profile at signing time. |
| Review / send | Summary only | Calls RPC `edoc_create_and_start_route`. Insert of `edoc_documents` with status `ready_for_routing` consumes `DOCUMENTS_SENT` when `edoc_billing_runtime.billing_enabled` is on (C11). Quota errors return `EDOC_DOCUMENT_QUOTA`. Signing is not gated (C2). Assignees inserted for RLS use `counts_toward_seat = false` (C7). |

### External Document Controller authorization

- Compare: normalized `profiles.organization` (creator vs each assignee). Helper: `src/lib/edocExternalAuth.ts`.
- Controllers: creator eDoc org members with `membership_role = 'controller'` and `status = 'active'`.
- When external + no DC: raise; audit `external_auth_blocked_no_controller`; notify org peers + app admins via `edoc_notify_profiles` → `edoc_notifications`.
- When external + DCs: prepend route step `step_kind = 'external_auth'`, action `approve`, `completion_rule = 'any'`; defer `edoc_organization_members` bootstrap for non-DC assignees until first approve in `edoc_advance_route`.
- Inbox view `edoc_assignment_inbox` exposes `step_kind` for Workspace UI banners.

Related tables (via RPC): `edoc_documents`, `edoc_document_versions`, `edoc_document_files`, `edoc_document_routes`, `edoc_route_steps`, `edoc_route_step_assignees`, `edoc_signature_fields`, `edoc_audit_events`, `edoc_notifications`.

Signatory profile completeness (client): first name, last name, `job_title`, and `signature_data_url` must be set in Account Settings before eDoc signing (`src/lib/signatoryProfileCompleteness.ts`).

### Visible signature stamp + completion history

- Sign: Edge Function `edoc-sign-document` stamps eSig-style blocks onto the cumulative PDF at `edoc_signature_fields` (signature/initial), using server-loaded profile PNG/email/name and preset meaning as Reason.
- Finalize: Edge Function `edoc-finalize-document` (idempotent on `edoc_completion_certificates.route_id`) appends audit-derived history page(s) when the route is `completed`; stores Final Signed PDF (`file_role=certificate` + signed copy); sets `edoc_document_versions.final_sha256`.
- Preview/download preference: certificate → latest signed → original (`edocService.getPreferredDocumentFile`).
- Shared stamp/history code: `supabase/functions/_shared/edocPdfStamp.ts`; client geometry tests: `src/features/edoc/pdfStampGeometry.ts`.

## Core Relationships

```text
auth.users.id
  └── profiles.auth_user_id
        ├── user_menu_permissions.user_id
        ├── routing_documents.updated_by (text audit attribution)
        └── audit_events.user_email (text audit attribution)

routing_documents.routing_tracker
  └── audit_events.routing_tracker
```

The migration keeps audit/document date fields as text to preserve the legacy CSV values exactly. Normalize dates only through an approved migration plan.

## Key Tables

### `routing_documents`

Purpose: Stores each VRMS routing document and embedded ordered signatories.

Source SQL: `supabase/migrations/20260617000000_vrms_schema.sql`

| Field | Type | Rule |
|---|---|---|
| `routing_tracker` | text | Primary key; generated by app logic and immutable for an existing document |
| `doc_tracer` | text | Unique document tracer number |
| `status` | text | Must align with registry `Status` values |
| `signatories` | jsonb | Ordered signatory tracker from the app |
| `updated_by` | text | Audit attribution text |

### `registry_values`

Purpose: Stores selectable controlled values used by VRMS forms.

Key rules:

- `(registry_type, value)` is unique (legacy exact match).
- Case/whitespace-insensitive uniqueness is enforced by `idx_registry_values_type_value_ci` after migration `20260713170000_registry_values_ci_unique_and_rls.sql`.
- Insert/update/delete require Registry menu `create` / `edit` / `delete` (or admin) via `has_registry_menu_action`.
- Registry changes create audit events through app behavior.
- Deleting a suggestion does not rewrite historical `routing_documents` text values.
- SQLite reference table is included in `database/sqlite/schema.sql` for agent schema mapping.

### `profiles`

Purpose: Stores application profile and authorization metadata linked to Supabase Auth by `auth_user_id`.

Key rules:

- Duplicate emails are prohibited.
- Deactivated profiles must not retain active app access.
- Seeded profile IDs are text (`p-1`, `p-2`) to preserve imported app data.

### `user_menu_permissions`

Purpose: Maps profiles to menu/action permissions.

Key rules:

- UI visibility does not replace Supabase RLS.
- Direct-route access must enforce the same permissions in the app.
- Admin updates are constrained by RLS policy.

### `audit_events`

Purpose: Stores protected audit records for critical activities.

Key rules:

- App behavior inserts audit rows.
- RLS allows authenticated active profiles to view and insert audit records.

### `vmp_masterlist_records`

Purpose: Stores validation masterlist records submitted through **Masterlist Form** and managed in **VMP Database**.

Source SQL: `database/sqlite/schema.sql`

| Field | Type | Rule |
|---|---|---|
| `id` | text | Internal primary key (UUID) |
| `record_id` | text | Unique business identifier; system-generated |
| `validation_area` | text | Controlled validation area |
| `site_plant` | text | Site/plant label (registry FK deferred) |
| `department` | text | Department/facility label |
| `group_name` | text | Group/subcategory |
| `item_name` | text | Item/system/area name |
| `asset_tag_no` | text | Optional asset/tag identifier; required IL-Tag when the record is Equipment |
| `room_line` | text | Room / line, or Section when the equipment department uses section options |
| `capacity_quantity` | text | Equipment capacity, including unit text |
| `unit_operation` | text | Equipment unit operation |
| `verified_operating_limits` | text | Verified speed and temperature limits |
| `direct_contact_parts` | text | Parts with direct product contact |
| `moc` | text | Material of construction |
| `total_surface_area` | real | Non-negative area number |
| `moc_rating` | real | Non-negative MOC rating |
| `surface_area_rating` | real | Non-negative surface area rating |
| `hard_to_reach_area_count` | integer | Whole number, minimum 0 |
| `date_of_installation` | text | ISO date |
| `next_due_date` | text | ISO date; sole source for derived due month/year |
| `is_draft` | integer | Draft flag |
| `is_archived` | integer | Archive flag; no hard delete in UI |
| `version` | integer | Optimistic concurrency |

App status: TypeScript model and mock service wired via `VmpAppContext`. Supabase migration pending after SQLite validation and owner approval.
- No update/delete policy is defined for audit records.

## Migration Rules

- Migration source: `supabase/migrations/` reference sequence copied from `reference/supabase/migrations`
- Seed source: `src/data/vrmsProductionData.json`
- Generated seed: `supabase/seed.vrms.generated.sql` via `npm run supabase:seed:vrms`
- Duplicate key: routing tracker for documents, `(registry_type, value)` for registry values, audit ID for audit events
- Re-import behavior: upsert documents/registry/profile rows; audit rows insert with `on conflict do nothing`
- Invalid-row behavior: stop generation/checks before applying
- Reconciliation method: run `npm run verify:vrms-csv` and compare Supabase row counts after applying seed
- Rollback method: restore Supabase backup or run an approved cleanup migration for the target environment

## Data Integrity Rules

- Use Supabase migrations for schema changes.
- Keep workflow app SQLite data local; commit only `workflow-app/database/schema.sql` and source changes.
- Validate `Doc Tracer #` uniqueness and immutable `Routing Tracker #`.
- Preserve audit event ordering and content from the CSV source.
- Do not expose service-role keys to the browser.
- Do not apply migration/seed to production until the baseline and task plan are approved.

## Update Rule

Update this file when important entities, relationships, workflows, migration rules, or integrity controls change. Routine implementation details belong in source files and handoff notes.
