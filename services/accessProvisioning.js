const { randomUUID } = require("node:crypto");
const { createProvisioningRouter, normalizeMac } = require("./accessProvisioningRouter");

async function enqueueAccess(tx, { paymentId, macAddress, expiresAt }) {
  const mac = normalizeMac(macAddress);
  if (!Number.isSafeInteger(paymentId) || paymentId <= 0) throw new Error("invalid_payment");
  if (!(expiresAt instanceof Date) || !Number.isFinite(+expiresAt) || expiresAt <= new Date()) {
    throw new Error("invalid_access_expiry");
  }
  const job = await tx.accessProvisioning.upsert({
    where: { paymentId },
    create: { paymentId, macAddress: mac, expiresAt },
    update: {},
  });
  if (job.macAddress !== mac) throw new Error("payment_device_mismatch");
  return job;
}

function createAccessProvisioningWorker({ prisma, router = createProvisioningRouter(), clock = () => new Date() }) {
  let running = false;
  const table = prisma.accessProvisioning;
  const claimable = (now) => ({
    AND: [
      { OR: [{ leaseUntil: null }, { leaseUntil: { lte: now } }] },
      { OR: [
        { status: { in: ["pending", "expiring"] }, nextAttempt: { lte: now } },
        { status: "active", expiresAt: { lte: now } },
      ] },
    ],
  });
  async function runOnce(limit = 12) {
    if (running) return 0;
    running = true;
    let processed = 0;
    try {
      const jobs = await table.findMany({
        where: claimable(clock()), orderBy: [{ expiresAt: "asc" }, { id: "asc" }],
        take: Math.max(1, Math.min(50, limit)),
      });
      for (const job of jobs) {
        const now = clock();
        const token = randomUUID();
        const claim = await table.updateMany({
          where: { id: job.id, ...claimable(now), status: job.status },
          data: { leaseToken: token, leaseUntil: new Date(+now + 180_000) },
        });
        if (!claim.count) continue;
        const where = { id: job.id, leaseToken: token };
        const release = { leaseToken: null, leaseUntil: null };
        const expired = job.status === "expiring" || job.expiresAt <= now;
        try {
          if (expired) {
            await table.updateMany({ where, data: { status: "expiring" } });
            const remainingGrant = await table.findFirst({
              where: { id: { not: job.id }, macAddress: job.macAddress, status: "active",
                expiresAt: { gt: clock() } }, select: { id: true },
            });
            if (!remainingGrant) await router.revoke(job);
            await table.updateMany({ where, data: { ...release, status: "expired", revokedAt: clock(), lastError: null } });
          } else {
            await router.grant(job);
            if (job.expiresAt <= clock()) {
              await table.updateMany({ where, data: { ...release, status: "expiring", nextAttempt: clock() } });
            } else {
              await table.updateMany({ where, data: {
                ...release, status: "active", activatedAt: clock(), nextAttempt: job.expiresAt, lastError: null,
              } });
            }
          }
        } catch {
          const delay = Math.min(300_000, 5_000 * 2 ** Math.min(6, job.attempts));
          const failedAt = clock();
          const nextAttempt = new Date(expired ? +failedAt + delay : Math.min(+job.expiresAt, +failedAt + delay));
          await table.updateMany({ where, data: {
            ...release, status: expired ? "expiring" : "pending", attempts: { increment: 1 },
            nextAttempt, lastError: expired ? "router_revoke_unverified" : "router_grant_unverified",
          } });
        }
        processed += 1;
      }
      return processed;
    } finally {
      running = false;
    }
  }
  return { runOnce };
}

module.exports = { enqueueAccess, createAccessProvisioningWorker };
