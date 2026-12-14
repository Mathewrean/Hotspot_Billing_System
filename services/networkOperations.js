"use strict";

const SOURCES = Object.freeze({
  hosts: ["/ip/hotspot/host/print", "=.proplist=mac-address"],
  sessions: ["/ip/hotspot/active/print", "=.proplist=.id,mac-address,bytes-in,bytes-out"],
  neighbors: ["/ip/neighbor/print", "=.proplist=mac-address,identity,interface"],
  wifi: ["/interface/wifi/registration-table/print", "=.proplist=interface,mac-address"],
  capsman: ["/caps-man/registration-table/print", "=.proplist=interface,mac-address"],
  interfaces: ["/interface/print", "=stats=", "=.proplist=name,rx-byte,tx-byte"],
});
const mac = (value) => typeof value === "string" && /^([\da-f]{2}:){5}[\da-f]{2}$/i.test(value)
  ? value.toUpperCase() : null;
const count = (value) => {
  if ((typeof value === "number" && Number.isSafeInteger(value) && value >= 0) ||
      (typeof value === "string" && /^\d{1,20}$/.test(value))) return BigInt(value).toString();
  return null;
};
const label = (value, fallback) => typeof value === "string" && value.trim()
  ? value.trim().slice(0, 100) : fallback;
const sum = (values) => values.length && values.every((v) => v !== null)
  ? values.reduce((a, b) => a + BigInt(b), 0n).toString() : null;

function buildOverview({ sessions, hosts, neighbors, interfaces, wifi, capsman, apMacs = [], apInterfaces = {}, apUplinks = {}, uplink }) {
  const ports = interfaces ?? [];
  const selectedUplink = uplink ? ports.find((row) => row.name === uplink) : null;
  const nodes = [{
    id: "router", label: "Hotspot gateway", kind: "router", status: "online",
    uploadBytes: count(selectedUplink?.["tx-byte"]), downloadBytes: count(selectedUplink?.["rx-byte"]),
    interfaceRxBytes: count(selectedUplink?.["rx-byte"]), interfaceTxBytes: count(selectedUplink?.["tx-byte"]),
  }];
  const links = [];
  const warnings = [];
  const apParents = new Map();
  const approvedAps = new Set(apMacs.map(mac).filter(Boolean));
  const distinctNeighbors = new Set();
  for (const row of neighbors ?? []) {
    const address = mac(row["mac-address"]);
    if (!address || distinctNeighbors.has(address)) continue;
    distinctNeighbors.add(address);
    const id = "infra:" + address;
    if (approvedAps.has(address)) apParents.set(address, id);
    const portName = Object.hasOwn(apUplinks, address) ? apUplinks[address] : null;
    const port = approvedAps.has(address) && typeof portName === "string" && portName !== uplink &&
      Object.values(apUplinks).filter((name) => name === portName).length === 1
      ? ports.find((item) => item.name === portName) : null;
    nodes.push({
      id, label: label(row.identity, address), kind: approvedAps.has(address) ? "ap" : "neighbor",
      status: "observed",
      uploadBytes: count(port?.["rx-byte"]), downloadBytes: count(port?.["tx-byte"]),
      interfaceRxBytes: count(port?.["rx-byte"]), interfaceTxBytes: count(port?.["tx-byte"]),
    });
    links.push({ from: "router", to: id, kind: "neighbor" });
  }
  const endpoints = new Map();
  const sessionKeys = new Set();
  for (const row of sessions ?? []) {
    const address = mac(row["mac-address"]);
    const session = row[".id"];
    if (!address || typeof session !== "string" || !session || sessionKeys.has(session)) continue;
    sessionKeys.add(session);
    if (!endpoints.has(address)) endpoints.set(address, []);
    endpoints.get(address).push(row);
  }
  for (const row of hosts ?? []) {
    const address = mac(row["mac-address"]);
    if (address && !endpoints.has(address)) endpoints.set(address, []);
  }
  const associations = new Map();
  for (const row of [...(wifi ?? []), ...(capsman ?? [])]) {
    const address = mac(row["mac-address"]);
    const parent = typeof row.interface === "string" && Object.hasOwn(apInterfaces, row.interface)
      ? apParents.get(mac(apInterfaces[row.interface])) : null;
    if (!address || !parent) continue;
    const parents = associations.get(address) ?? new Set();
    parents.add(parent);
    associations.set(address, parents);
    if (!endpoints.has(address)) endpoints.set(address, []);
  }
  for (const [address, rows] of endpoints) {
    const id = "endpoint:" + address;
    const upload = sum(rows.map((r) => count(r["bytes-in"])));
    const download = sum(rows.map((r) => count(r["bytes-out"])));
    nodes.push({
      id, label: address, kind: "endpoint", status: rows.length ? "online" : "observed",
      uploadBytes: upload, downloadBytes: download, sessionUploadBytes: upload, sessionDownloadBytes: download,
      lifetimeUploadBytes: null, lifetimeDownloadBytes: null,
      paidTransactionUploadBytes: null, paidTransactionDownloadBytes: null,
    });
    const parents = associations.get(address);
    const parent = parents?.size === 1 ? [...parents][0] : null;
    links.push({ from: parent ?? "router", to: id, kind: parent ? "associated" : "gateway" });
  }
  for (const [kind, rows] of Object.entries({ sessions, hosts, neighbors, interfaces })) {
    if (!Array.isArray(rows)) warnings.push(kind + " could not be read from this router.");
  }
  if (!selectedUplink) warnings.push("Configure the WAN interface name to show gateway upload and download counters.");
  warnings.push("AP totals are available only for explicitly assigned, dedicated gateway ports; these are port counters, not AP radio-local traffic.");
  warnings.push("Gateway links are logical. AP links are shown only for an observed client association on a configured AP interface.");
  if (Object.keys(apInterfaces).length && !Array.isArray(wifi) && !Array.isArray(capsman)) {
    warnings.push("Wireless registration tables could not be read from this router.");
  }
  warnings.push("A host without an active authenticated session can be mapped, but the HotSpot session counter is unknown.");
  warnings.push("Lifetime and paid-transaction totals are unavailable until durable, transaction-linked accounting is connected.");
  return { observedAt: new Date().toISOString(), nodes, links, warnings };
}

function createCollector({ openClient, flags, now = Date.now }) {
  let inflight, cached, refreshedAt;
  return async () => {
    if (cached && now() - refreshedAt < 15000) return cached;
    if (inflight) return inflight;
    inflight = (async () => {
      const client = openClient();
      if (!client) return null;
      try {
        await client.connect();
        const observed = {};
        for (const [key, command] of Object.entries(SOURCES)) {
          if ((key === "wifi" || key === "capsman") && !Object.keys(flags?.apInterfaces ?? {}).length) continue;
          try {
            const result = await client.write(command);
            observed[key] = Array.isArray(result) ? result : null;
          } catch {
            observed[key] = null;
          }
        }
        if (!["sessions", "hosts", "neighbors", "interfaces"].some((key) => Array.isArray(observed[key]))) return null;
        cached = buildOverview({ ...observed, ...flags });
        refreshedAt = now();
        return cached;
      } finally {
        try { await client.close(); } catch { /* no stale connection details in the response */ }
      }
    })();
    try { return await inflight; } finally { inflight = null; }
  };
}

module.exports = { buildOverview, createCollector, count, mac };
