import { z } from "zod";
import { applyApqrScheduleSync, listApqrSyncFlags, previewApqrScheduleSync } from "./apqrSyncIo";
import { applyInput, listFlagsInput, previewInput } from "./apqrSync";
import { READ_SCOPE } from "./access";
import { AuditNotRecorded, changeSummary, documentChanges, validationChanges } from "./audit";
import {
  assertCallerFields,
  assertWriteBody,
  deniedWriteKey,
  DOCUMENT_FIELDS,
  safeId,
  VALIDATION_FIELDS,
} from "./fields";
import { logToolCall, type ToolLog } from "./log";
import type { UserDb } from "./supabase";
import { eqFilter, orFilter, presentRow, quotedIlike, searchToken, summarizeArgs } from "./text";

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

const UPDATE_ONLY = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

const CREATE_ONLY = {
  ...UPDATE_ONLY,
  idempotentHint: false,
} as const;

const pageLimit = z.number().int().min(1).max(50).default(20);
const pageOffset = z.number().int().min(0).max(200).default(0);
const idText = z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9._:-]+$/, "Use letters, numbers, and . _ : - only.");

const PROFILE_COLUMNS = "id,email,display_name,role,active,organization,job_title";
const EDOC_LIST = "id,document_number,title,document_type,category,department_name,business_unit_name,confidentiality,priority,status,due_at,current_version_number,updated_at";
const EDOC_DETAIL = `${EDOC_LIST},description`;
const VALIDATION_LIST = "routing_tracker,doc_tracer,equipment_product,category,il_tag,status,report_protocol,batch_no,client_name,department,sent_routing_to,prepared_by,checked_by,date_prepared,date_checked,target_completion_date,remarks,updated_at";
const APQR_LIST = "apqr_id,product_name,product_code,product_status,commitment_schedule,commitment_schedule_status,review_coverage_start,review_coverage_end,is_active,updated_at";

const edocStatus = z.enum([
  "draft",
  "preparing",
  "ready_for_routing",
  "in_routing",
  "awaiting_action",
  "returned",
  "rejected",
  "completed",
  "cancelled",
  "expired",
  "archived",
]);

const listDocumentsInput = z.object({
  search: z.string().trim().max(80).optional(),
  status: edocStatus.optional(),
  priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
  limit: pageLimit,
  offset: pageOffset,
});

const getDocumentInput = z.object({
  id: z.string().uuid(),
});

const listValidationsInput = z.object({
  search: z.string().trim().max(80).optional(),
  status: z.string().trim().max(80).optional(),
  report_protocol: z.string().trim().max(80).optional(),
  routing_tracker: idText.optional(),
  doc_tracer: idText.optional(),
  limit: pageLimit,
  offset: pageOffset,
});

const searchInput = z.object({
  query: z.string().trim().min(2).max(80),
  limit: z.number().int().min(1).max(20).default(10),
});

const whoamiInput = z.object({});

const singleLine = (max: number) => z.string().trim().min(1).max(max).refine(
  (value) => !hasControl(value, false),
  "Use text without control characters.",
);

const note = z.string().trim().max(2000).refine(
  (value) => !hasControl(value, true),
  "Remove control characters.",
);

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.").refine(isRealDay, "That date is not valid.");

const dueAt = z.union([
  z.string().trim().refine(isDueAt, "Use a date or timestamp."),
  z.null(),
]);

const documentFields = {
  document_number: singleLine(80).optional(),
  title: singleLine(200).optional(),
  description: note.optional(),
  document_type: singleLine(120).optional(),
  category: singleLine(120).optional(),
  department_name: singleLine(120).optional(),
  business_unit_name: singleLine(120).optional(),
  confidentiality: singleLine(40).optional(),
  priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
  due_at: dueAt.optional(),
  retention_class: singleLine(80).optional(),
  tags: z.array(singleLine(40)).max(20).optional(),
};

const validationFields = {
  equipment_product: singleLine(200).optional(),
  category: singleLine(120).optional(),
  il_tag: z.union([singleLine(80), z.null()]).optional(),
  report_protocol: singleLine(120).optional(),
  batch_no: singleLine(80).optional(),
  client_name: singleLine(160).optional(),
  department: singleLine(120).optional(),
  target_completion_date: z.union([day, z.null()]).optional(),
  remarks: note.optional(),
};

const oneField = (fields: Record<string, unknown>) => Object.keys(fields).length > 0;

