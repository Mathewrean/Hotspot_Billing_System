"use strict";

const express = require("express");
const prisma = require("../config/prismaClient");
const { resolveObservedHotspotMac } = require("../config/mikrotik");
const { resolvePaymentClientIp } = require("../services/paymentDeviceIdentity");

const router = express.Router();

// Read-only: a visit to the captive portal must not create or extend a bypass.
router.get("/check-session", async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const macAddress = await resolveObservedHotspotMac(resolvePaymentClientIp(req));
    if (!macAddress) return res.json({ success: true, authenticated: false });
    const job = await prisma.accessProvisioning.findFirst({
      where: { macAddress, status: "active", expiresAt: { gt: new Date() } },
      orderBy: { expiresAt: "desc" },
      select: { expiresAt: true },
    });
    return res.json({ success: true, authenticated: !!job, expiresAt: job?.expiresAt ?? null });
  } catch {
    return res.status(503).json({ success: false, authenticated: false, error: "Access status is temporarily unavailable." });
  }
});

module.exports = router;
