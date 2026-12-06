-- Categories are retired by tagging them Inactive instead of deleting them.
CREATE TYPE "CategoryStatus" AS ENUM ('ACTIVE', 'INACTIVE');
ALTER TABLE "categories" ADD COLUMN "status" "CategoryStatus" NOT NULL DEFAULT 'ACTIVE';
