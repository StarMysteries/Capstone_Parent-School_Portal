/**
 * src/lib/auth.ts
 *
 * Compatibility helpers that delegate to the Zustand auth store.
 */

import { useAuthStore } from "./store/authStore";

// ─── Re-exports ───────────────────────────────────────────────────────────────

export type { UserRole, SessionUser } from "./store/authStore";

// ─── JWT (deprecated) ────────────────────────────────────────────────────────
// The JWT now lives exclusively in an httpOnly cookie set by the backend.
// These helpers are stubbed as no-ops so existing call-sites continue to compile.

/** @deprecated Token is now in httpOnly cookie — not accessible from JS. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function setJwt(_token: string): void {
  // no-op: cookie is set server-side
}

/** @deprecated Token is now in httpOnly cookie — not accessible from JS. */
export function getJwt(): null {
  return null;
}

// ─── Legacy device token (localStorage) ──────────────────────────────────────
// New trusts are stored in an httpOnly cookie. These helpers only read and
// clear tokens written by older clients so login can promote them once.

const deviceTokenKey = (email: string) =>
  `device-token:${email.trim().toLowerCase()}`;

export function getDeviceToken(email: string): string | null {
  return localStorage.getItem(deviceTokenKey(email));
}

export function clearDeviceToken(email: string): void {
  localStorage.removeItem(deviceTokenKey(email));
}

// ─── Session user ─────────────────────────────────────────────────────────────

import type { SessionUser } from "./store/authStore";

export function setAuthUser(user: SessionUser): void {
  // Ensure `roles` is always populated — fall back to single-role array if
  // older call-sites pass a SessionUser without it.
  const withRoles: SessionUser = {
    ...user,
    roles: user.roles?.length ? user.roles : [user.role],
  };
  useAuthStore.getState().setUser(withRoles);
}

export function getAuthUser(): SessionUser | null {
  return useAuthStore.getState().user;
}

export function clearAuthUser(): void {
  useAuthStore.getState().logout();
}

// ─── Role helpers ─────────────────────────────────────────────────────────────

import type { UserRole } from "./store/authStore";

const ROLE_MAP: Record<string, UserRole> = {
  admin: "admin",
  principal: "principal",
  teacher: "teacher",
  librarian: "librarian",
  parent: "parent",
  staff: "staff",
};

export function mapBackendRole(backendRole: string): UserRole {
  return ROLE_MAP[backendRole.toLowerCase()] ?? "staff";
}

const DEFAULT_ROUTES: Record<UserRole, string> = {
  admin: "/homepage",
  principal: "/homepage",
  teacher: "/homepage",
  librarian: "/homepage",
  parent: "/homepage",
  staff: "/homepage",
};

export function getDefaultRouteForRole(role: UserRole): string {
  return DEFAULT_ROUTES[role] ?? "/";
}

export function hasAllowedRole(
  user: SessionUser,
  allowedRoles?: UserRole[],
): boolean {
  if (!allowedRoles || allowedRoles.length === 0) return true;
  return allowedRoles.includes(user.role);
}
