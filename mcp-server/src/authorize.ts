import { AuthorizationError, CimdFetchError } from "@cloudflare/workers-oauth-provider";
import { accountBlockReason, READ_SCOPE } from "./access";
import type { Env } from "./env";
import { consentPage, htmlResponse, loginPage } from "./pages";
import { grantPropsFrom, loginKey, openJson, sealJson, type GrantProps } from "./session";
import { restGet, SignInError, signInWithPassword } from "./supabase";
import { escapeHtml } from "./text";

export async function handleAuthorize(request: Request, env: Env): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  if (!oauth) return htmlResponse(500, pageMessage("Setup", "OAuth is not configured."));
  try {
    if (request.method === "GET") {
      await oauth.parseAuthRequest(request);
      return htmlResponse(200, loginPage());
    }
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
    if (tooLarge(request)) return htmlResponse(413, pageMessage("Sign in", "That form is too large."));
    const form = await request.formData();
    const handle = String(form.get("handle") ?? "");
    if (handle) return finishConsent(request, env, handle, String(form.get("decision") ?? ""));
    return startConsent(request, env, form);
  } catch (error) {
    return authFailure(error);
  }
}

async function startConsent(request: Request, env: Env, form: FormData): Promise<Response> {
  const email = String(form.get("email") ?? "").trim().slice(0, 200);
  const password = String(form.get("password") ?? "").slice(0, 200);
  if (!email || !password) return htmlResponse(400, loginPage("Email and password are required."));
  const session = await signInWithPassword(env, email, password);
  const profiles = await restGet(env, session.accessToken, "profiles", {
    select: "id,display_name,role,active",
    auth_user_id: `eq.${session.userId}`,
    limit: "1",
  });
  const profile = profiles[0];
  const reason = accountBlockReason(profile ? { active: profile.active === true } : null);
  if (reason) return htmlResponse(403, pageMessage("Account", reason));
  const authRequest = await env.OAUTH_PROVIDER.parseAuthRequest(request);
  const details = await env.OAUTH_PROVIDER.describeConsent(authRequest);
  const consent = await env.OAUTH_PROVIDER.beginConsent(authRequest);
  const sealed = await sealJson(env.TOKEN_ENCRYPTION_KEY, grantPropsFrom(session, {
    full_name: String(profile?.display_name ?? ""),
    role: String(profile?.role ?? ""),
  }, true));
  await env.OAUTH_KV.put(loginKey(consent.handle), sealed, { expirationTtl: 600 });
  return htmlResponse(200, consentPage(details, consent.handle), consent.headers);
}

async function finishConsent(request: Request, env: Env, handle: string, decision: string): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  if (decision !== "approve") {
    await env.OAUTH_KV.delete(loginKey(handle));
    const denied = await oauth.denyConsent(request, handle);
    return new Response(null, { status: 302, headers: denied.headers });
  }
  const sealed = await env.OAUTH_KV.get(loginKey(handle));
  await env.OAUTH_KV.delete(loginKey(handle));
  if (!sealed) return htmlResponse(400, pageMessage("Sign-in expired", "Start the connection again."));
  const props = await openJson<GrantProps>(env.TOKEN_ENCRYPTION_KEY, sealed);
  const approved = await oauth.approveConsent(request, handle, { scope: [READ_SCOPE] });
  const { redirectTo } = await oauth.completeAuthorization({
    request: approved.request,
    userId: props.userId,
    metadata: {},
    scope: approved.request.scope,
    props,
  });
  approved.headers.set("Location", redirectTo);
  return new Response(null, { status: 302, headers: approved.headers });
}

function authFailure(error: unknown): Response {
  if (error instanceof AuthorizationError && error.redirectTo) return Response.redirect(error.redirectTo, 302);
  if (error instanceof AuthorizationError) return htmlResponse(400, pageMessage("Connection", error.description));
  if (error instanceof CimdFetchError) return htmlResponse(400, pageMessage("Connection", "This app could not be verified."));
  if (error instanceof SignInError) return htmlResponse(401, pageMessage("Sign in", error.message));
  console.error(JSON.stringify({
    event: "mcp_authorize_error",
    message: error instanceof Error ? error.message : "error",
  }));
  return htmlResponse(500, pageMessage("Sign-in", "Sign-in could not be completed."));
}

function tooLarge(request: Request): boolean {
  const length = Number(request.headers.get("content-length") ?? "0");
  return Number.isFinite(length) && length > 16_000;
}

function pageMessage(title: string, message: string): string {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>${escapeHtml(title)}</title><p>${escapeHtml(message)}</p></html>`;
}
