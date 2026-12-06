const crypto = require("crypto");

// Queue messages sit in a database table (and its archive), so secrets inside a payload are
// encrypted with AES-256-GCM. The key comes from QUEUE_PAYLOAD_KEY, else JWT_SECRET; the API
// and the worker must share it.
const getKey = () => {
  const secret = process.env.QUEUE_PAYLOAD_KEY || process.env.JWT_SECRET;
  if (!secret) throw new Error("QUEUE_PAYLOAD_KEY or JWT_SECRET is required to protect queued secrets");
  return crypto.createHash("sha256").update(secret).digest();
};

const encryptSecret = (plain) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getKey(), iv);
  const data = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString("base64")).join(".");
};

const decryptSecret = (token) => {
  const [iv, tag, data] = String(token).split(".").map((p) => Buffer.from(p, "base64"));
  const decipher = crypto.createDecipheriv("aes-256-gcm", getKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
};

module.exports = { encryptSecret, decryptSecret };
