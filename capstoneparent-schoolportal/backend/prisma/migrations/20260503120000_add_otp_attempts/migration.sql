-- AlterTable
ALTER TABLE "user_otp_codes" ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0;
