const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient({
  // Prisma defaults (2s wait / 5s run) expire on slow connections and surface as
  // P2028 "Transaction not found". Calls that pass their own options still win.
  transactionOptions: { maxWait: 15000, timeout: 60000 },
  log:
    process.env.NODE_ENV === "development"
      ? ["query", "error", "warn"]
      : ["error"],
});

// Handle connection errors
prisma
  .$connect()
  .then(() => {
    console.log("Database connected successfully");
  })
  .catch((error) => {
    console.error("Database connection failed:", error);
    process.exit(1);
  });

// Graceful shutdown
process.on("beforeExit", async () => {
  await prisma.$disconnect();
});

module.exports = prisma;
