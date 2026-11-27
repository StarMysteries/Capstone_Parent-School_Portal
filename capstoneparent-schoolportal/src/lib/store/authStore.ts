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
  deviceToken: string | null;
  isAuthenticated: boolean;

  // ── Actions ──────────────────────────────────────────────────────────────

  loginSuccess: (apiUser: AuthUser, newDeviceToken?: string) => void;

  /** Clears session but preserves deviceToken so OTP is skipped next login. */
  logout: () => void;

  /** Switch active role (only to a role the user actually has). */
  switchRole: (role: UserRole) => void;

  setDeviceToken: (token: string) => void;
  clearDeviceToken: () => void;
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
// We use sessionStorage for the user session (so tabs can have independent logins),
// but we keep deviceToken in localStorage (so device trust is shared across tabs).

const customStorage: StateStorage = {
  getItem: (name: string) => {
    const sessionStr = window.sessionStorage.getItem(name);
    const localDeviceToken = window.localStorage.getItem(`${name}-deviceToken`);

    let stateObj: any = null;

    if (sessionStr) {
      stateObj = JSON.parse(sessionStr);
    } else {
      // Migrate from old local storage if it exists (for seamless update)
      const oldLocalStr = window.localStorage.getItem(name);
      if (oldLocalStr) {
        stateObj = JSON.parse(oldLocalStr);
        window.sessionStorage.setItem(name, oldLocalStr);
        window.localStorage.removeItem(name);
      }
    }

    if (!stateObj) {
      if (localDeviceToken) {
        return JSON.stringify({ state: { deviceToken: JSON.parse(localDeviceToken) }, version: 0 });
      }
      return null;
    }

    if (localDeviceToken && stateObj.state) {
      stateObj.state.deviceToken = JSON.parse(localDeviceToken);
    }

    return JSON.stringify(stateObj);
  },
  setItem: (name: string, value: string) => {
    const parsed = JSON.parse(value);
    const deviceToken = parsed.state?.deviceToken;

    if (deviceToken !== undefined && deviceToken !== null) {
      window.localStorage.setItem(`${name}-deviceToken`, JSON.stringify(deviceToken));
    } else if (deviceToken === null) {
      window.localStorage.removeItem(`${name}-deviceToken`);
    }

    window.sessionStorage.setItem(name, value);
  },
  removeItem: (name: string) => {
    window.sessionStorage.removeItem(name);
    // Note: We don't remove deviceToken from localStorage on logout 
    // because deviceToken indicates the device itself is trusted.
  },
};

// ─── Store ────────────────────────────────────────────────────────────────────

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      deviceToken: null,
      isAuthenticated: false,
      hasAcceptedPrivacy: false,

      loginSuccess(apiUser, newDeviceToken) {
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

        set((prev) => ({
          user: sessionUser,
          deviceToken: newDeviceToken ?? prev.deviceToken,
          isAuthenticated: true,
          hasAcceptedPrivacy: false,
        }));
      },

      logout() {
        set((prev) => ({
          user: null,
          isAuthenticated: false,
          deviceToken: prev.deviceToken,
          hasAcceptedPrivacy: false,
        }));
      },

      switchRole(role) {
        const { user } = get();
        if (!user) return;
        // Only allow switching to a role the user actually has
        if (!user.roles.includes(role)) return;
        set({ user: { ...user, role } });
      },

      setDeviceToken(token) {
        set({ deviceToken: token });
      },

      clearDeviceToken() {
        set({ deviceToken: null });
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
        deviceToken: state.deviceToken,
        isAuthenticated: state.isAuthenticated,
        hasAcceptedPrivacy: state.hasAcceptedPrivacy,
      }),
    },
  ),
);
