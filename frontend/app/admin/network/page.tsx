"use client"

import Link from "next/link"
import { useEffect, useMemo, useState } from "react"
import AdminHeader from "@/components/admin/AdminHeader"
import { RequireAdmin } from "@/components/admin/RequireAdmin"
import { apiClient, type NetworkNode, type NetworkOverview } from "@/lib/api"

const counterPairs = [
  ["Observed", "uploadBytes", "downloadBytes"],
  ["Interface RX / TX", "interfaceRxBytes", "interfaceTxBytes"],
  ["Current session", "sessionUploadBytes", "sessionDownloadBytes"],
  ["Lifetime", "lifetimeUploadBytes", "lifetimeDownloadBytes"],
  ["Paid transaction", "paidTransactionUploadBytes", "paidTransactionDownloadBytes"],
] as const
const number = (value?: string | null) =>
  typeof value === "string" && /^\d{1,40}$/.test(value) ? BigInt(value) : null

function scaled(value: bigint, base: bigint, units: string[]) {
  let divisor = 1n
  let unit = 0
  while (unit < units.length - 1 && value >= divisor * base) {
    divisor *= base
    unit++
  }
  if (!unit) return `${value.toLocaleString()} ${units[unit]}`
  const hundredths = (value * 100n + divisor / 2n) / divisor
  const digits = (hundredths % 100n).toString().padStart(2, "0").replace(/0+$/, "")
  return `${(hundredths / 100n).toLocaleString()}${digits ? "." + digits : ""} ${units[unit]}`
}
const counter = (value?: string | null) => {
  const n = number(value)
  return n === null ? "Unknown" : scaled(n, 1024n, ["B", "KiB", "MiB", "GiB", "TiB", "PiB", "EiB"])
}
const speed = (value?: string | null) => {
  const n = number(value)
  return n === null ? "Unknown" : scaled(n, 1000n, ["bps", "kbps", "Mbps", "Gbps", "Tbps", "Pbps", "Ebps"])
}
const combined = (up?: string | null, down?: string | null) => {
  const a = number(up), b = number(down)
  return counter(a === null || b === null ? null : (a + b).toString())
}
const observationTime = (value: string) =>
  Number.isNaN(Date.parse(value)) ? "Unknown" : new Date(value).toLocaleString()

function TrafficSummary({ data }: { data: NetworkOverview }) {
  const wan = data.wan
  const ledger = data.accountedNetwork
  return <section aria-labelledby="traffic-title" className="space-y-3">
    <h2 id="traffic-title" className="text-xl font-bold">Traffic and usage</h2>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <article className="fastnet-panel p-4"><h3 className="font-semibold">Live internet speed</h3>
        <p className="mt-2">Down: <strong>{speed(wan?.downloadBps)}</strong></p>
        <p>Up: <strong>{speed(wan?.uploadBps)}</strong></p>
        <p className="mt-2 text-sm text-muted-foreground">{wan?.sampleWindowSeconds == null
          ? "Needs two comparable router readings."
          : `Average over ${Math.round(wan.sampleWindowSeconds)} seconds${wan.interface ? " on " + wan.interface : ""}.`}</p>
      </article>
      <article className="fastnet-panel p-4"><h3 className="font-semibold">Configured internet plan</h3>
        <p className="mt-2">Down: <strong>{speed(wan?.plannedDownloadBps)}</strong></p>
        <p>Up: <strong>{speed(wan?.plannedUploadBps)}</strong></p>
        <p className="mt-2 text-sm text-muted-foreground">Operator-entered ISP speeds, not a speed test or a link rate.</p>
      </article>
      <article className="fastnet-panel p-4"><h3 className="font-semibold">Router WAN counters</h3>
        <p className="mt-2">Down: <strong>{counter(wan?.downloadBytes)}</strong></p>
        <p>Up: <strong>{counter(wan?.uploadBytes)}</strong></p>
        <p className="mt-2 text-sm text-muted-foreground">Since the WAN counters last reset. This is not lifetime usage.</p>
      </article>
      <article className="fastnet-panel p-4"><h3 className="font-semibold">Lifetime accounted usage</h3>
        <p className="mt-2 text-lg font-bold">{combined(ledger?.uploadBytes, ledger?.downloadBytes)}</p>
        <p className="text-sm">Down: {counter(ledger?.downloadBytes)} · Up: {counter(ledger?.uploadBytes)}</p>
        <p className="mt-2 text-sm text-muted-foreground">{ledger
          ? `Imported sessions only. Latest record: ${observationTime(ledger.latestRecordAt)}.`
          : "Requires imported accounting records."}</p>
      </article>
    </div>
  </section>
}

