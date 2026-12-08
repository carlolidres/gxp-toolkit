import { GrantType, OAuthError, type TokenExchangeCallbackOptions, type TokenExchangeCallbackResult } from "@cloudflare/workers-oauth-provider";
import type { Env } from "./env";
import { refreshSession, type PasswordSession } from "./supabase";

export interface GrantProps {
  userId: string;
  email: string;
  fullName: string;
  role: string;
  supabaseAccessToken: string;
  supabaseRefreshToken: string;
  supabaseExpiresAt: number;
  // Set only when the user approves the current consent page. Older grants omit it.
  edits?: boolean;
}

const LOGIN_PREFIX = "gxp-toolkit-login:";

export function loginKey(handle: string): string {
  return `${LOGIN_PREFIX}${handle}`;
}

export function grantPropsFrom(
  session: PasswordSession,
  profile: { full_name?: string; role?: string },
  edits = false,
): GrantProps {
  return {
    userId: session.userId,
    email: session.email,
    fullName: profile.full_name ?? "",
    role: profile.role ?? "",
    supabaseAccessToken: session.accessToken,
    supabaseRefreshToken: session.refreshToken,
    supabaseExpiresAt: session.expiresAt,
    edits,
  };
}

export function nextGrantProps(current: GrantProps, session: PasswordSession): GrantProps {
  const next = grantPropsFrom(session, { full_name: current.fullName, role: current.role }, current.edits === true);
  next.email = session.email || current.email;
  return next;
}

// ponytail: OAuth access tokens expire 120s before the Supabase JWT so the client refreshes first.
// Refresh rotates the Supabase refresh token inside the grant. Tool calls never refresh it.
export function accessTokenTtlSeconds(expiresAt: number, now = Math.floor(Date.now() / 1000)): number {
  const remaining = expiresAt - now - 120;
  if (remaining < 60) return 60;
  return Math.min(remaining, 3300);
}

export function parseGrantProps(value: unknown): GrantProps {
  if (!value || typeof value !== "object") throw invalidGrant();
  const props = value as Partial<GrantProps>;
  if (!props.userId || !props.supabaseAccessToken || !props.supabaseRefreshToken || typeof props.supabaseExpiresAt !== "number") {
    throw invalidGrant();
  }
  return {
    userId: props.userId,
    email: props.email ?? "",
    fullName: props.fullName ?? "",
    role: props.role ?? "",
    supabaseAccessToken: props.supabaseAccessToken,
    supabaseRefreshToken: props.supabaseRefreshToken,
    supabaseExpiresAt: props.supabaseExpiresAt,
    edits: props.edits === true,
  };
}

export async function exchangeSupabaseTokens(options: TokenExchangeCallbackOptions<Env>): Promise<TokenExchangeCallbackResult> {
  const current = parseGrantProps(options.props);
  if (options.grantType !== GrantType.REFRESH_TOKEN) {
    return { accessTokenTTL: accessTokenTtlSeconds(current.supabaseExpiresAt) };
  }
  try {
    const session = await refreshSession(options.env, current.supabaseRefreshToken);
    if (session.userId !== current.userId) throw invalidGrant();
    const next = nextGrantProps(current, session);
    return { newProps: next, accessTokenTTL: accessTokenTtlSeconds(next.supabaseExpiresAt) };
  } catch (error) {
    if (error instanceof OAuthError) throw error;
    throw invalidGrant();
  }
}

export async function sealJson(secret: string, value: unknown): Promise<string> {
  const key = await aesKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(value)));
  return `${bytesToB64url(iv)}.${bytesToB64url(new Uint8Array(cipher))}`;
}

export async function openJson<T>(secret: string, sealed: string): Promise<T> {
  const [ivPart, cipherPart] = sealed.split(".");
  if (!ivPart || !cipherPart) throw new Error("Stored sign-in is unreadable.");
  const key = await aesKey(secret);
  const clear = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: b64urlToBytes(ivPart) },
    key,
    b64urlToBytes(cipherPart),
  );
  return JSON.parse(new TextDecoder().decode(clear)) as T;
}

async function aesKey(secret: string): Promise<CryptoKey> {
  if (secret.length < 32) throw new Error("TOKEN_ENCRYPTION_KEY must be at least 32 characters.");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

function bytesToB64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function b64urlToBytes(value: string): Uint8Array {
  const padded = value.replaceAll("-", "+").replaceAll("_", "/") + "===".slice((value.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function invalidGrant(): OAuthError {
  return new OAuthError("invalid_grant", { description: "GxP Toolkit sign-in is no longer valid." });
}