const createDocumentInput = z.object({
  document_number: singleLine(80),
  title: singleLine(200),
  description: note.optional(),
  document_type: singleLine(120).optional(),
  category: singleLine(120).optional(),
  department_name: singleLine(120).optional(),
  business_unit_name: singleLine(120).optional(),
  confidentiality: singleLine(40).optional(),
  priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
  due_at: dueAt.optional(),
  retention_class: singleLine(80).optional(),
  tags: z.array(singleLine(40)).max(20).optional(),
}).strict();

const updateDocumentInput = z.object({
  id: z.string().uuid(),
  fields: z.object(documentFields).strict().refine(oneField, "Provide at least one field."),
}).strict();

const updateValidationInput = z.object({
  routing_tracker: idText,
  fields: z.object(validationFields).strict().refine(oneField, "Provide at least one field."),
}).strict();

export interface ToolTextResult {
  isError?: boolean;
  content: Array<{ type: "text"; text: string }>;
}

export interface ToolAnnotations {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
}

export interface ToolDef {
  name: string;
  title: string;
  description: string;
  input: z.ZodType;
  annotations: ToolAnnotations;
  writes: boolean;
  run(args: unknown, db: UserDb, actor: { userId: string; email: string }): Promise<unknown>;
}

export const TOOLS: ToolDef[] = [
  tool({
    name: "whoami",
    title: "Who am I",
    description: "Return the signed-in GxP Toolkit user, role, and whether the account is active. Does not return signature images or avatars. Visibility of other data follows that user's row-level security.",
    input: whoamiInput,
    async run(_args, db) {
      const user = await db.currentUser();
      const rows = await db.select({
        table: "profiles",
        select: PROFILE_COLUMNS,
        filters: { auth_user_id: `eq.${user.id}` },
        limit: 1,
        offset: 0,
      });
      return { scope: READ_SCOPE, user, profile: rows[0] ? presentRow(rows[0]) : null };
    },
  }),
  tool({
    name: "list_documents",
    title: "List eDoc documents",
    description: "List eDoc document metadata the signed-in user may see. Returns numbers, titles, type, status, and dates. Does not return files, hashes, or signature fields. Read-only.",
    input: listDocumentsInput,
    async run(args, db) {
      const input = listDocumentsInput.parse(args);
      const filters: Record<string, string> = {};
      if (input.status) filters.status = `eq.${input.status}`;
      if (input.priority) filters.priority = `eq.${input.priority}`;
      if (input.search) filters.or = documentSearch(input.search);
      const rows = await db.select({
        table: "edoc_documents",
        select: EDOC_LIST,
        filters,
        limit: input.limit,
        offset: input.offset,
        order: "updated_at.desc",
      });
      return page(rows.map(presentRow), input.limit, input.offset);
    },
  }),
  tool({
    name: "get_document",
    title: "Get eDoc document",
    description: "Fetch one eDoc document by id. Description text is shortened. Does not return files, hashes, routes, or signature fields. Read-only.",
    input: getDocumentInput,
    async run(args, db) {
      const input = getDocumentInput.parse(args);
      const rows = await db.select({
        table: "edoc_documents",
        select: EDOC_DETAIL,
        filters: { id: `eq.${input.id}` },
        limit: 1,
        offset: 0,
      });
      return { found: rows.length === 1, document: rows[0] ? presentRow(rows[0]) : null };
    },
  }),
  tool({
    name: "list_validations",
    title: "List validation routing",
    description: "List VRMS validation routing records (protocols and reports) the signed-in user may see. Filter by status, report_protocol, routing_tracker, or doc_tracer. Does not return the signatory tracker. Read-only.",
    input: listValidationsInput,
    async run(args, db) {
      const input = listValidationsInput.parse(args);
      const filters: Record<string, string> = {};
      if (input.status) filters.status = eqFilter(input.status);
      if (input.report_protocol) filters.report_protocol = eqFilter(input.report_protocol);
      if (input.routing_tracker) filters.routing_tracker = `eq.${input.routing_tracker}`;
      if (input.doc_tracer) filters.doc_tracer = `eq.${input.doc_tracer}`;
      if (input.search) filters.or = validationSearch(input.search);
      const rows = await db.select({
        table: "routing_documents",
        select: VALIDATION_LIST,
        filters,
        limit: input.limit,
        offset: input.offset,
        order: "updated_at.desc",
      });
      return page(rows.map(presentRow), input.limit, input.offset);
    },
  }),
  tool({
    name: "search",
    title: "Search",
    description: "Search eDoc documents, validation routing records, and active APQR schedule rows visible to the signed-in user. APQR hits are schedule identity (product and APQR id), not billing. Read-only.",
    input: searchInput,
    async run(args, db) {
      const input = searchInput.parse(args);
      const token = searchToken(input.query);
      const limit = input.limit;
      const [documents, validations, schedules] = await Promise.all([
        db.select({
          table: "edoc_documents",
          select: EDOC_LIST,
          filters: { or: documentSearch(token) },
          limit,
          offset: 0,
          order: "updated_at.desc",
        }),
        db.select({
          table: "routing_documents",
          select: VALIDATION_LIST,
          filters: { or: validationSearch(token) },
          limit,
          offset: 0,
          order: "updated_at.desc",
        }),
        db.select({
          table: "apqr_scheduler_entries",
          select: APQR_LIST,
          filters: { is_active: "eq.true", or: scheduleSearch(token) },
          limit,
          offset: 0,
          order: "updated_at.desc",
        }),
      ]);
      return {
        query: token,
        documents: documents.map(presentRow),
        validations: validations.map(presentRow),
        apqr_schedules: schedules.map(presentRow),
      };
    },
  }),
  tool({
    name: "create_document",
    title: "Add eDoc document",
    description: "Add eDoc document metadata as a draft for the signed-in user. Does not upload a file, start routing, or set status. Rejects workflow, permission, and audit fields.",
    input: createDocumentInput,
    annotations: CREATE_ONLY,
    writes: true,
    async run(args, db, actor) {
      const input = createDocumentInput.parse(args);
      const owner = await resolveOwner(db);
      const body: Record<string, unknown> = {
        ...callerFields(input, DOCUMENT_FIELDS),
        organization_id: owner.organizationId,
        owner_id: owner.profileId,
        updated_at: stamp(),
      };
      if (Object.prototype.hasOwnProperty.call(input, "due_at")) body.due_at = normalizeDue(input.due_at ?? null);
      assertWriteBody("edoc_documents", "insert", body);
      const rows = await db.insert({ table: "edoc_documents", select: EDOC_DETAIL, body });
      const row = rows[0];
      const documentId = row?.id;
      if (rows.length !== 1 || !row || !safeId(documentId)) throw new Error("No record was changed.");
      const saved = { document: publicColumns(row, EDOC_DETAIL) };
      const next = ordinaryFields(body, DOCUMENT_FIELDS);
      return withAudit(saved, () => db.appendEdocAudit({
        organizationId: owner.organizationId,
        eventType: "document_created",
        documentId,
        reason: changeSummary(actor.email, { previous: null, next }),
        previous: null,
        next,
      }), { table: "edoc_audit_events", event_type: "document_created" });
    },
  }),
  tool({
    name: "update_document",
    title: "Update eDoc document",
    description: "Update ordinary eDoc metadata on one document id. Does not change status, owner, version, or routing. Existing row rules still apply.",
    input: updateDocumentInput,
    annotations: UPDATE_ONLY,
    writes: true,
    async run(args, db, actor) {
      const input = updateDocumentInput.parse(args);
      const body: Record<string, unknown> = { ...callerFields(input.fields, DOCUMENT_FIELDS), updated_at: stamp() };
      if (Object.prototype.hasOwnProperty.call(input.fields, "due_at")) body.due_at = normalizeDue(input.fields.due_at ?? null);
      assertWriteBody("edoc_documents", "update", body);
      const before = await readOne(db, "edoc_documents", `organization_id,${DOCUMENT_FIELDS.join(",")}`, { id: `eq.${input.id}` });
      const rows = await db.update({
        table: "edoc_documents",
        select: `organization_id,${EDOC_DETAIL}`,
        filters: { id: `eq.${input.id}` },
        body,
      });
      const row = rows[0];
      if (rows.length !== 1 || !row) throw new Error("No record was changed.");
      const saved = { document: publicColumns(row, EDOC_DETAIL) };
      const organizationId = textValue(row.organization_id) || textValue(before?.organization_id);
      const change = documentChanges(before ?? {}, body);
      return withAudit(saved, () => db.appendEdocAudit({
        organizationId,
        eventType: "document_updated",
        documentId: input.id,
        reason: changeSummary(actor.email, change),
        previous: change.previous,
        next: change.next,
      }), { table: "edoc_audit_events", event_type: "document_updated" });
    },
  }),
  tool({
    name: "update_validation",
    title: "Update validation record",
    description: "Update ordinary VRMS validation text on one routing tracker. Does not change status, routing, the sign-off tracker, checker identity, or audit columns. Cannot add or delete a record.",
    input: updateValidationInput,
    annotations: UPDATE_ONLY,
    writes: true,
    async run(args, db, actor) {
      const input = updateValidationInput.parse(args);
      const email = editorEmail(actor.email);
      if (!email) throw new Error("This connection has no email, so the change was not saved.");
      const body: Record<string, unknown> = { ...callerFields(input.fields, VALIDATION_FIELDS), updated_at: stamp(), updated_by: email };
      assertWriteBody("routing_documents", "update", body);
      const filters = { routing_tracker: `eq.${input.routing_tracker}` };
      const before = await readOne(db, "routing_documents", VALIDATION_LIST, filters);
      const rows = await db.update({
        table: "routing_documents",
        select: VALIDATION_LIST,
        filters,
        body,
      });
      const row = rows[0];
      if (rows.length !== 1 || !row) throw new Error("No record was changed.");
      const saved = { validation: publicColumns(row, VALIDATION_LIST) };
      const change = validationChanges(before ?? {}, body);
      const tracer = textValue(row.doc_tracer) || textValue(before?.doc_tracer);
      return withAudit(saved, () => db.appendValidationAudit({
        userEmail: email,
        routingTracker: input.routing_tracker,
        docTracer: tracer,
        details: changeSummary(email, change),
      }), { table: "audit_events", action: "Updated document" });
    },
  }),
  tool({
    name: "preview_apqr_schedule_sync",
    title: "Preview APQR schedule sync",
    description: "Dry-run the 2027 APQR schedule sync. Compares posted sheet rows with schedule rows whose coverage ends from 31 Oct 2026 through 31 Oct 2027. Returns insert, update, unchanged, and flag counts, a per-row diff, and sheet-versus-app counts. Writes one preview run and does not change schedule rows. Rows in the app that are missing from the sheet are flagged, not deleted. Completed rows are flagged, not changed.",
    input: previewInput,
    annotations: CREATE_ONLY,
    writes: true,
    async run(args, db, actor) {
      return previewApqrScheduleSync(previewInput.parse(args), db, actor);
    },
  }),
  tool({
    name: "apply_apqr_schedule_sync",
    title: "Apply APQR schedule sync",
    description: "Apply a previewed 2027 APQR schedule sync. Requires the preview run id, the same rows, and confirm true. Upserts on client, product code, and coverage. A second apply of the same preview does not write again. A failed row is logged and the other rows continue. Does not delete rows, create clients, or change completed reviews.",
    input: applyInput,
    annotations: UPDATE_ONLY,
    writes: true,
    async run(args, db, actor) {
      return applyApqrScheduleSync(applyInput.parse(args), db, actor);
    },
  }),
  tool({
    name: "list_apqr_sync_flags",
    title: "List APQR sync flags",
    description: "List open APQR schedule-sync review flags for the signed-in user. Read-only. Flags are not deletions.",
    input: listFlagsInput,
    async run(args, db) {
      return listApqrSyncFlags(listFlagsInput.parse(args), db);
    },
  }),
];

