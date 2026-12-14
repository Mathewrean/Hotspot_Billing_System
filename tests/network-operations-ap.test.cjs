"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { mergeAccessPoints } = require("../services/accessPointInventory");
const now = 1_000_000;
const mgmtA = "02:00:00:00:00:01", mgmtB = "02:00:00:00:00:02";
const clientA = "02:00:00:00:10:01", clientB = "02:00:00:00:10:02";
const ep = (id) => "endpoint:" + id;
const ap = (id) => "infra:" + id;
function base() { return {
  nodes: [{ id: "router", kind: "router" }, { id: ep(clientA), kind: "endpoint", status: "online", sessionUploadBytes: "43" }],
  links: [{ from: "router", to: ep(clientA), kind: "gateway" }],
  warnings: [],
}; }
function radio(managementMac, clients, observedAt = now) {
  return { managementMac, clients, observedAt, label: "Managed AP", uplinkUploadBytes: "90" };
}

test("multiple controller APs map the same site without modifying billing-session counters", () => {
  const data = mergeAccessPoints(base(), { version: 1, accessPoints: [
    radio(mgmtA, [clientA]), radio(mgmtB, [clientB]),
  ] }, now);
  assert.deepEqual(data.links, [
    { from: ap(mgmtA), to: ep(clientA), kind: "associated" },
    { from: ap(mgmtB), to: ep(clientB), kind: "associated" },
  ]);
  assert.equal(data.nodes.find(n => n.id === ep(clientA)).sessionUploadBytes, "43");
  assert.equal(data.nodes.find(n => n.id === ep(clientB)).paidTransactionUploadBytes, null);
  assert.equal(data.nodes.find(n => n.id === ap(mgmtA)).uploadBytes, "90");
});

test("conflicting reports hide guessed AP links; stale reports hide counters and associations", () => {
  const conflicted = mergeAccessPoints(base(), { version: 1, accessPoints: [
    radio(mgmtA, [clientA]), radio(mgmtB, [clientA]),
  ] }, now);
  assert.equal(conflicted.links[0].kind, "gateway");
  assert.match(conflicted.warnings[0], /conflicting/);
  const stale = mergeAccessPoints(base(), { version: 1, accessPoints: [
    radio(mgmtA, [clientB], now - 91_000),
  ] }, now);
  assert.equal(stale.nodes.find(n => n.id === ap(mgmtA)).uploadBytes, null);
  assert.ok(!stale.nodes.some(n => n.id === ep(clientB)));
  assert.match(stale.warnings[0], /stale/);
});

test("duplicate management MACs cannot make a phantom AP", () => {
  assert.throws(() => mergeAccessPoints(base(), {
    version: 1, accessPoints: [radio(mgmtA, []), radio(mgmtA.toLowerCase(), [])],
  }, now), /duplicate/);
});

test("maps 32 APs and 1024 associated endpoints in one snapshot", () => {
  const hex = (value) => value.toString(16).padStart(2, "0");
  const accessPoints = Array.from({length: 32}, (_, i) =>
    radio("02:00:00:00:20:" + hex(i), Array.from({length: 32}, (_, j) =>
      "02:00:00:10:" + hex(i) + ":" + hex(j))));
  const data = mergeAccessPoints({ nodes: [{id: "router", kind: "router"}], links: [], warnings: [] },
    { version: 1, accessPoints }, now);
  assert.equal(data.nodes.length, 1 + 32 + 1024);
  assert.equal(data.links.length, 1024);
});
