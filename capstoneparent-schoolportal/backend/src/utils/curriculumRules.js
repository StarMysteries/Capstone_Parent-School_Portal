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

module.exports = { assertEndReached };
