-- CreateTable
CREATE TABLE "grade_audit_logs" (
    "audit_id" SERIAL NOT NULL,
    "srecord_id" INTEGER NOT NULL,
    "student_id" INTEGER NOT NULL,
    "changed_by" INTEGER,
    "source" TEXT NOT NULL,
    "old_values" JSONB NOT NULL,
    "new_values" JSONB NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "grade_audit_logs_pkey" PRIMARY KEY ("audit_id")
);

-- CreateIndex
CREATE INDEX "grade_audit_logs_srecord_id_student_id_created_at_idx" ON "grade_audit_logs"("srecord_id", "student_id", "created_at");

-- CreateIndex
CREATE INDEX "grade_audit_logs_changed_by_idx" ON "grade_audit_logs"("changed_by");

-- AddForeignKey
ALTER TABLE "grade_audit_logs" ADD CONSTRAINT "grade_audit_logs_changed_by_fkey" FOREIGN KEY ("changed_by") REFERENCES "users"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;
