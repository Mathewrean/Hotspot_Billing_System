"use strict";

const { isIP } = require("node:net");

function normalizeIp(value) {
  if (typeof value !== "string") return null;
  const ip = value.trim().replace(/^::ffff:/i, "");
  return isIP(ip) && !ip.includes("%") ? ip : null;
}

// The payment ingress must either see a direct client socket or use an explicitly
// approved reverse proxy which strips forwarded headers and then sets one address.
function resolvePaymentClientIp(req, proxyConfig = process.env.PAYMENT_TRUSTED_PROXY_IPS) {
  const peer = normalizeIp(req?.socket?.remoteAddress);
  if (!peer) return null;
  const proxyPeers = (proxyConfig ?? "").split(",").map(normalizeIp).filter(Boolean);
  if (!proxyPeers.includes(peer)) return peer;
  const forwarded = req?.headers?.["x-forwarded-for"];
  return normalizeIp(forwarded);
}

module.exports = { resolvePaymentClientIp, normalizeIp };
