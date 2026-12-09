import type { ExtensionAPI, ExtensionToolContext } from "@earendil-works/pi-coding-agent";
import { PowerlineQueueStore, normalizeIdeaTags } from "../../../queue/store.ts";
import {
  IDEA_REVIEW_STATUSES,
  type IdeaReviewStatus,
  type PowerlineQueueItem,
  type QueueTarget,
} from "../../../queue/types.ts";
import { SETTING_DEFAULTS } from "../../config/settings-registry.ts";
import type { RuntimeState } from "../core/types.ts";

export const IDEAS_TOOL_NAME = "wishcraft_ideas";

export interface IdeasToolSummaryItem {
  id: string;
  text: string;
  reviewStatus: IdeaReviewStatus;
  tags: string[];
  target: QueueTarget;
  createdAt: number;
  updatedAt: number;
}

export interface IdeasToolResultDetails {
  ok: boolean;
  action: string;
  error?: string;
  items?: IdeasToolSummaryItem[];
  total?: number;
  item?: IdeasToolSummaryItem;
}

type ToolRegistrationArg = Parameters<ExtensionAPI["registerTool"]>[0];
type ToolResult = Awaited<ReturnType<ToolRegistrationArg["execute"]>>;

const IDEAS_TOOL_PARAMETERS = {
  type: "object",
  additionalProperties: false,
  required: ["action"],
  properties: {
    action: {
      type: "string",
      enum: ["list", "add", "update_status"],
      description: "Queue action to perform on Wishcraft ideas.",
    },
    text: { type: "string", description: "Idea text (required for action='add')." },
    tags: { type: "array", items: { type: "string" }, description: "Optional tags for action='add'." },
    target: {
      type: "string",
      enum: ["project", "global", "current-session"],
      description: "Target scope for action='add' (default: 'project').",
    },
    id: { type: "string", description: "Idea ID or unique prefix (required for action='update_status')." },
    reviewStatus: {
      type: "string",
      enum: [...IDEA_REVIEW_STATUSES],
      description: "Review status filter for 'list' or new status for 'update_status'.",
    },
    scope: {
      type: "string",
      enum: ["active", "all"],
      description: "Listing scope for action='list' (default: 'active').",
    },
    limit: {
      type: "integer",
      minimum: 1,
      maximum: 100,
      description: "Maximum ideas returned by action='list' (default: 50).",
    },
  },
} as const;

const VALID_REVIEW_STATUSES = new Set<string>(IDEA_REVIEW_STATUSES);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Opt-in check for `wishcraft_ideas` (defaults to `false`). */
export function isIdeasToolEnabled(settings: Record<string, unknown> | undefined): boolean {
  const wishcraft = isRecord(settings?.wishcraft) ? settings.wishcraft : undefined;
  return typeof wishcraft?.ideasToolEnabled === "boolean"
    ? wishcraft.ideasToolEnabled
    : SETTING_DEFAULTS["wishcraft.ideasToolEnabled"];
}

