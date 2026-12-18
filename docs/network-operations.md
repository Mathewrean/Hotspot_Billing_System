# FastNet network operations

The existing admin sign-in protects the Network Operations page and its read-only
API, `GET /api/admin/network/overview`. The admin view refreshes every 30 seconds while visible, with manual refresh and an off switch. A disabled or unreachable router gives a
503 rather than presenting demo data as live. The page is a logical topology,
not a floor plan. Only a confirmed radio registration on a mapped interface
links a client to an AP; otherwise an active HotSpot session is linked logically
to the gateway. The HotSpot host table also contributes observed-only devices.
Existing FastNet IP-binding bypass users can be observed in that table, but
bypassing authentication does not produce an authenticated session counter.
Never treat the host table's unauthenticated counters as billed traffic. Neighbor observations can come from LLDP, CDP, or MNDP and are
not proof of a wireless association.

## Pilot deployment configuration

Use a dedicated read-only RouterOS API account, certificate-verified API-SSL
(port 8729), and restrict management-network access to the FastNet server.
Set the following in deployment secrets/configuration, never in Git:

- `NETWORK_OPS_ENABLED=true`, `NETWORK_OPS_HOST` (DNS name matching the TLS
  certificate), `NETWORK_OPS_USER`, and `NETWORK_OPS_PASSWORD`.
- `NETWORK_OPS_CA_FILE` only for a private CA trusted for this router connection.
- `NETWORK_OPS_WAN_INTERFACE` is the WAN interface name, not the LAN bridge.
- `NETWORK_OPS_AP_MACS` is a comma-separated list of approved AP neighbor MACs.
- `NETWORK_OPS_AP_INTERFACES` is a JSON object mapping observed radio registration
  interfaces to those AP MACs. This supports mapped registrations from the WiFi
  and legacy CAPsMAN paths. Autonomous APs need a separate authenticated
  controller connector for client associations.
- `NETWORK_OPS_AP_UPLINKS` is a JSON object mapping each uppercase AP MAC to its
  own dedicated gateway-facing port. Use only dedicated ports, never a shared
  trunk. These wire-side totals include all port traffic, not radio-local traffic.

Unknown byte counts stay unknown, not zero. In the live HotSpot view, bytes
received from a client are client upload; bytes sent to a client are download.
For a WAN port, TX is gateway upload and RX is download. For an AP's dedicated
gateway-facing port, the gateway receives AP upload and sends AP download.
Do not sum totals across network layers: that counts the same traffic twice.

## Persistent accounting for paid sessions

Set `NETWORK_OPS_ACCOUNTING_DB` to an absolute path in a private, backed-up
directory outside the repository. The ledger supports normalized records from
a trusted accounting export. The admin API reads it; it offers no public ingest.
Populate and refresh it by piping trusted, normalized JSONL into
`node scripts/import-network-accounting.js`. The collector-facing fields are
`collector` (stable NAS identifier), `session` (unique for each NAS accounting
generation), `endpoint` (colon-separated MAC), `payment` (FastNet transaction ID
from trusted provisioning, or null), `stamp` (Unix time in milliseconds),
`upload`, `download` (normalized cumulative bytes, preferably decimal strings),
and `closed` (boolean). A counter reset requires a new session identifier.
Choose monotonic event timestamps within each session. Retries and out-of-order
records cannot double-count. A payment identifier must be bound on the first
record and cannot be changed later.

Live HotSpot totals are separate from imported accounting. Lifetime means
*since collection began*, based on imported records for the observed MAC,
not all historical usage and not a guarantee of identity across MAC rotation.
Current paid totals are shown only when there is exactly one active completed
payment matching the endpoint and accounting explicitly uses its transaction ID.
The totals include recorded sessions for that payment, even after reconnects.
They are operational metrics, not a billing or settlement guarantee.

No RADIUS listener or automatic export/provisioning hookup is included. The pilot
needs a trusted Start/Interim/Stop export with Octets and Gigawords normalized
to exact counts, plus a verified session-to-payment identifier from provisioning.
Test direction and lifecycle on a lab router before using the counters for
billing. In particular, pilot either authenticated accounting or a separately
validated per-endpoint meter for packages that currently use IP-binding bypass.
Do not ingest shared network traffic or packet payloads.