function Topology({ data }: { data: NetworkOverview }) {
  const [yaw, setYaw] = useState(20)
  const [pitch, setPitch] = useState(25)
  const [zoom, setZoom] = useState(100)
  const points = useMemo(() => {
    const bands = { router: -100, ap: -35, endpoint: 40, neighbor: 100 }
    const grouped = Object.entries(bands)
    return grouped.flatMap(([kind, height]) => {
      const nodes = data.nodes.filter(node => node.kind === kind)
      return nodes.map((node, index) => {
        const angle = (2 * Math.PI * index) / nodes.length
        const ring = nodes.length === 1 ? 0 : kind === "router" ? 45 : 105
        const x = Math.cos(angle) * ring
        const z = Math.sin(angle) * ring
        const a = yaw * Math.PI / 180
        const b = pitch * Math.PI / 180
        const u = x * Math.cos(a) - z * Math.sin(a)
        const depth = x * Math.sin(a) + z * Math.cos(a)
        const v = height * Math.cos(b) - depth * Math.sin(b)
        const w = height * Math.sin(b) + depth * Math.cos(b)
        const scale = 380 / (380 - w) * zoom / 100
        return { node, x: 350 + u * scale, y: 200 + v * scale, depth: w, radius: 7 * scale }
      })
    }).sort((a, b) => a.depth - b.depth)
  }, [data.nodes, yaw, pitch, zoom])
  const map = new Map(points.map(point => [point.node.id, point]))
  return <section aria-labelledby="topology-title" className="fastnet-panel space-y-3 p-4">
    <h2 id="topology-title" className="font-bold">3D logical topology</h2>
    <p className="text-sm">Dashed links are observed or inferred relationships, not a physical wiring map. The tables below provide the same data without using the graphic.</p>
    <div className="flex flex-wrap items-center gap-3">
      <label className="flex items-center gap-2">Rotation <input type="range" min="-180" max="180" value={yaw} onChange={e => setYaw(Number(e.target.value))} /></label>
      <label className="flex items-center gap-2">Tilt <input type="range" min="-70" max="70" value={pitch} onChange={e => setPitch(Number(e.target.value))} /></label>
      <label className="flex items-center gap-2">Zoom <input type="range" min="60" max="140" value={zoom} onChange={e => setZoom(Number(e.target.value))} /></label>
      <button className="action-secondary px-3 py-2" onClick={() => { setYaw(20); setPitch(25); setZoom(100) }}>Reset view</button>
    </div>
    <svg viewBox="0 0 700 400" className="fastnet-map block w-full" aria-hidden="true">
      {data.links.map(({ from, to, kind }, i) => {
        const a = map.get(from), b = map.get(to)
        return a && b ? <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="currentColor" strokeOpacity=".45" strokeDasharray={kind === "gateway" ? "7 4" : "3 4"} /> : null
      })}
      {points.map(({ node, x, y, radius }) => <g key={node.id}>
        <circle cx={x} cy={y} r={radius} stroke="currentColor" fill={node.status === "online" ? "var(--fn-primary)" : "var(--fn-surface)"} />
        <text x={x + radius + 3} y={y + 4} fontSize="12" fill="currentColor">{node.label.length > 30 ? node.label.slice(0, 27) + "..." : node.label}</text>
      </g>)}
    </svg>
  </section>
}

