-- Subject scheduling: a subject record has an optional time range plus the weekdays it meets.
CREATE TYPE "DayOfWeek" AS ENUM ('M', 'T', 'W', 'TH', 'F', 'S');

ALTER TABLE "subject_records" ALTER COLUMN "time_start" DROP NOT NULL;
ALTER TABLE "subject_records" ALTER COLUMN "time_end" DROP NOT NULL;
-- Existing times were placeholder defaults with no days; a schedule is only valid with all fields.
UPDATE "subject_records" SET "time_start" = NULL, "time_end" = NULL;

CREATE TABLE "subject_days" (
    "subday_id" SERIAL NOT NULL,
    "srecord_id" INTEGER NOT NULL,
    "days_of_week" "DayOfWeek" NOT NULL,

    CONSTRAINT "subject_days_pkey" PRIMARY KEY ("subday_id")
);

CREATE UNIQUE INDEX "subject_days_srecord_id_days_of_week_key" ON "subject_days"("srecord_id", "days_of_week");

ALTER TABLE "subject_days" ADD CONSTRAINT "subject_days_srecord_id_fkey" FOREIGN KEY ("srecord_id") REFERENCES "subject_records"("srecord_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The uploaded class schedule picture is replaced by the subject schedule.
ALTER TABLE "class_lists" DROP COLUMN "class_sched";
