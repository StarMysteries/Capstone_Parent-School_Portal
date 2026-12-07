import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { StateStorage } from "zustand/middleware";
import type { AuthUser } from "../api";
import { queryClient } from "../queryClient";

// ─── Types ────────────────────────────────────────────────────────────────────

export type UserRole =
  | "admin"
  | "principal"
  | "teacher"
  | "librarian"
  | "parent"
  | "staff";

export interface SessionUser {
  userId: number;
  email: string;
  name: string;
  role: UserRole; // currently active role
  roles: UserRole[]; // all roles this user has
  contact_num?: string;
  address?: string;
  date_of_birth?: string;
  photo_path?: string;
}

interface AuthState {
  user: SessionUser | null;
  isAuthenticated: boolean;

  // ── Actions ──────────────────────────────────────────────────────────────

  loginSuccess: (apiUser: AuthUser) => void;

  /** Clears the session. Device trust stays in the httpOnly cookie. */
  logout: () => void;

  /** Switch active role (only to a role the user actually has). */
  switchRole: (role: UserRole) => void;

  setUser: (user: SessionUser) => void;
  hasAcceptedPrivacy: boolean;
  acceptPrivacy: () => void;
}

// ─── Role helpers ─────────────────────────────────────────────────────────────

const ROLE_MAP: Record<string, UserRole> = {
  admin: "admin",
  principal: "principal",
  teacher: "teacher",
  librarian: "librarian",
  parent: "parent",
  staff: "staff",
};

/** Priority order for selecting the "default" active role. */
const ROLE_PRIORITY: UserRole[] = [
  "admin",
  "principal",
  "teacher",
  "librarian",
  "parent",
  "staff",
];

function mapRole(raw: string): UserRole {
  return ROLE_MAP[raw.toLowerCase()] ?? "staff";
}

/** Map and deduplicate all backend roles. */
function resolveAllRoles(roles: { role: string }[]): UserRole[] {
  const mapped = roles.map((r) => mapRole(r.role));
  const unique = [...new Set(mapped)];
  // Sort by priority so the list is consistent
  return unique.sort(
    (a, b) => ROLE_PRIORITY.indexOf(a) - ROLE_PRIORITY.indexOf(b),
  );
}

/** Pick the highest-priority role from the user's role list. */
function resolveDefaultRole(roles: { role: string }[]): UserRole {
  const allRoles = resolveAllRoles(roles);
  return allRoles[0] ?? "staff";
}

// ─── Custom Storage ───────────────────────────────────────────────────────────
// The login itself is an httpOnly cookie shared by every tab of the browser, so
// the session profile lives in localStorage too: a new tab stays signed in, and
// login/logout in one tab is mirrored to the others. Expiry is still decided by
// the cookie (see validateSession in main.tsx). Device trust is not stored here.

function stripLegacyDeviceToken(raw: string): string {
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.state && "deviceToken" in parsed.state) {
      delete parsed.state.deviceToken;
      return JSON.stringify(parsed);
    }
  } catch {
    return raw;
  }
  return raw;
}

const customStorage: StateStorage = {
  getItem: (name: string) => {
    window.localStorage.removeItem(`${name}-deviceToken`);

    const localStr = window.localStorage.getItem(name);
    if (localStr) return stripLegacyDeviceToken(localStr);

    // Migrate a session an earlier version kept in sessionStorage.
    const oldSessionStr = window.sessionStorage.getItem(name);
    if (!oldSessionStr) return null;

    const migrated = stripLegacyDeviceToken(oldSessionStr);
    window.localStorage.setItem(name, migrated);
    window.sessionStorage.removeItem(name);
    return migrated;
  },
  setItem: (name: string, value: string) => {
    window.localStorage.setItem(name, value);
  },
  removeItem: (name: string) => {
    window.localStorage.removeItem(name);
  },
};

// ─── Store ────────────────────────────────────────────────────────────────────

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      isAuthenticated: false,
      hasAcceptedPrivacy: false,

      loginSuccess(apiUser) {
        const allRoles = resolveAllRoles(apiUser.roles ?? []);
        const role = resolveDefaultRole(apiUser.roles ?? []);

        const sessionUser: SessionUser = {
          userId: apiUser.user_id,
          email: apiUser.email,
          name: `${apiUser.fname} ${apiUser.lname}`,
          role,
          roles: allRoles,
          contact_num: apiUser.contact_num,
          address: apiUser.address,
          date_of_birth: apiUser.date_of_birth,
          photo_path: apiUser.photo_path,
        };

        queryClient.clear(); // a new login must not reuse the previous session's cache
        set({
          user: sessionUser,
          isAuthenticated: true,
          hasAcceptedPrivacy: false,
        });
      },

      logout() {
        queryClient.clear(); // never show the previous user's cached tables
        set({
          user: null,
          isAuthenticated: false,
          hasAcceptedPrivacy: false,
        });
      },

      switchRole(role) {
        const { user } = get();
        if (!user) return;
        // Only allow switching to a role the user actually has
        if (!user.roles.includes(role)) return;
        set({ user: { ...user, role } });
      },

      setUser(user) {
        set({ user });
      },

      acceptPrivacy() {
        set({ hasAcceptedPrivacy: true });
      },
    }),
    {
      name: "auth-session",
      storage: createJSONStorage(() => customStorage),
      partialize: (state) => ({
        user: state.user,
        isAuthenticated: state.isAuthenticated,
        hasAcceptedPrivacy: state.hasAcceptedPrivacy,
      }),
    },
  ),
);

// Mirror login/logout/role changes made in another tab.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== "auth-session") return;
    const before = useAuthStore.getState().user?.userId;
    void Promise.resolve(useAuthStore.persist.rehydrate()).then(() => {
      // another tab logged out or switched user: drop the cached data
      if (useAuthStore.getState().user?.userId !== before) queryClient.clear();
    });
  });
}
