import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { READ_SCOPE } from "./access";
import { handleAuthorize } from "./authorize";
import { assertPublicUrls, type Env, type PublicUrls } from "./env";
import { homePage, htmlResponse } from "./pages";
import { exchangeSupabaseTokens, type GrantProps } from "./session";
import { createReadDb } from "./supabase";
import { executeTool, TOOLS } from "./tools";

type HandlerProps = Omit<GrantProps, "supabaseAccessToken" | "supabaseRefreshToken"> & {
  supabaseAccessToken?: string;
  supabaseRefreshToken?: string;
};

type AuthedContext = ExecutionContext & {
  props?: GrantProps;
  auth?: { scope?: string[] };
};

function createServer(env: Env, props: GrantProps): McpServer {
  const server = new McpServer({ name: "gxp-toolkit", version: "1.1.0" });
  const db = createReadDb(env, props.supabaseAccessToken);
  const actor = { userId: props.userId, email: props.email };
  for (const item of TOOLS) {
    server.registerTool(item.name, {
      title: item.title,
      description: item.description,
      inputSchema: item.input,
      annotations: item.annotations,
    }, async (args) => {
      const result = await executeTool(item.name, args, db, actor, undefined, props.edits === true);
      return { content: result.content, isError: result.isError === true };
    });
  }
  return server;
}

const apiHandler = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const authed = ctx as AuthedContext;
    if (!authed.auth?.scope?.includes(READ_SCOPE)) {
      return new Response("This connector is read-only.", { status: 403, headers: { "cache-control": "no-store" } });
    }
    const handed = authed.props;
    if (!handed?.supabaseAccessToken || !handed.supabaseRefreshToken || !handed.userId) {
      return new Response("Not signed in.", { status: 401, headers: { "cache-control": "no-store" } });
    }
    const session: GrantProps = { ...handed };
    const visible = handed as HandlerProps;
    delete visible.supabaseAccessToken;
    delete visible.supabaseRefreshToken;
    const handler = createMcpHandler(() => createServer(env, session), { route: "/mcp" });
    return handler(request, env, ctx);
  },
};

const defaultHandler = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/authorize") return handleAuthorize(request, env);
    if (url.pathname === "/") return htmlResponse(200, homePage());
    return new Response("Not found", { status: 404 });
  },
};

export function createProvider(urls: PublicUrls): OAuthProvider<Env> {
  assertPublicUrls(urls);
  return new OAuthProvider<Env>({
    apiRoute: "/mcp",
    apiHandler,
    defaultHandler,
    authorizeEndpoint: "/authorize",
    tokenEndpoint: "/oauth/token",
    clientRegistrationEndpoint: "/oauth/register",
    scopesSupported: [READ_SCOPE],
    requiredScopes: [READ_SCOPE],
    resourceMetadata: {
      resource: urls.resource,
      authorization_servers: [urls.issuer],
      resource_name: "GxP Toolkit",
      bearer_methods_supported: ["header"],
    },
    clientIdMetadataDocumentEnabled: true,
    tokenExchangeCallback: exchangeSupabaseTokens,
  });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    try {
      return await createProvider({ issuer: env.ISSUER, resource: env.MCP_RESOURCE }).fetch(request, env, ctx);
    } catch (error) {
      const message = error instanceof Error ? error.message : "The connector is not configured.";
      return new Response(message, { status: 500, headers: { "cache-control": "no-store" } });
    }
  },
};
