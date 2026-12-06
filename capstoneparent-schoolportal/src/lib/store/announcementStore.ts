import { create } from "zustand";
import { queryClient } from "../queryClient";
import { useApiFeedbackStore } from "./apiFeedbackStore";
import {
  createAnnouncement,
  updateAnnouncement,
} from "@/lib/api/announcementsApi";
import type { AnnouncementCategory } from "@/lib/announcementPosts";


type CreateAnnouncementInput = {
  title: string;
  content: string;
  category: AnnouncementCategory;
  files?: Array<{ id: string; name: string; file: File }>;
};

type UpdateAnnouncementInput = {
  announcementId: number;
  title: string;
  content: string;
  category: AnnouncementCategory;
  files?: Array<{ id: string; name: string; file: File }>;
  replaceAttachments?: boolean;
  removeFileIds?: number[];
};

export const getBackendType = (
  category: AnnouncementCategory,
): "General" | "Staff_only" | "Memorandum" => {
  switch (category) {
    case "general":
      return "General";
    case "staffs":
      return "Staff_only";
    case "memorandum":
      return "Memorandum";
    default:
      return "General";
  }
};

const getErrorMessage = (
  error: unknown,
  fallback: string,
): string => {
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }

  return fallback;
};

interface AnnouncementStore {
  viewCategory: AnnouncementCategory;
  setViewCategory: (category: AnnouncementCategory) => void;
  createPost: (data: CreateAnnouncementInput) => Promise<void>;
  updatePost: (data: UpdateAnnouncementInput) => Promise<void>;
}

// Reads live in useAnnouncementPosts (useQuery); every write marks all announcement lists stale.
const invalidateAnnouncements = () =>
  queryClient.invalidateQueries({ queryKey: ["announcements"] });

export const useAnnouncementStore = create<AnnouncementStore>((set) => ({
  viewCategory: "general",

  setViewCategory: (category) => set({ viewCategory: category }),

  createPost: async (data) => {
    try {
      await createAnnouncement({
        announcement_title: data.title,
        announcement_desc: data.content,
        announcement_type: getBackendType(data.category),
        attachments: (data.files || []).map((file) => file.file),
      });

      await invalidateAnnouncements();
    } catch (error) {
      useApiFeedbackStore.getState().showError(
        getErrorMessage(error, "Failed to create announcement.")
      );
      throw error;
    }
  },

  updatePost: async (data) => {
    try {
      await updateAnnouncement(data.announcementId, {
        announcement_title: data.title,
        announcement_desc: data.content,
        announcement_type: getBackendType(data.category),
        replace_attachments: data.replaceAttachments,
        remove_file_ids: data.removeFileIds,
        ...(data.files?.length
          ? { attachments: data.files.map((file) => file.file) }
          : {}),
      });

      await invalidateAnnouncements();
    } catch (error) {
      useApiFeedbackStore.getState().showError(
        getErrorMessage(error, "Failed to update announcement.")
      );
      throw error;
    }
  },
}));
