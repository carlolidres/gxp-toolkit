import { assertAllowedTable, assertAuditAppend, assertAuthTokenRequest, assertAuthUserRead, assertRestRead, assertRestWrite, assertSyncApply, type AllowedTable } from "./access";
import { apqrApplyBody, type SyncAction } from "./apqrSync";
import { edocAuditBody, validationAuditBody } from "./audit";
import { assertUpdateTarget, assertWriteBody } from "./fields";

const AUTH_TOKEN_PATH = "/auth/v1/token";

export interface SupabaseConfig {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
}

export interface AuthUser {
  id: string;
  email: string;
}

export interface PasswordSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  userId: string;
  email: string;
}

export interface SelectSpec {
  table: AllowedTable;
  select: string;
  filters: Record<string, string>;
  limit: number;
  offset: number;
  order?: string;
}

export interface MutateSpec {
  table: "edoc_documents" | "routing_documents" | "apqr_sync_runs";
  select: string;
  body: Record<string, unknown>;
}

export interface ApqrApplySpec {
  runId: string;
  payloadHash: string;
  planHash: string;
  unchanged: number;
  actions: SyncAction[];
}

export interface UpdateSpec extends MutateSpec {
  filters: Record<string, string>;
}

export interface ReadDb {
  select(spec: SelectSpec): Promise<Record<string, unknown>[]>;
  currentUser(): Promise<AuthUser>;
}

export interface EdocAuditSpec {
  organizationId: string;
  eventType: "document_created" | "document_updated";
  documentId: string;
  reason: string;
  previous: Record<string, unknown> | null;
  next: Record<string, unknown> | null;
}

export interface ValidationAuditSpec {
  userEmail: string;
  routingTracker: string;
  docTracer: string;
  details: string;
}

export interface UserDb extends ReadDb {
  insert(spec: MutateSpec): Promise<Record<string, unknown>[]>;
  update(spec: UpdateSpec): Promise<Record<string, unknown>[]>;
  appendEdocAudit(spec: EdocAuditSpec): Promise<void>;
  appendValidationAudit(spec: ValidationAuditSpec): Promise<void>;
  applyApqrScheduleSync(spec: ApqrApplySpec): Promise<Record<string, unknown>>;
}

export class SignInError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SignInError";
  }
}

export function supabaseOrigin(config: SupabaseConfig): URL {
  const url = new URL(config.SUPABASE_URL);
  if (url.protocol !== "https:") throw new Error("SUPABASE_URL must be https.");
  if (url.username || url.password) throw new Error("SUPABASE_URL must not include credentials.");
  return new URL(url.origin);
}

function authHeaders(config: SupabaseConfig, accessToken?: string): Headers {
  const headers = new Headers({
    apikey: config.SUPABASE_ANON_KEY,
    Accept: "application/json",
  });
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  return headers;
}

async function readError(response: Response, fallback: string): Promise<string> {
  const text = await response.text();
  try {
    const body = JSON.parse(text) as { msg?: string; message?: string; error_description?: string };
    const message = body.msg || body.error_description || body.message;
    if (message) return message.slice(0, 300);
  } catch {
    // The status line is enough when the body is not JSON.
  }
  return fallback;
}

