const prisma = require("../config/database");
const { findOrThrow } = require("../utils/findOrThrow");

const normalizeSubjectName = (name) => String(name ?? "").trim().replace(/\s+/g, " ");

const buildSubjectInclude = () => ({
  grade_levels: {
    include: {
      grade_level: true,
    },
    orderBy: {
      grade_level: {
        gl_id: "asc",
      },
    },
  },
});

const isSubjectIdSequenceConflict = (error) =>
  error?.code === "P2002" &&
  Array.isArray(error?.meta?.target) &&
  error.meta.target.includes("subject_id");

const syncSubjectIdSequence = async () => {
  const sequenceRows = await prisma.$queryRaw`
    SELECT pg_get_serial_sequence('"subjects"', 'subject_id') AS sequence_name
  `;

  const sequenceName = sequenceRows?.[0]?.sequence_name;
  if (!sequenceName) {
    return;
  }

  const maxIdRows = await prisma.$queryRaw`
    SELECT COALESCE(MAX(subject_id), 0) AS max_id
    FROM "subjects"
  `;

  const maxId = Number(maxIdRows?.[0]?.max_id ?? 0);
  await prisma.$executeRawUnsafe(
    `SELECT setval('${sequenceName}', ${maxId}, true)`,
  );
};

const predefinedSubjectsService = {
  async getAllSubjects() {
    return prisma.subject.findMany({
      where: {
        deleted_at: null,
      },
      include: buildSubjectInclude(),
      orderBy: { name: "asc" },
    });
  },

  async createSubject(name) {
    const normalizedName = normalizeSubjectName(name);
    if (!normalizedName) {
      throw new Error("Subject name is required");
    }

    const existingSubject = await prisma.subject.findFirst({
      where: { name: normalizedName },
      include: buildSubjectInclude(),
    });

    if (existingSubject?.deleted_at) {
      throw new Error("Subject is in the archives. Please restore it from the archives tab.");
    }

    if (existingSubject) {
      throw new Error("Subject name already exists");
    }

    try {
      return await prisma.subject.create({
        data: { name: normalizedName },
        include: buildSubjectInclude(),
      });
    } catch (error) {
      if (!isSubjectIdSequenceConflict(error)) {
        throw error;
      }

      await syncSubjectIdSequence();

      return prisma.subject.create({
        data: { name: normalizedName },
        include: buildSubjectInclude(),
      });
    }
  },

  async archiveSubject(subjectId) {
    const subject = await findOrThrow(
      () => prisma.subject.findUnique({ where: { subject_id: subjectId } }),
      "Subject not found",
    );

    if (subject.deleted_at) {
      throw new Error("Subject not found");
    }

    if (await prisma.gradeLevelSubject.count({ where: { subject_id: subjectId } })) {
      throw new Error("Subject is assigned to a curriculum and cannot be archived");
    }

    // Always perform soft delete (archive)
    await prisma.subject.update({
      where: { subject_id: subjectId },
      data: { deleted_at: new Date() },
    });

    return true;
  },

  async getArchivedSubjects() {
    return prisma.subject.findMany({
      where: {
        deleted_at: { not: null },
      },
      include: buildSubjectInclude(),
      orderBy: { name: "asc" },
    });
  },

  async unarchiveSubject(subjectId) {
    const subject = await findOrThrow(
      () => prisma.subject.findUnique({ where: { subject_id: subjectId } }),
      "Subject not found",
    );

    if (!subject.deleted_at) {
      throw new Error("Subject is not archived");
    }

    return prisma.subject.update({
      where: { subject_id: subjectId },
      data: { deleted_at: null },
      include: buildSubjectInclude(),
    });
  },
};

const { wrapService } = require("../utils/cache");

// Reads are cached (args incl. user/roles are in the key); every other method clears the cache.
module.exports = wrapService(predefinedSubjectsService, {
  ns: "predefined-subjects",
  reads: {"getAllSubjects":600000,"getArchivedSubjects":600000},
  pure: [],
});
