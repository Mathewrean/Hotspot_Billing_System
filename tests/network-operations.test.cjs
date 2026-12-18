const test = require("node:test");
const assert = require("node:assert/strict");
const { buildOverview, createCollector } = require("../services/networkOperations");
const { openAccounting } = require("../services/networkAccounting");
const endpoint = "02:00:00:00:00:02";
const ap = "02:00:00:00:00:01";

test("preserves directions, precision and observed AP association without guessing missing counters", () => {
  const view = buildOverview({
    sessions: [{ ".id": "*1", "mac-address": endpoint, "bytes-in": "9007199254740993", "bytes-out": "4" }],
    neighbors: [{ "mac-address": ap, identity: "AP-1" }, { "mac-address": ap, identity: "duplicate" }],
    wifi: [{ interface: "cap-1", "mac-address": endpoint }],
    interfaces: [{name: "wan", "rx-byte": "80", "tx-byte": "20"}], uplink: "wan",
    apMacs: [ap], apInterfaces: { "cap-1": ap },
  });
  assert.equal(view.nodes.length, 3);
  assert.deepEqual(view.nodes.map(n => [n.kind, n.uploadBytes, n.downloadBytes]),
    [["router", "20", "80"], ["ap", null, null], ["endpoint", "9007199254740993", "4"]]);
  assert.deepEqual(view.links[1], { from: "infra:" + ap, to: "endpoint:" + endpoint, kind: "associated" });
  assert.equal(view.nodes[2].paidTransactionUploadBytes, null);
});

test("downstream links are not inferred when the radio mapping is unknown", () => {
  const view = buildOverview({ sessions: [{ ".id": "1", "mac-address": endpoint }], neighbors: [],
    interfaces: [], wifi: [{ interface: "unknown", "mac-address": endpoint }] });
  assert.equal(view.links[0].kind, "gateway");
  assert.equal(view.nodes[1].sessionDownloadBytes, null);
});

test("hosts visible without an authenticated session do not get unauthorized traffic as paid usage", () => {
  const view = buildOverview({ hosts: [{ "mac-address": endpoint, "bytes-in": "99" }],
    sessions: [], neighbors: [], interfaces: [] });
  const node = view.nodes.find(n => n.kind === "endpoint");
  assert.equal(node.status, "observed");
  assert.equal(node.sessionUploadBytes, null);
  assert.equal(node.paidTransactionUploadBytes, null);
});

test("concurrent reads share a connection and collect only approved read calls", async () => {
  const calls = [];
  let opened = 0, closed = 0;
  const collect = createCollector({ flags: {}, openClient() {
    opened++;
    return { async connect() {}, async write(args) { calls.push(args[0]); return []; }, async close() { closed++; } };
  } });
  const [left, right] = await Promise.all([collect(), collect()]);
  assert.equal(left, right);
  assert.equal(await collect(), left);
  assert.deepEqual(calls, ["/ip/hotspot/host/print", "/ip/hotspot/active/print", "/ip/neighbor/print", "/system/resource/print", "/interface/print"]);
  assert.equal(opened, 1);
  assert.equal(closed, 1);
});

test("accounting survives reconnects and ignores duplicate or late counters without counting twice", () => {
  const db = openAccounting(":memory:", { readOnly: false });
  try {
    const row = { collector: "nas-1", session: "aa-1", endpoint, payment: "order:1",
      stamp: 1, upload: "9007199254740993", download: "5", closed: false };
    assert.equal(db.record(row), true);
    assert.equal(db.record(row), false);
    assert.throws(() => db.record({ ...row, payment: "order:2", stamp: 2 }), /changed/);
    assert.throws(() => db.record({ ...row, stamp: 2, upload: "10" }), /reset/);
    assert.equal(db.record({ ...row, stamp: 2, download: "10", closed: true }), true);
    assert.equal(db.record({ ...row, stamp: 3, download: "20" }), false);
    assert.equal(db.record({ ...row, session: "aa-2", stamp: 3, upload: "7", download: "12" }), true);
    assert.equal(db.record({ ...row, session: "aa-3", payment: null, stamp: 3, upload: "1", download: "1" }), true);
    assert.deepEqual(db.metrics(endpoint, "order:1"), {
      lifetimeUploadBytes: "9007199254741001", lifetimeDownloadBytes: "23",
      paidTransactionUploadBytes: "9007199254741000", paidTransactionDownloadBytes: "22",
    });
    assert.equal(db.metrics(endpoint, undefined).paidTransactionUploadBytes, null);
  } finally { db.close(); }
});


test("live WAN and endpoint rates use timed samples; reconnects, resets and stale samples stay unknown", async () => {
  let time = 1_000_000, tick = 0;
  const other = "02:00:00:00:00:22";
  const collect = createCollector({
    now: () => time, flags: { uplink: "wan", wanDownloadBps: "20000000" },
    openClient() { return { async connect() {}, async close() {}, async write([cmd]) {
      switch(cmd) {
        case "/system/resource/print": return [{ uptime: (tick === 3 ? 5 : 900 + tick * 30) + "s" }];
        case "/interface/print": return [{ ".id": "*A", name: "wan", "tx-byte": String(1_000_000 + tick * 150_000), "rx-byte": String(1_000_000 + tick * 3_750_000) }];
        case "/ip/hotspot/active/print": return [
          { ".id": "*20", "mac-address": endpoint, uptime: (tick >= 2 ? 2 : 100 + tick * 30) + "s", "bytes-in": String(50 + tick * 30_000), "bytes-out": String(80 + tick * 60_000) },
          { ".id": "*21", "mac-address": other, uptime: (130 + tick * 30) + "s", "bytes-in": tick >= 2 ? "1" : "100", "bytes-out": "0" },
        ];
        default: return [];
      }
    } }; },
  });
  const node = (snap, address) => snap.nodes.find(n => n.label === address);
  const initial = await collect();
  assert.equal(initial.wan.downloadBps, null);
  assert.equal(node(initial, endpoint).liveUploadBps, null);
  time += 30_000; tick++;
  const second = await collect();
  assert.equal(await collect(), second);
  assert.deepEqual([second.wan.uploadBps, second.wan.downloadBps, second.wan.plannedDownloadBps, second.wan.sampleWindowSeconds],
    ["40000", "1000000", "20000000", 30]);
  assert.deepEqual([node(second, endpoint).liveUploadBps, node(second, endpoint).liveDownloadBps], ["8000", "16000"]);
  assert.equal(node(second, other).liveUploadBps, "0");
  time += 30_000; tick++;
  const third = await collect();
  assert.equal(node(third, endpoint).liveUploadBps, null);
  assert.equal(node(third, other).liveUploadBps, null);
  assert.equal(node(third, other).liveDownloadBps, "0");
  time += 30_000; tick++;
  assert.equal((await collect()).wan.downloadBps, null);
  time += 120_000; tick++;
  assert.equal((await collect()).wan.downloadBps, null);
});

test("network lifetime accounting includes recorded offline devices without summing WAN or AP counters", () => {
  const db = openAccounting(":memory:", {readOnly:false});
  try {
    assert.equal(db.networkTotals(), null);
    db.record({collector:"RB", session:"l1", endpoint, stamp:1, upload:"9007199254740993", download:"150", closed:true});
    db.record({collector:"RB", session:"l2", endpoint:ap, stamp:2, upload:"2", download:"30", closed:true});
    assert.deepEqual(db.networkTotals(), {uploadBytes:"9007199254740995",downloadBytes:"180",latestRecordAt:new Date(2).toISOString()});
  } finally { db.close(); }
});
