import { DOCUMENT_FIELDS, safeId, VALIDATION_FIELDS } from "./fields";

export const AUDIT_GAP = "The field change was saved, but the audit record was not written.";
export const VALIDATION_AUDIT_ACTION = "Updated document";

const EDOC_EVENTS = new Set(["document_created", "document_updated"]);

const LABELS: Record<string, string> = {
  document_number: "Document number",
  title: "Title",
  description: "Description",
  document_type: "Document type",
  category: "Category",
  department_name: "Department",
  business_unit_name: "Business unit",
  confidentiality: "Confidentiality",
  priority: "Priority",
  due_at: "Due date",
  retention_class: "Retention class",
  tags: "Tags",
  equipment_product: "Equipment/product",
  il_tag: "IL-Tag",
  report_protocol: "Report/protocol",
  batch_no: "Batch number",
  client_name: "Client name",
  department: "Department",
  target_completion_date: "Target completion date",
  remarks: "Remarks",
};

export class AuditNotRecorded extends Error {
  readonly saved: unknown;

  constructor(saved: unknown, cause: unknown) {
    const detail = cause instanceof Error ? cause.message : "The audit record was not written.";
    super(`${AUDIT_GAP} ${detail}`.slice(0, 500));
    this.name = "AuditNotRecorded";
    this.saved = saved;
  }
}

export interface FieldChange {
  previous: Record<string, unknown> | null;
  next: Record<string, unknown> | null;
}

export function documentChanges(before: Record<string, unknown>, nextFields: Record<string, unknown>): FieldChange {
  return changedFields(before, nextFields, DOCUMENT_FIELDS);
}

export function validationChanges(before: Record<string, unknown>, nextFields: Record<string, unknown>): FieldChange {
  return changedFields(before, nextFields, VALIDATION_FIELDS);
}

export function changeSummary(email: string, change: FieldChange): string {
  const next = change.next ?? {};
  const previous = change.previous ?? {};
  const lines = Object.keys(next).map((key) => {
    const label = LABELS[key] ?? key;
    const from = displayValue(previous[key]);
    const to = displayValue(next[key]);
    if (!from) return `${label} was set to ${quote(to)}.`;
    if (!to) return `${label} was changed from ${quote(from)} to blank.`;
    return `${label} was changed from ${quote(from)} to ${quote(to)}.`;
  });
  if (!lines.length) lines.push("No field value changed.");
  const who = email ? `Updated by ${email}` : "Updated by the signed-in user";
  return `${lines.join(" ")} ${who}.`.slice(0, 2000);
}

export function edocAuditBody(input: {
  organizationId: string;
  eventType: string;
  documentId: string;
  reason: string;
  previous: Record<string, unknown> | null;
  next: Record<string, unknown> | null;
}): Record<string, unknown> {
  if (!EDOC_EVENTS.has(input.eventType)) throw new Error("That audit event is not available.");
  if (!safeId(input.organizationId) || !safeId(input.documentId)) {
    throw new Error("The audit record was not written.");
  }
  assertOrdinary(input.previous);
  assertOrdinary(input.next);
  return {
    p_organization_id: input.organizationId,
    p_event_type: input.eventType,
    p_entity_type: "document",
    p_entity_id: input.documentId,
    p_document_id: input.documentId,
    p_version_id: null,
    p_reason: input.reason.slice(0, 1000),
    p_previous_value: input.previous,
    p_new_value: input.next,
  };
}

export function validationAuditBody(input: {
  userEmail: string;
  routingTracker: string;
  docTracer: string;
  details: string;
}): Record<string, unknown> {
  const email = input.userEmail.trim();
  if (!/^[^\s@]+@[^\s@]+$/.test(email) || email.length > 200) {
    throw new Error("The audit record was not written.");
  }
  if (!safeId(input.routingTracker)) throw new Error("Update needs one record id.");
  const details = input.details.trim();
  if (!details) throw new Error("The audit record was not written.");
  return {
    id: `audit-${crypto.randomUUID()}`,
    event_timestamp: new Date().toISOString(),
    user_email: email,
    action: VALIDATION_AUDIT_ACTION,
    routing_tracker: input.routingTracker,
    doc_tracer: input.docTracer.trim().slice(0, 200) || null,
    details: details.slice(0, 2000),
  };
}

function changedFields(
  before: Record<string, unknown>,
  nextFields: Record<string, unknown>,
  keys: readonly string[],
): FieldChange {
  const previous: Record<string, unknown> = {};
  const next: Record<string, unknown> = {};
  for (const key of keys) {
    if (nextFields[key] === undefined) continue;
    const oldValue = before[key] === undefined ? null : before[key];
    if (JSON.stringify(oldValue) === JSON.stringify(nextFields[key])) continue;
    previous[key] = oldValue;
    next[key] = nextFields[key];
  }
  if (!Object.keys(next).length) return { previous: null, next: null };
  return { previous, next };
}

function assertOrdinary(value: Record<string, unknown> | null): void {
  if (!value) return;
  const allowed = new Set<string>([...DOCUMENT_FIELDS, ...VALIDATION_FIELDS]);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) throw new Error("That audit event is not available.");
  }
}

function displayValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.map((item) => String(item)).join(", ");
  return String(value).trim();
}

function quote(value: string): string {
  const text = value.replace(/[\r\n]+/g, " ").slice(0, 200);
  return text ? `"${text}"` : "blank";
}