export async function supabaseAuthPost(
  config: SupabaseConfig,
  grantType: "password" | "refresh_token",
  body: Record<string, string>,
): Promise<Response> {
  assertAuthTokenRequest("POST", AUTH_TOKEN_PATH);
  const url = new URL(AUTH_TOKEN_PATH, supabaseOrigin(config));
  url.searchParams.set("grant_type", grantType);
  return fetch(url, {
    method: "POST",
    headers: {
      ...Object.fromEntries(authHeaders(config).entries()),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
}

export async function fetchAuthUser(config: SupabaseConfig, accessToken: string): Promise<AuthUser> {
  const url = new URL("/auth/v1/user", supabaseOrigin(config));
  assertAuthUserRead("GET", url.pathname);
  const response = await fetch(url, {
    method: "GET",
    headers: authHeaders(config, accessToken),
    signal: AbortSignal.timeout(8000),
  });
  if (response.status === 401) throw new SignInError("GxP Toolkit session expired. Reconnect the connector.");
  if (!response.ok) throw new Error(await readError(response, "Could not confirm the signed-in user."));
  const body = await response.json() as { id?: string; email?: string };
  if (!isUuid(body.id)) throw new Error("Supabase did not return a user id.");
  return { id: body.id, email: body.email ?? "" };
}

export async function restGet(
  config: SupabaseConfig,
  accessToken: string,
  table: string,
  query: Record<string, string>,
): Promise<Record<string, unknown>[]> {
  assertAllowedTable(table);
  const path = `/rest/v1/${table}`;
  assertRestRead("GET", path);
  const url = new URL(path, supabaseOrigin(config));
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  const response = await fetch(url, {
    method: "GET",
    headers: authHeaders(config, accessToken),
    signal: AbortSignal.timeout(8000),
  });
  if (response.status === 401) throw new SignInError("GxP Toolkit session expired. Reconnect the connector.");
  if (!response.ok) throw new Error(await readError(response, "The read failed."));
  const body = await response.json() as unknown;
  if (!Array.isArray(body)) throw new Error("Unexpected read response.");
  return body.filter((row): row is Record<string, unknown> => !!row && typeof row === "object" && !Array.isArray(row));
}

export function createReadDb(config: SupabaseConfig, accessToken: string): UserDb {
  return {
    select(spec) {
      return restGet(config, accessToken, spec.table, {
        select: spec.select,
        ...spec.filters,
        limit: String(spec.limit),
        offset: String(spec.offset),
        ...(spec.order ? { order: spec.order } : {}),
      });
    },
    insert(spec) {
      assertWriteBody(spec.table, "insert", spec.body);
      return restWrite(config, accessToken, "POST", spec.table, "insert", { select: spec.select }, spec.body);
    },
    update(spec) {
      assertUpdateTarget(spec.table, spec.filters);
      assertWriteBody(spec.table, "update", spec.body);
      return restWrite(config, accessToken, "PATCH", spec.table, "update", {
        select: spec.select,
        ...spec.filters,
      }, spec.body);
    },
    currentUser() {
      return fetchAuthUser(config, accessToken);
    },
    appendEdocAudit(spec) {
      return restAppend(config, accessToken, "/rest/v1/rpc/edoc_create_audit_event", edocAuditBody(spec), true).then(() => undefined);
    },
    appendValidationAudit(spec) {
      return restAppend(config, accessToken, "/rest/v1/audit_events", validationAuditBody(spec), false).then(() => undefined);
    },
    applyApqrScheduleSync(spec) {
      return restAppend(
        config,
        accessToken,
        "/rest/v1/rpc/apqr_apply_schedule_sync",
        apqrApplyBody(spec),
        "json",
      ).then((body) => body as Record<string, unknown>);
    },
  };
}

export async function signInWithPassword(config: SupabaseConfig, email: string, password: string): Promise<PasswordSession> {
  const response = await supabaseAuthPost(config, "password", { email, password });
  if (response.status === 400 || response.status === 401) {
    throw new SignInError("Email or password is incorrect.");
  }
  if (!response.ok) throw new SignInError(await readError(response, "Sign-in failed."));
  const session = await readSession(response);
  const user = await fetchAuthUser(config, session.accessToken);
  if (user.id !== session.userId) throw new SignInError("Sign-in could not be confirmed.");
  return { ...session, email: user.email || session.email };
}

export async function refreshSession(config: SupabaseConfig, refreshToken: string): Promise<PasswordSession> {
  const response = await supabaseAuthPost(config, "refresh_token", { refresh_token: refreshToken });
  if (response.status === 400 || response.status === 401) {
    throw new SignInError("GxP Toolkit session expired. Reconnect the connector.");
  }
  if (!response.ok) throw new SignInError(await readError(response, "Could not refresh sign-in."));
  const session = await readSession(response);
  const user = await fetchAuthUser(config, session.accessToken);
  if (user.id !== session.userId) throw new SignInError("Refreshed sign-in could not be confirmed.");
  return { ...session, email: user.email || session.email };
}

async function readSession(response: Response): Promise<PasswordSession> {
  const body = await response.json() as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    user?: { id?: string; email?: string };
  };
  if (!body.access_token || !body.refresh_token || !isUuid(body.user?.id)) {
    throw new SignInError("Sign-in did not return a session.");
  }
  const expiresIn = typeof body.expires_in === "number" && body.expires_in > 0 ? body.expires_in : 3600;
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
    expiresAt: Math.floor(Date.now() / 1000) + expiresIn,
    userId: body.user.id,
    email: body.user.email ?? "",
  };
}

type RestWriteMethod = "POST" | "PATCH";

async function restWrite(
  config: SupabaseConfig,
  accessToken: string,
  method: RestWriteMethod,
  table: string,
  mode: "insert" | "update",
  query: Record<string, string>,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>[]> {
  assertAllowedTable(table);
  const path = `/rest/v1/${table}`;
  assertRestWrite(method, path);
  assertWriteBody(table, mode, body);
  const url = new URL(path, supabaseOrigin(config));
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  const headers = authHeaders(config, accessToken);
  headers.set("Content-Type", "application/json");
  headers.set("Prefer", "return=representation");
  const init = {
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  };
  const response = method === "POST"
    ? await fetch(url, { ...init, method: "POST" })
    : await fetch(url, { ...init, method: "PATCH" });
  if (response.status === 401) throw new SignInError("GxP Toolkit session expired. Reconnect the connector.");
  if (!response.ok) throw new Error(await readError(response, "The change was not saved."));
  const payload = await response.json() as unknown;
  if (!Array.isArray(payload)) throw new Error("Unexpected write response.");
  return payload.filter((row): row is Record<string, unknown> => !!row && typeof row === "object" && !Array.isArray(row));
}

async function restAppend(
  config: SupabaseConfig,
  accessToken: string,
  path: string,
  body: Record<string, unknown>,
  shape: boolean | "json",
): Promise<unknown> {
  if (path === "/rest/v1/rpc/apqr_apply_schedule_sync") assertSyncApply("POST", path);
  else assertAuditAppend("POST", path);
  const url = new URL(path, supabaseOrigin(config));
  const headers = authHeaders(config, accessToken);
  headers.set("Content-Type", "application/json");
  headers.set("Prefer", "return=representation");
  const response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(shape === "json" ? 20000 : 8000),
  });
  if (response.status === 401) throw new SignInError("GxP Toolkit session expired. Reconnect the connector.");
  if (!response.ok) throw new Error(await readError(response, shape === "json" ? "The sync was not saved." : "The audit record was not written."));
  const payload = await response.json() as unknown;
  if (shape === "json") {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("The sync was not saved.");
    return payload;
  }
  if (shape) {
    if (typeof payload !== "string" || !payload) throw new Error("The audit record was not written.");
    return payload;
  }
  if (!Array.isArray(payload) || payload.length !== 1) throw new Error("The audit record was not written.");
  return payload;
}

function isUuid(value: string | undefined): value is string {
  return !!value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
