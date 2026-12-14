"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { mac, count } = require("./networkOperations");
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_APS = 128;
const MAX_ASSOCIATIONS = 10_000;
const MAX_AGE_MS = 90_000;

function readSnapshot(file) {
  if (!path.isAbsolute(file)) throw new Error("Use an absolute path for the AP snapshot.");
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size > MAX_BYTES || (stat.mode & 0o022)) {
      throw new Error("The AP snapshot must be a private, bounded regular file.");
    }
    const buffer = Buffer.alloc(stat.size + 1);
    const got = fs.readSync(fd, buffer, 0, buffer.length, 0);
    if (got !== stat.size) throw new Error("The AP snapshot changed during the read.");
    return JSON.parse(buffer.toString("utf8", 0, got));
  } finally {
    fs.closeSync(fd);
  }
}

// Accept normalized observations written by an explicitly configured local controller adapter.
// Never treat an association as proof of payment, and never give a client two inferred parents.
function mergeAccessPoints(view, snapshot, now = Date.now()) {
  if (snapshot?.version !== 1 || !Array.isArray(snapshot.accessPoints) ||
      snapshot.accessPoints.length > MAX_APS) throw new Error("Invalid AP snapshot schema.");
  const nodes = new Map(view.nodes.map((row) => [row.id, row]));
  const links = view.links.filter((row) => !row.to.startsWith("endpoint:"));
  const associations = new Map();
  function associate(endpoint, ap) {
    if (!associations.has(endpoint)) associations.set(endpoint, new Set());
    associations.get(endpoint).add(ap);
  }
  for (const link of view.links) {
    if (link.kind === "associated" && link.to.startsWith("endpoint:")) associate(link.to, link.from);
  }

  let stale = 0, clientCount = 0;
  const seen = new Set();
  for (const row of snapshot.accessPoints) {
    const address = mac(row?.managementMac);
    if (!address || seen.has(address) || !Array.isArray(row.clients) ||
        !Number.isSafeInteger(row.observedAt)) throw new Error("Invalid or duplicate AP observation.");
    seen.add(address);
    clientCount += row.clients.length;
    if (clientCount > MAX_ASSOCIATIONS) throw new Error("Too many AP associations in one snapshot.");
    const id = "infra:" + address;
    const prior = nodes.get(id);
    const fresh = row.observedAt <= now + 5_000 && now - row.observedAt <= MAX_AGE_MS;
    const cleanLabel = typeof row.label === "string" ? row.label.trim().slice(0, 100) : "";
    nodes.set(id, {
      ...prior, id, kind: "ap", status: "observed", label: cleanLabel || prior?.label || address,
      uploadBytes: prior?.uploadBytes ?? (fresh ? count(row.uplinkUploadBytes) : null),
      downloadBytes: prior?.downloadBytes ?? (fresh ? count(row.uplinkDownloadBytes) : null),
    });
    if (!fresh) { stale++; continue; }
    for (const raw of row.clients) {
      const address = mac(raw);
      if (!address) throw new Error("Invalid client MAC in AP snapshot.");
      const endpoint = "endpoint:" + address;
      if (!nodes.has(endpoint)) nodes.set(endpoint, {
        id: endpoint, label: address, kind: "endpoint", status: "observed",
        uploadBytes: null, downloadBytes: null,
        sessionUploadBytes: null, sessionDownloadBytes: null,
        lifetimeUploadBytes: null, lifetimeDownloadBytes: null,
        paidTransactionUploadBytes: null, paidTransactionDownloadBytes: null,
      });
      associate(endpoint, id);
    }
  }
  let ambiguous = 0;
  const logical = new Map(view.links.filter((row) => row.kind === "gateway").map((row) => [row.to, row]));
  for (const node of nodes.values()) {
    if (node.kind !== "endpoint") continue;
    const parents = associations.get(node.id);
    if (parents?.size === 1) links.push({ from: [...parents][0], to: node.id, kind: "associated" });
    else {
      if (parents && parents.size > 1) ambiguous++;
      const fallback = logical.get(node.id);
      if (fallback) links.push(fallback);
      else if (node.status === "online" && nodes.has("router")) {
        links.push({ from: "router", to: node.id, kind: "gateway" });
      }
    }
  }
  const warnings = [...view.warnings];
  if (stale) warnings.push(stale + " AP controller observations are stale; their client links and counters are hidden.");
  if (ambiguous) warnings.push(ambiguous + " endpoints have conflicting AP observations; their AP links are hidden.");
  return { ...view, nodes: [...nodes.values()], links, warnings };
}

module.exports = { readSnapshot, mergeAccessPoints };
