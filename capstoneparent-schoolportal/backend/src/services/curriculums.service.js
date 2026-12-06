const prisma = require("../config/database");
const { findOrThrow } = require("../utils/findOrThrow");
const { assertEndReached } = require("../utils/curriculumRules");
const { withNameLock } = require("../utils/nameLock");

const NAME_LOCK = 7001;

const httpError = (status, message) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

const IN_USE_MESSAGE = "This curriculum is used by a class and can no longer be edited or deleted";

const include = {
  grade_level_subjects: {
    include: { subject: true },
    orderBy: [{ gl_id: "asc" }, { subject: { name: "asc" } }],
  },
  _count: { select: { class_lists: true } },
};

const withUsage = ({ _count, ...curriculum }) => ({
  ...curriculum,
  classes_using: _count.class_lists,
});

// Names are stored UPPERCASE for uniformity and compared case-insensitively.
const normalizeName = (name) => String(name ?? "").trim().replace(/\s+/g, " ").toUpperCase();

const assertNameAvailable = async (db, name, excludeId) => {
  const duplicate = await db.curriculum.findFirst({
    where: {
      curr_name: { equals: name, mode: "insensitive" },
      ...(excludeId ? { NOT: { curr_id: excludeId } } : {}),
    },
    select: { curr_id: true },
  });
  if (duplicate) throw httpError(409, "A curriculum with this name already exists");
};

const parseYear = (value, label) => {
  const year = Number(value);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw httpError(400, `${label} must be a year between 2000 and 2100`);
  }
  return year;
};

const loadForEdit = async (id) =>
  findOrThrow(
    () => prisma.curriculum.findUnique({ where: { curr_id: id }, include }),
    "Curriculum not found",
  );

const loadEditable = async (id) => {
  const curriculum = await loadForEdit(id);
  if (curriculum._count.class_lists > 0) throw httpError(400, IN_USE_MESSAGE);
  return curriculum;
};

const curriculumsService = {
  async list() {
    const rows = await prisma.curriculum.findMany({
      include,
      orderBy: [{ curr_name: "asc" }, { curr_id: "asc" }],
    });
    return rows.map(withUsage);
  },

  async create({ curr_name, curr_startyear }) {
    const name = normalizeName(curr_name);
    if (!name) throw httpError(400, "Curriculum name is required");
    const startYear = parseYear(curr_startyear, "Starting year");
    const created = await withNameLock(prisma, NAME_LOCK, async (tx) => {
      await assertNameAvailable(tx, name);
      return tx.curriculum.create({
        data: { curr_name: name, curr_startyear: startYear },
        include,
      });
    });
    return withUsage(created);
  },

  async update(id, body) {
    const current = await loadForEdit(id);
    const inUse = current._count.class_lists > 0;
    const data = {};

    if (body.curr_name !== undefined || body.curr_startyear !== undefined) {
      if (inUse) throw httpError(400, IN_USE_MESSAGE);
      if (body.curr_name !== undefined) {
        data.curr_name = normalizeName(body.curr_name);
        if (!data.curr_name) throw httpError(400, "Curriculum name is required");
      }
      if (body.curr_startyear !== undefined) {
        data.curr_startyear = parseYear(body.curr_startyear, "Starting year");
      }
    }
    if (body.curr_endmonth !== undefined) {
      const month = body.curr_endmonth === null ? null : Number(body.curr_endmonth);
      if (month !== null && (!Number.isInteger(month) || month < 1 || month > 12)) {
        throw httpError(400, "End month must be between 1 and 12");
      }
      data.curr_endmonth = month;
    }
    if (body.curr_endyear !== undefined) {
      data.curr_endyear =
        body.curr_endyear === null ? null : parseYear(body.curr_endyear, "End year");
    }
    if (body.curr_status !== undefined) {
      if (!["ACTIVE", "INACTIVE"].includes(body.curr_status)) {
        throw httpError(400, "Status must be Active or Inactive");
      }
      data.curr_status = body.curr_status;
    }

    const next = { ...current, ...data };
    if ((next.curr_endmonth == null) !== (next.curr_endyear == null)) {
      throw httpError(400, "End month and end year must be set together");
    }
    if (next.curr_endyear != null && next.curr_endyear < next.curr_startyear) {
      throw httpError(400, "End year cannot be earlier than the starting year");
    }
    if (next.curr_status === "INACTIVE") assertEndReached(next);

    const updated = await withNameLock(prisma, NAME_LOCK, async (tx) => {
      if (data.curr_name !== undefined) await assertNameAvailable(tx, data.curr_name, id);
      return tx.curriculum.update({ where: { curr_id: id }, data, include });
    });
    return withUsage(updated);
  },

  async remove(id) {
    await loadEditable(id);
    await prisma.curriculum.delete({ where: { curr_id: id } });
    return true;
  },

  async assignSubject(id, gradeLevelId, subjectId) {
    await loadEditable(id);
    await findOrThrow(
      () => prisma.gradeLevel.findUnique({ where: { gl_id: gradeLevelId } }),
      "Grade level not found",
    );
    await findOrThrow(
      () => prisma.subject.findFirst({ where: { subject_id: subjectId, deleted_at: null } }),
      "Subject not found",
    );
    return prisma.gradeLevelSubject.create({
      data: { curriculum: id, gl_id: gradeLevelId, subject_id: subjectId },
      include: { subject: true },
    });
  },

  async removeSubject(id, gradeLevelId, subjectId) {
    await loadEditable(id);
    await findOrThrow(
      () =>
        prisma.gradeLevelSubject.findUnique({
          where: {
            curriculum_gl_id_subject_id: { curriculum: id, gl_id: gradeLevelId, subject_id: subjectId },
          },
        }),
      "Subject assignment not found",
    );
    await prisma.gradeLevelSubject.delete({
      where: {
        curriculum_gl_id_subject_id: { curriculum: id, gl_id: gradeLevelId, subject_id: subjectId },
      },
    });
    return true;
  },
};

const { wrapService } = require("../utils/cache");

// Reads are cached (args incl. user/roles are in the key); every other method clears the cache.
module.exports = wrapService(curriculumsService, {
  ns: "curriculums",
  reads: {"list":60000},
  pure: [],
});
