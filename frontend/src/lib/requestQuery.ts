import type { ServiceRequest, Status } from "../api/types";
import { formatDateTime, slaSummary, STATUS_LABEL, titleCase } from "./format";

/** URL params that describe *how* the list is shown, not *what* it contains. */
const UI_PARAMS = ["page", "preview", "view"];

export const DEFAULT_SORT = "-created_at";

export const SORT_LABEL: Record<string, string> = {
  "-created_at": "Newest first",
  created_at: "Oldest first",
  resolution_due_at: "Due soonest",
  "-priority": "Highest priority",
  "-updated_at": "Recently updated",
};

/** Query sent to GET /requests for the current URL params. */
export function buildRequestQuery(params: URLSearchParams, board: boolean, page: number, pageSize: number) {
  return {
    status: board ? [] : params.getAll("status"),
    category: params.get("category"),
    priority: params.get("priority"),
    assignee_id: params.get("assignee_id"),
    q: params.get("q"),
    mine: params.get("mine") === "true",
    unassigned: params.get("unassigned") === "true",
    breached: params.get("breached") === "true",
    sort: params.get("sort") ?? DEFAULT_SORT,
    page,
    page_size: pageSize,
  };
}

/** The params that decide which rows load (opening the preview drawer must not refetch). */
export function fetchKey(params: URLSearchParams): string {
  const next = new URLSearchParams(params);
  next.delete("preview");
  return next.toString();
}

/** Filter params only, in a stable order: what a saved view stores. */
export function filterQuery(params: URLSearchParams): string {
  const entries = [...params.entries()].filter(([k]) => !UI_PARAMS.includes(k));
  entries.sort(([a], [b]) => a.localeCompare(b));
  return new URLSearchParams(entries).toString();
}

export interface Chip {
  key: string;
  value: string;
  label: string;
}

/** One removable chip per active filter (each status value gets its own chip). */
export function filterChips(params: URLSearchParams, board: boolean): Chip[] {
  const chips: Chip[] = [];
  const q = params.get("q");
  if (q) chips.push({ key: "q", value: q, label: `Search: “${q}”` });
  if (!board) {
    for (const s of params.getAll("status")) chips.push({ key: "status", value: s, label: STATUS_LABEL[s as Status] ?? s });
  }
  const category = params.get("category");
  if (category) chips.push({ key: "category", value: category, label: titleCase(category) });
  const priority = params.get("priority");
  if (priority) chips.push({ key: "priority", value: priority, label: `${titleCase(priority)} priority` });
  if (params.get("mine") === "true") chips.push({ key: "mine", value: "true", label: "Raised by me" });
  if (params.get("unassigned") === "true") chips.push({ key: "unassigned", value: "true", label: "Unassigned" });
  if (params.get("breached") === "true") chips.push({ key: "breached", value: "true", label: "SLA breached" });
  const assignee = params.get("assignee_id");
  if (assignee) chips.push({ key: "assignee_id", value: assignee, label: `Assignee #${assignee}` });
  const sort = params.get("sort");
  if (sort && sort !== DEFAULT_SORT) chips.push({ key: "sort", value: sort, label: `Sort: ${SORT_LABEL[sort] ?? sort}` });
  return chips;
}

/** Params with one chip taken out; the page resets because the result set changes. */
export function withoutChip(params: URLSearchParams, chip: Chip): URLSearchParams {
  const next = new URLSearchParams();
  for (const [k, v] of params.entries()) {
    if (k === "page" || (k === chip.key && v === chip.value)) continue;
    next.append(k, v);
  }
  return next;
}

/** Cheap fingerprint of a page of results, used to spot changes made by other people. */
export function pageSignature(items: Pick<ServiceRequest, "id" | "version">[], total: number): string {
  return `${total}|${items.map((r) => `${r.id}:${r.version}`).join(",")}`;
}

export const CSV_HEADER = ["Reference", "Title", "Category", "Priority", "Status", "SLA", "Assignee", "Requester", "Created", "Updated"];

export function csvRow(r: ServiceRequest): string[] {
  return [
    r.reference,
    r.title,
    titleCase(r.category),
    titleCase(r.priority),
    STATUS_LABEL[r.status],
    slaSummary(r.sla, r.status).label,
    r.assignee?.full_name ?? "Unassigned",
    r.requester.full_name,
    formatDateTime(r.created_at),
    formatDateTime(r.updated_at),
  ];
}

export interface SavedView {
  name: string;
  query: string;
}

const viewsKey = (userId: number) => `esr.views.${userId}`;

export function loadViews(userId: number): SavedView[] {
  try {
    const raw = JSON.parse(localStorage.getItem(viewsKey(userId)) ?? "[]");
    return Array.isArray(raw) ? raw.filter((v) => typeof v?.name === "string" && typeof v?.query === "string") : [];
  } catch {
    return [];
  }
}

export function storeViews(userId: number, views: SavedView[]) {
  localStorage.setItem(viewsKey(userId), JSON.stringify(views));
}
