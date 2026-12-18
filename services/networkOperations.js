"use strict";

const SOURCES = Object.freeze({
  hosts: ["/ip/hotspot/host/print", "=.proplist=mac-address"],
  sessions: ["/ip/hotspot/active/print", "=.proplist=.id,mac-address,bytes-in,bytes-out,uptime"],
  neighbors: ["/ip/neighbor/print", "=.proplist=mac-address,identity,interface"],
  wifi: ["/interface/wifi/registration-table/print", "=.proplist=interface,mac-address"],
  capsman: ["/caps-man/registration-table/print", "=.proplist=interface,mac-address"],
  system: ["/system/resource/print", "=.proplist=uptime"],
  interfaces: ["/interface/print", "=stats=", "=.proplist=.id,name,rx-byte,tx-byte"],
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

// RouterOS commonly returns unit strings; older versions may include a clock.
function uptimeSeconds(value) {
  if (typeof value !== "string") return null;
  const match = /^(?:(\d+)w)?(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
  const clock = /^(?:(\d+)w)?(?:(\d+)d)?(\d+):(\d{2}):(\d{2})$/.exec(value);
  const parts = match?.slice(1) ?? clock?.slice(1);
  if (!parts?.some(Boolean)) return null;
  const seconds = parts.reduce((total, part, i) => total + Number(part ?? 0) * [604800,86400,3600,60,1][i], 0);
  return Number.isSafeInteger(seconds) ? seconds : null;
}

function sameClock(before, after, elapsed) {
  return before !== null && after !== null && after >= before &&
    Math.abs((after - before) * 1000 - elapsed) <= 4000;
}

function bytesRate(before, after, elapsed) {
  if (before == null || after == null || !Number.isSafeInteger(elapsed) || elapsed < 1000 || elapsed > 90_000) return null;
  const delta = BigInt(after) - BigInt(before);
  return delta < 0n ? null : (delta * 8000n / BigInt(elapsed)).toString();
}

function sessionGroups(sessions) {
  const groups = new Map(), seen = new Set();
  for (const row of sessions ?? []) {
    const address = mac(row["mac-address"]), session = row[".id"];
    if (!address || typeof session !== "string" || !session || seen.has(session)) continue;
    seen.add(session);
    if (!groups.has(address)) groups.set(address, []);
    groups.get(address).push(row);
  }
  return groups;
}

function attachRates(view, current, previous, flags) {
  const elapsed = (source) => current.stamps[source] - previous?.stamps[source];
  const sameRouter = previous && sameClock(uptimeSeconds(previous.system?.[0]?.uptime),
    uptimeSeconds(current.system?.[0]?.uptime), elapsed("system"));
  const oldGroups = sessionGroups(previous?.sessions), groups = sessionGroups(current.sessions);
  const wanName = flags?.uplink;
  const port = wanName && current.interfaces?.find((x) => x.name === wanName);
  const oldPort = wanName && previous?.interfaces?.find((x) => x.name === wanName);
  const stablePort = sameRouter && typeof port?.[".id"] === "string" && port[".id"] === oldPort?.[".id"];

  for (const node of view.nodes) {
    node.liveUploadBps = node.liveDownloadBps = null;
    if (node.kind === "router" && stablePort) {
      node.liveUploadBps = bytesRate(count(oldPort["tx-byte"]), count(port["tx-byte"]), elapsed("interfaces"));
      node.liveDownloadBps = bytesRate(count(oldPort["rx-byte"]), count(port["rx-byte"]), elapsed("interfaces"));
    }
    if (node.kind !== "endpoint" || !sameRouter) continue;
    const before = oldGroups.get(node.label), after = groups.get(node.label);
    if (!before || !after || before.length !== after.length) continue;
    const oldById = new Map(before.map((row) => [row[".id"], row]));
    const windowMs = elapsed("sessions");
    if (!after.every((row) => {
      const old = oldById.get(row[".id"]);
      return old && sameClock(uptimeSeconds(old.uptime), uptimeSeconds(row.uptime), windowMs);
    })) continue;
    for (const [property, key] of [["liveUploadBps", "bytes-in"], ["liveDownloadBps", "bytes-out"]]) {
      // Check each session independently so a reset cannot be hidden by another user's traffic.
      const deltas = after.map((row) => {
        const a = count(oldById.get(row[".id"])[key]), b = count(row[key]);
        return a == null || b == null || BigInt(b) < BigInt(a) ? null : (BigInt(b) - BigInt(a)).toString();
      });
      node[property] = bytesRate("0", sum(deltas), windowMs);
    }
  }
  const router = view.nodes.find(({ kind }) => kind === "router");
  view.wan = {
    interface: wanName ?? null,
    sampleWindowSeconds: stablePort && elapsed("interfaces") >= 1000 && elapsed("interfaces") <= 90_000
      ? elapsed("interfaces") / 1000 : null,
    plannedUploadBps: flags?.wanUploadBps ?? null,
    plannedDownloadBps: flags?.wanDownloadBps ?? null,
    uploadBps: router.liveUploadBps, downloadBps: router.liveDownloadBps,
    uploadBytes: router.uploadBytes, downloadBytes: router.downloadBytes,
  };
}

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
  const endpoints = sessionGroups(sessions);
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
  let inflight, cached, refreshedAt, previous;
  return async () => {
    if (cached && now() - refreshedAt < 15000) return cached;
    if (inflight) return inflight;
    inflight = (async () => {
      const client = openClient();
      if (!client) { previous = undefined; return null; }
      try {
        await client.connect();
        const observed = { stamps: {} };
        for (const [key, command] of Object.entries(SOURCES)) {
          if ((key === "wifi" || key === "capsman") && !Object.keys(flags?.apInterfaces ?? {}).length) continue;
          try {
            const result = await client.write(command);
            observed[key] = Array.isArray(result) ? result : null;
            observed.stamps[key] = now();
          } catch {
            observed[key] = null;
          }
        }
        if (!["sessions", "hosts", "neighbors", "interfaces"].some((key) => Array.isArray(observed[key]))) { previous = undefined; return null; }
        cached = buildOverview({ ...observed, ...flags });
        attachRates(cached, observed, previous, flags);
        previous = observed;
        refreshedAt = now();
        return cached;
      } catch (error) {
        previous = undefined;
        throw error;
      } finally {
        try { await client.close(); } catch { /* no stale connection details in the response */ }
      }
    })();
    try { return await inflight; } finally { inflight = null; }
  };
}

module.exports = { buildOverview, createCollector, count, mac };