function summarizeIdea(item: PowerlineQueueItem): IdeasToolSummaryItem {
  return {
    id: item.id,
    text: item.text,
    reviewStatus: item.reviewStatus ?? "idea",
    tags: item.tags ? [...item.tags] : [],
    target: item.target,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

function errorResult(action: string, message: string): ToolResult {
  const details: IdeasToolResultDetails = { ok: false, action, error: message };
  return { content: [{ type: "text", text: `Error (${action}): ${message}` }], details, isError: true };
}

function resolveSessionId(ctx: Partial<ExtensionToolContext> | undefined): string | undefined {
  const raw = ctx?.sessionManager?.getSessionId?.();
  return typeof raw === "string" && raw.trim() ? raw.trim() : undefined;
}

function resolveCwd(ctx: Partial<ExtensionToolContext> | undefined): string {
  return typeof ctx?.cwd === "string" && ctx.cwd.trim() ? ctx.cwd.trim() : process.cwd();
}

function buildTarget(kind: unknown, cwd: string): QueueTarget | null {
  if (kind === undefined || kind === "project") return { kind: "project", cwd };
  if (kind === "global") return { kind: "global" };
  if (kind === "current-session") return { kind: "current-session" };
  return null;
}

function formatIdeaLine(item: IdeasToolSummaryItem): string {
  const tags = item.tags.length > 0 ? ` [${item.tags.map((t) => `#${t}`).join(" ")}]` : "";
  return `- ${item.id} (${item.reviewStatus})${tags}: ${item.text}`;
}

function handleList(
  store: PowerlineQueueStore,
  params: Record<string, unknown>,
  ctx: Partial<ExtensionToolContext> | undefined,
): ToolResult {
  const scope = params.scope === undefined ? "active" : params.scope;
  if (scope !== "active" && scope !== "all") {
    return errorResult("list", `Invalid scope "${String(scope)}". Expected "active" or "all".`);
  }
  const statusFilter = params.reviewStatus;
  if (statusFilter !== undefined && (typeof statusFilter !== "string" || !VALID_REVIEW_STATUSES.has(statusFilter))) {
    return errorResult("list", `Invalid reviewStatus "${String(statusFilter)}". Expected one of: ${IDEA_REVIEW_STATUSES.join(", ")}.`);
  }
  let limit = 50;
  if (params.limit !== undefined) {
    if (typeof params.limit !== "number" || !Number.isInteger(params.limit) || params.limit < 1) {
      return errorResult("list", "limit must be a positive integer.");
    }
    limit = Math.min(100, params.limit);
  }
  const sourceItems =
    scope === "all"
      ? store.list()
      : store.activeItems({ cwd: resolveCwd(ctx), sessionId: resolveSessionId(ctx) });
  const ideas = sourceItems
    .filter((item) => item.intent === "idea")
    .filter((item) => !statusFilter || (item.reviewStatus ?? "idea") === statusFilter)
    .map(summarizeIdea);
  const sliced = ideas.slice(0, limit);
  const text =
    sliced.length === 0
      ? "No ideas found."
      : `Found ${ideas.length} idea(s)${ideas.length > sliced.length ? ` (showing ${sliced.length})` : ""}:\n${sliced.map(formatIdeaLine).join("\n")}`;
  const details: IdeasToolResultDetails = { ok: true, action: "list", items: sliced, total: ideas.length };
  return { content: [{ type: "text", text }], details };
}

function handleAdd(
  store: PowerlineQueueStore,
  params: Record<string, unknown>,
  ctx: Partial<ExtensionToolContext> | undefined,
  onMutate?: () => void,
): ToolResult {
  if (typeof params.text !== "string" || !params.text.trim()) {
    return errorResult("add", "text must be a non-empty string.");
  }
  const cwd = resolveCwd(ctx);
  const sessionId = resolveSessionId(ctx);
  const target = buildTarget(params.target, cwd);
  if (!target) {
    return errorResult("add", `Invalid target "${String(params.target)}". Expected "project", "global", or "current-session".`);
  }
  if (params.tags !== undefined && (!Array.isArray(params.tags) || params.tags.some((t) => typeof t !== "string"))) {
    return errorResult("add", "tags must be an array of strings.");
  }
  const tags = normalizeIdeaTags(params.tags as string[] | undefined);
  const created = store.add({
    text: params.text.trim(),
    source: sessionId ? { cwd, sessionId } : { cwd },
    target,
    intent: "idea",
    reviewStatus: "idea",
    ...(tags ? { tags } : {}),
  });
  onMutate?.();
  const item = summarizeIdea(created);
  return {
    content: [{ type: "text", text: `Added idea ${item.id}: ${item.text}` }],
    details: { ok: true, action: "add", item } satisfies IdeasToolResultDetails,
  };
}

function handleUpdateStatus(
  store: PowerlineQueueStore,
  params: Record<string, unknown>,
  onMutate?: () => void,
): ToolResult {
  if (typeof params.id !== "string" || !params.id.trim()) {
    return errorResult("update_status", "id must be a non-empty string.");
  }
  const nextStatus = params.reviewStatus;
  if (typeof nextStatus !== "string" || !VALID_REVIEW_STATUSES.has(nextStatus)) {
    return errorResult("update_status", `reviewStatus must be one of: ${IDEA_REVIEW_STATUSES.join(", ")}.`);
  }
  const existing = store.get(params.id.trim());
  if (!existing) {
    return errorResult("update_status", `Idea "${params.id.trim()}" not found (or prefix is ambiguous).`);
  }
  if (existing.intent !== "idea") {
    return errorResult("update_status", `Queue item "${existing.id}" is not an idea.`);
  }
  const updated = store.update(existing.id, { reviewStatus: nextStatus as IdeaReviewStatus });
  if (!updated) {
    return errorResult("update_status", `Failed to update idea "${existing.id}".`);
  }
  onMutate?.();
  const item = summarizeIdea(updated);
  return {
    content: [{ type: "text", text: `Updated idea ${item.id} status to "${item.reviewStatus}".` }],
    details: { ok: true, action: "update_status", item } satisfies IdeasToolResultDetails,
  };
}

export function createIdeasToolDefinition(
  store: PowerlineQueueStore,
  options?: { onMutate?: () => void },
): ToolRegistrationArg {
  return {
    name: IDEAS_TOOL_NAME,
    label: "Wishcraft Ideas",
    description:
      "Manage Wishcraft's local idea queue: list queued ideas, add a new idea, or update an idea's review status.",
    promptSnippet: "List, add, or update review status for ideas in Wishcraft's local queue.",
    parameters: IDEAS_TOOL_PARAMETERS as unknown as ToolRegistrationArg["parameters"],
    async execute(_toolCallId, rawParams, _signal, _onUpdate, ctx) {
      if (!isRecord(rawParams)) return errorResult("unknown", "Parameters must be an object.");
      const action = rawParams.action;
      if (action === "list") return handleList(store, rawParams, ctx);
      if (action === "add") return handleAdd(store, rawParams, ctx, options?.onMutate);
      if (action === "update_status") return handleUpdateStatus(store, rawParams, options?.onMutate);
      return errorResult(String(action ?? "unknown"), 'Invalid action. Expected "list", "add", or "update_status".');
    },
  };
}

/** Registers `wishcraft_ideas` when opted in and supported by the Pi host. */
export function registerIdeasTool(
  pi: Partial<ExtensionAPI> | null | undefined,
  rt: Pick<RuntimeState, "queueStore" | "statusRenderScheduler">,
  settings: Record<string, unknown> | undefined,
): boolean {
  if (!isIdeasToolEnabled(settings)) return false;
  if (!pi || typeof pi.registerTool !== "function") return false;
  pi.registerTool(
    createIdeasToolDefinition(rt.queueStore, {
      onMutate: () => rt.statusRenderScheduler?.schedule?.(),
    }),
  );
  return true;
}
