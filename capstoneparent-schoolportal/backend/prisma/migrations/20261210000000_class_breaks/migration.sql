-- Recess and lunch breaks per class (Monday-Friday); not subjects.
CREATE TYPE "BreakKind" AS ENUM ('RECESS', 'LUNCH');

CREATE TABLE "class_breaks" (
    "break_id" SERIAL NOT NULL,
    "clist_id" INTEGER NOT NULL,
    "kind" "BreakKind" NOT NULL,
    "time_start" TIME(6) NOT NULL,
    "time_end" TIME(6) NOT NULL,

    CONSTRAINT "class_breaks_pkey" PRIMARY KEY ("break_id")
);

CREATE UNIQUE INDEX "class_breaks_clist_id_kind_key" ON "class_breaks"("clist_id", "kind");

ALTER TABLE "class_breaks" ADD CONSTRAINT "class_breaks_clist_id_fkey" FOREIGN KEY ("clist_id") REFERENCES "class_lists"("clist_id") ON DELETE CASCADE ON UPDATE CASCADE;
