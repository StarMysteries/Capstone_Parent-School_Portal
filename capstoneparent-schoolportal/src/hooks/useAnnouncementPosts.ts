import { useQuery } from "@tanstack/react-query"
import type { AnnouncementPostItem } from "@/components/staff/AnnouncementPostFeed"
import type { AnnouncementCategory } from "@/lib/announcementPosts"
import { getAnnouncements } from "@/lib/api/announcementsApi"
import { REFERENCE_STALE_MS } from "@/lib/queryClient"
import { schoolKeys, useUserScope } from "@/lib/queryKeys.school"
import { getBackendType, useAnnouncementStore } from "@/lib/store/announcementStore"
import { useQueryErrorFeedback } from "@/lib/useQueryErrorFeedback"

const EMPTY: AnnouncementPostItem[] = []

export const useAnnouncementPosts = (category: AnnouncementCategory) => {
  const createPost = useAnnouncementStore((state) => state.createPost)
  const updatePost = useAnnouncementStore((state) => state.updatePost)
  // Role in the key: staff-only posts must never be served from a parent's cache.
  const scope = useUserScope()

  const query = useQuery({
    queryKey: schoolKeys.announcements.list({ category, limit: 50, scope }),
    queryFn: async () =>
      (await getAnnouncements({ limit: 50, type: getBackendType(category) })).data || EMPTY,
    staleTime: REFERENCE_STALE_MS,
  })
  useQueryErrorFeedback(query.error, "Failed to load announcements.")

  return {
    posts: query.data ?? EMPTY,
    createPost,
    updatePost,
    reload: () => query.refetch(),
    isLoading: query.isFetching,
  }
}
