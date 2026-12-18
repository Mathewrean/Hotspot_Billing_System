"use client"

import Link from "next/link"
import { ArrowDown, ArrowUp, ChevronDown, CircleHelp, HardDrive, Network, RefreshCw, Search } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import AdminHeader from "@/components/admin/AdminHeader"
import { RequireAdmin } from "@/components/admin/RequireAdmin"
import { apiClient, type NetworkNode, type NetworkOverview } from "@/lib/api"

const number = (value?: string | null) =>
  typeof value === "string" && /^\d{1,40}$/.test(value) ? BigInt(value) : null

function scaled(value: bigint, base: bigint, units: string[]) {
  let divisor = one
  let unit = 0
  while (unit < units.length - 1 && value >= divisor * base) {
    divisor *= base
    unit++
  }
  if (!unit) return `${value.toLocaleString()} ${units[unit]}`
  const hundredths = (value * hundred + divisor / two) / divisor
  const digits = (hundredths % hundred).toString().padStart(2, "0").replace(/0+$/, "")
  return `${(hundredths / hundred).toLocaleString()}${digits ? "." + digits : ""} ${units[unit]}`
}
const counter = (value?: string | null) => {
  const n = number(value)
  return n === null ? "Unknown" : scaled(n, BigInt(1024), ["B", "KiB", "MiB", "GiB", "TiB", "PiB", "EiB"])
}
const speed = (value?: string | null) => {
  const n = number(value)
  return n === null ? "Unknown" : scaled(n, BigInt(1000), ["bps", "kbps", "Mbps", "Gbps", "Tbps", "Pbps", "Ebps"])
}
const combined = (up?: string | null, down?: string | null) => {
  const a = number(up), b = number(down)
  return counter(a === null || b === null ? null : (a + b).toString())
}
const observationTime = (value: string) =>
  Number.isNaN(Date.parse(value)) ? "Unknown" : new Date(value).toLocaleString()

const kindNames = { router: "Gateway", ap: "Access point", endpoint: "Client", neighbor: "Neighbor" } as const
const one = BigInt(1), two = BigInt(2), hundred = BigInt(100)
const directionLabel = { down: "Download", up: "Upload" } as const
const control = "min-h-10 rounded-md border bg-card px-3 text-sm text-foreground"

function DirectionPair({ down, up, muted = false }: { down: string; up: string; muted?: boolean }) {
  if (down === "Unknown" && up === "Unknown") return <span className="text-xs text-muted-foreground sm:text-sm">Unknown</span>
  return <div className={`grid gap-0.5 text-xs tabular-nums sm:text-sm ${muted ? "text-muted-foreground" : ""}`}>
    {(["down", "up"] as const).map(direction => {
      const Icon = direction === "down" ? ArrowDown : ArrowUp
      return <div key={direction} className="flex items-center gap-1.5">
        <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span className="sr-only">{directionLabel[direction]}: </span>
        <span className="break-words">{direction === "down" ? down : up}</span>
      </div>
    })}
  </div>
}

function TrafficSummary({ data }: { data: NetworkOverview }) {
  const wan = data.wan
  const ledger = data.accountedNetwork
  return <section aria-labelledby="traffic-title" className="grid grid-cols-2 gap-2.5 md:grid-cols-3">
    <h2 id="traffic-title" className="sr-only">Traffic and usage</h2>
    {(["down", "up"] as const).map(direction => {
      const down = direction === "down"
      const Icon = down ? ArrowDown : ArrowUp
      const measured = speed(down ? wan?.downloadBps : wan?.uploadBps)
      const plan = speed(down ? wan?.plannedDownloadBps : wan?.plannedUploadBps)
      return <article key={direction} className="fastnet-panel min-w-0 px-3 py-2.5 sm:px-4 sm:py-3">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground sm:text-sm">
          <Icon className="h-3.5 w-3.5 shrink-0 text-sky" aria-hidden="true" /> WAN {down ? "download" : "upload"}
        </h3>
        <p className="mt-1 break-words text-lg font-semibold leading-tight tabular-nums sm:text-xl">{measured}</p>
        <p className="mt-1 text-xs text-muted-foreground">ISP plan: {plan === "Unknown" ? "Not configured" : plan}</p>
      </article>
    })}
    <article className="fastnet-panel col-span-2 min-w-0 px-3 py-2.5 md:col-span-1 sm:px-4 sm:py-3">
      <h3 className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground sm:text-sm">
        <HardDrive className="h-3.5 w-3.5 shrink-0 text-sky" aria-hidden="true" /> Lifetime accounted usage
      </h3>
      <p className="mt-1 break-words text-lg font-semibold leading-tight tabular-nums sm:text-xl">{combined(ledger?.uploadBytes, ledger?.downloadBytes)}</p>
      <p className="mt-1 text-xs text-muted-foreground">{ledger
        ? `↓ ${counter(ledger.downloadBytes)} · ↑ ${counter(ledger.uploadBytes)}`
        : "Waiting for accounting records"}</p>
    </article>
  </section>
}

