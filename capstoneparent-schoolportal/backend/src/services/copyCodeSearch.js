const PREFIX_TO_TYPE = { BK: "Book", LR: "Learning_Resource" };

/** Parses a formatted copy ID like BK-0012-01 into a where fragment; null if the text is not one. */
const parseCopyCode = (text) => {
  const m = /^(BK|LR)-(\d+)-(\d+)$/i.exec(String(text || "").trim());
  if (!m) return null;
  return {
    item_id: parseInt(m[2], 10),
    copy_code: parseInt(m[3], 10),
    item: { item_type: PREFIX_TO_TYPE[m[1].toUpperCase()] },
  };
};

module.exports = { parseCopyCode };
