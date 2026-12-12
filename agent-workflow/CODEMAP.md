# Code Map

Last Updated: `2026-12-12`

## Purpose

Use this map to locate implementation areas without scanning the repository. List only high-value paths that agents regularly need.

Do not duplicate database schema details here. Database work belongs in `DATA_MAP.md`, `database/sqlite/`, and `sqlite-out/`.

## Application Entry Points

| Path | Responsibility |
|---|---|
| `index.html` | Vite HTML entry that mounts `src/main.tsx` |
| `src/main.tsx` | React bootstrap, HashRouter, theme/auth/permission/toast providers, global CSS imports |
| `src/app/App.tsx` | Root component wrapper for route tree |
| `src/app/routes.tsx` | Route definitions, protected routes, VRMS layout nesting, sample pages |

## Pages and Major Modules

| Module | Path | Responsibility |
|---|---|---|
| Auth | `src/pages/LoginPage.tsx`, `src/pages/SignUpPage.tsx`, `src/pages/ForgotPasswordPage.tsx`, `src/pages/ResetPasswordPage.tsx` | Email/password entry, recovery, and reset screens |
| VRMS dashboard | `src/pages/vrms/VrmsDashboardPage.tsx` | Routing KPIs, charts, and work queues |
| VRMS routing | `src/pages/vrms/VrmsRoutingPage.tsx` | Routing document create/edit/sign/forward workflow |
| VRMS database | `src/pages/vrms/VrmsDatabasePage.tsx` | Document database table and filtering |
| VRMS audit | `src/pages/vrms/VrmsAuditPage.tsx` | Audit/event visibility |
| VRMS registry | `src/pages/vrms/VrmsRegistryPage.tsx` | Registry-maintenance views |
| VMP module pages | `src/pages/vmp/VmpMasterlistFormPage.tsx`, `EquipmentProfilePage.tsx`, `VmpDatabasePage.tsx`, `VmpModulePage.tsx` | Masterlist Form, Equipment Profile table of the same equipment fields, Database, placeholders for Risk/Timeline/Audit |
| APQR | `src/pages/apqr/` | Dashboard, records, scheduler, clients, form, audit |
| CPV | `src/pages/cpv/` + `src/features/cpv/` | Product Profile (APQR catalog), workspace, batches/POs, Phase 3–4 encode screens, Protocol, Report, Audit Trail. Flag: `VITE_ENABLE_CPV`. |
| Admin users | `src/pages/admin/UserManagementPage.tsx` | User and menu-permission management |
| eDoc | `src/pages/edoc/` + `src/features/edoc/billing/` | Documents, inbox, public verify, pricing, billing settings (`/settings/billing`), checkout, portal, entitlement helpers, billing health. PayMongo is flag-gated (`VITE_ENABLE_PAYMONGO`). |
| Legal | `src/pages/PrivacyNoticePage.tsx`, `TermsOfUsePage.tsx`, `RefundCancelPage.tsx`, `EsignConsentPage.tsx` | Public policy drafts (`/#/privacy`, `/#/terms`, `/#/refunds`, `/#/esign-consent`) |
| Samples | `src/pages/ComponentsShowcasePage.tsx`, `src/pages/StatisticsDashboardPage.tsx` | Component/statistics reference routes |

## Shared Components

| Path | Responsibility |
|---|---|
| `src/components/layout/` | App shell, VRMS layout, sidebar navigation |
| `src/components/brand/` | Reusable application logo components |
| `src/components/vrms/` | VRMS page shell, status badges, VRMS data table |
| `src/components/forms/` | Reusable form controls |
| `src/components/data-display/` | Reusable data table |
| `src/components/charts/` | Recharts wrappers and chart theme |
| `src/components/feedback/` | Loading/empty/error states, modal, toast provider |
| `src/components/auth/` | Protected route, permission route, provider buttons |
| `src/components/permissions/` | Permission matrix UI |
| `src/components/document-routing/` | Routing workflow display components |
| `src/components/documents/` | Document management display components |
| `src/components/e-signature/` | Signature display/input components |

## Services and Data Access

| Path | Responsibility |
|---|---|
| `src/lib/supabase.ts` | Lazy Supabase client creation from Vite env; mock mode when placeholders are used |
| `src/services/authService.ts` | Authentication service facade |
| `src/services/vrmsService.ts` | VRMS service facade |
| `src/services/mockVrmsService.ts` | Mock VRMS data/workflow behavior |
| `src/services/supabaseVrmsService.ts` | Supabase-backed VRMS behavior |
| `src/services/vrmsRepository.ts` | VRMS data repository operations |
| `src/services/vrmsStore.ts` | Runtime VRMS store |
| `src/services/userManagementService.ts` | User-management service facade |
| `src/services/mockUserManagementService.ts` | Mock user-management behavior |
| `src/services/supabaseUserManagementService.ts` | Supabase-backed user-management behavior |
| `src/services/documentService.ts` | Document operation facade |
| `src/services/exportService.ts` | Export operations |
| `mcp-server/` | Remote MCP (Cloudflare Worker). Callers sign in as themselves; reads and limited edits use that user's Supabase JWT and the anon key. APQR 2027 schedule sync is `preview_apqr_schedule_sync`, `apply_apqr_schedule_sync`, and `list_apqr_sync_flags`. |

