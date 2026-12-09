import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { RoleAwareNavbar } from "@/components/general/RoleAwareNavbar";
import { activityLogsApi } from "@/lib/api/activityLogsApi";
import { useQueryErrorFeedback } from "@/lib/useQueryErrorFeedback";

const PAGE_SIZE = 20;
const ROLES = ["Teacher", "Librarian", "Principal"];

export const ActivityLogs = () => {
  const [page, setPage] = useState(1);
  const [role, setRole] = useState("");

  const logsQuery = useQuery({
    queryKey: ["activity-logs", "admin", { page, role }],
    queryFn: () => activityLogsApi.list({ page, limit: PAGE_SIZE, role: role || undefined }),
    placeholderData: keepPreviousData,
  });
  useQueryErrorFeedback(logsQuery.error, "Failed to load activity logs");

  const logs = logsQuery.data?.data ?? [];
  const totalPages = logsQuery.data?.pagination.totalPages ?? 1;

  return (
    <div className="min-h-screen bg-gray-50">
      <RoleAwareNavbar />
      <div className="mx-auto max-w-6xl p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-3xl font-extrabold text-black">Activity Logs</h1>
          <select
            aria-label="Filter by role"
            value={role}
            onChange={(e) => {
              setRole(e.target.value);
              setPage(1);
            }}
            className="border border-black bg-white px-3 py-2 text-black"
          >
            <option value="">All roles</option>
            {ROLES.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        </div>

        <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
          <table className="w-full min-w-150">
            <thead className="bg-gray-100">
              <tr>
                {["Date & Time", "User", "Role", "Action"].map((h) => (
                  <th key={h} className="px-6 py-3 text-left text-sm font-bold uppercase tracking-wider text-gray-900">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => (
                <tr key={log.log_id} className="border-t border-gray-200">
                  <td className="px-6 py-3 whitespace-nowrap">{new Date(log.created_at).toLocaleString()}</td>
                  <td className="px-6 py-3">{log.actor_name}</td>
                  <td className="px-6 py-3">{log.actor_role}</td>
                  <td className="px-6 py-3">
                    {log.action}
                    <div className="text-xs text-gray-500">{log.method} {log.path}</div>
                  </td>
                </tr>
              ))}
              {!logsQuery.isFetching && logs.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-6 py-8 text-center text-gray-500">No activity recorded.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex items-center justify-end gap-3">
          <button
            onClick={() => setPage((p) => Math.max(p - 1, 1))}
            disabled={page <= 1}
            className="rounded border border-gray-300 px-3 py-1 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Previous
          </button>
          <span className="text-sm text-gray-600">Page {page} of {totalPages || 1}</span>
          <button
            onClick={() => setPage((p) => Math.min(p + 1, totalPages))}
            disabled={page >= totalPages}
            className="rounded border border-gray-300 px-3 py-1 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
};
