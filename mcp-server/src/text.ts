const SECRET_KEY = /password|token|secret|authorization|apikey|api_key|signature/i;

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

export function clipText(value: string, max = 400): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max)}…`;
}

export function searchToken(raw: string): string {
  const cleaned = raw.replace(/[%*"\\(),]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  if (cleaned.length < 2) throw new Error("Search needs at least 2 letters or numbers.");
  return cleaned;
}

export function quotedIlike(column: string, token: string): string {
  return `${column}.ilike."*${token}*"`;
}

export function orFilter(parts: string[]): string {
  return `(${parts.join(",")})`;
}

export function eqFilter(raw: string): string {
  const cleaned = raw.trim();
  if (!/^[A-Za-z0-9 ._+/-]{1,80}$/.test(cleaned)) {
    throw new Error("That filter has unsupported characters.");
  }
  return `eq."${cleaned}"`;
}

export function summarizeArgs(value: unknown, depth = 0): unknown {
  if (depth > 3) return "[nested]";
  if (typeof value === "string") return value.length > 80 ? `${value.slice(0, 80)}…` : value;
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.slice(0, 10).map((item) => summarizeArgs(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value).slice(0, 20)) {
    out[key] = SECRET_KEY.test(key) ? "[redacted]" : summarizeArgs(item, depth + 1);
  }
  return out;
}

export function presentRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (SECRET_KEY.test(key)) continue;
    out[key] = typeof value === "string" ? clipText(value) : value;
  }
  return out;
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}
