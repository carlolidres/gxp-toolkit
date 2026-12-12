// Caller-supplied columns for ordinary metadata. Workflow, permission, and audit
// columns are rejected even if a later edit adds them to a schema by mistake.

export const DOCUMENT_FIELDS = [
  "document_number",
  "title",
  "description",
  "document_type",
  "category",
  "department_name",
  "business_unit_name",
  "confidentiality",
  "priority",
  "due_at",
  "retention_class",
  "tags",
] as const;

export const VALIDATION_FIELDS = [
  "equipment_product",
  "category",
  "il_tag",
  "report_protocol",
  "batch_no",
  "client_name",
  "department",
  "target_completion_date",
  "remarks",
] as const;

export const DENIED_CALLER_FIELDS = [
  "status",
  "signatories",
  "sent_routing_to",
  "email",
  "date_sent",
  "prepared_by",
  "date_prepared",
  "checked_by",
  "date_checked",
  "total_routing_duration",
  "routing_completed_at",
  "routing_tracker",
  "doc_tracer",
  "owner_id",
  "organization_id",
  "role",
  "active",
  "permission_level",
  "membership_role",
  "current_version_number",
  "lock_version",
  "created_at",
  "updated_at",
  "updated_by",
  "id",
  "delete",
  "approve",
  "reject",
  "sign",
  "close",
  "cancel",
  "archive",
  "sha256",
  "original_sha256",
  "final_sha256",
  "object_key",
  "bucket_id",
] as const;

const INPUT_FIELDS = {
  edoc_documents: DOCUMENT_FIELDS,
  routing_documents: VALIDATION_FIELDS,
} as const;

const SERVER_FIELDS = {
  edoc_documents: {
    insert: ["organization_id", "owner_id", "updated_at"],
    update: ["updated_at"],
  },
  routing_documents: {
    insert: [],
    update: ["updated_at", "updated_by"],
  },
} as const;

const LOCATORS = new Set(["id", "routing_tracker"]);

export function safeId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9._:-]{1,80}$/.test(value);
}

export function deniedWriteKey(raw: unknown): string | null {
  const record = asRecord(raw);
  if (!record) return null;
  for (const [key, value] of Object.entries(record)) {
    if (key === "fields") {
      const fields = asRecord(value);
      if (!fields) return "that field";
      for (const field of Object.keys(fields)) {
        if (isDenied(field)) return shown(field);
      }
      continue;
    }
    if (LOCATORS.has(key)) continue;
    if (isDenied(key)) return shown(key);
  }
  return null;
}

export function assertCallerFields(keys: string[], allowed: readonly string[]): void {
  for (const key of keys) {
    if (isDenied(key) || !allowed.includes(key)) throw new Error(`Cannot change ${shown(key)}.`);
  }
}

export function assertWriteBody(table: string, mode: "insert" | "update", body: Record<string, unknown>): void {
  if (table !== "edoc_documents" && table !== "routing_documents") {
    throw new Error("That table cannot be changed.");
  }
  if (mode === "insert" && table !== "edoc_documents") {
    throw new Error("Only eDoc document metadata can be added.");
  }
  const input = INPUT_FIELDS[table];
  const allowed = new Set<string>([...input, ...SERVER_FIELDS[table][mode]]);
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) throw new Error(`Cannot change ${shown(key)}.`);
  }
  if (mode === "insert") {
    if (typeof body.document_number !== "string" || typeof body.title !== "string") {
      throw new Error("A document number and title are required.");
    }
    if (!safeId(body.organization_id) || !safeId(body.owner_id)) {
      throw new Error("The document owner could not be resolved.");
    }
  }
  if (mode === "update" && !Object.keys(body).some((key) => (input as readonly string[]).includes(key))) {
    throw new Error("Provide at least one field.");
  }
}

export function assertUpdateTarget(table: string, filters: Record<string, string>): void {
  const keys = Object.keys(filters);
  if (keys.length !== 1) throw new Error("Update needs one record id.");
  const key = keys[0];
  const value = filters[key] ?? "";
  const expected = table === "edoc_documents" ? "id" : "routing_tracker";
  if (table !== "edoc_documents" && table !== "routing_documents") {
    throw new Error("That table cannot be changed.");
  }
  if (key !== expected || !/^eq\.[A-Za-z0-9._:-]{1,80}$/.test(value)) {
    throw new Error("Update needs one record id.");
  }
}

function isDenied(key: string): boolean {
  return (DENIED_CALLER_FIELDS as readonly string[]).includes(key)
    || /signature|secret|password|token|billing/i.test(key);
}

function shown(key: string): string {
  return /^[A-Za-z0-9_]{1,40}$/.test(key) ? key : "that field";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}
