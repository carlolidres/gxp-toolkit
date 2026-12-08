import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";

export interface Env {
  OAUTH_KV: KVNamespace;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  TOKEN_ENCRYPTION_KEY: string;
  ISSUER: string;
  MCP_RESOURCE: string;
  OAUTH_PROVIDER: OAuthHelpers;
}

export interface PublicUrls {
  issuer: string;
  resource: string;
}

export function assertPublicUrls(urls: PublicUrls): void {
  if (urls.issuer.includes("YOUR_SUBDOMAIN") || urls.resource.includes("YOUR_SUBDOMAIN")) {
    throw new Error("Set ISSUER and MCP_RESOURCE to this Worker's https URL before deploy.");
  }
  const issuer = new URL(urls.issuer);
  const resource = new URL(urls.resource);
  if (issuer.protocol !== "https:" || resource.protocol !== "https:") {
    throw new Error("ISSUER and MCP_RESOURCE must be https URLs.");
  }
  if (issuer.origin !== resource.origin) {
    throw new Error("MCP_RESOURCE must be on the ISSUER origin.");
  }
  if (resource.pathname !== "/mcp") {
    throw new Error("MCP_RESOURCE must be the /mcp path.");
  }
  if (issuer.username || resource.username || issuer.password || resource.password) {
    throw new Error("ISSUER and MCP_RESOURCE must not include credentials.");
  }
}
