// Serialises "check name is free, then write" so two simultaneous requests cannot both pass.
// pg_advisory_xact_lock is released automatically when the transaction ends.
const withNameLock = (prisma, lockKey, work) =>
  prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockKey})`;
    return work(tx);
  });

module.exports = { withNameLock };
