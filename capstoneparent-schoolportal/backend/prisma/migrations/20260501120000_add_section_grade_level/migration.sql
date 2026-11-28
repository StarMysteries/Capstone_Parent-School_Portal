-- Tie sections to a grade level (expand + backfill + constrain).
--
-- Rollback (manual):
--   DROP INDEX "sections_section_name_legacy_key";
--   DROP INDEX "sections_gl_id_section_name_key";
--   ALTER TABLE "sections" DROP CONSTRAINT "sections_gl_id_fkey";
--   ALTER TABLE "sections" DROP COLUMN "gl_id";
--   CREATE UNIQUE INDEX "sections_section_name_key" ON "sections"("section_name");
--   (the last statement fails if the same name now exists under several grades)

-- AlterTable: nullable so existing rows stay valid
ALTER TABLE "sections" ADD COLUMN "gl_id" INTEGER;

-- AddForeignKey
ALTER TABLE "sections" ADD CONSTRAINT "sections_gl_id_fkey" FOREIGN KEY ("gl_id") REFERENCES "grade_levels"("gl_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill: only sections used by exactly one grade level are assigned.
-- Sections used by several grade levels, or by none, stay NULL (no guessing,
-- no row splitting). They must be resolved by an administrator.
UPDATE "sections" s
SET "gl_id" = u."gl_id"
FROM (
    SELECT "section_id", MIN("gl_id") AS "gl_id"
    FROM "class_lists"
    GROUP BY "section_id"
    HAVING COUNT(DISTINCT "gl_id") = 1
) u
WHERE s."section_id" = u."section_id";

-- To list ambiguous rows (used by more than one grade level) after migrating:
--   SELECT s.section_id, s.section_name, array_agg(DISTINCT c.gl_id) AS grade_levels
--   FROM sections s JOIN class_lists c ON c.section_id = s.section_id
--   GROUP BY s.section_id, s.section_name
--   HAVING COUNT(DISTINCT c.gl_id) > 1;
-- To list unused rows (no class yet): SELECT * FROM sections WHERE gl_id IS NULL
--   AND section_id NOT IN (SELECT section_id FROM class_lists);

-- Replace the global name uniqueness with per-grade uniqueness
DROP INDEX "sections_section_name_key";

-- CreateIndex
CREATE UNIQUE INDEX "sections_gl_id_section_name_key" ON "sections"("gl_id", "section_name");

-- Manual partial index (not expressible in schema.prisma; keep it when running
-- `prisma migrate dev`, Prisma will report it as drift): Postgres treats NULLs as
-- distinct, so this preserves the old name uniqueness for legacy rows without a grade.
CREATE UNIQUE INDEX "sections_section_name_legacy_key" ON "sections"("section_name") WHERE "gl_id" IS NULL;
