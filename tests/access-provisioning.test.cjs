const assert = require("node:assert/strict");
const test = require("node:test");
const { enqueueAccess, createAccessProvisioningWorker } = require("../services/accessProvisioning");
const { createProvisioningRouter, normalizeMac } = require("../services/accessProvisioningRouter");

const mac = "02:00:00:00:00:01";
function fakeTable() {
  const rows = [];
  const matches = (row, where) => Object.entries(where).every(([k, v]) => {
    if (k === "AND") return v.every(x => matches(row, x));
    if (k === "OR") return v.some(x => matches(row, x));
    if (v && typeof v === "object" && !(v instanceof Date)) {
      return Object.entries(v).every(([op, x]) => ({
        not: row[k] !== x, lte: row[k] <= x, gt: row[k] > x, in: Array.isArray(x) && x.includes(row[k]),
      })[op]);
    }
    return row[k] === v;
  });
  return {
    rows,
    async upsert({ where, create }) {
      let row = rows.find(r => matches(r, where));
      if (!row) {
        row = { id: rows.length + 1, status: "pending", attempts: 0,
          leaseUntil: null, nextAttempt: new Date(0), ...create };
        rows.push(row);
      }
      return { ...row };
    },
    async findMany({ where }) { return rows.filter(r => matches(r, where)).map(r => ({ ...r })); },
    async findFirst({ where }) { return rows.find(r => matches(r, where)); },
    async updateMany({ where, data }) {
      const matching = rows.filter(r => matches(r, where));
      for (const row of matching) {
        for (const [key, v] of Object.entries(data)) row[key] = v?.increment ? row[key] + v.increment : v;
      }
      return { count: matching.length };
    }
  };
}

test("retry survives worker restart, respects the paid window, and preserves overlapping grants", async () => {
  const accessProvisioning = fakeTable();
  const prisma = { accessProvisioning };
  let now = new Date(Date.now() + 100);
  const date = (ms) => new Date(+now + ms);
  const first = { paymentId: 1, macAddress: mac, expiresAt: date(60_000) };
  const second = { paymentId: 2, macAddress: mac, expiresAt: date(90_000) };
  await enqueueAccess(prisma, first);
  await enqueueAccess(prisma, { ...first, expiresAt: date(120_000) });
  await enqueueAccess(prisma, second);
  assert.equal(accessProvisioning.rows.length, 2);
  assert.equal(+accessProvisioning.rows[0].expiresAt, +first.expiresAt);
  await assert.rejects(enqueueAccess(prisma, { ...first, macAddress: "02:00:00:00:00:02" }), /device_mismatch/);
  let failed = true;
  const revoked = [];
  const router = {
    async grant(job) { if (job.paymentId === 1 && failed) throw new Error("fake router offline"); },
    async revoke(job) { revoked.push(job.paymentId); },
  };
  const worker = () => createAccessProvisioningWorker({ prisma, router, clock: () => now });
  await worker().runOnce();
  assert.deepEqual(accessProvisioning.rows.map(j => j.status), ["pending", "active"]);
  assert.equal(accessProvisioning.rows[0].lastError, "router_grant_unverified");
  failed = false;
  now = date(5_001);
  await worker().runOnce();
  assert.deepEqual(accessProvisioning.rows.map(j => j.status), ["active", "active"]);
  now = first.expiresAt;
  await worker().runOnce();
  assert.deepEqual(accessProvisioning.rows.map(j => j.status), ["expired", "active"]);
  assert.deepEqual(revoked, []);
  now = second.expiresAt;
  await worker().runOnce();
  assert.deepEqual(revoked, [2]);
  assert.deepEqual(accessProvisioning.rows.map(j => j.status), ["expired", "expired"]);
});

test("router adapter confirms exact owned binding and never removes unmanaged entries", async () => {
  const rows = [{ ".id": "*1", "mac-address": mac, server: "wifi", comment: "manual", type: "bypassed", disabled: "false" }];
  let skipAdd = true;
  const clientFactory = () => ({
    async connect() {},
    close() {},
    async write(command, args) {
      if (command.endsWith("print")) return rows.slice();
      if (command.endsWith("add")) {
        if (!skipAdd) rows.push({ ".id": "*2", "mac-address": mac, server: "wifi", comment: args[4].slice(9), type: "bypassed", disabled: "false" });
        return [];
      }
      if (command.endsWith("remove")) {
        const index = rows.findIndex(r => "=.id=" + r[".id"] === args[0]);
        assert.ok(index >= 0);
        rows.splice(index, 1);
        return [];
      }
      throw new Error("unexpected command");
    },
  });
  assert.throws(() => normalizeMac("FF:FF:FF:FF:FF:FF"), /invalid_device_mac/);
  const router = createProvisioningRouter({ env: { FASTNET_PROVISIONING_HOTSPOT_SERVER: "wifi" }, clientFactory });
  const job = { paymentId: 1, macAddress: mac };
  await assert.rejects(router.grant(job), /router_grant_unverified/);
  skipAdd = false;
  await router.grant(job);
  await router.grant({ ...job, paymentId: 2 });
  assert.equal(rows.length, 2);
  await router.revoke(job);
  assert.deepEqual(rows.map(r => r.comment), ["manual"]);
});

test("missing RouterOS connection or scope fails closed", async () => {
  const job = { paymentId: 1, macAddress: mac };
  await assert.rejects(createProvisioningRouter({ env: {} }).grant(job), /scope_missing/);
  await assert.rejects(createProvisioningRouter({
    env: { FASTNET_PROVISIONING_HOTSPOT_SERVER: "wifi" },
  }).grant(job), /router_unavailable/);
});

test("expired lease recovers and failed expiry remains visible until retry succeeds", async () => {
  const accessProvisioning = fakeTable();
  const prisma = { accessProvisioning };
  let now = new Date(Date.now() + 100);
  const expiresAt = new Date(+now + 20_000);
  await enqueueAccess(prisma, { paymentId: 1, macAddress: mac, expiresAt });
  Object.assign(accessProvisioning.rows[0], { leaseUntil: new Date(+now + 100), leaseToken: "crashed" });
  let grantCount = 0;
  let revokeCount = 0;
  const router = {
    async grant() { grantCount++; },
    async revoke() { if (++revokeCount === 1) throw new Error("unreachable"); },
  };
  const worker = createAccessProvisioningWorker({ prisma, router, clock: () => now });
  assert.equal(await worker.runOnce(), 0);
  now = new Date(+now + 101);
  await worker.runOnce();
  assert.equal(grantCount, 1);
  now = expiresAt;
  await worker.runOnce();
  assert.equal(accessProvisioning.rows[0].status, "expiring");
  assert.equal(accessProvisioning.rows[0].lastError, "router_revoke_unverified");
  now = new Date(+now + 5_001);
  await worker.runOnce();
  assert.equal(accessProvisioning.rows[0].status, "expired");
  assert.equal(revokeCount, 2);
});
