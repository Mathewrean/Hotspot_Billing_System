"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const express = require("express");
const jwt = require("jsonwebtoken");

test("admin-only HTTP route returns live and persistent counters, withholding ambiguous paid totals", async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "fastnet-accounting-test-"));
  const file = path.join(temp, "accounting.sqlite");
  const address = "02:00:00:00:00:20";
  const apMac = "02:00:00:00:00:01";
  const snapshot = path.join(temp, "observations.json");
  fs.writeFileSync(snapshot, JSON.stringify({ version: 1, accessPoints: [
    { managementMac: apMac, observedAt: Date.now(), clients: [address] },
  ] }), { mode: 0o600 });
  process.env.NETWORK_OPS_AP_SNAPSHOT_FILE = snapshot;
  const endpoint = "/api/admin/network/overview";
  const fake = "fastnet-synthetic-signing-key-never-used-in-production";
  const { openAccounting } = require("../services/networkAccounting");
  const ledger = openAccounting(file, { readOnly: false });
  ledger.record({ collector: "test-nas", session: "test-session", endpoint: address, payment: "test-order",
    stamp: 1, upload: "17", download: "30", closed: true });
  ledger.close();
  process.env.JWT_SECRET = fake;
  process.env.NETWORK_OPS_ACCOUNTING_DB = file;
  process.env.NETWORK_OPS_HOST = "router.invalid";
  process.env.NETWORK_OPS_USER = "test-user";
  process.env.NETWORK_OPS_PASSWORD = "test-password";
  function mock(relative, exports) {
    const filename = require.resolve(relative);
    require.cache[filename] = { id: filename, filename, loaded: true, exports };
  }
  const payments = [{ macAddress: address, transactionId: "test-order", amount: 20 }];
  mock("../config/prismaClient", { payment: { findMany: async () => payments } });
  mock("../src/logger", {});
  let routerCalls = 0;
  mock("../config/mikrotik", { RouterOSAPI: class {
    constructor(options) { assert.equal(options.tls.rejectUnauthorized, true); }
    async connect() { routerCalls++; }
    async close() {}
    async write([operation]) {
      return operation === "/ip/hotspot/active/print"
        ? [{ ".id": "*1", "mac-address": address, "bytes-in": "1", "bytes-out": "2" }] : [];
    }
  } });
  const app = express();
  app.use("/api/admin", require("../routes/admin"));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const url = "http://127.0.0.1:" + server.address().port + endpoint;
    const get = (role) => fetch(url, { headers: role ? { Authorization: "Bearer " + jwt.sign({role}, fake) } : {} });
    assert.equal((await get()).status, 401);
    assert.equal((await get("customer")).status, 403);
    assert.equal(routerCalls, 0);
    process.env.NETWORK_OPS_ENABLED = "false";
    assert.equal((await get("admin")).status, 503);
    process.env.NETWORK_OPS_ENABLED = "true";
    const res = await get("admin");
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    const { data } = await res.json();
    assert.deepEqual(data.links.find(link => link.to === "endpoint:" + address),
      { from: "infra:" + apMac, to: "endpoint:" + address, kind: "associated" });
    const node = data.nodes.find(node => node.id === "endpoint:" + address);
    assert.deepEqual([node.sessionUploadBytes, node.lifetimeUploadBytes, node.paidTransactionUploadBytes],
      ["1", "17", "17"]);
    assert.equal(node.planAdvertisedMbps, 4);
    assert.equal(data.accountedNetwork.downloadBytes, "30");
    assert.equal(data.wan.downloadBps, null);
    payments.push({ macAddress: address, transactionId: "overlapping-order" });
    assert.equal((await (await get("admin")).json()).data.nodes
      .find(node => node.id === "endpoint:" + address).paidTransactionUploadBytes, null);
    fs.writeFileSync(snapshot, "invalid JSON");
    assert.match((await (await get("admin")).json()).data.warnings.join(" "), /snapshot is invalid/);
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(temp, { recursive: true });
  }
});
