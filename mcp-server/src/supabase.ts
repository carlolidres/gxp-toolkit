import { assertAllowedTable, assertAuthTokenRequest, assertAuthUserRead, assertRestRead, type AllowedTable } from "./access";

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

export interface ReadDb {
  select(spec: SelectSpec): Promise<Record<string, unknown>[]>;
  currentUser(): Promise<AuthUser>;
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

export function createReadDb(config: SupabaseConfig, accessToken: string): ReadDb {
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
    currentUser() {
      return fetchAuthUser(config, accessToken);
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

function isUuid(value: string | undefined): value is string {
  return !!value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
