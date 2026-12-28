import React, { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type {
  CitizenReport,
  ResourceUnit,
  RoadSegment,
  RouteComparison,
  Sensor,
  ZoneInfo,
} from '../types'
import { severityColor } from '../lib/api'
import { Layers, LocateFixed } from 'lucide-react'

interface FloodMapProps {
  segments: RoadSegment[]
  sensors: Sensor[]
  reports: CitizenReport[]
  resources: ResourceUnit[]
  zones: ZoneInfo[]
  activeZone: string
  selectedSegmentId: string | null
  onSelectSegment: (seg: RoadSegment) => void
  routeComparison?: RouteComparison | null
  heightClass?: string
  pinMode?: boolean
  onPickLocation?: (lat: number, lon: number) => void
}

const TILE_LAYERS = {
  dark: {
    label: 'Dark Ops',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attr: '&copy; OpenStreetMap contributors',
    className: 'ops-dark-tiles',
  },
  street: {
    label: 'Street',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attr: '&copy; OpenStreetMap contributors',
    className: '',
  },
  topo: {
    label: 'Terrain',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attr: '&copy; OpenTopoMap (SRTM)',
    className: 'ops-topo-tiles',
  },
}

export const FloodMap: React.FC<FloodMapProps> = ({
  segments,
  sensors,
  reports,
  resources,
  zones,
  activeZone,
  selectedSegmentId,
  onSelectSegment,
  routeComparison,
  heightClass = 'h-[560px]',
  pinMode = false,
  onPickLocation,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const tileRef = useRef<L.TileLayer | null>(null)
  const layersRef = useRef<{
    roads: L.LayerGroup
    routes: L.LayerGroup
    sensors: L.LayerGroup
    reports: L.LayerGroup
    resources: L.LayerGroup
    pin: L.LayerGroup
  } | null>(null)

  const [basemap, setBasemap] = useState<'dark' | 'street' | 'topo'>(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
      ? 'dark'
      : 'street'
  )
  const [showSensors, setShowSensors] = useState(true)
  const [showReports, setShowReports] = useState(true)
  const [showResources, setShowResources] = useState(true)
  const [layerMenuOpen, setLayerMenuOpen] = useState(false)

  // Automatically switch basemap when user toggles global Light / Dark mode
  useEffect(() => {
    const syncBasemap = () => {
      const isDark = document.documentElement.classList.contains('dark')
      setBasemap((curr) => (curr === 'topo' ? 'topo' : isDark ? 'dark' : 'street'))
    }
    const obs = new MutationObserver(syncBasemap)
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => obs.disconnect()
  }, [])

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return
    const zone = zones.find((z) => z.id === activeZone) || zones[0]
    const map = L.map(containerRef.current, {
      center: zone ? zone.center : [19.1195, 72.8458],
      zoom: zone ? zone.zoom : 15,
      zoomControl: true,
      preferCanvas: false,
    })

    tileRef.current = L.tileLayer(TILE_LAYERS.street.url, {
      attribution: TILE_LAYERS.street.attr,
      className: TILE_LAYERS.street.className,
      maxZoom: 19,
    }).addTo(map)

    layersRef.current = {
      roads: L.layerGroup().addTo(map),
      routes: L.layerGroup().addTo(map),
      sensors: L.layerGroup().addTo(map),
      reports: L.layerGroup().addTo(map),
      resources: L.layerGroup().addTo(map),
      pin: L.layerGroup().addTo(map),
    }

    mapRef.current = map
    return () => {
      map.remove()
      mapRef.current = null
      layersRef.current = null
    }
  }, [])

  // Handle basemap switch
  useEffect(() => {
    if (!mapRef.current || !tileRef.current) return
    mapRef.current.removeLayer(tileRef.current)
    const cfg = TILE_LAYERS[basemap]
    tileRef.current = L.tileLayer(cfg.url, {
      attribution: cfg.attr,
      className: cfg.className,
      maxZoom: 19,
    }).addTo(mapRef.current)
    tileRef.current.bringToBack()
  }, [basemap])

  // Fly to active zone
  useEffect(() => {
    if (!mapRef.current) return
    const z = zones.find((item) => item.id === activeZone)
    if (z) {
      mapRef.current.flyTo(z.center, z.zoom, { duration: 0.75 })
    }
  }, [activeZone, zones])

  // Click-to-pin handler for citizen report form
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const handleClick = (e: L.LeafletMouseEvent) => {
      if (!pinMode || !onPickLocation) return
      onPickLocation(Number(e.latlng.lat.toFixed(5)), Number(e.latlng.lng.toFixed(5)))
      layersRef.current?.pin.clearLayers()
      L.circleMarker(e.latlng, {
        radius: 8,
        color: '#06b6d4',
        weight: 2,
        fillColor: '#06b6d4',
        fillOpacity: 0.4,
      }).addTo(layersRef.current!.pin)
    }
    map.on('click', handleClick)
    return () => {
      map.off('click', handleClick)
    }
  }, [pinMode, onPickLocation])

  // Draw road segments
  useEffect(() => {
    const group = layersRef.current?.roads
    if (!group) return
    group.clearLayers()

    segments.forEach((seg) => {
      const color = seg.is_closed ? '#fb7185' : severityColor(seg.severity)
      const isSelected = seg.id === selectedSegmentId

      // Ambient outer glow casing for high/critical or selected segments
      if (seg.severity === 'CRITICAL' || seg.severity === 'HIGH' || isSelected) {
        L.polyline(seg.coords, {
          color: isSelected ? '#06b6d4' : color,
          weight: isSelected ? 15 : 11,
          opacity: isSelected ? 0.35 : 0.2,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(group)
      }

      const line = L.polyline(seg.coords, {
        color,
        weight: isSelected ? 7 : seg.severity === 'CRITICAL' ? 6 : 4.5,
        opacity: 0.94,
        dashArray: seg.is_closed ? '8, 7' : undefined,
        lineCap: 'round',
        lineJoin: 'round',
      })

      const tooltipHtml = `
        <div style="min-width:190px;line-height:1.4">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:3px">
            <strong style="color:#0b3d6d;font-size:12px">${seg.id}</strong>
            <span style="color:${color};font-weight:700;font-size:10px;letter-spacing:0.05em">${seg.is_closed ? 'CLOSED' : seg.severity}</span>
          </div>
          <div style="color:#1e293b;font-size:11px;font-weight:600;margin-bottom:4px">${seg.name}</div>
          <div style="display:flex;gap:10px;font-family:JetBrains Mono,monospace;font-size:10.5px;color:#475569">
            <span>Risk <b style="color:#0f172a">${seg.risk_index}</b></span>
            <span>Depth <b style="color:#0f172a">${seg.estimated_depth_cm}cm</b></span>
            <span>Conf <b style="color:#0f172a">${seg.confidence}</b></span>
          </div>
        </div>
      `
      line.bindTooltip(tooltipHtml, { sticky: true, direction: 'top', offset: [0, -6] })
      line.on('click', () => onSelectSegment(seg))
      line.addTo(group)
    })
  }, [segments, selectedSegmentId, onSelectSegment])

  // Draw route comparison overlays
  useEffect(() => {
    const group = layersRef.current?.routes
    if (!group) return
    group.clearLayers()
    if (!routeComparison || !routeComparison.direct_route) return

    if (routeComparison.detour_triggered) {
      L.polyline(routeComparison.direct_route.coords, {
        color: '#f43f5e',
        weight: 5,
        opacity: 0.72,
        dashArray: '10, 9',
      })
        .bindTooltip('Direct Route (Flooded Risk)', { sticky: true })
        .addTo(group)
    }

    L.polyline(routeComparison.safer_route.coords, {
      color: '#10b981',
      weight: 6,
      opacity: 0.96,
    })
      .bindTooltip(
        `Safer ${routeComparison.mode === 'ambulance' ? 'Ambulance' : 'Commuter'} Route (${routeComparison.safer_route.eta_min} min)`,
        { sticky: true }
      )
      .addTo(group)

    const start = routeComparison.safer_route.coords[0]
    const end = routeComparison.safer_route.coords[routeComparison.safer_route.coords.length - 1]
    if (start) {
      L.marker(start, {
        icon: L.divIcon({
          className: '',
          html: `<div style="background:#06b6d4;border:2px solid #070b10;color:#070b10;font-size:10px;font-weight:800;width:22px;height:22px;border-radius:999px;display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 4px rgba(6,182,212,0.28)">A</div>`,
          iconSize: [22, 22],
          iconAnchor: [11, 11],
        }),
      })
        .bindTooltip(`Origin: ${routeComparison.preset.label.split('→')[0]?.trim() || 'Start'}`)
        .addTo(group)
    }
    if (end) {
      L.marker(end, {
        icon: L.divIcon({
          className: '',
          html: `<div style="background:#10b981;border:2px solid #070b10;color:#070b10;font-size:10px;font-weight:800;width:22px;height:22px;border-radius:999px;display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 4px rgba(16,185,129,0.28)">B</div>`,
          iconSize: [22, 22],
          iconAnchor: [11, 11],
        }),
      })
        .bindTooltip(`Destination: ${routeComparison.preset.label.split('→')[1]?.trim() || 'End'}`)
        .addTo(group)
    }
  }, [routeComparison])

  // Draw IoT water-level sensors
  useEffect(() => {
    const group = layersRef.current?.sensors
    if (!group) return
    group.clearLayers()
    if (!showSensors) return

    sensors.forEach((sn) => {
      const color =
        sn.live_state === 'critical'
          ? '#f43f5e'
          : sn.live_state === 'warning'
            ? '#f59e0b'
            : sn.live_state === 'offline'
              ? '#64748b'
              : '#06b6d4'

      const pulse =
        sn.live_state === 'critical'
          ? `<div class="marker-pulse-ring" style="position:absolute;inset:0;border-radius:999px;border:2px solid ${color}"></div>`
          : ''

      const icon = L.divIcon({
        className: '',
        html: `
          <div style="position:relative;width:22px;height:22px;display:flex;align-items:center;justify-content:center">
            ${pulse}
            <div style="width:12px;height:12px;border-radius:3px;transform:rotate(45deg);background:${color};border:2px solid #070b10;box-shadow:0 2px 8px rgba(0,0,0,0.6)"></div>
          </div>
        `,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      })

      L.marker([sn.lat, sn.lon], { icon })
        .bindTooltip(
          `<div><strong>${sn.id}</strong> · ${sn.name}<br/>Water level: <b>${sn.reading_cm !== null ? `${sn.reading_cm} cm` : 'OFFLINE'}</b> (${sn.feed_mode})<br/>Battery: ${sn.battery_pct}%</div>`
        )
        .addTo(group)
    })
  }, [sensors, showSensors])

  // Draw Citizen Reports
  useEffect(() => {
    const group = layersRef.current?.reports
    if (!group) return
    group.clearLayers()
    if (!showReports) return

    reports.forEach((r) => {
      const color =
        r.verdict === 'VERIFIED'
          ? '#10b981'
          : r.verdict === 'PROBABLE'
            ? '#06b6d4'
            : r.verdict === 'FLAGGED_FALSE'
              ? '#f43f5e'
              : r.verdict === 'DUPLICATE'
                ? '#94a3b8'
                : '#f59e0b'

      L.circleMarker([r.lat, r.lon], {
        radius: 6.5,
        color: '#070b10',
        weight: 1.5,
        fillColor: color,
        fillOpacity: 0.92,
      })
        .bindTooltip(
          `<div><strong>${r.id}</strong> · ${r.verdict} (${r.trust_score}/100)<br/>${r.reported_depth_cm} cm claimed · ${r.has_photo ? 'Photo attached' : 'No photo'}</div>`
        )
        .addTo(group)
    })
  }, [reports, showReports])

  // Draw Resources (pumps, barricades, ambulances, rescue)
  useEffect(() => {
    const group = layersRef.current?.resources
    if (!group) return
    group.clearLayers()
    if (!showResources) return

    resources.forEach((res) => {
      const badge =
        res.type === 'pump'
          ? 'P'
          : res.type === 'barricade'
            ? 'B'
            : res.type === 'ambulance'
              ? '+'
              : 'R'
      const bg =
        res.status === 'deployed'
          ? '#10b981'
          : res.status === 'en_route'
            ? '#f59e0b'
            : '#334155'

      L.marker([res.lat, res.lon], {
        icon: L.divIcon({
          className: '',
          html: `<div style="background:${bg};color:#ffffff;border:2px solid #070b10;width:20px;height:20px;border-radius:6px;font-size:10px;font-weight:800;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 10px rgba(0,0,0,0.55)">${badge}</div>`,
          iconSize: [20, 20],
          iconAnchor: [10, 10],
        }),
      })
        .bindTooltip(
          `<div><strong>${res.name}</strong><br/>Status: <b>${res.status.toUpperCase()}</b> · ${res.capacity}${res.assigned_segment ? `<br/>Assigned: ${res.assigned_segment}` : ''}</div>`
        )
        .addTo(group)
    })
  }, [resources, showResources])

  const recenter = () => {
    const z = zones.find((item) => item.id === activeZone)
    if (z && mapRef.current) {
      mapRef.current.flyTo(z.center, z.zoom, { duration: 0.6 })
    }
  }

  return (
    <div className={`relative w-full overflow-hidden rounded border border-ops-border bg-ops-surface shadow-sm ${heightClass}`}>
      <div
        ref={containerRef}
        className={`h-full w-full ${pinMode ? 'cursor-crosshair' : ''}`}
      />

      {/* Basemap & Layer Switcher */}
      <div className="absolute right-3 top-3 z-[400] flex items-center gap-2">
        <div className="flex overflow-hidden rounded border border-slate-400 bg-white shadow-sm">
          {(['street', 'topo', 'dark'] as const).map((key) => (
            <button
              key={key}
              onClick={() => setBasemap(key)}
              className={`px-2.5 py-1.5 text-[11px] font-semibold transition ${
                basemap === key
                  ? 'bg-gov-navy text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              {TILE_LAYERS[key].label}
            </button>
          ))}
        </div>

        <button
          onClick={recenter}
          title="Recenter zone"
          className="rounded border border-slate-400 bg-white p-1.5 text-gov-navy shadow-sm transition hover:bg-slate-100"
        >
          <LocateFixed className="h-4 w-4" />
        </button>

        <div className="relative">
          <button
            onClick={() => setLayerMenuOpen((v) => !v)}
            className="flex items-center gap-1.5 rounded border border-slate-400 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-gov-navy shadow-sm transition hover:bg-slate-100"
          >
            <Layers className="h-3.5 w-3.5 text-gov-navy" />
            Layers
          </button>
          {layerMenuOpen && (
            <div className="absolute right-0 mt-1.5 w-44 rounded border border-slate-400 bg-white p-2 shadow-lg">
              {[
                { label: 'IoT Sensors', checked: showSensors, set: setShowSensors, color: 'bg-sky-600' },
                { label: 'Citizen Reports', checked: showReports, set: setShowReports, color: 'bg-green-700' },
                { label: 'Pumps & Units', checked: showResources, set: setShowResources, color: 'bg-amber-600' },
              ].map((item) => (
                <label
                  key={item.label}
                  className="flex cursor-pointer items-center justify-between rounded px-2 py-1.5 text-xs text-slate-800 hover:bg-slate-100"
                >
                  <span className="flex items-center gap-2">
                    <span className={`h-2 w-2 rounded-full ${item.color}`} />
                    {item.label}
                  </span>
                  <input
                    type="checkbox"
                    checked={item.checked}
                    onChange={(e) => item.set(e.target.checked)}
                    className="accent-[#0b3d6d]"
                  />
                </label>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Pin Mode indicator */}
      {pinMode && (
        <div className="pointer-events-none absolute left-1/2 top-3 z-[400] -translate-x-1/2 rounded border border-gov-navy bg-white/95 px-3 py-1 text-[11px] font-semibold text-gov-navy shadow">
          Click anywhere on the map to pin report coordinates
        </div>
      )}

      {/* Compact Legend */}
      <div className="absolute bottom-3 left-3 z-[400] flex flex-wrap items-center gap-3 rounded border border-slate-400 bg-white/95 px-3 py-1.5 text-[11px] font-medium text-slate-800 shadow-sm">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-4 rounded-sm bg-green-700" /> Normal / Low
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-4 rounded-sm bg-amber-600" /> Watch
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-4 rounded-sm bg-orange-600" /> High
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-4 rounded-sm bg-red-600" /> Critical
        </span>
        <span className="h-3 w-px bg-slate-300" />
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rotate-45 border border-slate-900 bg-sky-500" /> Sensor
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded bg-green-700 text-[9px] font-bold text-white">
            P
          </span>
          Pump
        </span>
      </div>
    </div>
  )
}
