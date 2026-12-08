import { summarizeArgs } from "./text";

export interface ToolLog {
  userId: string;
  email: string;
  tool: string;
  args: unknown;
  ok: boolean;
}

export function logToolCall(entry: ToolLog): void {
  console.log(JSON.stringify({
    event: "mcp_tool_call",
    at: new Date().toISOString(),
    userId: entry.userId,
    email: entry.email,
    tool: entry.tool,
    ok: entry.ok,
    args: summarizeArgs(entry.args),
  }));
}
