import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { StateStorage } from "zustand/middleware";
import type { AuthUser } from "../api";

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
// Session lives in sessionStorage so tabs can have independent logins.
// Device trust is an httpOnly cookie, not part of this store.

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

    const sessionStr = window.sessionStorage.getItem(name);
    if (sessionStr) return stripLegacyDeviceToken(sessionStr);

    // Migrate from old local storage if it exists (for seamless update)
    const oldLocalStr = window.localStorage.getItem(name);
    if (!oldLocalStr) return null;

    const migrated = stripLegacyDeviceToken(oldLocalStr);
    window.sessionStorage.setItem(name, migrated);
    window.localStorage.removeItem(name);
    return migrated;
  },
  setItem: (name: string, value: string) => {
    window.sessionStorage.setItem(name, value);
  },
  removeItem: (name: string) => {
    window.sessionStorage.removeItem(name);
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

        set({
          user: sessionUser,
          isAuthenticated: true,
          hasAcceptedPrivacy: false,
        });
      },

      logout() {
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