export async function executeTool(
  name: string,
  raw: unknown,
  db: UserDb,
  actor: { userId: string; email: string },
  log: (entry: ToolLog) => void = logToolCall,
  allowEdits = false,
): Promise<ToolTextResult> {
  const found = TOOLS.find((item) => item.name === name);
  if (!found) {
    log({ ...actor, tool: name, args: summarizeArgs(raw), ok: false });
    return errorResult("Unknown tool.");
  }
  if (found.writes && !allowEdits) {
    log({ ...actor, tool: name, args: summarizeArgs(raw), ok: false });
    return errorResult("This connection is read-only. Reconnect and allow limited edits.");
  }
  if (found.writes) {
    const denied = deniedWriteKey(raw);
    if (denied) {
      log({ ...actor, tool: name, args: summarizeArgs(raw), ok: false });
      return errorResult(`Cannot change ${denied}.`);
    }
  }
  const parsed = found.input.safeParse(raw ?? {});
  if (!parsed.success) {
    log({ ...actor, tool: name, args: summarizeArgs(raw), ok: false });
    return errorResult(parsed.error.issues.map((issue) => issue.message).join("; "));
  }
  try {
    const data = await found.run(parsed.data, db, actor);
    log({ ...actor, tool: name, args: summarizeArgs(parsed.data), ok: true });
    return { content: [{ type: "text", text: JSON.stringify(data) }] };
  } catch (error) {
    log({ ...actor, tool: name, args: summarizeArgs(parsed.data), ok: false });
    if (error instanceof AuditNotRecorded) {
      return {
        isError: true,
        content: [{
          type: "text",
          text: JSON.stringify({ message: error.message, saved: error.saved, audit: { recorded: false } }),
        }],
      };
    }
    return errorResult(error instanceof Error ? error.message : "Tool failed.");
  }
}

