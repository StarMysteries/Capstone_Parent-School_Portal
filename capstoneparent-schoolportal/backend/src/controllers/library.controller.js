const libraryService = require("../services/library.service");
const { COPY_LIMIT_PREFIX } = require("../services/copyLimit");

const COPY_CONFLICT_MESSAGE = "Copy numbers changed while saving. Please try again.";

const libraryController = {
  async getAllMaterials(req, res, next) {
    try {
      const {
        page = 1,
        limit = 10,
        item_type,
        category_id,
        grade_level,
        subject_id,
      } = req.query;
      const result = await libraryService.getAllMaterials({
        page,
        limit,
        item_type,
        category_id,
        grade_level,
        subject_id,
      });

      res.status(200).json({
        data: result.materials,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  },

  async getMaterialById(req, res, next) {
    try {
      const { id } = req.params;
      const includeLoans = req.user.roles.some((r) => ["Librarian", "Admin"].includes(r.role));
      const material = await libraryService.getMaterialById(parseInt(id), { includeLoans });

      res.status(200).json({
        data: material,
      });
    } catch (error) {
      if (error.message === "Material not found") {
        return res.status(404).json({ message: error.message });
      }
      next(error);
    }
  },

  async createMaterial(req, res, next) {
    try {
      const materialData = {
        ...req.body,
        uploaded_by: req.user.user_id,
      };

      const material = await libraryService.createMaterial(materialData);

      res.status(201).json({
        message: "Material created successfully",
        data: material,
      });
    } catch (error) {
      if (error.message === "Uploader not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "Category not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "Category is inactive") {
        return res.status(400).json({ message: error.message });
      }
      if (error.message === "Grade level not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "Subject not found") {
        return res.status(404).json({ message: error.message });
      }
      next(error);
    }
  },

  async updateMaterial(req, res, next) {
    try {
      const { id } = req.params;
      const updateData = req.body;

      const material = await libraryService.updateMaterial(
        parseInt(id),
        updateData,
      );

      res.status(200).json({
        message: "Material updated successfully",
        data: material,
      });
    } catch (error) {
      if (error.message === "Material not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "Category not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "Category is inactive") {
        return res.status(400).json({ message: error.message });
      }
      if (error.message === "Grade level not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "Subject not found") {
        return res.status(404).json({ message: error.message });
      }
      next(error);
    }
  },

  async deleteMaterial(req, res, next) {
    try {
      const { id } = req.params;
      await libraryService.deleteMaterial(parseInt(id));

      res.status(200).json({
        message: "Material deleted successfully",
      });
    } catch (error) {
      if (error.message === "Material not found") {
        return res.status(404).json({ message: error.message });
      }
      next(error);
    }
  },

  async addCopies(req, res, next) {
    try {
      const result = await libraryService.addCopies({
        item_id: parseInt(req.params.id),
        quantity: req.body.quantity,
      });

      res.status(201).json({
        message: "Copies added successfully",
        data: result,
      });
    } catch (error) {
      if (error.message === "Material not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message.startsWith(COPY_LIMIT_PREFIX)) {
        return res.status(409).json({ message: error.message });
      }
      if (error.code === "P2002") {
        return res.status(409).json({ message: COPY_CONFLICT_MESSAGE });
      }
      next(error);
    }
  },

  async addCopy(req, res, next) {
    try {
      const { id } = req.params;
      const copy = await libraryService.addCopy({
        item_id: parseInt(id),
        condition: req.body.condition,
      });

      res.status(201).json({
        message: "Copy added successfully",
        data: copy,
      });
    } catch (error) {
      if (error.message === "Material not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message.startsWith(COPY_LIMIT_PREFIX)) {
        return res.status(409).json({ message: error.message });
      }
      if (error.code === "P2002") {
        return res.status(409).json({ message: COPY_CONFLICT_MESSAGE });
      }
      next(error);
    }
  },

  async listCopies(req, res, next) {
    try {
      const result = await libraryService.listCopies(req.query);
      res.status(200).json({ data: result.copies, pagination: result.pagination });
    } catch (error) {
      next(error);
    }
  },

  async updateCopyStatus(req, res, next) {
    try {
      const { copyId } = req.params;
      const { status, condition } = req.body;

      const copy = await libraryService.updateCopyStatus(parseInt(copyId), {
        status,
        condition,
      });

      res.status(200).json({
        message: "Copy status updated successfully",
        data: copy,
      });
    } catch (error) {
      if (error.message === "Material copy not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message.startsWith("This copy has ")) {
        return res.status(409).json({ message: error.message });
      }
      next(error);
    }
  },

  async borrowMaterial(req, res, next) {
    try {
      const borrowData = req.body;
      const record = await libraryService.borrowMaterial(borrowData);

      res.status(201).json({
        message: "Material borrowed successfully",
        data: record,
      });
    } catch (error) {
      if (error.message === "Material copy not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "Material copy is not available for borrowing") {
        return res.status(409).json({ message: error.message });
      }
      if (error.message === "A valid borrower is required") {
        return res.status(400).json({ message: error.message });
      }
      if (error.message === "Student not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "User not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message.startsWith("This student cannot borrow:")) {
        return res.status(403).json({ message: error.message });
      }
      next(error);
    }
  },

  async returnMaterial(req, res, next) {
    try {
      const { borrowId } = req.params;
      const { penalty_cost, remarks } = req.body;

      const record = await libraryService.returnMaterial(parseInt(borrowId), {
        penalty_cost,
        remarks,
      });

      res.status(200).json({
        message: "Material returned successfully",
        data: record,
      });
    } catch (error) {
      if (error.message === "Borrow record not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "Material has already been returned") {
        return res.status(409).json({ message: error.message });
      }
      if (error.message.startsWith("This item is marked")) {
        return res.status(409).json({ message: error.message });
      }
      if (error.message.startsWith("Fine to charge")) {
        return res.status(400).json({ message: error.message });
      }
      next(error);
    }
  },

  async markLoanLost(req, res, next) {
    try {
      const { penalty_cost, remarks } = req.body;
      const record = await libraryService.markLoanLost(parseInt(req.params.borrowId), { penalty_cost, remarks });
      res.status(200).json({ message: "Marked as lost", data: record });
    } catch (error) {
      if (error.message === "Borrow record not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message.startsWith("Material has already")) {
        return res.status(409).json({ message: error.message });
      }
      next(error);
    }
  },

  async getBorrowHistory(req, res, next) {
    try {
      const { page = 1, limit = 10, ...filters } = req.query;
      const result = await libraryService.getBorrowHistory({ ...filters, page, limit });

      res.status(200).json({
        data: result.records,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  },

  async getAllCategories(req, res, next) {
    try {
      const categories = await libraryService.getAllCategories();

      res.status(200).json({
        data: categories,
      });
    } catch (error) {
      next(error);
    }
  },

  async getAllSubjects(req, res, next) {
    try {
      const subjects = await libraryService.getAllSubjects();

      res.status(200).json({
        data: subjects,
      });
    } catch (error) {
      next(error);
    }
  },

  async lookupBorrowers(req, res, next) {
    try {
      const { q } = req.query;
      const borrowers = await libraryService.lookupBorrowers(q);

      res.status(200).json({
        data: borrowers,
      });
    } catch (error) {
      next(error);
    }
  },

  async createCategory(req, res, next) {
    try {
      const { category_name } = req.body;
      const category = await libraryService.createCategory(category_name);

      res.status(201).json({
        message: "Category created successfully",
        data: category,
      });
    } catch (error) {
      if (error.message === "Category already exists") {
        return res.status(409).json({ message: error.message });
      }
      next(error);
    }
  },

  async updateCategory(req, res, next) {
    try {
      const { categoryId } = req.params;
      const { category_name, status } = req.body;
      const category = await libraryService.updateCategory(parseInt(categoryId), {
        category_name,
        status,
      });

      res.status(200).json({
        message: "Category updated successfully",
        data: category,
      });
    } catch (error) {
      if (error.message === "Category not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "Category already exists") {
        return res.status(409).json({ message: error.message });
      }
      next(error);
    }
  },
};

module.exports = libraryController;
