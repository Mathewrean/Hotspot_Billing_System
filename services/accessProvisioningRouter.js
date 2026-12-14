// Only modifies bindings owned by this worker, never untagged router state.
function normalizeMac(value) {
  if (typeof value !== "string" || !/^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(value)) {
    throw new Error("invalid_device_mac");
  }
  const mac = value.toUpperCase();
  if (mac === "00:00:00:00:00:00" || (parseInt(mac.slice(0, 2), 16) & 1)) {
    throw new Error("invalid_device_mac");
  }
  return mac;
}

function provisioningRouterConfigured(env = process.env) {
  const port = Number(env.FASTNET_PROVISIONING_TLS_PORT || 8729);
  const server = env.FASTNET_PROVISIONING_HOTSPOT_SERVER;
  return env.MIKROTIK_ENABLED === "true" && Boolean(env.MIKROTIK_HOST) &&
    Boolean(env.MIKROTIK_USER) && Boolean(env.MIKROTIK_PASSWORD) &&
    Number.isInteger(port) && port > 0 && port <= 65535 &&
    typeof server === "string" && /^[a-zA-Z0-9_.-]{1,64}$/.test(server) && server.toLowerCase() !== "all";
}

function createProvisioningRouter({ env = process.env, clientFactory } = {}) {
  const server = env.FASTNET_PROVISIONING_HOTSPOT_SERVER;
  const makeClient = clientFactory || (() => {
    if (env.MIKROTIK_ENABLED !== "true" || !env.MIKROTIK_HOST ||
        !env.MIKROTIK_USER || !env.MIKROTIK_PASSWORD) {
      throw new Error("provisioning_router_unavailable");
    }
    const port = Number(env.FASTNET_PROVISIONING_TLS_PORT || 8729);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("invalid_router_port");
    const { RouterOSAPI } = require("node-routeros");
    return new RouterOSAPI({
      host: env.MIKROTIK_HOST, user: env.MIKROTIK_USER, password: env.MIKROTIK_PASSWORD,
      port, tls: { rejectUnauthorized: true, servername: env.MIKROTIK_HOST }, timeout: 5,
    });
  });

  async function usingRouter(job, operation) {
    const mac = normalizeMac(job.macAddress);
    if (!Number.isSafeInteger(job.paymentId) || job.paymentId <= 0) throw new Error("invalid_payment");
    if (!server || !/^[a-zA-Z0-9_.-]{1,64}$/.test(server) || server.toLowerCase() === "all") {
      throw new Error("provisioning_hotspot_scope_missing");
    }
    const comment = "FastNet managed access " + mac;
    const client = makeClient();
    let timer;
    try {
      return await Promise.race([
        (async () => {
          await client.connect();
          const read = async () => {
            const rows = await client.write("/ip/hotspot/ip-binding/print", [
              "?mac-address=" + mac,
              "=.proplist=.id,mac-address,server,type,comment,disabled",
            ]);
            if (!Array.isArray(rows)) throw new Error("unverified_router_response");
            return rows.filter(row => row.comment === comment &&
              String(row["mac-address"]).toUpperCase() === mac && row.server === server);
          };
          return await operation({ client, read, mac, comment });
        })(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("router_request_timeout")), 20_000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
      try { Promise.resolve(client.close()).catch(() => {}); } catch { /* Already closed. */ }
    }
  }

  async function grant(job) {
    await usingRouter(job, async ({ client, read, mac, comment }) => {
      const current = await read();
      const usable = (row) => row.type === "bypassed" && ["false", "no", false].includes(row.disabled);
      if (current.length > 1 || (current.length && !usable(current[0]))) {
        throw new Error("unexpected_managed_binding");
      }
      if (!current.length) {
        await client.write("/ip/hotspot/ip-binding/add", [
          "=mac-address=" + mac, "=server=" + server, "=type=bypassed",
          "=disabled=no", "=comment=" + comment,
        ]);
      }
      const verified = await read();
      if (verified.length !== 1 || !usable(verified[0])) throw new Error("router_grant_unverified");
    });
  }

  async function revoke(job) {
    await usingRouter(job, async ({ client, read }) => {
      const owned = await read();
      for (const row of owned) {
        if (!/^\*[0-9A-F]+$/i.test(row[".id"])) throw new Error("unverified_router_binding");
        await client.write("/ip/hotspot/ip-binding/remove", ["=.id=" + row[".id"]]);
      }
      if ((await read()).length) throw new Error("router_revoke_unverified");
    });
  }

  return { grant, revoke };
}

module.exports = { normalizeMac, createProvisioningRouter, provisioningRouterConfigured };