function DeviceRow({ node, upstream }: { node: NetworkNode; upstream?: string }) {
  const client = node.kind === "endpoint"
  const state = node.status === "online" ? (client ? "Active session" : "Online") : "Observed"
  return <details className="group border-t first:border-t-0">
    <summary className="relative grid cursor-pointer list-none grid-cols-3 gap-x-2 gap-y-2 px-3 py-2.5 pr-10 hover:bg-muted/50 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] md:items-center md:px-4 md:pr-10 [&::-webkit-details-marker]:hidden">
      <div className="col-span-3 min-w-0 md:col-span-1">
        <div className="break-words text-sm font-semibold">{node.label}</div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] leading-4 text-muted-foreground">
          <span className={`rounded-full px-2 py-0.5 ${node.status === "online" ? "fastnet-status-success" : "fastnet-status-info"}`}>{state}</span>
          <span className="break-all">{upstream ?? kindNames[node.kind]}</span>
        </div>
      </div>
      <div className="min-w-0" role="group" aria-label="Live speed"><p aria-hidden="true" className="mb-0.5 text-[11px] font-medium text-muted-foreground md:hidden">Live speed</p>
        <DirectionPair down={speed(node.liveDownloadBps)} up={speed(node.liveUploadBps)} />
      </div>
      <div className="min-w-0" role="group" aria-label={client ? "Session data" : "Observed data"}><p aria-hidden="true" className="mb-0.5 text-[11px] font-medium text-muted-foreground md:hidden">{client ? "Session data" : "Observed data"}</p>
        <DirectionPair down={counter(client ? node.sessionDownloadBytes : node.downloadBytes)} up={counter(client ? node.sessionUploadBytes : node.uploadBytes)} />
      </div>
      <div className="min-w-0" role="group" aria-label="Lifetime data"><p aria-hidden="true" className="mb-0.5 text-[11px] font-medium text-muted-foreground md:hidden">Lifetime data</p>
        <DirectionPair down={counter(node.lifetimeDownloadBytes)} up={counter(node.lifetimeUploadBytes)} muted />
      </div>
      <ChevronDown className="absolute right-3 top-3 h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180 md:top-1/2 md:-translate-y-1/2" aria-hidden="true" />
      <span className="sr-only">Expand device details</span>
    </summary>
    <dl className="grid gap-3 border-t bg-muted/40 px-3 py-3 text-xs sm:grid-cols-3 sm:px-4">
      {client ? <>
        <div><dt className="mb-1 font-medium">Current purchase</dt><dd><DirectionPair down={counter(node.paidTransactionDownloadBytes)} up={counter(node.paidTransactionUploadBytes)} /></dd></div>
        <div><dt className="mb-1 font-medium">Advertised package</dt><dd>{node.planAdvertisedMbps == null ? "Unknown" : `${node.planAdvertisedMbps} Mbps`}</dd></div>
      </> : <div><dt className="mb-1 font-medium">Interface counters</dt><dd>RX {counter(node.interfaceRxBytes)} · TX {counter(node.interfaceTxBytes)}</dd></div>}
      <div><dt className="mb-1 font-medium">Connection</dt><dd className="break-words">{kindNames[node.kind]}{upstream ? ` via ${upstream}` : ""}</dd></div>
    </dl>
  </details>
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
  return <section aria-label="3D logical topology" className="space-y-3">
    <p className="text-xs text-muted-foreground">Dashed lines show logical links, not physical wiring.</p>
    <div className="flex flex-wrap items-center gap-3 text-xs">
      <label className="flex items-center gap-2">Rotation <input type="range" min="-180" max="180" value={yaw} onChange={e => setYaw(Number(e.target.value))} /></label>
      <label className="flex items-center gap-2">Tilt <input type="range" min="-70" max="70" value={pitch} onChange={e => setPitch(Number(e.target.value))} /></label>
      <label className="flex items-center gap-2">Zoom <input type="range" min="60" max="140" value={zoom} onChange={e => setZoom(Number(e.target.value))} /></label>
      <button className="action-secondary px-3 py-2" onClick={() => { setYaw(20); setPitch(25); setZoom(100) }}>Reset view</button>
    </div>
    <svg viewBox="0 0 700 400" className="fastnet-map block max-h-[22rem] w-full" aria-hidden="true">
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
  const [deviceFilter, setDeviceFilter] = useState("clients")
  const [devicePage, setDevicePage] = useState(0)
  const [mapOpen, setMapOpen] = useState(false)
  const labels = new Map(data?.nodes.map(node => [node.id, node.label]) ?? [])
  const upstream = new Map(data?.links.map(link => [link.to, labels.get(link.from)]))
  const term = search.trim().toLowerCase()
  const endpoints = data?.nodes.filter(node => node.kind === "endpoint") ?? []
  const activeCount = endpoints.filter(node => node.status === "online").length
  const filtered = (data?.nodes ?? []).filter(node => {
    if (deviceFilter === "infrastructure" ? node.kind === "endpoint" : node.kind !== "endpoint") return false
    if (deviceFilter === "active" && node.status !== "online") return false
    if (deviceFilter === "observed" && node.status !== "observed") return false
    return !term || [node.label, kindNames[node.kind], upstream.get(node.id) ?? ""]
      .some(value => value.toLowerCase().includes(term))
  }).sort((a, b) => Number(b.status === "online") - Number(a.status === "online") || a.label.localeCompare(b.label))
  const pageSize = 20
  const page = Math.min(devicePage, Math.max(0, Math.ceil(filtered.length / pageSize) - 1))
  const aps = data?.nodes.filter(node => node.kind === "ap") ?? []
  const activeAp = aps.some(ap => ap.id === apFilter) ? apFilter : ""
  const apClients = new Set(data?.links.filter(link => link.kind === "associated" && link.from === activeAp).map(link => link.to))
  const scope = activeAp ? endpoints.filter(node => apClients.has(node.id)) : endpoints
  const mappedClients = scope.length > 60 && !activeAp ? [] : scope.slice(0, 60)
  const topology = data ? { ...data, nodes: [...data.nodes.filter(node => node.kind !== "endpoint"), ...mappedClients] } : null
  const demo = data?.warnings.find(warning => warning.startsWith("DEMO:"))
  const diagnostics = data?.warnings.filter(warning => !warning.startsWith("DEMO:")) ?? []
  const latest = data?.observedAt
  const wan = data?.wan
  return <main className="mx-auto max-w-6xl space-y-3 px-3 pb-8 pt-4 sm:space-y-4 sm:px-6">
    <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <nav aria-label="Breadcrumb" className="mb-1 text-xs text-muted-foreground"><Link href="/admin" className="hover:underline">Admin</Link> / Network</nav>
        <h1 className="text-xl font-semibold leading-tight sm:text-2xl">Network overview</h1>
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {latest && <time dateTime={latest}>Updated {observationTime(latest)}</time>}
          {wan?.sampleWindowSeconds != null && <span>· {Math.round(wan.sampleWindowSeconds)}s speed sample</span>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        <label className="flex min-h-10 items-center gap-1.5 text-xs text-muted-foreground">
          <input type="checkbox" checked={autoRefresh} onChange={e => setAutoRefresh(e.target.checked)} /> Auto-refresh <span className="sr-only">every 30 seconds</span>
        </label>
        <button type="button" disabled={state === "loading"} className="action-secondary inline-flex min-h-10 items-center gap-1.5 px-3 text-xs disabled:opacity-50" onClick={() => { setState("loading"); setRefresh(n => n + 1) }}>
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Refresh
        </button>
      </div>
    </header>
    <div role="status" className={state === "ready" ? "sr-only" : "fastnet-panel px-4 py-3 text-sm"}>
      {state === "loading" ? (data ? "Refreshing observations…" : "Loading network observations…")
        : state === "unavailable" ? "Router observations are unavailable. Check the connection and refresh." : ""}
    </div>
    {data && <>
      {demo && <p className="fastnet-status-warning rounded-md px-3 py-1.5 text-xs" role="note">{demo}</p>}
      <TrafficSummary data={data} />
      <section aria-labelledby="network-devices" className="fastnet-panel">
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-3 py-3 sm:px-4">
          <div>
            <h2 id="network-devices" className="text-base font-semibold">Devices</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">{activeCount} with active sessions · {endpoints.length} client devices</p>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <label className="relative min-w-0 flex-1 sm:w-52 sm:flex-none">
              <span className="sr-only">Search devices</span>
              <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-3 h-4 w-4 text-muted-foreground" />
              <input type="search" className={`${control} w-full pl-8`} value={search} onChange={e => { setSearch(e.target.value); setDevicePage(0) }} placeholder="Search devices" />
            </label>
            <label><span className="sr-only">Device type</span>
              <select className={control} value={deviceFilter} onChange={e => { setDeviceFilter(e.target.value); setDevicePage(0) }}>
                <option value="clients">All clients</option><option value="active">Active sessions</option><option value="observed">Observed only</option><option value="infrastructure">Infrastructure</option>
              </select>
            </label>
          </div>
        </div>
        {filtered.length ? <>
          <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] gap-x-2 border-t bg-muted/60 py-2 pl-4 pr-10 text-xs font-semibold text-muted-foreground md:grid">
            <span>Device</span><span>Live speed</span><span>{deviceFilter === "infrastructure" ? "Observed data" : "Session data"}</span><span>Lifetime data</span>
          </div>
          <div aria-label="Device usage list">
            {filtered.slice(page * pageSize, (page + 1) * pageSize).map(node => <DeviceRow key={node.id} node={node} upstream={upstream.get(node.id)} />)}
          </div>
          {filtered.length > pageSize && <nav aria-label="Device pages" className="flex flex-wrap items-center justify-end gap-2 border-t px-3 py-2 text-xs">
            <button type="button" className="action-secondary min-h-9 px-3 disabled:opacity-50" disabled={!page} onClick={() => setDevicePage(page - 1)}>Previous</button>
            <span>{page * pageSize + 1}–{Math.min((page + 1) * pageSize, filtered.length)} of {filtered.length}</span>
            <button type="button" className="action-secondary min-h-9 px-3 disabled:opacity-50" disabled={(page + 1) * pageSize >= filtered.length} onClick={() => setDevicePage(page + 1)}>Next</button>
          </nav>}
        </> : <p className="border-t px-4 py-4 text-sm text-muted-foreground">No devices match these filters.</p>}
      </section>
      <div className="grid items-start gap-3 md:grid-cols-2">
        <details className="fastnet-panel group" onToggle={e => setMapOpen(e.currentTarget.open)}>
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-sm font-semibold sm:px-4 [&::-webkit-details-marker]:hidden">
            <Network aria-hidden="true" className="h-4 w-4 text-sky" /> 3D topology
            <ChevronDown aria-hidden="true" className="ml-auto h-4 w-4 text-muted-foreground group-open:rotate-180" />
          </summary>
          {mapOpen && <div className="space-y-3 border-t px-3 py-3 sm:px-4">
            {aps.length > 0 && <label className="flex flex-wrap items-center gap-2 text-xs">Map focus
              <select className={control} value={activeAp} onChange={e => setApFilter(e.target.value)}>
                <option value="">All access points</option>
                {aps.map(ap => <option key={ap.id} value={ap.id}>{ap.label}</option>)}
              </select>
            </label>}
            {scope.length > mappedClients.length && <p className="text-xs text-muted-foreground">{activeAp ? "Showing the first 60 clients on this access point." : "Showing infrastructure only. Select an access point to see its clients."}</p>}
            {topology?.nodes.length ? <Topology data={topology} /> : <p className="text-xs text-muted-foreground">No devices to map.</p>}
            <details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer">Logical connections ({data.links.length})</summary>
              <ul className="mt-2 list-disc break-words pl-4">
                {data.links.slice(0, 100).map(({ from, to, kind }, i) => <li key={i}>{labels.get(from) ?? "Unknown node"} → {labels.get(to) ?? "Unknown node"} ({kind})</li>)}
              </ul>
              {data.links.length > 100 && <p className="mt-2">Showing the first 100 connections. Search devices to find the others.</p>}
            </details>
          </div>}
        </details>
        <details className="fastnet-panel group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-sm font-semibold sm:px-4 [&::-webkit-details-marker]:hidden">
            <CircleHelp aria-hidden="true" className="h-4 w-4 text-sky" /> Sources and diagnostics
            {diagnostics.length > 0 && <span className="text-xs font-normal text-muted-foreground">({diagnostics.length})</span>}
            <ChevronDown aria-hidden="true" className="ml-auto h-4 w-4 text-muted-foreground group-open:rotate-180" />
          </summary>
          <div className="space-y-2.5 border-t px-3 py-3 text-xs text-muted-foreground sm:px-4">
            <p><strong className="text-foreground">Router counters{wan?.interface ? ` (${wan.interface})` : ""}:</strong> ↓ {counter(wan?.downloadBytes)} · ↑ {counter(wan?.uploadBytes)}. These reset with the interface; they are not lifetime totals.</p>
            <p>Live speed averages two readings. Advertised speeds do not confirm a router-enforced limit. Unknown is not zero.</p>
            {data.accountedNetwork && <p>Latest imported accounting record: {observationTime(data.accountedNetwork.latestRecordAt)}.</p>}
            {diagnostics.length > 0 && <ul className="list-disc space-y-1 pl-4">{diagnostics.map((warning, i) => <li key={i}>{warning}</li>)}</ul>}
          </div>
        </details>
      </div>
    </>}
  </main>
}

export default function NetworkPage() {
  return <RequireAdmin><div className="min-h-screen bg-background text-foreground"><AdminHeader compact /><Overview /></div></RequireAdmin>
}
