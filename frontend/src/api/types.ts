// Mirrors backend/app/schemas. Keep in sync when the API changes.
export type Role = "employee" | "agent" | "manager" | "admin";
export type Department = "IT" | "HR" | "FACILITIES";
export type Priority = "low" | "medium" | "high" | "critical";
export type Status = "open" | "in_progress" | "on_hold" | "resolved" | "closed" | "cancelled";

export const DEPARTMENTS: Department[] = ["IT", "HR", "FACILITIES"];
export const PRIORITIES: Priority[] = ["low", "medium", "high", "critical"];
export const STATUSES: Status[] = ["open", "in_progress", "on_hold", "resolved", "closed", "cancelled"];
export const ROLES: Role[] = ["employee", "agent", "manager", "admin"];

export interface UserSummary {
  id: number;
  full_name: string;
  email: string;
  role: Role;
  department: Department | null;
}
export interface User extends UserSummary {
  is_active: boolean;
  created_at: string;
}
export interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  user: User;
}
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}
export interface SlaState {
  response_due_at: string;
  resolution_due_at: string;
  response_breached: boolean;
  resolution_breached: boolean;
  at_risk: boolean;
  remaining_minutes: number | null;
}
export interface Comment {
  id: number;
  body: string;
  is_internal: boolean;
  created_at: string;
  author: UserSummary;
}
export interface ServiceRequest {
  id: number;
  reference: string;
  title: string;
  description: string;
  category: Department;
  priority: Priority;
  status: Status;
  requester: UserSummary;
  assignee: UserSummary | null;
  created_at: string;
  updated_at: string;
  first_response_at: string | null;
  resolved_at: string | null;
  closed_at: string | null;
  version: number;
  sla: SlaState;
  allowed_transitions: Status[];
}
export interface ServiceRequestDetail extends ServiceRequest {
  comments: Comment[];
}
export interface Activity {
  id: number;
  action: string;
  entity_type: string;
  entity_id: number | null;
  request_id: number | null;
  details: Record<string, unknown>;
  created_at: string;
  actor: UserSummary | null;
}
export interface SlaPolicy {
  id: number;
  category: Department;
  priority: Priority;
  response_hours: number;
  resolution_hours: number;
}
export interface CountItem {
  key: string;
  count: number;
}
export interface Dashboard {
  scope: string;
  total: number;
  open_backlog: number;
  unassigned: number;
  breached_open: number;
  at_risk_open: number;
  resolved_last_30d: number;
  sla_compliance_pct: number | null;
  avg_first_response_hours: number | null;
  avg_resolution_hours: number | null;
  by_status: CountItem[];
  by_category: CountItem[];
  by_priority: CountItem[];
  agent_load: { agent_id: number; agent_name: string; open_assigned: number; breached: number }[];
  created_per_day: CountItem[];
}
export interface ApiErrorBody {
  error: { code: string; message: string; details: unknown; request_id: string | null };
}
