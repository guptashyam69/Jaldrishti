import React, { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  CloudRain,
  Cpu,
  Droplets,
  Gauge,
  Navigation,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Siren,
  Waves,
  XCircle,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type {
  AppStateSnapshot,
  RoadSegment,
  RouteComparison,
} from '../types'
import { api, severityBadgeClass, severityColor } from '../lib/api'
import { FloodMap } from './FloodMap'

interface OperationsViewProps {
  state: AppStateSnapshot
  onStateChange: (next: AppStateSnapshot) => void
  onToast: (msg: string, tone?: 'info' | 'success' | 'warn') => void
}

export const OperationsView: React.FC<OperationsViewProps> = ({
  state,
  onStateChange,
  onToast,
}) => {
  const [selectedSegId, setSelectedSegId] = useState<string | null>('AND-01')
  const [rightTab, setRightTab] = useState<'inspect' | 'ranked'>('inspect')
  const [routePresetId, setRoutePresetId] = useState<string>('andheri_east_cooper')
  const [routeMode, setRouteMode] = useState<'commuter' | 'ambulance'>('ambulance')
  const [showRoutes, setShowRoutes] = useState(true)
  const [routeData, setRouteData] = useState<RouteComparison | null>(null)
  const [syncingWeather, setSyncingWeather] = useState(false)
  const [busyAction, setBusyAction] = useState(false)

  // Local slider states for smooth dragging
  const [rainSlider, setRainSlider] = useState(state.config.rain_1h_mm)
  const [tideSlider, setTideSlider] = useState(state.config.tide_m)
  const [blockSlider, setBlockSlider] = useState(state.config.drain_blockage_pct)

  useEffect(() => {
    setRainSlider(state.config.rain_1h_mm)
    setTideSlider(state.config.tide_m)
    setBlockSlider(state.config.drain_blockage_pct)
  }, [state.config.rain_1h_mm, state.config.tide_m, state.config.drain_blockage_pct])

  // Fetch safe route comparison whenever scenario/preset/mode changes
  useEffect(() => {
    if (!showRoutes) {
      setRouteData(null)
      return
    }
    let active = true
    api
      .getRoutes(routePresetId, routeMode)
      .then((res) => {
        if (active) setRouteData(res)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [
    showRoutes,
    routePresetId,
    routeMode,
    state.config.rain_1h_mm,
    state.config.tide_m,
    state.config.drain_blockage_pct,
    state.kpis.active_closures,
    state.kpis.active_pumps,
  ])

  const selectedSegment: RoadSegment | undefined =
    state.segments.find((s) => s.id === selectedSegId) || state.segments[0]

  const applyScenario = async (payload: Record<string, unknown>, msg?: string) => {
    try {
      const next = await api.updateScenario(payload)
      onStateChange(next)
      if (msg) onToast(msg, 'info')
    } catch {
      onToast('Failed to update scenario', 'warn')
    }
  }

  const syncLiveWeather = async () => {
    setSyncingWeather(true)
    try {
      const w = await api.getLiveWeather()
      if (w.live) {
        const next = await api.updateScenario({
          rain_1h_mm: w.rain_1h_mm,
          rain_3h_mm: w.rain_3h_mm,
        })
        onStateChange(next)
        onToast(`Live Open-Meteo synced: ${w.rain_1h_mm} mm/hr in Andheri`, 'success')
      } else {
        onToast('Open-Meteo unreachable — keeping simulation feed', 'warn')
      }
    } finally {
      setSyncingWeather(false)
    }
  }

  const dispatchPump = async (seg: RoadSegment) => {
    setBusyAction(true)
    try {
      const standbyPump =
        state.resources.find(
          (r) => r.type === 'pump' && r.zone === seg.zone && r.status === 'standby'
        ) || state.resources.find((r) => r.type === 'pump' && r.status === 'standby')

      if (!standbyPump) {
        onToast('All pumps are already deployed or en route.', 'warn')
        return
      }
      const res = await api.assignResource(standbyPump.id, seg.id, 'deployed')
      onStateChange(res.state)
      onToast(`Dispatched ${standbyPump.name} to ${seg.id}`, 'success')
    } finally {
      setBusyAction(false)
    }
  }

  const toggleCloseRoad = async (seg: RoadSegment) => {
    setBusyAction(true)
    try {
      const next = await api.toggleClosure(seg.id, !seg.is_closed)
      onStateChange(next)
      onToast(
        seg.is_closed ? `Reopened ${seg.id}` : `Closed ${seg.id} & issued detour alert`,
        seg.is_closed ? 'info' : 'warn'
      )
    } finally {
      setBusyAction(false)
    }
  }

  const issueQuickAlert = async (seg: RoadSegment) => {
    setBusyAction(true)
    try {
      const res = await api.createAlert({
        ward: seg.ward,
        segment_id: seg.id,
        segment_name: seg.name,
        severity: seg.severity,
        channel: 'Ward Control + SMS + Commuter App',
        message: `${seg.severity} waterlogging alert at ${seg.name} (~${seg.estimated_depth_cm} cm). ${seg.reasons.slice(0, 2).join('; ')}.`,
        action_required: seg.recommended_action,
      })
      onStateChange(res.state)
      onToast(`Early-warning alert broadcast for Ward ${seg.ward}`, 'success')
    } finally {
      setBusyAction(false)
    }
  }

  const zoneSegments = state.segments.filter((s) => s.zone === state.config.active_zone)

  return (
    <div className="space-y-4">
      {/* Compact Storm & Engine Control Strip */}
      <div className="rounded border border-ops-border bg-ops-surface shadow-sm/90 p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Scenario preset pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-ops-muted">
              Scenario
            </span>
            {state.scenarios.map((sc) => (
              <button
                key={sc.id}
                onClick={() =>
                  applyScenario({ scenario_id: sc.id }, `Loaded ${sc.label} (${sc.rain_1h_mm} mm/hr)`)
                }
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                  state.config.scenario_id === sc.id
                    ? 'border-gov-navy bg-gov-navy text-white'
                    : 'border-ops-border bg-ops-card text-ops-muted hover:border-ops-borderStrong hover:text-ops-text'
                }`}
              >
                {sc.label}
              </button>
            ))}
            <button
              onClick={syncLiveWeather}
              disabled={syncingWeather}
              className="ml-1 flex items-center gap-1.5 rounded-md border border-green-600 bg-green-50 px-2.5 py-1 text-xs font-medium text-green-800 transition hover:bg-green-100 disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${syncingWeather ? 'animate-spin' : ''}`} />
              Live Weather
            </button>
          </div>

          {/* Engine resilience toggles */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() =>
                applyScenario(
                  { use_fallback: !state.config.use_fallback },
                  state.config.use_fallback
                    ? 'Switched to Gradient-Boosted ML engine'
                    : 'Switched to Rule-Based Fallback engine'
                )
              }
              className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                state.config.use_fallback
                  ? 'border-amber-600 bg-amber-50 text-amber-900'
                  : 'border-ops-border bg-ops-card text-ops-muted hover:text-ops-text'
              }`}
            >
              <Cpu className="h-3.5 w-3.5" />
              {state.config.use_fallback ? 'Rule Fallback Active' : 'GBDT ML Active'}
            </button>
            <button
              onClick={() =>
                applyScenario(
                  { disable_sensors: !state.config.disable_sensors },
                  state.config.disable_sensors
                    ? 'IoT sensor feeds restored'
                    : 'Simulated sensor outage — confidence downgraded'
                )
              }
              className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                state.config.disable_sensors
                  ? 'border-red-600 bg-red-50 text-red-800'
                  : 'border-ops-border bg-ops-card text-ops-muted hover:text-ops-text'
              }`}
            >
              <Radio className="h-3.5 w-3.5" />
              {state.config.disable_sensors ? 'Sensors Offline (Sim)' : 'IoT Feeds On'}
            </button>
          </div>
        </div>

        {/* Interactive What-If Sliders */}
        <div className="mt-3 grid grid-cols-1 gap-4 border-t border-ops-border/70 pt-3 md:grid-cols-3">
          <div>
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className="flex items-center gap-1.5 text-ops-muted">
                <CloudRain className="h-3.5 w-3.5 text-gov-navy" />
                Rainfall Intensity (1h)
              </span>
              <span className="font-mono font-semibold tabular-nums text-ops-text">
                {rainSlider.toFixed(0)} mm/hr
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={110}
              step={2}
              value={rainSlider}
              onChange={(e) => setRainSlider(Number(e.target.value))}
              onMouseUp={() => applyScenario({ rain_1h_mm: rainSlider })}
              onTouchEnd={() => applyScenario({ rain_1h_mm: rainSlider })}
              className="ops-slider w-full"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className="flex items-center gap-1.5 text-ops-muted">
                <Waves className="h-3.5 w-3.5 text-blue-700" />
                Arabian Sea Tide Height
              </span>
              <span className="font-mono font-semibold tabular-nums text-ops-text">
                {tideSlider.toFixed(1)} m
              </span>
            </div>
            <input
              type="range"
              min={1.4}
              max={5.0}
              step={0.1}
              value={tideSlider}
              onChange={(e) => setTideSlider(Number(e.target.value))}
              onMouseUp={() => applyScenario({ tide_m: tideSlider })}
              onTouchEnd={() => applyScenario({ tide_m: tideSlider })}
              className="ops-slider w-full"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className="flex items-center gap-1.5 text-ops-muted">
                <Droplets className="h-3.5 w-3.5 text-amber-700" />
                Drain Blockage / Debris
              </span>
              <span className="font-mono font-semibold tabular-nums text-ops-text">
                {blockSlider.toFixed(0)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={75}
              step={2}
              value={blockSlider}
              onChange={(e) => setBlockSlider(Number(e.target.value))}
              onMouseUp={() => applyScenario({ drain_blockage_pct: blockSlider })}
              onTouchEnd={() => applyScenario({ drain_blockage_pct: blockSlider })}
              className="ops-slider w-full"
            />
          </div>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KpiCard
          label="Critical / High Streets"
          value={`${state.kpis.critical_segments} / ${state.kpis.high_segments}`}
          sub={`of ${state.kpis.total_segments} monitored segments`}
          icon={<AlertTriangle className="h-4 w-4 text-red-700" />}
          accent="border-t-red-700"
        />
        <KpiCard
          label="Peak Risk Index"
          value={`${state.kpis.peak_risk_index}`}
          sub="relative rank (0–100)"
          icon={<Gauge className="h-4 w-4 text-orange-700" />}
          accent="border-t-orange-600"
        />
        <KpiCard
          label="Max Water Depth"
          value={`${state.kpis.max_depth_cm} cm`}
          sub={`${state.kpis.active_closures} road(s) sealed`}
          icon={<Waves className="h-4 w-4 text-gov-navy" />}
          accent="border-t-gov-navy"
        />
        <KpiCard
          label="Verified Reports"
          value={`${state.kpis.verified_reports}`}
          sub={`${state.kpis.flagged_reports} false/dup blocked`}
          icon={<ShieldCheck className="h-4 w-4 text-green-700" />}
          accent="border-t-green-700"
        />
        <KpiCard
          label="Pumps & Gauges"
          value={`${state.kpis.active_pumps}/${state.kpis.total_pumps} · ${state.kpis.sensors_online}/${state.kpis.total_sensors}`}
          sub="active pumps · online sensors"
          icon={<Radio className="h-4 w-4 text-amber-700" />}
          accent="border-t-amber-600"
        />
      </div>

      {/* Main Split Workspace: Interactive Map + Explainable Risk Inspector */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* LEFT: Map + Corridor Switcher + Safe Route Control */}
        <div className="space-y-3 xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {state.zones.map((z) => (
                <button
                  key={z.id}
                  onClick={() => {
                    applyScenario({ active_zone: z.id })
                    const matchingPreset = state.route_presets.find((p) => p.zone === z.id)
                    if (matchingPreset) setRoutePresetId(matchingPreset.id)
                    const topInZone = state.segments.find((s) => s.zone === z.id)
                    if (topInZone) setSelectedSegId(topInZone.id)
                  }}
                  className={`rounded border px-3 py-1.5 text-xs font-medium transition ${
                    state.config.active_zone === z.id
                      ? 'border-gov-navy bg-gov-navy text-white'
                      : 'border-ops-border bg-ops-surface text-ops-muted hover:text-gov-navy'
                  }`}
                >
                  {z.name}
                  <span className="ml-1.5 font-mono text-[10px] opacity-70">{z.ward}</span>
                </button>
              ))}
            </div>

            <button
              onClick={() => setShowRoutes((v) => !v)}
              className={`flex items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium transition ${
                showRoutes
                  ? 'border-green-700 bg-green-50 text-green-800'
                  : 'border-ops-border bg-ops-surface text-ops-muted hover:text-gov-navy'
              }`}
            >
              <Navigation className="h-3.5 w-3.5" />
              {showRoutes ? 'Safe Detour On' : 'Show Safe Route'}
            </button>
          </div>

          <FloodMap
            segments={state.segments}
            sensors={state.sensors}
            reports={state.reports}
            resources={state.resources}
            zones={state.zones}
            activeZone={state.config.active_zone}
            selectedSegmentId={selectedSegId}
            onSelectSegment={(seg) => {
              setSelectedSegId(seg.id)
              setRightTab('inspect')
            }}
            routeComparison={showRoutes ? routeData : null}
            heightClass="h-[520px]"
          />

          {/* Compact Safer-Route Bar */}
          {showRoutes && routeData && (
            <div className="rounded border border-ops-border bg-ops-surface shadow-sm p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Navigation className="h-4 w-4 text-green-700" />
                  <select
                    value={routePresetId}
                    onChange={(e) => {
                      const id = e.target.value
                      setRoutePresetId(id)
                      const preset = state.route_presets.find((p) => p.id === id)
                      if (preset && preset.zone !== state.config.active_zone) {
                        applyScenario({ active_zone: preset.zone })
                      }
                    }}
                    className="rounded-md border border-ops-border bg-ops-card px-2.5 py-1 text-xs font-medium text-ops-text outline-none focus:border-gov-navy"
                  >
                    {state.route_presets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                  <div className="flex overflow-hidden rounded-md border border-ops-border">
                    {(['commuter', 'ambulance'] as const).map((m) => (
                      <button
                        key={m}
                        onClick={() => setRouteMode(m)}
                        className={`px-2.5 py-1 text-[11px] font-medium capitalize transition ${
                          routeMode === m
                            ? 'bg-green-100 text-green-800'
                            : 'bg-ops-card text-ops-muted hover:text-gov-navy'
                        }`}
                      >
                        {m === 'ambulance' ? '🚑 Ambulance' : 'Commuter'}
                      </button>
                    ))}
                  </div>
                </div>

                {routeData.detour_triggered ? (
                  <span className="rounded-full border border-green-700 bg-green-50 px-2.5 py-0.5 text-[11px] font-semibold text-green-800">
                    Avoids {routeData.depth_avoided_cm} cm max depth
                  </span>
                ) : (
                  <span className="rounded-full border border-ops-border bg-ops-card px-2.5 py-0.5 text-[11px] text-ops-muted">
                    Direct corridor passable
                  </span>
                )}
              </div>

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 border-t border-ops-border/60 pt-2.5 text-xs">
                <p className="text-ops-muted">{routeData.summary}</p>
                <div className="flex items-center gap-4 font-mono text-[11px]">
                  <span className="text-red-800">
                    Direct: {routeData.direct_route.distance_m}m · {routeData.direct_route.max_depth_cm}cm
                  </span>
                  <ArrowRight className="h-3 w-3 text-ops-muted" />
                  <span className="text-green-800">
                    Safer: {routeData.safer_route.distance_m}m · {routeData.safer_route.eta_min} min · {routeData.safer_route.max_depth_cm}cm
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Andheri Subway SRTM 30m Elevation Cross-Section (Directly echoes Slide 3) */}
          <div className="rounded border border-ops-border bg-ops-surface shadow-sm p-3.5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-ops-text">
                  Andheri Subway West → East Elevation Profile
                </h3>
                <p className="text-[11px] text-ops-muted">
                  NASA SRTM 30m surface vs survey-adjusted underpass depth (western ridge rises above 30 m)
                </p>
              </div>
              <span className="rounded border border-amber-400 bg-amber-50 px-2 py-0.5 font-mono text-[10px] text-amber-800">
                30m DEM Offset Applied
              </span>
            </div>
            <div className="h-36 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={state.elevation_profile} margin={{ top: 6, right: 28, left: -16, bottom: 0 }}>
                  <defs>
                    <linearGradient id="srtmGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#0b3d6d" stopOpacity={0.32} />
                      <stop offset="95%" stopColor="#0b3d6d" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <XAxis
                    dataKey="landmark"
                    tick={{ fill: '#475569', fontSize: 10 }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                    interval={1}
                  />
                  <YAxis
                    domain={[6, 38]}
                    tick={{ fill: '#475569', fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    unit="m"
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      border: '1px solid #94a3b8',
                      borderRadius: '8px',
                      fontSize: '11px',
                    }}
                  />
                  <ReferenceLine x="Andheri Subway" stroke="#dc2626" strokeDasharray="3 3" />
                  <Area
                    type="monotone"
                    dataKey="srtm_m"
                    name="SRTM 30m (m)"
                    stroke="#0b3d6d"
                    strokeWidth={2}
                    fill="url(#srtmGrad)"
                  />
                  <Area
                    type="monotone"
                    dataKey="adjusted_m"
                    name="Survey-Adjusted (m)"
                    stroke="#dc2626"
                    strokeWidth={1.8}
                    strokeDasharray="4 3"
                    fill="transparent"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* RIGHT: Explainable Risk Inspector & Ranked Streets */}
        <div className="flex flex-col rounded border border-ops-border bg-ops-surface shadow-sm xl:col-span-4">
          <div className="flex border-b border-ops-border">
            <button
              onClick={() => setRightTab('inspect')}
              className={`flex-1 px-4 py-2.5 text-xs font-semibold transition ${
                rightTab === 'inspect'
                  ? 'border-b-2 border-gov-navy bg-blue-50/70 text-gov-navy'
                  : 'text-ops-muted hover:text-ops-text'
              }`}
            >
              Street Inspector
            </button>
            <button
              onClick={() => setRightTab('ranked')}
              className={`flex-1 px-4 py-2.5 text-xs font-semibold transition ${
                rightTab === 'ranked'
                  ? 'border-b-2 border-gov-navy bg-blue-50/70 text-gov-navy'
                  : 'text-ops-muted hover:text-ops-text'
              }`}
            >
              Ranked Streets ({zoneSegments.length})
            </button>
          </div>

          {rightTab === 'inspect' && selectedSegment ? (
            <div className="flex-1 space-y-4 overflow-y-auto p-4">
              {/* Header & badges */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-gov-navy">
                    {selectedSegment.id} · Ward {selectedSegment.ward}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {selectedSegment.is_closed && (
                      <span className="rounded border border-red-400 bg-red-50 px-1.5 py-0.5 text-[10px] font-bold text-red-800">
                        CLOSED
                      </span>
                    )}
                    <span
                      className={`rounded border px-2 py-0.5 text-[10px] font-bold ${severityBadgeClass(selectedSegment.severity)}`}
                    >
                      {selectedSegment.severity}
                    </span>
                  </div>
                </div>
                <h2 className="mt-1 text-base font-bold leading-snug text-ops-text">
                  {selectedSegment.name}
                </h2>
                <p className="mt-0.5 text-[11px] text-ops-muted">
                  {selectedSegment.critical_asset} · {selectedSegment.length_m} m
                </p>
              </div>

              {/* Score Gauge + Key Telemetry Grid */}
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded border border-ops-border bg-ops-card p-2.5 text-center">
                  <div
                    className="font-mono text-2xl font-extrabold tabular-nums"
                    style={{ color: severityColor(selectedSegment.severity) }}
                  >
                    {selectedSegment.risk_index}
                  </div>
                  <div className="text-[10px] uppercase tracking-wide text-ops-muted">Risk Index</div>
                </div>
                <div className="rounded border border-ops-border bg-ops-card p-2.5 text-center">
                  <div className="font-mono text-2xl font-extrabold tabular-nums text-ops-text">
                    {selectedSegment.estimated_depth_cm}
                    <span className="text-xs font-normal text-ops-muted">cm</span>
                  </div>
                  <div className="text-[10px] uppercase tracking-wide text-ops-muted">Est. Depth</div>
                </div>
                <div className="rounded border border-ops-border bg-ops-card p-2.5 text-center">
                  <div
                    className={`font-mono text-sm font-bold ${
                      selectedSegment.confidence === 'HIGH'
                        ? 'text-green-700'
                        : selectedSegment.confidence === 'MEDIUM'
                          ? 'text-amber-700'
                          : 'text-red-700'
                    }`}
                  >
                    {selectedSegment.confidence}
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-ops-muted">
                    {selectedSegment.confidence_score}% conf
                  </div>
                  <div className="text-[9px] uppercase tracking-wide text-ops-muted">Confidence</div>
                </div>
              </div>

              {/* Honest Data-Quality / DEM Caveat Banner */}
              {(selectedSegment.dem_caveat || selectedSegment.drain_data_status !== 'verified') && (
                <div className="flex gap-2 rounded border border-amber-400 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <div>
                    <span className="font-semibold">Data Caveat: </span>
                    {selectedSegment.dem_caveat ||
                      `Drainage dataset status is ${selectedSegment.drain_data_status.toUpperCase()} — confidence adjusted.`}
                  </div>
                </div>
              )}

              {/* Drainage & Sensor micro-stats */}
              <div className="space-y-2 rounded border border-ops-border bg-ops-card p-3 text-xs">
                <div className="flex justify-between">
                  <span className="text-ops-muted">Drain Capacity Load</span>
                  <span className="font-mono font-semibold text-ops-text">
                    {selectedSegment.drain_utilization_pct}% ({selectedSegment.drain_capacity_mm_hr} mm/hr max)
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-ops-elevated">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.min(100, selectedSegment.drain_utilization_pct)}%`,
                      backgroundColor:
                        selectedSegment.drain_utilization_pct >= 100
                          ? '#dc2626'
                          : selectedSegment.drain_utilization_pct >= 75
                            ? '#d97706'
                            : '#0b3d6d',
                    }}
                  />
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 pt-1 text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-ops-muted">Elevation</span>
                    <span className="font-mono text-ops-text">{selectedSegment.elevation_m} m</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ops-muted">Lead Time</span>
                    <span className="font-mono text-ops-text">~{selectedSegment.lead_time_min} min</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ops-muted">5Y Floods</span>
                    <span className="font-mono text-ops-text">{selectedSegment.historical_floods_5yr} events</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ops-muted">IoT Gauge</span>
                    <span className="font-mono text-ops-text">
                      {selectedSegment.sensor_online
                        ? `${selectedSegment.sensor_depth_cm} cm`
                        : 'No gauge'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ops-muted">Verified Reports</span>
                    <span className="font-mono text-ops-text">{selectedSegment.verified_reports}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ops-muted">Active Pumps</span>
                    <span className="font-mono text-green-800">{selectedSegment.active_pumps}</span>
                  </div>
                </div>
              </div>

              {/* Explainable Risk Attribution Chart ("Why this street floods") */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-ops-muted">
                    Why This Street Floods
                  </h3>
                  <span className="font-mono text-[10px] text-gov-navy">
                    {selectedSegment.engine_used === 'gbdt_ml' ? 'GBDT Δ' : 'Rule Pts'}
                  </span>
                </div>
                <div className="h-44 w-full rounded border border-ops-border bg-ops-card p-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={selectedSegment.contributions}
                      layout="vertical"
                      margin={{ top: 2, right: 16, left: 4, bottom: 2 }}
                    >
                      <XAxis type="number" hide />
                      <YAxis
                        type="category"
                        dataKey="label"
                        width={142}
                        tick={{ fill: '#1e293b', fontSize: 10 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#ffffff',
                          border: '1px solid #94a3b8',
                          borderRadius: '6px',
                          fontSize: '11px',
                        }}
                      />
                      <Bar dataKey="impact" name="Risk Impact" radius={[0, 4, 4, 0]}>
                        {selectedSegment.contributions.map((c, idx) => (
                          <Cell
                            key={idx}
                            fill={c.impact >= 0 ? '#ea580c' : '#15803d'}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <ul className="mt-2 space-y-1">
                  {selectedSegment.reasons.map((r, i) => (
                    <li key={i} className="flex items-center gap-2 text-[11px] text-ops-text">
                      <span className="h-1.5 w-1.5 rounded-full bg-orange-600" />
                      {r}
                    </li>
                  ))}
                </ul>
              </div>

              {/* Recommended Action */}
              <div className="rounded border border-blue-300 bg-blue-50 p-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-gov-navy">
                  Recommended Next Action
                </div>
                <p className="mt-1 text-xs font-medium text-ops-text">
                  {selectedSegment.recommended_action}
                </p>
              </div>

              {/* One-Click Authority Actions */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  disabled={busyAction}
                  onClick={() => dispatchPump(selectedSegment)}
                  className="flex flex-col items-center justify-center gap-1 rounded border border-green-700 bg-green-50 py-2 text-[11px] font-semibold text-green-800 transition hover:bg-green-100 disabled:opacity-50"
                >
                  <Droplets className="h-3.5 w-3.5" />
                  Pump
                </button>
                <button
                  disabled={busyAction}
                  onClick={() => issueQuickAlert(selectedSegment)}
                  className="flex flex-col items-center justify-center gap-1 rounded border border-amber-600 bg-amber-50 py-2 text-[11px] font-semibold text-amber-800 transition hover:bg-amber-100 disabled:opacity-50"
                >
                  <Siren className="h-3.5 w-3.5" />
                  Alert
                </button>
                <button
                  disabled={busyAction}
                  onClick={() => toggleCloseRoad(selectedSegment)}
                  className={`flex flex-col items-center justify-center gap-1 rounded border py-2 text-[11px] font-semibold transition disabled:opacity-50 ${
                    selectedSegment.is_closed
                      ? 'border-gov-navy bg-blue-50 text-gov-navy hover:bg-blue-100'
                      : 'border-red-600 bg-red-50 text-red-800 hover:bg-red-100'
                  }`}
                >
                  {selectedSegment.is_closed ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Reopen
                    </>
                  ) : (
                    <>
                      <XCircle className="h-3.5 w-3.5" />
                      Close
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex-1 space-y-2 overflow-y-auto p-3">
              <div className="px-1 text-[11px] text-ops-muted">
                All road segments ranked by relative Risk Index (highest first).
              </div>
              {state.segments.map((seg) => (
                <button
                  key={seg.id}
                  onClick={() => {
                    setSelectedSegId(seg.id)
                    setRightTab('inspect')
                    if (seg.zone !== state.config.active_zone) {
                      applyScenario({ active_zone: seg.zone })
                    }
                  }}
                  className={`w-full rounded border p-2.5 text-left transition ${
                    seg.id === selectedSegId
                      ? 'border-gov-navy bg-blue-50'
                      : 'border-ops-border bg-ops-card hover:border-ops-borderStrong'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] font-semibold text-ops-text">
                      {seg.id} · <span className="text-ops-muted">W-{seg.ward}</span>
                    </span>
                    <span
                      className={`rounded border px-1.5 py-0.5 text-[9.5px] font-bold ${severityBadgeClass(seg.severity)}`}
                    >
                      {seg.is_closed ? 'CLOSED' : `${seg.risk_index} · ${seg.severity}`}
                    </span>
                  </div>
                  <div className="mt-1 truncate text-xs font-medium text-ops-text">{seg.name}</div>
                  <div className="mt-1 flex items-center justify-between text-[10.5px] text-ops-muted">
                    <span>{seg.estimated_depth_cm} cm est. · Conf {seg.confidence}</span>
                    {seg.drain_data_status === 'missing' && (
                      <span className="text-amber-800">No drain map</span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

const KpiCard: React.FC<{
  label: string
  value: string
  sub: string
  icon: React.ReactNode
  accent: string
}> = ({ label, value, sub, icon, accent }) => (
  <div className={`rounded border border-ops-border border-t-2 bg-ops-surface p-3.5 ${accent}`}>
    <div className="flex items-center justify-between">
      <span className="text-[11px] font-medium text-ops-muted">{label}</span>
      {icon}
    </div>
    <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-ops-text">{value}</div>
    <div className="mt-0.5 text-[11px] text-ops-muted">{sub}</div>
  </div>
)