function Overview() {
  const [data, setData] = useState<NetworkOverview | null>(null)
  const [state, setState] = useState<"loading" | "ready" | "unavailable">("loading")
  const [refresh, setRefresh] = useState(0)
  const [autoRefresh, setAutoRefresh] = useState(true)
  useEffect(() => {
    const controller = new AbortController()
    let nextRefresh: number | undefined
    const read = async (explicit = false) => {
      if (explicit || !document.hidden) {
        const response = await apiClient.getAdminNetworkOverview(controller.signal)
        if (controller.signal.aborted) return
        const next = response.data
        if (response.success && next && Array.isArray(next.nodes) && Array.isArray(next.links) && Array.isArray(next.warnings)) {
          setData(next)
          setState("ready")
        } else {
          setData(null)
          setState("unavailable")
        }
      }
      if (autoRefresh && !controller.signal.aborted) {
        nextRefresh = window.setTimeout(() => { void read() }, 30_000)
      }
    }
    void read(true)
    return () => {
      controller.abort()
      window.clearTimeout(nextRefresh)
    }
  }, [refresh, autoRefresh])

  const [apFilter, setApFilter] = useState("")
  const [search, setSearch] = useState("")
  const [devicePage, setDevicePage] = useState(0)
  const labels = new Map(data?.nodes.map(node => [node.id, node.label]) ?? [])
  const upstream = new Map(data?.links.map(link => [link.to, labels.get(link.from)]))
  const term = search.trim().toLowerCase()
  const filtered = data?.nodes.filter(node => !term || node.label.toLowerCase().includes(term) || node.kind.includes(term)) ?? []
  const page = Math.min(devicePage, Math.max(0, Math.ceil(filtered.length / 50) - 1))
  const aps = data?.nodes.filter(node => node.kind === "ap") ?? []
  const activeAp = aps.some(ap => ap.id === apFilter) ? apFilter : ""
  const apClients = new Set(data?.links.filter(link => link.kind === "associated" && link.from === activeAp).map(link => link.to))
  const endpoints = data?.nodes.filter(node => node.kind === "endpoint") ?? []
  const scope = activeAp ? endpoints.filter(node => apClients.has(node.id)) : endpoints
  const renderedNodes = scope.length > 60 && !activeAp ? [] : scope.slice(0, 60)
  const topology = data ? { ...data,
    nodes: [...data.nodes.filter(node => node.kind !== "endpoint"), ...renderedNodes] } : null
  return <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-8">
    <Link href="/admin" className="underline">Back to admin</Link>
    <header className="flex flex-wrap justify-between gap-3">
      <div><h1 className="text-3xl font-bold">Network overview</h1><p>Read-only network observations and separately recorded traffic counters.</p></div>
      <div className="flex flex-wrap items-center gap-3"><label className="flex items-center gap-2"><input type="checkbox" checked={autoRefresh} onChange={e => setAutoRefresh(e.target.checked)} /> Refresh every 30 seconds</label>
      <button disabled={state === "loading"} className="action-secondary px-4 py-2 disabled:opacity-50" onClick={() => { setState("loading"); setRefresh(n => n + 1) }}>Refresh</button></div>
    </header>
    <div aria-live="polite">
      {state === "loading" && <p>Loading network observations…</p>}
      {state === "unavailable" && <p>Network observations are unavailable or disabled. No substitute data is shown.</p>}
    </div>
    {state === "ready" && data && <>
      <p>Observation time: <time dateTime={data.observedAt}>{Number.isNaN(Date.parse(data.observedAt)) ? "Unknown" : new Date(data.observedAt).toLocaleString()}</time></p>
      <TrafficSummary data={data} />
      {data.warnings.length > 0 && <aside className="fastnet-panel p-4" aria-label="Observation warnings"><ul className="list-disc pl-5">{data.warnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul></aside>}
      {data.nodes.length === 0 && <p>No nodes were reported in this snapshot.</p>}
      {topology && data.nodes.length > 0 && <>
        {aps.length > 0 && <label className="flex flex-wrap items-center gap-2">Map focus
          <select className="rounded-md border bg-card p-2 text-foreground" value={activeAp} onChange={e => setApFilter(e.target.value)}>
            <option value="">All access points</option>
            {aps.map(ap => <option key={ap.id} value={ap.id}>{ap.label}</option>)}
          </select>
        </label>}
        {scope.length > renderedNodes.length && <p className="text-sm">{!activeAp
          ? "Showing infrastructure only. Choose an access point to see its clients."
          : "Showing the first 60 clients on this access point."} All observed devices remain available in the table.</p>}
        <Topology data={topology} />
      </>}
      <section className="space-y-3" aria-labelledby="network-devices">
        <h2 id="network-devices" className="text-xl font-bold">Observed devices</h2>
        <p className="text-sm">Live speed is an average between two readings. Session data covers active authenticated sessions; lifetime and paid usage come from imported accounting. Package speed is advertised, not verified as enforced. Unknown is not zero. Do not add counters across sources.</p>
        <label className="flex flex-wrap items-center gap-2">Filter devices
          <input className="rounded-md border bg-card p-2 text-foreground" type="search" value={search} onChange={e => { setSearch(e.target.value); setDevicePage(0) }} placeholder="Name, MAC, or device type" />
        </label>
        {filtered.length === 0 && <p>No matching devices.</p>}
        <div className="fastnet-panel max-w-full overflow-x-auto" tabIndex={0} role="region" aria-label="Device counter table">
          <table className="w-full min-w-[45rem] border-collapse text-left text-sm">
            <caption className="sr-only">Devices, measured speeds and traffic counters</caption>
            <thead className="bg-muted"><tr>{["Device", "Type", "State", "Connected via", "Live speed (Up / Down)", "Advertised package", ...counterPairs.map(pair => pair[0])].map(label => <th key={label} scope="col" className="border p-2 text-foreground">{label}</th>)}</tr></thead>
            <tbody>
              {filtered.slice(page * 50, page * 50 + 50).map(node => <tr key={node.id}>
                <th scope="row" className="border p-2 break-all">{node.label}</th>
                <td className="border p-2 text-foreground">{node.kind}</td>
                <td className="border p-2 text-foreground">{node.status}</td>
                <td className="border p-2 text-foreground">{upstream.get(node.id) ?? "Unknown"}</td>
                <td className="border p-2 whitespace-nowrap"><div>Up: {speed(node.liveUploadBps)}</div><div>Down: {speed(node.liveDownloadBps)}</div></td>
                <td className="border p-2 whitespace-nowrap">{node.planAdvertisedMbps == null ? "Unknown" : `${node.planAdvertisedMbps} Mbps`}</td>
                {counterPairs.map(([label, first, second]) => <td key={label} className="border p-2 whitespace-nowrap">
                  <div>{label === "Interface RX / TX" ? "RX" : "Up"}: {counter(node[first])}</div>
                  <div>{label === "Interface RX / TX" ? "TX" : "Down"}: {counter(node[second])}</div>
                </td>)}
              </tr>)}
            </tbody>
          </table>
        </div>
        {filtered.length > 50 && <nav aria-label="Device pages" className="flex flex-wrap items-center gap-3">
          <button type="button" className="border p-2 disabled:opacity-50" disabled={!page} onClick={() => setDevicePage(page - 1)}>Previous</button>
          <span>{page * 50 + 1}–{Math.min((page + 1) * 50, filtered.length)} of {filtered.length}</span>
          <button type="button" className="border p-2 disabled:opacity-50" disabled={(page + 1) * 50 >= filtered.length} onClick={() => setDevicePage(page + 1)}>Next</button>
        </nav>}
      </section>
      <section aria-labelledby="network-links">
        <h2 id="network-links" className="mb-2 text-xl font-bold">Logical links</h2>
        {data.links.length === 0 ? <p>No links were reported.</p> : <ul className="list-disc break-words pl-5">
          {data.links.slice(0, 100).map(({ from, to, kind }, i) => <li key={i}>{labels.get(from) ?? "Unknown node"} → {labels.get(to) ?? "Unknown node"} ({kind})</li>)}
        </ul>}
        {data.links.length > 100 && <p className="pt-2 text-sm">Showing 100 of {data.links.length} links. Use the device table to look up individual connections.</p>}
      </section>
    </>}
  </main>
}

export default function NetworkPage() {
  return <RequireAdmin><div className="min-h-screen bg-background text-foreground"><AdminHeader /><Overview /></div></RequireAdmin>
}
