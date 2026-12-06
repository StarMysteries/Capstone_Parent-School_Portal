const prisma = require("../config/database");
const { copyCapError } = require("./copyLimit");

/**
 * Creates `quantity` copies of a material, numbering them sequentially.
 *
 * Numbering rule: new copies get max(existing copy_code) + 1, then +2, ...
 * Gaps (from legacy hand-typed codes) are never back-filled, so a number that
 * may already be printed on a physical copy is not handed out a second time.
 * Copies are never deleted one at a time, so max + 1 does not recycle numbers.
 *
 * The material row is locked for the transaction, so concurrent calls for the
 * same material run one after another and cannot read the same maximum. The
 * unique index on (item_id, copy_code) is the backstop at the database level.
 */
const createNumberedCopies = async (item_id, quantity, condition) =>
  prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw`
      SELECT item_id FROM learning_materials WHERE item_id = ${item_id} FOR UPDATE`;
    if (locked.length === 0) {
      throw new Error("Material not found");
    }

    // Counted under the row lock, so concurrent adds cannot pass the cap together.
    const capError = copyCapError(await tx.materialCopy.count({ where: { item_id } }), quantity);
    if (capError) {
      throw new Error(capError);
    }

    const { _max } = await tx.materialCopy.aggregate({
      where: { item_id },
      _max: { copy_code: true },
    });
    const first = (_max.copy_code ?? 0) + 1;
    const data = Array.from({ length: quantity }, (_, i) => ({
      item_id,
      copy_code: first + i,
      condition,
    }));

    await tx.materialCopy.createMany({ data });
    return tx.materialCopy.findMany({
      where: { item_id, copy_code: { gte: first } },
      orderBy: { copy_code: "asc" },
    });
  });

module.exports = { createNumberedCopies };
