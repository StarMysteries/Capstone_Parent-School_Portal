-- Curriculums own the grade-level subject lists; every class belongs to one.
CREATE TYPE "CurriculumStatus" AS ENUM ('ACTIVE', 'INACTIVE');

CREATE TABLE "curriculums" (
    "curr_id" SERIAL NOT NULL,
    "curr_name" TEXT NOT NULL,
    "curr_startyear" INTEGER NOT NULL,
    "curr_endmonth" INTEGER,
    "curr_endyear" INTEGER,
    "curr_status" "CurriculumStatus" NOT NULL DEFAULT 'ACTIVE',

    CONSTRAINT "curriculums_pkey" PRIMARY KEY ("curr_id")
);

-- Existing subject assignments and classes move into one default curriculum.
INSERT INTO "curriculums" ("curr_name", "curr_startyear")
SELECT 'Default Curriculum', COALESCE((SELECT MIN("syear_start") FROM "class_lists"), EXTRACT(YEAR FROM CURRENT_DATE)::INTEGER)
WHERE EXISTS (SELECT 1 FROM "class_lists") OR EXISTS (SELECT 1 FROM "grade_level_subjects");

ALTER TABLE "grade_level_subjects" ADD COLUMN "curriculum" INTEGER;
ALTER TABLE "class_lists" ADD COLUMN "curriculum" INTEGER;
UPDATE "grade_level_subjects" SET "curriculum" = (SELECT MIN("curr_id") FROM "curriculums");
UPDATE "class_lists" SET "curriculum" = (SELECT MIN("curr_id") FROM "curriculums");
ALTER TABLE "grade_level_subjects" ALTER COLUMN "curriculum" SET NOT NULL;
ALTER TABLE "class_lists" ALTER COLUMN "curriculum" SET NOT NULL;

DROP INDEX IF EXISTS "grade_level_subjects_gl_id_subject_id_key";
CREATE UNIQUE INDEX "grade_level_subjects_curriculum_gl_id_subject_id_key" ON "grade_level_subjects"("curriculum", "gl_id", "subject_id");
CREATE INDEX "class_lists_curriculum_idx" ON "class_lists"("curriculum");

ALTER TABLE "grade_level_subjects" ADD CONSTRAINT "grade_level_subjects_curriculum_fkey" FOREIGN KEY ("curriculum") REFERENCES "curriculums"("curr_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "class_lists" ADD CONSTRAINT "class_lists_curriculum_fkey" FOREIGN KEY ("curriculum") REFERENCES "curriculums"("curr_id") ON DELETE RESTRICT ON UPDATE CASCADE;
