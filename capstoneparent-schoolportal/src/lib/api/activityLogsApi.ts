import { apiFetch, bearerHeaders } from "./base";
import type { ApiPaginatedData } from "./types";

export interface ActivityLog {
  log_id: number;
  actor_name: string;
  actor_role: string;
  action: string;
  method: string;
  path: string;
  created_at: string;
}

export const activityLogsApi = {
  list(params: { page: number; limit: number; role?: string }) {
    const query = new URLSearchParams({ page: String(params.page), limit: String(params.limit) });
    if (params.role) query.set("role", params.role);
    return apiFetch<ApiPaginatedData<ActivityLog>>(`/activity-logs?${query}`, {
      headers: bearerHeaders(),
    });
  },
};
