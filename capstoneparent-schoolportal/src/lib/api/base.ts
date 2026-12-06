/**
 * src/lib/api/base.ts
 * Core fetch wrapper shared by every API module.
 */

import { useApiFeedbackStore } from "@/lib/store/apiFeedbackStore";
import { useAuthStore } from "@/lib/store/authStore";

function normalizeApiBaseUrl(url?: string): string {
  const fallback = "/api";
  const trimmed = url?.trim();

  if (!trimmed) return fallback;
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed.replace(/\/+$/, "");
  }

  return `/${trimmed.replace(/^\/+|\/+$/g, "")}`;
}

/**
 * In Vite dev, default to same-origin `/api` so requests go through the dev-server
 * proxy (see vite.config.ts). Set VITE_API_URL when the API lives elsewhere.
 */
export const BASE_URL = normalizeApiBaseUrl(import.meta.env.VITE_API_URL);

/**
 * Turns stored photo paths into usable image URLs. Absolute http(s), blob:,
 * and data: URLs are unchanged. Relative paths are prefixed with the API host
 * (trailing `/api` stripped from `BASE_URL`).
 */
export function resolveMediaUrl(path: string): string {
  const trimmed = path.trim();
  if (!trimmed) return trimmed;
  if (/^(https?:\/\/|blob:|data:)/i.test(trimmed)) {
    return trimmed;
  }
  const origin = BASE_URL.replace(/\/api\/?$/i, "");
  return trimmed.startsWith("/") ? `${origin}${trimmed}` : `${origin}/${trimmed}`;
}

/**
 * @deprecated The app now relies exclusively on the httpOnly cookie set by the
 * backend. This function is kept as a no-op so existing imports compile without
 * changes. The Bearer token is no longer read or sent by the browser.
 */
export function bearerHeaders(): Record<string, string> {
  return {};
}

interface ApiFetchOptions extends RequestInit {
  successMessage?: string;
  errorMessage?: string;
  skipSuccessFeedback?: boolean;
  skipErrorFeedback?: boolean;
}

/**
 * Error thrown by apiFetch. `feedbackShown` is true when apiFetch already
 * displayed the error to the user, so callers must not show it again.
 */
export class ApiError extends Error {
  feedbackShown: boolean;
  /** Structured per-row import failures from the backend, when present. */
  failures?: unknown[];
  /** HTTP status of the failed response, when there was one. */
  status?: number;

  constructor(
    message: string,
    feedbackShown = false,
    failures?: unknown[],
    status?: number,
  ) {
    super(message);
    this.name = "ApiError";
    this.feedbackShown = feedbackShown;
    this.failures = failures;
    this.status = status;
  }
}

export const wasFeedbackShown = (err: unknown): boolean =>
  err instanceof ApiError && err.feedbackShown;

const isMutationMethod = (method?: string) => {
  const normalizedMethod = method?.toUpperCase() ?? "GET";
  return normalizedMethod !== "GET";
};

/**
 * Wraps fetch with base URL, cookie credentials, and unified error handling.
 * Throws an Error whose `.message` is the backend `message` field so
 * components can display it directly.
 */
export async function apiFetch<T>(
  endpoint: string,
  options: ApiFetchOptions = {},
): Promise<T> {
  const {
    successMessage,
    errorMessage,
    skipSuccessFeedback = false,
    skipErrorFeedback = false,
    ...requestInit
  } = options;
  const isMutation = isMutationMethod(requestInit.method);

  const res = await fetch(`${BASE_URL}${endpoint}`, {
    ...requestInit,
    credentials: "include",
    headers: {
      ...requestInit.headers,
    },
  });

  // Error responses from proxies or the server (413, 502, ...) may be HTML or
  // plain text, so only parse the body as JSON when it is declared as JSON.
  const contentType = res.headers.get("content-type") ?? "";
  let data: { message?: unknown; error?: unknown; failures?: unknown[] } | null = null;
  if (contentType.includes("json")) {
    try {
      data = await res.json();
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const fallbackMsg =
      res.status === 413
        ? "Server error (413). Please try a smaller file or try again."
        : !contentType.includes("json")
          ? `Server error (${res.status}). Please try again.`
          : `Request failed: ${res.status}`;
    const msg =
      (res.status === 429 &&
        "Too many requests. Please wait a moment and try again.") ||
      (typeof data?.message === "string" && data.message) ||
      (typeof data?.error === "string" && data.error) ||
      fallbackMsg;

    // Handle session expiration for non-auth routes
    // Exception: Password change routes (where 401/400 might be business logic errors)
    const isPasswordRoute = endpoint.includes("/password");
    if (res.status === 401 && !endpoint.startsWith("/auth/") && !isPasswordRoute) {
      useAuthStore.getState().logout();
      useApiFeedbackStore.getState().showError("Session expired. Please log in again.");
      throw new ApiError("Session expired", true);
    }

    // Rate-limit errors are shown for every request type, GETs included.
    const showFeedback =
      (isMutation || res.status === 429) && !skipErrorFeedback;
    if (showFeedback) {
      useApiFeedbackStore.getState().showError(errorMessage || msg);
    }

    throw new ApiError(
      msg,
      showFeedback,
      Array.isArray(data?.failures) ? data.failures : undefined,
      res.status,
    );
  }

  if (isMutation && !skipSuccessFeedback) {
    const resolvedSuccessMessage =
      successMessage ||
      (typeof data?.message === "string" ? data.message : "");

    if (resolvedSuccessMessage) {
      useApiFeedbackStore.getState().showSuccess(resolvedSuccessMessage);
    }
  }

  return data as T;
}