## Local verification

Use Node 22.13+ and run `node --test tests/network-operations*.test.cjs` from the
repository root. Synthetic records are used; the tests do not contact a router
or M-Pesa. No deployment setup or migration is run by the test.

## Mixed-vendor access points on one network

The MikroTik RB owns gateway and billing-session observations. New access
points can contribute topology observations without changes to the ledger or to
the UI: integrate each supported controller using its authenticated, read-only
management interface, then combine the observations into one normalized file
for this gateway/site. Configure the absolute path via
`NETWORK_OPS_AP_SNAPSHOT_FILE`. Keep the file outside Git, not writable by group
or others, and readable only by the required operator and FastNet service.
The exporter should write an atomic replacement, not truncate the current file
in place. This contract is implemented; vendor-specific exporters are not yet
included. The existing MikroTik neighbor/CAPsMAN path works without this file.

The JSON is an object with integer `version: 1` and an `accessPoints` array.
Each row has a stable unique `managementMac` (not a radio BSSID), optional
`label`, integer `observedAt` (Unix milliseconds), and `clients` (a list of
observed colon-separated MACs). Optional `uplinkUploadBytes` and
`uplinkDownloadBytes` must be decimal strings representing totals in the AP's
direction from a trusted dedicated measurement source, never added to the
gateway counters. At most 128 APs and 10,000 associations may be sent per
snapshot; these are input limits, not tested production capacity. APs with
stale observations retain their label but lose their controller-supplied
counter and client links. If multiple fresh sources claim the same client on
different APs, its AP link is suppressed rather than guessed.

The 3D map can focus on an AP, and device search and table pages keep large
inventories navigable. The current rollout is one gateway/site. Keep APs
bridging the managed client network back to the gateway when per-client billing
is required. If an extender puts clients behind its own NAT, first validate
how client identities and accounting will be reported; the AP association alone
cannot establish paid usage. Before multiple sites/gateways, namespace device
observations by site and review collector scheduling, data retention and
accounting storage; do not reuse the single-site import across sites.


## Traffic and usage panel

- **Live internet speed** is average WAN throughput between two router samples
  (TX upload, RX download), not the provisioned capacity. If known, enter your
  ISP's advertised rates in bits/s via `NETWORK_OPS_WAN_UPLOAD_BPS` and
  `NETWORK_OPS_WAN_DOWNLOAD_BPS`; FastNet does not run an active speed test.
- **Live client speed** uses successive authenticated HotSpot session counters.
  The first reading, missing uptime/counters, a replaced session, a counter
  reset, a router reboot or a sampling gap over 90 seconds leaves the rate
  unknown. Overlapping admin reads share one cached sample. The display does
  not report RF link rates, identify people from MACs, or change router queues.
- **Advertised package** is shown only for one matching, unexpired completed
  purchase with a known price. It is not a confirmation of queue enforcement.
- **Router WAN counters** reset when the router/interface resets and are not
  lifetime totals. **Lifetime accounted usage** sums the imported ledger,
  including recorded devices that are offline. It is not an ISP total. The
  network ledger roll-up can lag imports by up to one minute. For large sites,
  benchmark this pilot roll-up and add an incremental aggregate before running
  it on a high-volume ledger.
- **Current session** is the cumulative upload/download for an authenticated
  HotSpot session (aggregated by device if several are active). Devices using
  IP-binding bypass won't have this session telemetry unless a supported meter
  is added. Paid-transaction and lifetime bytes retain the existing ledger
  requirements. Do not add these figures together or bill from speed samples.

Validate readings on a lab RB with known traffic in each direction before using
them for operational decisions.

The compact overview starts with WAN throughput and accounted lifetime usage.
The Devices list defaults to clients with active devices first; search also
matches the upstream access point. Use the selector for infrastructure, or
expand a device to see its current paid-transaction counters and advertised
package. The topology and the raw WAN counters live in separate disclosures so
operators can scan the numbers without scrolling past the map.
