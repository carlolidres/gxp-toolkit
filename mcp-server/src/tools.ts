import { z } from "zod";
import { READ_SCOPE } from "./access";
import { logToolCall, type ToolLog } from "./log";
import type { ReadDb } from "./supabase";
import { eqFilter, orFilter, presentRow, quotedIlike, searchToken, summarizeArgs } from "./text";

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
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

export interface ToolTextResult {
  isError?: boolean;
  content: Array<{ type: "text"; text: string }>;
}

export interface ToolDef {
  name: string;
  title: string;
  description: string;
  input: z.ZodType;
  annotations: typeof READ_ONLY;
  run(args: unknown, db: ReadDb): Promise<unknown>;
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
];

export async function executeTool(
  name: string,
  raw: unknown,
  db: ReadDb,
  actor: { userId: string; email: string },
  log: (entry: ToolLog) => void = logToolCall,
): Promise<ToolTextResult> {
  const found = TOOLS.find((item) => item.name === name);
  if (!found) {
    log({ ...actor, tool: name, args: summarizeArgs(raw), ok: false });
    return errorResult("Unknown tool.");
  }
  const parsed = found.input.safeParse(raw ?? {});
  if (!parsed.success) {
    log({ ...actor, tool: name, args: summarizeArgs(raw), ok: false });
    return errorResult(parsed.error.issues.map((issue) => issue.message).join("; "));
  }
  try {
    const data = await found.run(parsed.data, db);
    log({ ...actor, tool: name, args: summarizeArgs(parsed.data), ok: true });
    return { content: [{ type: "text", text: JSON.stringify(data) }] };
  } catch (error) {
    log({ ...actor, tool: name, args: summarizeArgs(parsed.data), ok: false });
    return errorResult(error instanceof Error ? error.message : "Tool failed.");
  }
}

function tool(def: Omit<ToolDef, "annotations">): ToolDef {
  return { ...def, annotations: READ_ONLY };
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
