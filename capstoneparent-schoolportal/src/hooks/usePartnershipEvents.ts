import { useCallback, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createEvent as createEventRequest,
  deleteEvent as deleteEventRequest,
  getEvents,
  updateEvent as updateEventRequest,
} from "@/lib/api/eventsApi";
import type { PartnershipEventItem } from "@/lib/partnershipEvents";
import { mapBackendEventToPartnershipEvent } from "@/lib/partnershipEvents";
import { REFERENCE_STALE_MS } from "@/lib/queryClient";
import { schoolKeys } from "@/lib/queryKeys.school";
import { useQueryErrorFeedback } from "@/lib/useQueryErrorFeedback";

const toIsoDate = (value?: string) => {
  const candidate = value?.trim();
  if (!candidate) {
    return undefined;
  }

  const parsed = new Date(candidate);
  if (Number.isNaN(parsed.getTime())) {
    return undefined;
  }

  return parsed.toISOString().slice(0, 10);
};

const EMPTY: PartnershipEventItem[] = [];

export const usePartnershipEvents = () => {
  const queryClient = useQueryClient();
  const [isDeleting, setIsDeleting] = useState(false);

  const query = useQuery({
    queryKey: schoolKeys.events.list({ limit: 100 }),
    queryFn: async () => {
      const response = await getEvents({ limit: 100 });
      return response.data.map(mapBackendEventToPartnershipEvent);
    },
    staleTime: REFERENCE_STALE_MS,
  });
  useQueryErrorFeedback(query.error, "Failed to load partnership events.");
  const events = query.data ?? EMPTY;
  const isLoading = query.isPending;

  // Every event write marks all event lists stale.
  const invalidateEvents = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ["events"] }),
    [queryClient],
  );
  const reload = useCallback(async () => {
    await invalidateEvents();
  }, [invalidateEvents]);

  const addEvent = useCallback(
    async (event: Omit<PartnershipEventItem, "id" | "slug">) => {
      const response = await createEventRequest({
        event_title: event.title.trim(),
        event_desc: event.description.trim(),
        ...(event.imageFile
          ? { asset: event.imageFile }
          : event.imageUrl.trim()
            ? { photo_path: event.imageUrl.trim() }
            : {}),
      });

      const createdEvent = mapBackendEventToPartnershipEvent(response.data);
      await invalidateEvents();
      return createdEvent;
    },
    [invalidateEvents],
  );

  const updateEvent = useCallback(
    async (id: number, updates: Partial<PartnershipEventItem>) => {
      const payload: {
        event_title?: string;
        event_desc?: string;
        event_date?: string;
        photo_path?: string;
        asset?: File;
      } = {};

      if (updates.title !== undefined) {
        payload.event_title = updates.title.trim();
      }
      if (updates.description !== undefined) {
        payload.event_desc = updates.description.trim();
      }
      if (updates.eventDate !== undefined) {
        const isoDate = toIsoDate(updates.eventDate);
        if (isoDate) {
          payload.event_date = isoDate;
        }
      }
      if (updates.imageUrl !== undefined) {
        payload.photo_path = updates.imageUrl.trim();
      }
      if (updates.imageFile !== undefined) {
        payload.asset = updates.imageFile;
        if (updates.imageFile) {
          delete payload.photo_path;
        }
      }

      const response = await updateEventRequest(id, payload);
      const normalizedEvent = mapBackendEventToPartnershipEvent(response.data);
      await invalidateEvents();
      return normalizedEvent;
    },
    [invalidateEvents],
  );

  const deleteEvent = useCallback(async (id: number) => {
    setIsDeleting(true);
    try {
      await deleteEventRequest(id);
      await invalidateEvents();
    } finally {
      setIsDeleting(false);
    }
  }, [invalidateEvents]);

  return {
    events,
    isLoading,
    isDeleting,
    reload,
    addEvent,
    updateEvent,
    deleteEvent,
  };
};
