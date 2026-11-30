-- LRN is now unique per school year, so the same learner can have one record each year.
DROP INDEX IF EXISTS "students_lrn_number_key";

CREATE UNIQUE INDEX "students_lrn_number_syear_start_syear_end_key" ON "students"("lrn_number", "syear_start", "syear_end");

CREATE INDEX "students_lrn_number_idx" ON "students"("lrn_number");
