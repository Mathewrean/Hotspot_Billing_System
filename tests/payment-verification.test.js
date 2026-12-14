const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");

const mac = "02:11:22:33:44:55";
const checkout = "synthetic_checkout";
const trans = "FASTNET_V2_00000000-0000-4000-8000-000000000001";

function load(modulePath, overrides, returnExports = false) {
  const file = require.resolve(modulePath);
  delete require.cache[file];
  const previous = Module._load;
  const handlers = {};
  Module._load = function (id, parent, ...rest) {
    if (parent?.filename === file && id === "express") {
      const method = (path, fn) => { handlers[path] = fn; };
      return { Router: () => ({ get: method, post: method }) };
    }
    if (parent?.filename === file && Object.hasOwn(overrides, id)) return overrides[id];
    return previous.call(this, id, parent, ...rest);
  };
  try { const exports = require(file); return returnExports ? exports : handlers; } finally {
    Module._load = previous;
    delete require.cache[file];
  }
}

function response() {
  return { code: 200, body: null, set() { return this; }, status(n) { this.code = n; return this; }, json(x) { this.body = x; return this; } };
}

const logger = { warn() {}, error() {} };
test("initiation accepts a listed server amount only for an observed client device", async (t) => {
  const old = process.env.FASTNET_ACCESS_PROVISIONING_ENABLED;
  const oldEnvironment = process.env.MPESA_ENV;
  const oldLiveFlag = process.env.FASTNET_ALLOW_LIVE_PAYMENTS;
  t.after(() => {
    if (oldEnvironment == null) delete process.env.MPESA_ENV; else process.env.MPESA_ENV = oldEnvironment;
    if (oldLiveFlag == null) delete process.env.FASTNET_ALLOW_LIVE_PAYMENTS; else process.env.FASTNET_ALLOW_LIVE_PAYMENTS = oldLiveFlag;
  });
  process.env.MPESA_ENV = "sandbox";
  delete process.env.FASTNET_ALLOW_LIVE_PAYMENTS;
  t.after(() => { if (old == null) delete process.env.FASTNET_ACCESS_PROVISIONING_ENABLED;
    else process.env.FASTNET_ACCESS_PROVISIONING_ENABLED = old; });
  process.env.FASTNET_ACCESS_PROVISIONING_ENABLED = "true";
  let sent, created, observed = mac, stored, routerReady = true, access = "PENDING";
  const handlers = load("../routes/mpesaRoutes", {
    "../config/prismaClient": { payment: {
      create: async ({ data }) => { created = data; },
      updateMany: async (input) => { stored = input; return { count: 1 }; },
      findUnique: async () => ({ id: 1, status: "completed", mpesaRef: checkout, expiresAt: new Date() }),
    }, accessProvisioning: { findUnique: async () => ({ status: access }) }},
    "../services/accessProvisioningRouter": { provisioningRouterConfigured: () => routerReady },
    "../services/paymentDeviceIdentity": { resolvePaymentClientIp: () => "192.0.2.20" },
    "../config/mikrotik": { resolveObservedHotspotMac: async () => observed },
    "../config/mpesa": { isPaymentConfigured: () => true, stkPush: async (...a) => {
      sent = a; return { CheckoutRequestID: checkout }; } },
    "../src/logger": logger,
  });
  const initiate = handlers["/payments/initiate"];
  const req = { body: { phone: "+254700000000", amount: 11, macAddress: mac } };
  assert.equal((await initiate(req, response())).code, 400);
  req.body.amount = "15";
  observed = null;
  assert.equal((await initiate(req, response())).code, 409);
  assert.equal(sent, undefined);
  observed = mac;
  process.env.FASTNET_ACCESS_PROVISIONING_ENABLED = "false";
  assert.equal((await initiate(req, response())).code, 503);
  assert.equal(sent, undefined);
  process.env.FASTNET_ACCESS_PROVISIONING_ENABLED = "true";
  routerReady = false;
  assert.equal((await initiate(req, response())).code, 503);
  routerReady = true;
  process.env.MPESA_ENV = "production";
  assert.equal((await initiate(req, response())).code, 503);
  assert.equal(sent, undefined);
  process.env.MPESA_ENV = "sandbox";
  assert.equal((await initiate(req, response())).code, 200);
  assert.equal(created.macAddress, mac);
  assert.equal(created.amount, 15);
  assert.match(created.transactionId, /^FASTNET_V2_/);
  assert.deepEqual(sent.slice(0, 2), ["254700000000", 15]);
  assert.deepEqual(stored.where, { transactionId: created.transactionId, status: "pending", mpesaRef: null });
  const status = await handlers["/payments/status/:transactionId"]({ params: { transactionId: trans } }, response());
  assert.equal(status.body.data.status, "completed");
  assert.equal(status.body.data.accessStatus, "pending");
  assert.equal(status.body.data.mpesaRef, undefined);
  access = "ACTIVE";
  assert.equal((await handlers["/payments/status/:transactionId"]({ params: { transactionId: trans } }, response())).body.data.accessStatus, "expiring");
});

