const { body, param } = require("express-validator");

const httpError = (status, message) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

// An Inactive curriculum needs an end month/year that has already been reached.
const assertEndReached = ({ curr_endmonth, curr_endyear }, now = new Date()) => {
  if (curr_endmonth == null || curr_endyear == null) {
    throw httpError(400, "Set the end month and end year before setting a curriculum to Inactive");
  }
  const reached =
    curr_endyear * 12 + curr_endmonth <= now.getFullYear() * 12 + (now.getMonth() + 1);
  if (!reached) {
    throw httpError(400, "A curriculum can only be set to Inactive once its end month and year have been reached");
  }
};

// Prisma Int columns are 32-bit: larger ids would reach the DB and fail with a 500.
const INT_MAX = 2147483647;
const idParam = (name) => param(name).isInt({ min: 1, max: INT_MAX }).withMessage(`Invalid ${name}`);
const nameField = () =>
  body("curr_name")
    .isString()
    .withMessage("Curriculum name is required")
    .bail()
    .trim()
    .isLength({ min: 1, max: 100 })
    .withMessage("Curriculum name is required and must be at most 100 characters");

module.exports = { assertEndReached, idParam, nameField, INT_MAX };
