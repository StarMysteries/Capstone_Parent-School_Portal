-- Third parent verification state plus the documents the reviewer flagged.
ALTER TYPE "RegistrationStatus" ADD VALUE IF NOT EXISTS 'NEEDS_REVISION';
ALTER TABLE "parent_registrations" ADD COLUMN "missing_documents" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- Compound indexes for class / subject / teacher lookups.
CREATE INDEX "class_list_students_student_id_clist_id_idx" ON "class_list_students"("student_id", "clist_id");
CREATE INDEX "grade_level_subjects_subject_id_gl_id_idx" ON "grade_level_subjects"("subject_id", "gl_id");
CREATE INDEX "subject_records_subject_teacher_subject_id_idx" ON "subject_records"("subject_teacher", "subject_id");
CREATE INDEX "class_list_subject_records_clist_id_srecord_id_idx" ON "class_list_subject_records"("clist_id", "srecord_id");
CREATE INDEX "class_lists_syear_start_idx" ON "class_lists"("syear_start");
