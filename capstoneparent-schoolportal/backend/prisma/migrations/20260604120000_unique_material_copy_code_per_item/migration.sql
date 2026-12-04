-- Copy numbers are now assigned by the server and must be unique per material.
-- Older data could contain duplicate (item_id, copy_code) pairs (hand-typed
-- codes, concurrent saves). Keep the oldest copy's number and renumber the
-- later duplicates after the highest existing number for that material, so
-- no copy row is deleted and no borrow history is touched.
WITH ranked AS (
  SELECT
    copy_id,
    item_id,
    ROW_NUMBER() OVER (PARTITION BY item_id, copy_code ORDER BY copy_id) AS dup_rank
  FROM "material_copies"
),
dupes AS (
  SELECT
    copy_id,
    item_id,
    ROW_NUMBER() OVER (PARTITION BY item_id ORDER BY copy_id) AS seq
  FROM ranked
  WHERE dup_rank > 1
),
maxes AS (
  SELECT item_id, MAX(copy_code) AS max_code FROM "material_copies" GROUP BY item_id
)
UPDATE "material_copies" mc
SET copy_code = maxes.max_code + dupes.seq
FROM dupes
JOIN maxes ON maxes.item_id = dupes.item_id
WHERE mc.copy_id = dupes.copy_id;

-- CreateIndex
CREATE UNIQUE INDEX "material_copies_item_id_copy_code_key" ON "material_copies"("item_id", "copy_code");