test("provider verification and one atomic claim are required before access enqueue", async () => {
  let state = "pending", enqueued = 0, confirmation = null, queryCalls = 0;
  const tx = { payment: { updateMany: async ({ where, data }) => {
    assert.equal(where.status, "pending");
    assert.equal(where.amount, 15);
    assert.equal(where.mpesaRef, checkout);
    if (state !== "pending") return { count: 0 };
    state = data.status;
    return { count: 1 };
  } } };
  let record = { id: 7, transactionId: trans, amount: 15, macAddress: mac };
  const handlers = load("../routes/mpesaCallback", {
    "../config/prismaClient": { payment: { findMany: async () => [{ ...record, status: state }] },
      $transaction: async (fn) => fn(tx) },
    "../config/mpesa": { isCheckoutId: (x) => x === checkout,
      queryStkPayment: async () => { queryCalls++; return confirmation; } },
    "../services/accessProvisioning": { enqueueAccess: async (txn, item) => {
      assert.equal(txn, tx); assert.equal(item.paymentId, 7); assert.equal(item.macAddress, mac);
      assert.ok(item.expiresAt > new Date()); enqueued++;
    } },
    "../src/logger": logger,
  });
  const route = handlers["/mpesa/callback"];
  const event = { Body: { stkCallback: { CheckoutRequestID: checkout, ResultCode: 0,
    CallbackMetadata: { Item: [{ Name: "Amount", Value: 15 }] } } } };
  const req = { body: event };
  record.transactionId = "legacy-record";
  assert.equal((await route(req, response())).code, 503);
  assert.equal(queryCalls, 0);
  record.transactionId = trans;
  assert.equal((await route(req, response())).code, 503);
  assert.equal(state, "pending");
  assert.equal(enqueued, 0);
  confirmation = { checkoutId: checkout, amount: 20 };
  assert.equal((await route(req, response())).code, 503);
  assert.equal(state, "pending");
  assert.equal(enqueued, 0);
  confirmation = { checkoutId: checkout, amount: "15.00" };
  const results = await Promise.all([route(req, response()), route(req, response())]);
  assert.deepEqual(results.map(x => x.code), [200, 200]);
  assert.equal(state, "completed");
  assert.equal(enqueued, 1);
  event.Body.stkCallback.ResultCode = 1;
  assert.equal((await route(req, response())).code, 200);
  assert.equal(state, "completed");
  assert.equal(enqueued, 1);
});

test("STK status query uses authenticated provider HTTPS and rejects incomplete results", async (t) => {
  const env = {
    MPESA_ENABLED: "true", MPESA_ENV: "sandbox", MPESA_SHORTCODE: "000000",
    MPESA_CONSUMER_KEY: "synthetic-key", MPESA_CONSUMER_SECRET: "synthetic-secret",
    MPESA_PASSKEY: "synthetic-passkey", MPESA_CALLBACK_URL: "https://example.invalid/callback",
  };
  const original = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  t.after(() => { for (const [k, v] of Object.entries(original)) {
    if (v == null) delete process.env[k]; else process.env[k] = v;
  } });
  Object.assign(process.env, env);
  let result = { ResponseCode: "0", CheckoutRequestID: checkout, ResultCode: "0" };
  let postCount = 0;
  const provider = load("../config/mpesa", {
    dotenv: { config() {} },
    moment: () => ({ format: () => "20261213120000" }),
    axios: {
      async get(url, options) {
        assert.match(url, /^https:\/\/sandbox\.safaricom\.co\.ke\/oauth\//);
        assert.equal(options.maxRedirects, 0);
        assert.match(options.headers.Authorization, /^Basic /);
        return { data: { access_token: "synthetic-token" } };
      },
      async post(url, body, options) {
        assert.equal(url, "https://sandbox.safaricom.co.ke/mpesa/stkpushquery/v1/query");
        assert.equal(options.maxRedirects, 0);
        assert.equal(options.headers.Authorization, "Bearer synthetic-token");
        assert.equal(body.CheckoutRequestID, checkout);
        postCount++;
        return { data: result };
      },
    },
  }, true);
  assert.equal(provider.isPaymentConfigured(), true);
  assert.deepEqual(await provider.queryStkPayment(checkout), { checkoutId: checkout, amount: undefined });
  result = { ...result, ResultCode: "1" };
  assert.equal(await provider.queryStkPayment(checkout), null);
  result = { ...result, ResultCode: "0", CheckoutRequestID: "other-checkout" };
  assert.equal(await provider.queryStkPayment(checkout), null);
  process.env.MPESA_ENABLED = "false";
  assert.equal(await provider.queryStkPayment(checkout), null);
  assert.equal(postCount, 3);
});
