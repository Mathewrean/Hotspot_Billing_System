"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { resolvePaymentClientIp } = require("../services/paymentDeviceIdentity");

// Load the adapter without reading deployment dotenv data.
const dotenvModule = require.resolve("dotenv");
require.cache[dotenvModule] = { id: dotenvModule, filename: dotenvModule, loaded: true, exports: { config() {} } };
const { resolveObservedHotspotMac } = require("../config/mikrotik");

test("checkout uses socket peer by default and accepts exactly one address from an approved proxy", () => {
  const req = { socket: { remoteAddress: "::ffff:192.0.2.10" }, headers: { "x-forwarded-for": "192.0.2.30" } };
  assert.equal(resolvePaymentClientIp(req, ""), "192.0.2.10");
  assert.equal(resolvePaymentClientIp(req, "192.0.2.10"), "192.0.2.30");
  req.headers["x-forwarded-for"] = "192.0.2.30, 192.0.2.40";
  assert.equal(resolvePaymentClientIp(req, "192.0.2.10"), null);
});

test("checkout recognizes an unambiguous observed router device over verified TLS, never a fallback", async () => {
  const env = { NETWORK_OPS_ENABLED: "true", NETWORK_OPS_HOST: "router.invalid",
    NETWORK_OPS_USER: "synthetic", NETWORK_OPS_PASSWORD: "synthetic" };
  let routerCalls = 0;
  let rows = [{ address: "192.0.2.50", "mac-address": "02:00:00:00:00:01" }];
  const makeClient = (opts) => {
    assert.equal(opts.tls.rejectUnauthorized, true);
    return { async connect() { routerCalls++; }, async close() {}, async write() { return rows; } };
  };
  assert.equal(await resolveObservedHotspotMac("192.0.2.50", { env, makeClient }), "02:00:00:00:00:01");
  assert.equal(await resolveObservedHotspotMac("192.0.2.50", { env: {}, makeClient }), null);
  rows.push({ address: "192.0.2.50", "mac-address": "02:00:00:00:00:02" });
  assert.equal(await resolveObservedHotspotMac("192.0.2.50", { env, makeClient }), null);
  assert.equal(routerCalls, 2);
});
