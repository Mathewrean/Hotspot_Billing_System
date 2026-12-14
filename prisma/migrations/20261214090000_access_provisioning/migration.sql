CREATE TABLE "AccessProvisioning" (
    "id" SERIAL NOT NULL,
    "paymentId" INTEGER NOT NULL,
    "macAddress" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "nextAttempt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseUntil" TIMESTAMP(3),
    "leaseToken" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "activatedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AccessProvisioning_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AccessProvisioning_paymentId_key" ON "AccessProvisioning"("paymentId");
CREATE INDEX "AccessProvisioning_status_nextAttempt_idx" ON "AccessProvisioning"("status","nextAttempt");
CREATE INDEX "AccessProvisioning_status_expiresAt_idx" ON "AccessProvisioning"("status","expiresAt");
