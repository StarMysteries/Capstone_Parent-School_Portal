-- Indexes for filtered/sorted table columns and FK lookups.
CREATE INDEX IF NOT EXISTS "users_account_status_idx" ON "users"("account_status");
CREATE INDEX IF NOT EXISTS "users_created_at_idx" ON "users"("created_at");
CREATE INDEX IF NOT EXISTS "user_otp_codes_user_id_idx" ON "user_otp_codes"("user_id");
CREATE INDEX IF NOT EXISTS "user_trusted_devices_user_id_idx" ON "user_trusted_devices"("user_id");
CREATE INDEX IF NOT EXISTS "user_password_reset_tokens_user_id_idx" ON "user_password_reset_tokens"("user_id");
CREATE INDEX IF NOT EXISTS "announcements_created_at_idx" ON "announcements"("created_at");
CREATE INDEX IF NOT EXISTS "announcements_announcement_type_created_at_idx" ON "announcements"("announcement_type", "created_at");
CREATE INDEX IF NOT EXISTS "students_gl_id_idx" ON "students"("gl_id");
CREATE INDEX IF NOT EXISTS "students_syear_start_idx" ON "students"("syear_start");
CREATE INDEX IF NOT EXISTS "parent_registrations_status_submitted_at_idx" ON "parent_registrations"("status", "submitted_at");
CREATE INDEX IF NOT EXISTS "grade_level_subjects_gl_id_idx" ON "grade_level_subjects"("gl_id");
CREATE INDEX IF NOT EXISTS "learning_materials_gl_id_idx" ON "learning_materials"("gl_id");
CREATE INDEX IF NOT EXISTS "material_copies_status_idx" ON "material_copies"("status");
CREATE INDEX IF NOT EXISTS "material_borrow_records_borrowed_at_idx" ON "material_borrow_records"("borrowed_at");
