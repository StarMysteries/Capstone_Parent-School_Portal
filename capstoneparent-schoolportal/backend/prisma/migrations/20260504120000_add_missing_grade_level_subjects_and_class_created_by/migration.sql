-- Adds objects that exist in schema.prisma but were never migrated:
-- the grade_level_subjects table and class_lists.created_by.
-- Every statement is idempotent so it is safe on databases where these
-- objects were already created outside the migration history.

-- AlterTable
ALTER TABLE "class_lists" ADD COLUMN IF NOT EXISTS "created_by" INTEGER;

-- CreateTable
CREATE TABLE IF NOT EXISTS "grade_level_subjects" (
    "gls_id" SERIAL NOT NULL,
    "gl_id" INTEGER NOT NULL,
    "subject_id" INTEGER NOT NULL,

    CONSTRAINT "grade_level_subjects_pkey" PRIMARY KEY ("gls_id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "grade_level_subjects_gl_id_subject_id_key" ON "grade_level_subjects"("gl_id", "subject_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "class_lists_created_by_idx" ON "class_lists"("created_by");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'class_lists_created_by_fkey') THEN
    ALTER TABLE "class_lists" ADD CONSTRAINT "class_lists_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'grade_level_subjects_gl_id_fkey') THEN
    ALTER TABLE "grade_level_subjects" ADD CONSTRAINT "grade_level_subjects_gl_id_fkey" FOREIGN KEY ("gl_id") REFERENCES "grade_levels"("gl_id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'grade_level_subjects_subject_id_fkey') THEN
    ALTER TABLE "grade_level_subjects" ADD CONSTRAINT "grade_level_subjects_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("subject_id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
