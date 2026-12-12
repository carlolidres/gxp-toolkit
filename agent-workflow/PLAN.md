# Active Plan

Last Updated: `2026-12-12`

## APQR generation date stays on existing rows

Objective: stop the schedule sync from writing `apqr_generation_date` on an existing scheduler row. Inserts still store the last day of the drafting month. A new migration replaces the apply function. Synthetic data only.

Files: `mcp-server/src/apqrSync.ts`, `mcp-server/test/apqr-sync.test.ts`, `docs/apqr-schedule-sync/`, `supabase/migrations/20261212120000_apqr_keep_existing_generation_date.sql`.

## APQR 2027 schedule sync follow-up

Objective: last day of a drafting month, one update when a stored product code splits to the same set, n8n header-by-name with Month plus Year and a footer stop, and a test that documents coverage-end update versus `completed_coverage_change` versus no change. No new SQL. Completed, historical, and app-managed rows stay untouched. Synthetic data only.

Files: `mcp-server/src/apqrSync.ts`, `mcp-server/test/apqr-sync.test.ts`, `docs/apqr-schedule-sync/`.

## APQR 2027 schedule sync

Objective: add a previewed, audited sync from posted sheet rows into `apqr_scheduler_entries` through the existing MCP worker. Acceptance: dry-run and apply tools, a run log and review flags, no deletes, no client creation, no changes to completed rows, synthetic tests only, migration file not applied.

Files: `supabase/migrations/20261212000000_apqr_schedule_sync.sql`, `mcp-server/src/apqrSync.ts`, `mcp-server/src/apqrSyncIo.ts`, `docs/apqr-schedule-sync/`.

The CPV plan below is unchanged.

Last Updated: `2026-10-24`

Plan Owner: `Cursor`

Status: `IN_PROGRESS` — CPV Phase 3–4 encode screens are in the product workspace. PayMongo remains additive behind `ENABLE_PAYMONGO=false`.

Active visual/requirements plan: `plans/cpv-continuous-process-verification/plan.md`  
Source blueprint: `reference/CPV_CURSOR_IMPLEMENTATION_SPEC.md`  
PayMongo plan (unchanged): `plans/edoc-paymongo-gotyme/plan.md`

## Objective

Make the CPV sidebar menus usable: Product Profile, Protocol, Report, and Audit Trail, with SQLite-first schema and in-memory persistence until Supabase migration is approved.

## This slice

- Product Profile at `#/cpv/products` is the record table. Product-profile sections keep the shared spreadsheet.
- Product Profile lists unique APQR Database products. Clicking a code opens the workspace in this tab.
- Phase 3: RM, PM, Equipment/Rooms/Lines, IPC, AR encode against `cpv_product_batches.id`.
- Phase 4: Stability, Hold-Time, CNF, Complaints, Deviations, Process Improvements are independently created and may link batches.
- Protocol and report draft → submit → approve with C13/C14 and frozen report snapshots.
- Append-only CPV audit viewer (not APQR localStorage).
- `VITE_ENABLE_CPV`: production default off; local `npm run dev` shows CPV unless set false.

## Next

Phase 5 polish (alerts, capability method if owner later approves). Keep PayMongo flags off until staging secrets exist. No Supabase CPV migration (C16).
