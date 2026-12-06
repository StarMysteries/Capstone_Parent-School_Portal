const prisma = require('../config/database');
const { clampLimit } = require("../utils/pagination");
const { queueFileDelete } = require("./jobs.service");
const { uploadFile, applyFileReplacement } = require("../utils/supabaseStorage");

const eventsService = {
  async getAllEvents({ page, limit }) {
    const skip = (parseInt(page) - 1) * clampLimit(limit);
    const take = clampLimit(limit);

    const [events, total] = await Promise.all([
      prisma.event.findMany({
        skip,
        take,
        include: {
          user: {
            select: {
              user_id: true,
              fname: true,
              lname: true
            }
          }
        },
        orderBy: {
          created_at: 'desc'
        }
      }),
      prisma.event.count()
    ]);

    return {
      events,
      pagination: {
        total,
        page: parseInt(page),
        limit: clampLimit(limit),
        totalPages: Math.ceil(total / clampLimit(limit))
      }
    };
  },

  async getEventById(eventId) {
    const event = await prisma.event.findUnique({
      where: { event_id: eventId },
      include: {
        user: {
          select: {
            user_id: true,
            fname: true,
            lname: true
          }
        }
      }
    });

    if (!event) {
      throw new Error('Event not found');
    }

    return event;
  },

  async createEvent(eventData) {
    const { event_title, event_desc, event_date, created_by, file, photo_path } = eventData;

    // Check if creator exists
    const creator = await prisma.user.findUnique({
      where: { user_id: created_by }
    });
    if (!creator) {
      throw new Error('User not found');
    }

    const resolvedPhotoPath = file
      ? await uploadFile(file, "events")
      : photo_path;

    if (!resolvedPhotoPath) {
      throw new Error("Event photo is required");
    }

    const event = await prisma.event.create({
      data: {
        event_title,
        event_desc,
        event_date: event_date ? new Date(event_date) : new Date(),
        created_by,
        photo_path: resolvedPhotoPath
      },
      include: {
        user: {
          select: {
            user_id: true,
            fname: true,
            lname: true
          }
        }
      }
    });

    return event;
  },

  async updateEvent(eventId, updateData) {
    // Check if event exists
    const existingEvent = await prisma.event.findUnique({
      where: { event_id: eventId }
    });
    if (!existingEvent) {
      throw new Error('Event not found');
    }

    const { file, ...restUpdateData } = updateData;

    if (restUpdateData.event_date) {
      restUpdateData.event_date = new Date(restUpdateData.event_date);
    }

    const event = await applyFileReplacement({
      file,
      previousFileUrl: existingEvent.photo_path,
      targetKey: "events",
      logContext: "events.service",
      persist: (newPhotoPath) =>
        prisma.event.update({
          where: { event_id: eventId },
          data: newPhotoPath
            ? { ...restUpdateData, photo_path: newPhotoPath }
            : restUpdateData,
          include: {
            user: {
              select: {
                user_id: true,
                fname: true,
                lname: true
              }
            }
          }
        }),
    });
    return event;
  },

  async deleteEvent(eventId) {
    // Check if event exists
    const existingEvent = await prisma.event.findUnique({
      where: { event_id: eventId }
    });
    if (!existingEvent) {
      throw new Error('Event not found');
    }

    await prisma.event.delete({
      where: { event_id: eventId }
    });

    // Remove the image only after the row is gone; failures are logged, not thrown.
    await queueFileDelete(existingEvent.photo_path, "events.service");

    return true;
  }
};

const { wrapService } = require("../utils/cache");

// Reads are cached (args incl. user/roles are in the key); every other method clears the cache.
module.exports = wrapService(eventsService, {
  ns: "events",
  reads: {"getAllEvents":300000,"getEventById":300000},
  pure: [],
});
