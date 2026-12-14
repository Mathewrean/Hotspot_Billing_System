const express = require("express");
const prisma = require("../config/prismaClient");
const { isCheckoutId, queryStkPayment } = require("../config/mpesa");
const { enqueueAccess } = require("../services/accessProvisioning");
const { amountInKes, packageHours, normalizeMac } = require("../services/paymentPackages");
const logger = require("../src/logger");

const router = express.Router();

router.post("/mpesa/callback", async (req, res) => {
  const data = req.body?.Body?.stkCallback;
  const checkoutId = data?.CheckoutRequestID;
  if (!isCheckoutId(checkoutId) ||
      (typeof data?.ResultCode !== "number" && typeof data?.ResultCode !== "string")) {
    return res.status(400).json({ success: false, error: "Invalid callback" });
  }

  try {
    const found = await prisma.payment.findMany({
      where: { mpesaRef: checkoutId },
      select: { id: true, transactionId: true, amount: true, macAddress: true, status: true },
      take: 2,
    });
    if (found.length !== 1) {
      // Loan repayments use their own records and are not settled by this flow.
      // An unknown checkout may also have arrived before its initiation was persisted.
      return res.status(503).json({ success: false, message: "Checkout not ready for reconciliation" });
    }
    const payment = found[0];
    if (payment.status === "completed") return res.json({ success: true, message: "Already verified" });
    if (!/^FASTNET_V2_[0-9a-f-]{36}$/.test(payment.transactionId || ""))
      return res.status(503).json({ success: false, message: "Checkout needs operator reconciliation" });
    // Do not write a failure from an unverified event or overwrite an existing state.
    if (payment.status !== "pending" || String(data.ResultCode) !== "0")
      return res.status(202).json({ success: true, message: "No state change" });

    const items = data?.CallbackMetadata?.Item;
    const amounts = Array.isArray(items) ? items.filter((item) => item?.Name === "Amount") : [];
    const hours = packageHours(payment.amount);
    const macAddress = normalizeMac(payment.macAddress);
    if (amounts.length !== 1 || amountInKes(amounts[0].Value) !== payment.amount || !hours || !macAddress) {
      return res.status(400).json({ success: false, error: "Callback did not match the pending payment" });
    }

    const confirmed = await queryStkPayment(checkoutId);
    // Standard STK Query confirms the checkout but may omit amount. The amount captured in the
    // local payment is bound to the fixed-price STK request that created this checkout.
    if (confirmed?.checkoutId !== checkoutId ||
        (confirmed.amount !== undefined && amountInKes(confirmed.amount) !== payment.amount)) {
      return res.status(503).json({ success: false, message: "Provider confirmation unavailable" });
    }

    const result = await prisma.$transaction(async (tx) => {
      const expiresAt = new Date(Date.now() + hours * 3600000);
      const updated = await tx.payment.updateMany({
        where: { id: payment.id, transactionId: payment.transactionId, mpesaRef: checkoutId, amount: payment.amount,
          macAddress: payment.macAddress, status: "pending" },
        data: { status: "completed", expiresAt },
      });
      if (updated.count !== 1) return false;
      await enqueueAccess(tx, { paymentId: payment.id, macAddress, expiresAt });
      return true;
    });
    return res.json({ success: true, message: result ? "Payment verified" : "Payment unchanged" });
  } catch (_) {
    logger.error("Payment reconciliation unavailable");
    return res.status(503).json({ success: false, error: "Payment reconciliation unavailable" });
  }
});

module.exports = router;
