const express = require("express");
const { randomUUID } = require("node:crypto");
const prisma = require("../config/prismaClient");
const { stkPush, isPaymentConfigured } = require("../config/mpesa");
const { resolveObservedHotspotMac } = require("../config/mikrotik");
const { amountInKes, packageHours, normalizeMac } = require("../services/paymentPackages");
const logger = require("../src/logger");
const { provisioningRouterConfigured } = require("../services/accessProvisioningRouter");
const { resolvePaymentClientIp } = require("../services/paymentDeviceIdentity");

const router = express.Router();

router.post("/payments/initiate", async (req, res) => {
  const { phone, amount, macAddress } = req.body || {};
  const normalizedPhone = typeof phone === "string" ? phone.replace(/^\+/, "") : "";
  const price = amountInKes(amount);
  if (!/^254[17]\d{8}$/.test(normalizedPhone) || !packageHours(price)) {
    return res.status(400).json({ success: false, error: "Choose a listed package and enter a valid Kenyan mobile number." });
  }
  const ip = resolvePaymentClientIp(req);
  const suppliedMac = macAddress == null || macAddress === "" ? null : normalizeMac(macAddress);
  if (!ip || (!suppliedMac && macAddress != null && macAddress !== "")) {
    return res.status(409).json({ success: false, error: "Connect through the hotspot and retry device detection." });
  }
  if (process.env.FASTNET_ACCESS_PROVISIONING_ENABLED !== "true" ||
      (process.env.MPESA_ENV === "production" && process.env.FASTNET_ALLOW_LIVE_PAYMENTS !== "true") ||
      !provisioningRouterConfigured() || process.env.MIKROTIK_HOST !== process.env.NETWORK_OPS_HOST ||
      !isPaymentConfigured()) {
    return res.status(503).json({ success: false, error: "Payments are unavailable right now. No charge was initiated." });
  }
  let observedMac;
  try {
    observedMac = normalizeMac(await resolveObservedHotspotMac(ip));
  } catch (_) {
    logger.warn("Hotspot device observation unavailable");
  }
  if (!observedMac || (suppliedMac && observedMac !== suppliedMac)) {
    return res.status(409).json({ success: false, error: "Could not verify this hotspot device. No charge was initiated." });
  }

  const transactionId = "FASTNET_V2_" + randomUUID();
  try {
    await prisma.payment.create({
      data: { phone: normalizedPhone, amount: price, transactionId, macAddress: observedMac, status: "pending" },
    });
  } catch (_) {
    logger.error("Payment initiation record unavailable");
    return res.status(503).json({ success: false, error: "Payments are unavailable right now. No charge was initiated." });
  }

  try {
    const response = await stkPush(normalizedPhone, price, transactionId);
    if (response?.CheckoutRequestID) {
      const recorded = await prisma.payment.updateMany({
        where: { transactionId, status: "pending", mpesaRef: null },
        data: { mpesaRef: response.CheckoutRequestID },
      });
      if (recorded.count === 1) {
        return res.json({ success: true, data: { transactionId, mpesaRef: response.CheckoutRequestID,
          status: "pending", accessStatus: "pending", expiresAt: null }, message: "Payment prompt requested." });
      }
    }
  } catch (_) {
    logger.warn("Payment initiation confirmation unavailable");
  }
  // An interrupted request might still have been accepted upstream. Never encourage a retry or
  // grant access without a correlated confirmation.
  return res.status(202).json({ success: true, data: { transactionId, mpesaRef: null,
    status: "pending", accessStatus: "pending", expiresAt: null },
  message: "Couldn't confirm the prompt. Don't retry yet; check your phone or contact support." });
});

router.get("/payments/status/:transactionId", async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!/^FASTNET_V2_[0-9a-f-]{36}$/.test(req.params.transactionId)) {
    return res.status(404).json({ success: false, error: "Payment not found. Contact support for older purchases." });
  }
  try {
    const payment = await prisma.payment.findUnique({
      where: { transactionId: req.params.transactionId },
      select: { id: true, status: true, expiresAt: true },
    });
    if (!payment) return res.status(404).json({ success: false, error: "Payment not found" });
    const access = await prisma.accessProvisioning.findUnique({
      where: { paymentId: payment.id }, select: { status: true },
    });
    let accessStatus = String(access?.status || "pending").toLowerCase();
    if (accessStatus === "active" && (!payment.expiresAt || payment.expiresAt <= new Date())) accessStatus = "expiring";
    return res.json({ success: true, data: { status: payment.status,
      expiresAt: payment.expiresAt, accessStatus } });
  } catch (_) {
    logger.error("Payment status unavailable");
    return res.status(503).json({ success: false, error: "Payment status unavailable" });
  }
});

module.exports = router;
