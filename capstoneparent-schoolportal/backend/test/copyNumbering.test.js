// Integration tests: need a real PostgreSQL database with the migrations applied.
//   TEST_DATABASE_URL=postgresql://... npm test
// Never point this at a database you care about: it creates and deletes rows.
const { test, before, after, describe } = require("node:test");
const assert = require("node:assert/strict");

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "TEST_DATABASE_URL is not set";
if (url) process.env.DATABASE_URL = process.env.DIRECT_URL = url;

describe("copy numbering", { skip }, () => {
  let prisma, library, base, cleanup;
  const created = [];

  const newMaterial = async (name) => {
    const m = await prisma.learningMaterial.create({
      data: { item_name: name, item_type: "Book", ...base },
    });
    created.push(m.item_id);
    return m.item_id;
  };
  const codes = async (item_id) =>
    (await prisma.materialCopy.findMany({ where: { item_id }, orderBy: { copy_code: "asc" } }))
      .map((c) => c.copy_code);

  before(async () => {
    prisma = require("../src/config/database");
    library = require("../src/services/library.service");
    const stamp = Date.now();
    const user = await prisma.user.create({
      data: { email: `copy-test-${stamp}@test.local`, password: "x", fname: "T", lname: "T", contact_num: "1", address: "x" },
    });
    const gl = await prisma.gradeLevel.create({ data: { grade_level: `Test ${stamp}` } });
    const cat = await prisma.category.create({ data: { category_name: `Test ${stamp}` } });
    base = { uploaded_by: user.user_id, gl_id: gl.gl_id, category_id: cat.category_id };
    cleanup = async () => {
      await prisma.learningMaterial.deleteMany({ where: { item_id: { in: created } } });
      await prisma.user.delete({ where: { user_id: user.user_id } });
      await prisma.gradeLevel.delete({ where: { gl_id: gl.gl_id } });
      await prisma.category.delete({ where: { category_id: cat.category_id } });
    };
  });

  after(async () => {
    await cleanup();
    await prisma.$disconnect();
  });

  test("first copy of an item is number 1", async () => {
    const id = await newMaterial("first");
    const copy = await library.addCopy({ item_id: id });
    assert.equal(copy.copy_code, 1);
  });

  test("bulk add numbers sequentially and later adds continue the sequence", async () => {
    const id = await newMaterial("bulk");
    assert.deepEqual(await library.addCopies({ item_id: id, quantity: 3 }), { added: 3 });
    await library.addCopies({ item_id: id, quantity: 2 });
    await library.addCopy({ item_id: id });
    assert.deepEqual(await codes(id), [1, 2, 3, 4, 5, 6]);
  });

  test("numbering is independent per item", async () => {
    const a = await newMaterial("a");
    const b = await newMaterial("b");
    await library.addCopies({ item_id: a, quantity: 4 });
    await library.addCopies({ item_id: b, quantity: 2 });
    assert.deepEqual(await codes(a), [1, 2, 3, 4]);
    assert.deepEqual(await codes(b), [1, 2]);
  });

  test("gaps are never back-filled: next number is max + 1", async () => {
    const id = await newMaterial("gap");
    await prisma.materialCopy.createMany({
      data: [1, 2, 5].map((copy_code) => ({ item_id: id, copy_code })),
    });
    await library.addCopies({ item_id: id, quantity: 2 });
    assert.deepEqual(await codes(id), [1, 2, 5, 6, 7]);
  });

  test("a deleted lower copy leaves a permanent gap", async () => {
    const id = await newMaterial("deleted");
    await library.addCopies({ item_id: id, quantity: 3 });
    await prisma.materialCopy.deleteMany({ where: { item_id: id, copy_code: 2 } });
    await library.addCopy({ item_id: id });
    assert.deepEqual(await codes(id), [1, 3, 4]);
  });

  test("unknown material is rejected and creates nothing", async () => {
    await assert.rejects(library.addCopies({ item_id: 2147483000, quantity: 1 }), {
      message: "Material not found",
    });
  });

  test("concurrent adds never produce the same number", async () => {
    const id = await newMaterial("concurrent");
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        i % 2 ? library.addCopy({ item_id: id }) : library.addCopies({ item_id: id, quantity: 3 }),
      ),
    );
    const all = await codes(id);
    assert.equal(all.length, 10 * 3 + 10);
    assert.deepEqual(all, Array.from({ length: all.length }, (_, i) => i + 1));
  });

  test("database rejects a duplicate (item, number) pair", async () => {
    const id = await newMaterial("unique");
    await library.addCopy({ item_id: id });
    await assert.rejects(prisma.materialCopy.create({ data: { item_id: id, copy_code: 1 } }), {
      code: "P2002",
    });
  });
});