function tool(def: Omit<ToolDef, "annotations" | "writes"> & { annotations?: ToolAnnotations; writes?: boolean }): ToolDef {
  return { annotations: READ_ONLY, writes: false, ...def };
}

function page(rows: Record<string, unknown>[], limit: number, offset: number) {
  return { limit, offset, returned: rows.length, truncated: rows.length === limit, rows };
}

function documentSearch(raw: string): string {
  const token = searchToken(raw);
  return orFilter(["document_number", "title", "document_type", "category"].map((column) => quotedIlike(column, token)));
}

function validationSearch(raw: string): string {
  const token = searchToken(raw);
  return orFilter(
    ["routing_tracker", "doc_tracer", "equipment_product", "report_protocol", "client_name", "batch_no"].map((column) => quotedIlike(column, token)),
  );
}

function scheduleSearch(raw: string): string {
  const token = searchToken(raw);
  return orFilter(["apqr_id", "product_name", "product_code"].map((column) => quotedIlike(column, token)));
}

function errorResult(message: string): ToolTextResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}

function callerFields(fields: object, allowed: readonly string[]): Record<string, unknown> {
  const source = fields as Record<string, unknown>;
  assertCallerFields(Object.keys(source), allowed);
  const body: Record<string, unknown> = {};
  for (const key of allowed) {
    if (source[key] !== undefined) body[key] = source[key];
  }
  return body;
}

