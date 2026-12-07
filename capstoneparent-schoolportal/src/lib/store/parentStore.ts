import { create } from "zustand";
import { queryClient } from "../queryClient";
import { useAuthStore } from "./authStore";
import { schoolKeys } from "../queryKeys.school";
import { parentsApi, type ParentChild, type ParentRegistrationEntry } from "../api/parentsApi";

// User id + role in the key so cached children/registrations never cross users.
const parentScope = () => {
  const user = useAuthStore.getState().user;
  return { userId: user?.userId ?? null, role: user?.role ?? null };
};

// Writes mark every parent query stale so the next fetch hits the server.
const currentUserId = () => useAuthStore.getState().user?.userId ?? null;

const invalidateParent = () => queryClient.invalidateQueries({ queryKey: ["parent"] });

interface ParentState {
  children: ParentChild[];
  registrations: ParentRegistrationEntry[];
  activeChild: ParentChild | null;
  loading: boolean;
  error: string | null;

  // Actions
  fetchChildren: () => Promise<void>;
  fetchMyRegistrations: () => Promise<void>;
  setActiveChild: (child: ParentChild | null) => void;
  submitRegistration: (data: FormData) => Promise<void>;
  resubmitRegistration: (prId: number, data: FormData) => Promise<void>;
}

export const useParentStore = create<ParentState>((set, get) => ({
  children: [],
  registrations: [],
  activeChild: null,
  loading: false,
  error: null,

  fetchChildren: async () => {
    const uid = currentUserId();
    set({ loading: true, error: null });
    try {
      // Fetch verified children and all registration history in parallel
      const [childrenRes, registrationsRes] = await Promise.allSettled([
        queryClient.fetchQuery({
          queryKey: schoolKeys.parent.children(parentScope()),
          queryFn: () => parentsApi.getMyChildren(),
        }),
        queryClient.fetchQuery({
          queryKey: [...schoolKeys.parent.all(parentScope()), "registrations"],
          queryFn: () => parentsApi.getMyRegistrations(),
        }),
      ]);

      // User switched mid-flight: drop the late response instead of leaking it.
      if (currentUserId() !== uid) return;

      // Only overwrite a list when its request succeeded; a failure keeps the last good data.
      const patch: Partial<ParentState> = {};
      if (childrenRes.status === "fulfilled") patch.children = childrenRes.value.data;
      if (registrationsRes.status === "fulfilled") patch.registrations = registrationsRes.value.data;
      const failed = [childrenRes, registrationsRes].find((r) => r.status === "rejected");
      if (failed?.status === "rejected") {
        patch.error = (failed.reason as Error)?.message || "Failed to fetch data";
      }
      set(patch);

      const children = get().children;
      // If there's only one verified child, set it as active by default
      if (children.length === 1 && !get().activeChild) {
        set({ activeChild: children[0] });
      }
    } catch (err) {
      if (currentUserId() === uid) set({ error: (err as Error).message || "Failed to fetch data" });
    } finally {
      if (currentUserId() === uid) set({ loading: false });
    }
  },

  fetchMyRegistrations: async () => {
    const uid = currentUserId();
    try {
      // staleTime 0: document links are signed URLs, so always take the freshest.
      const res = await queryClient.fetchQuery({
        queryKey: [...schoolKeys.parent.all(parentScope()), "registrations"],
        queryFn: () => parentsApi.getMyRegistrations(),
        staleTime: 0,
      });
      if (currentUserId() === uid) set({ registrations: res.data });
    } catch (err) {
      set({ error: (err as Error).message || "Failed to fetch registrations" });
    }
  },

  setActiveChild: (child) => {
    set({ activeChild: child });
  },

  submitRegistration: async (data: FormData) => {
    set({ loading: true, error: null });
    try {
      await parentsApi.submitRegistration(data);
      await invalidateParent();
      await get().fetchChildren();
    } catch (err) {
      set({ error: (err as Error).message || "Failed to submit registration" });
      throw err;
    } finally {
      set({ loading: false });
    }
  },

  resubmitRegistration: async (prId: number, data: FormData) => {
    set({ loading: true, error: null });
    try {
      await parentsApi.resubmitRegistration(prId, data);
      await invalidateParent();
      await get().fetchChildren();
    } catch (err) {
      set({ error: (err as Error).message || "Failed to resubmit registration" });
      throw err;
    } finally {
      set({ loading: false });
    }
  },
}));

// Drop the previous user's children/registrations whenever the signed-in user changes.
useAuthStore.subscribe((state, prev) => {
  if (state.user?.userId !== prev.user?.userId) {
    useParentStore.setState({ children: [], registrations: [], activeChild: null, loading: false, error: null });
  }
});
