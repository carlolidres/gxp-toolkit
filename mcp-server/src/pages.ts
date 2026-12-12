import type { ConsentDescription } from "@cloudflare/workers-oauth-provider";
import { escapeHtml } from "./text";

const HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
  "x-frame-options": "DENY",
};

export function htmlResponse(status: number, html: string, extra?: Headers): Response {
  const headers = new Headers(HEADERS);
  extra?.forEach((value, key) => {
    if (key.toLowerCase() === "set-cookie") headers.append(key, value);
    else headers.set(key, value);
  });
  headers.set("content-type", "text/html; charset=utf-8");
  return new Response(html, { status, headers });
}

export function loginPage(notice = ""): string {
  const alert = notice ? `<p role="alert">${escapeHtml(notice)}</p>` : "";
  return document("Sign in", `
    <h1>GxP Toolkit</h1>
    ${alert}
    <p>Sign in with your own account. Reads and limited edits use the permissions this account already has.</p>
    <form method="post">
      <label>Email <input name="email" type="email" autocomplete="username" required maxlength="200"></label>
      <label>Password <input name="password" type="password" autocomplete="current-password" required maxlength="200"></label>
      <button type="submit">Continue</button>
    </form>
  `);
}

export function consentPage(details: ConsentDescription, handle: string): string {
  const origin = details.clientDomain
    ? `Published by <strong>${escapeHtml(details.clientDomain)}</strong>.`
    : "This app registered itself. Its name is not verified.";
  const loopback = details.redirectIsLoopback
    ? "<p><strong>This sends access to an app on your computer.</strong> Continue only if you just started signing in from it.</p>"
    : "";
  return document("Allow limited access", `
    <h1>Allow ${escapeHtml(details.clientName)} limited access to GxP Toolkit?</h1>
    <p>${origin} Access will be sent to <strong>${escapeHtml(details.redirectHost)}</strong>.</p>
    ${loopback}
    <p>The app can list and search eDoc documents, validation routing records, and APQR schedule rows. It can add draft eDoc metadata and update ordinary fields on documents and validation records this account can already change. It can preview and apply an APQR 2027 schedule sync. That sync does not delete rows, does not change a completed review, and does not create clients. Each saved change adds a new audit record for that user. It cannot delete, approve, sign, reject, close, or change routing or permissions. It cannot edit or delete an existing audit record. It does not receive signatures, files, billing, or payment data.</p>
    <form method="post">
      <input type="hidden" name="handle" value="${escapeHtml(handle)}">
      <button name="decision" value="approve" type="submit">Allow read and limited edits</button>
      <button name="decision" value="deny" type="submit">Deny</button>
    </form>
  `);
}

export function homePage(): string {
  return document("GxP Toolkit MCP", `
    <h1>GxP Toolkit MCP</h1>
    <p>Connector for the production database. Clients connect to <code>/mcp</code> and sign in as a GxP Toolkit user. Ordinary fields can be added or updated. Records cannot be deleted.</p>
  `);
}

function document(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  body { font: 16px/1.45 system-ui, sans-serif; margin: 2rem auto; max-width: 32rem; padding: 0 1rem; color: #1c2430; }
  h1 { font-size: 1.4rem; }
  label { display: block; margin: 0.8rem 0; }
  input { display: block; width: 100%; box-sizing: border-box; margin-top: 0.25rem; padding: 0.45rem; }
  button { margin: 0.4rem 0.4rem 0 0; padding: 0.45rem 0.7rem; }
  code { font-family: ui-monospace, monospace; }
</style>
${body}
</html>`;
}