async function withAudit(
  saved: Record<string, unknown>,
  append: () => Promise<void>,
  audit: { table: string; event_type?: string; action?: string },
): Promise<Record<string, unknown>> {
  try {
    await append();
  } catch (error) {
    throw new AuditNotRecorded(saved, error);
  }
  return { ...saved, audit: { recorded: true, ...audit } };
}

async function readOne(
  db: UserDb,
  table: "edoc_documents" | "routing_documents",
  select: string,
  filters: Record<string, string>,
): Promise<Record<string, unknown> | null> {
  const rows = await db.select({ table, select, filters, limit: 1, offset: 0 });
  return rows[0] ?? null;
}

function ordinaryFields(body: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    if (body[key] !== undefined) out[key] = body[key];
  }
  return out;
}

function textValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

async function resolveOwner(db: UserDb): Promise<{ profileId: string; organizationId: string }> {
  const user = await db.currentUser();
  if (!safeId(user.id)) throw new Error("No GxP Toolkit profile exists for this user.");
  const profiles = await db.select({
    table: "profiles",
    select: "id",
    filters: { auth_user_id: `eq.${user.id}` },
    limit: 2,
    offset: 0,
  });
  const profileId = profiles.length === 1 ? profiles[0]?.id : null;
  if (!safeId(profileId)) throw new Error("No GxP Toolkit profile exists for this user.");
  const memberships = await db.select({
    table: "edoc_organization_members",
    select: "organization_id,status",
    filters: { profile_id: `eq.${profileId}`, status: "eq.active" },
    limit: 2,
    offset: 0,
  });
  if (memberships.length !== 1 || memberships[0]?.status !== "active" || !safeId(memberships[0]?.organization_id)) {
    throw new Error(memberships.length === 0
      ? "This account has no active eDoc organization, so a document was not added."
      : "This account belongs to more than one organization, so a document was not added.");
  }
  return { profileId, organizationId: memberships[0].organization_id };
}

function publicColumns(row: Record<string, unknown>, select: string): Record<string, unknown> {
  const allowed = new Set(select.split(","));
  const picked: Record<string, unknown> = {};
  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(row, key)) picked[key] = row[key];
  }
  return presentRow(picked);
}

function stamp(): string {
  return new Date().toISOString();
}

function normalizeDue(value: string | null): string | null {
  if (value === null) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `${value}T00:00:00.000Z`;
  return value;
}

function editorEmail(email: string): string | null {
  const value = email.trim();
  if (value.length < 3 || value.length > 200) return null;
  if (!/^[^\s@]+@[^\s@]+$/.test(value)) return null;
  if (hasControl(value, false)) return null;
  return value;
}

function hasControl(value: string, allowBreaks: boolean): boolean {
  for (const char of value) {
    const code = char.charCodeAt(0);
    if (allowBreaks && (code === 9 || code === 10 || code === 13)) continue;
    if (code < 32 || code === 127) return true;
  }
  return false;
}

function isRealDay(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function isDueAt(value: string): boolean {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return isRealDay(value);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(value)) return false;
  return !Number.isNaN(Date.parse(value));
}