## State, Hooks, Utilities, and Types

| Path | Responsibility |
|---|---|
| `src/context/VrmsAppContext.tsx` | VRMS app data/context state |
| `src/hooks/useAuth.tsx` | Auth state and auth actions |
| `src/hooks/usePermissions.tsx` | Permission state and menu access helpers |
| `src/hooks/useTheme.tsx` | Theme state |
| `src/hooks/useFilters.ts`, `src/hooks/usePagination.ts` | Shared table state helpers |
| `src/lib/permissions.ts`, `src/lib/permissionStorage.ts` | Permission rules and storage mapping |
| `src/lib/vrms*.ts` | VRMS defaults, mapping, status, and form config |
| `src/utils/vrmsLogic.ts` | VRMS routing logic checks and helpers |
| `src/utils/statistics.ts` | Statistics calculations |
| `src/types/` | Shared TypeScript interfaces |

## Configuration

| Path | Responsibility |
|---|---|
| `src/config/appNavigation.ts` | App navigation definitions |
| `src/config/sidebarMenus.ts` | Sidebar menu groups/items |
| `src/config/navigationRegistry.ts` | Menu/permission navigation registry |
| `src/assets/branding/` | Application logo SVG/PNG assets |
| `.env.example` | Committed placeholder env template |
| `vite.config.ts` | Vite React config and Vitest scope |
| `tsconfig*.json` | TypeScript project settings |
| `package.json` | npm scripts and dependencies |

## Local Workflow Utility

| Path | Responsibility |
|---|---|
| `workflow-app/server.py` | Python stdlib HTTP server, brief/baseline/handoff APIs, preview proxy, OpenAI improve, SQLite store |
| `workflow-app/database/schema.sql` | Workflow app SQLite tables (`project_briefs`, `handoff_entries`, baseline snapshots, audit) |
| `workflow-app/static/app.js` | Local workflow UI (dashboard, brief, baseline, UI/UX feedback, debugging, handoff queue) |
| `workflow-app/static/inspector.js` | Injected preview element-selector for UI/UX feedback |
| `workflow-app/static/index.html`, `workflow-app/static/styles.css` | Workflow app shell and styling |
| `workflow-app/scripts/validate_schema.py` | In-memory workflow schema validation check |
| `workflow-app/scripts/smoke_test.py` | End-to-end local workflow smoke check using temporary runtime data |
| `workflow-app/.env.example` | Optional OpenAI key template (copy to `.env`; gitignored) |

## Tests

| Path | Responsibility |
|---|---|
| `src/lib/permissions.test.ts` | Permission rule tests |
| `src/lib/permissionStorage.test.ts` | Permission storage mapping tests |
| `src/utils/statistics.test.ts` | Statistics utility tests |
| `src/features/edoc/billing/billingFoundation.test.ts` | eDoc billing helpers (checkout URLs, webhook apply, seats, reconcile drift) |
| `src/features/edoc/billing/paymongoFoundation.test.ts` | PayMongo signature, status map, duplicate-billing guard |
| `src/features/cpv/cpvService.test.ts` | CPV duplicate product/batch, PO children, copy-forward, C13/C14 approval, frozen report snapshot, audit |

## Editing Guidance

- Add new pages under: `src/pages/`
- Add reusable UI under: `src/components/`
- Add feature-specific VRMS UI under: `src/components/vrms/` or `src/pages/vrms/`
- Add service/data-access code under: `src/services/`
- Add editable schema or migration SQL under: `database/sqlite/`
- Do not manually edit generated maps under: `sqlite-out/`
- Add shared types under: `src/types/`
- Add focused tests beside the related source file using `*.test.ts` or `*.test.tsx`

## Important Boundaries

- Protected routes must keep using `ProtectedRoute` and `MenuPermissionRoute`.
- Permission checks must not be treated as UI-only for production Supabase paths.
- Supabase service-role keys must never enter Vite/browser code.
- VRMS routing tracker generation and signatory status behavior live in `src/utils/vrmsLogic.ts` and service layers; preserve audit/data-integrity behavior.
- `workflow-app/` is a local approval utility; do not treat `workflow-app/data/` or `project-files/` as production app data.
- Generated `dist/`, dependency folders, screenshots, and reference archives are not source-of-truth implementation paths.
- Update this map only when important implementation paths are added, moved, renamed, or become regular agent entry points.
