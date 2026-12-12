export const READ_SCOPE = "mcp:read";

// Tables this worker may read. Writes are checked again and cover a smaller set.
// Billing, payment, signature images, file objects, and certificate secrets are absent.
export const ALLOWED_TABLES = [
  "profiles",
  "edoc_documents",
  "edoc_organization_members",
  "routing_documents",
  "apqr_clients",
  "apqr_scheduler_entries",
  "apqr_records",
  "apqr_sync_runs",
  "apqr_sync_flags",
] as const;

export type AllowedTable = (typeof ALLOWED_TABLES)[number];

const AUTH_TOKEN_PATH = "/auth/v1/token";

export function accountBlockReason(profile: { active?: boolean } | null): string | null {
  if (!profile) return "No GxP Toolkit profile exists for this user.";
  if (profile.active !== true) return "This account is not active in GxP Toolkit.";
  return null;
}

export function assertAllowedTable(table: string): asserts table is AllowedTable {
  if (!ALLOWED_TABLES.includes(table as AllowedTable)) {
    throw new Error("That table is not available.");
  }
}

export function assertAuthTokenRequest(method: string, path: string): void {
  if (method !== "POST" || path !== AUTH_TOKEN_PATH) {
    throw new Error("Supabase auth calls are limited to the token endpoint.");
  }
}

export function assertAuthUserRead(method: string, path: string): void {
  if (method !== "GET" || path !== "/auth/v1/user") {
    throw new Error("User confirmation is limited to the auth user endpoint.");
  }
}

export function assertRestRead(method: string, path: string): void {
  if (method !== "GET") throw new Error("That database call is not a read.");
  if (!path.startsWith("/rest/v1/")) throw new Error("Database calls must use the REST API.");
  if (path.includes("/rpc/") || path.includes("/rpc")) throw new Error("Database functions are not available.");
}

export function assertRestWrite(method: string, path: string): void {
  if (method !== "POST" && method !== "PATCH") throw new Error("Only adding or updating a record is available.");
  if (!path.startsWith("/rest/v1/")) throw new Error("Database calls must use the REST API.");
  if (path.includes("/rpc")) throw new Error("Database functions are not available.");
  const table = path.slice("/rest/v1/".length).split("/")[0] ?? "";
  if (table === "audit_events" || table === "edoc_audit_events" || table === "apqr_audit_events") {
    throw new Error("Audit records cannot be changed.");
  }
  if (table === "apqr_sync_runs") return;
  if (table !== "edoc_documents" && table !== "routing_documents") {
    throw new Error("That table cannot be changed.");
  }
  if (method === "POST" && table !== "edoc_documents") {
    throw new Error("Only eDoc document metadata can be added.");
  }
}

// The only database function this worker may call. It appends one eDoc audit row
// for the signed-in profile. It does not update or delete audit history.
export function assertAuditAppend(method: string, path: string): void {
  if (method !== "POST") throw new Error("Audit records can only be added.");
  if (path !== "/rest/v1/rpc/edoc_create_audit_event" && path !== "/rest/v1/audit_events") {
    throw new Error("That audit record cannot be added.");
  }
}

// The schedule sync apply call. It is not a general SQL function opener.
export function assertSyncApply(method: string, path: string): void {
  if (method !== "POST" || path !== "/rest/v1/rpc/apqr_apply_schedule_sync") {
    throw new Error("That sync call is not available.");
  }
}
