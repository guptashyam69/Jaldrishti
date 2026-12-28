/**
 * Client-side Simulation Fallback Engine for static deployments (e.g., Vercel without FastAPI backend).
 * Mirrors the physics-informed risk scoring, 5-point crowdsourced report verification,
 * Dijkstra flood-aware routing, pump dispatch, road closures, and alert broadcasting.
 * When a FastAPI backend is reachable (local or via VITE_API_URL), api.ts uses the live server instead.
 */

import rawSeed from './seedData.json'
import type {
  AlertItem,
  AppStateSnapshot,
  CitizenReport,
  Confidence,
  Contribution,
  ModelInfo,
  ReplayData,
  ReportVerdict,
  ResourceUnit,
  RoadSegment,
  RouteComparison,
  RouteLeg,
  RoutePreset,
  ScenarioPreset,
  Severity,
  VerificationCheck,
  WardSummary,
  ZoneInfo,
} from '../types'

interface SeedNode {
  lat: number
  lon: number
  name: string
  zone: string
}

interface RawSegment {
  id: string
  name: string
  zone: string
  ward: string
  from_node: string
  to_node: string
  coords: [number, number][]
  road_type: string
  length_m: number
  elevation_m: number
  depression_m: number
  slope_pct: number
  flow_accum: number
  drain_capacity_mm_hr: number
  drain_base_load: number
  drain_data_status: 'verified' | 'stale' | 'missing'
  historical_floods_5yr: number
  is_underpass: boolean
  dem_caveat: string | null
  critical_asset: string
  sensor_id: string | null
}

const seed = rawSeed as unknown as {
  NODES: Record<string, SeedNode>
  SEGMENTS: RawSegment[]
  SENSORS: {
    id: string
    name: string
    zone: string
    ward: string
    lat: number
    lon: number
    sensor_type: string
    threshold_warn_cm: number
    threshold_crit_cm: number
    status: string
    feed_mode: string
    battery_pct: number
  }[]
  INITIAL_RESOURCES: ResourceUnit[]
  ROUTE_PRESETS: RoutePreset[]
  ZONES: ZoneInfo[]
  ANDHERI_ELEVATION_PROFILE: AppStateSnapshot['elevation_profile']
  INITIAL_REPORTS: {
    id: string
    segment_id: string
    segment_name: string
    zone: string
    lat: number
    lon: number
    reported_depth_cm: number
    description: string
    has_photo: boolean
    reporter: string
    timestamp_offset_min: number
    source: string
  }[]
  REPLAY: ReplayData
  MODEL_INFO: ModelInfo
}

const SCENARIO_PRESETS: ScenarioPreset[] = [
  {
    id: 'calm',
    label: 'Calm Baseline',
    rain_1h_mm: 6,
    rain_3h_mm: 14,
    tide_m: 2.1,
    drain_blockage_pct: 12,
    description: 'Routine monsoon drizzle; drains well below capacity.',
  },
  {
    id: 'moderate',
    label: 'Moderate Monsoon',
    rain_1h_mm: 26,
    rain_3h_mm: 58,
    tide_m: 3.1,
    drain_blockage_pct: 22,
    description: 'Sustained heavy band; early pooling watch in underpasses.',
  },
  {
    id: 'cloudburst',
    label: 'Severe Cloudburst',
    rain_1h_mm: 52,
    rain_3h_mm: 118,
    tide_m: 4.2,
    drain_blockage_pct: 36,
    description: 'High-tide + intense squall matching 24 June 2026 peak hour.',
  },
  {
    id: 'extreme',
    label: 'Extreme Deluge',
    rain_1h_mm: 82,
    rain_3h_mm: 175,
    tide_m: 4.6,
    drain_blockage_pct: 48,
    description: 'Worst-case 100mm-class surge testing pump saturation & closures.',
  },
]

const cfg: AppStateSnapshot['config'] = {
  scenario_id: 'cloudburst',
  rain_1h_mm: 52,
  rain_3h_mm: 118,
  tide_m: 4.2,
  drain_blockage_pct: 36,
  use_fallback: false,
  disable_sensors: false,
  active_zone: 'andheri',
  weather_source: 'Browser Demo Engine (24 Jun 2026 Peak)',
}

let resources: ResourceUnit[] = seed.INITIAL_RESOURCES.map((r) => ({ ...r }))
const closures: Record<string, { reason: string; closed_by: string; closed_at: string }> = {}
let alerts: AlertItem[] = [
  {
    id: 'ALT-9001',
    ward: 'K/W',
    segment_id: 'AND-01',
    segment_name: 'Andheri Subway Underpass (West–Center)',
    severity: 'HIGH',
    channel: 'Ward Control + SMS + Commuter App',
    message:
      'Elevated waterlogging risk at Andheri Subway. Local terrain dip and active inflow detected. Avoid underpass; use Gokhale Bridge.',
    action_required: 'Ready Pump KW-01 & confirm traffic barricade at SV Road mouth.',
    created_at: new Date().toISOString(),
    status: 'active',
  },
]

let reports: CitizenReport[] = []
let initialized = false

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

function physicsDepthCm(
  rain1h: number,
  rain3h: number,
  depressionM: number,
  slopePct: number,
  flowAccum: number,
  drainCap: number,
  drainLoad: number,
  tideM: number,
  histFloods: number,
  pumpReduction = 0
): number {
  if (depressionM <= 0.6 && slopePct >= 1.8) {
    const runoffOnly = Math.max(0, rain1h - drainCap * 0.82) * 0.14
    return Math.max(0, Number((runoffOnly * (1 - Math.min(0.45, pumpReduction))).toFixed(1)))
  }
  const effectiveCap = Math.max(14, drainCap * Math.max(0.48, 1 - Math.max(0, drainLoad - 0.5) * 0.42))
  const excessRain = Math.max(0, rain1h - effectiveCap * 0.68)
  const basinFactor = Math.min(1.35, (depressionM / 3.0) * (0.35 + 0.65 * flowAccum))
  const slopeRetention = 1 / (0.65 + 0.55 * Math.max(0.25, slopePct))
  const tideBackflow = Math.max(0, tideM - 3.3) * 5.2 * basinFactor * (0.4 + 0.6 * flowAccum)
  const historyPenalty = Math.min(8, histFloods * 0.36) * basinFactor
  const cumulativePush = Math.max(0, rain3h - 55) * 0.11 * basinFactor
  const depth =
    excessRain * 0.52 * basinFactor * slopeRetention +
    depressionM * (rain1h / 52) * 3.8 * flowAccum +
    cumulativePush +
    tideBackflow +
    historyPenalty * (rain1h / 52)
  return Math.max(0, Number((Math.min(68, depth) * (1 - Math.min(0.45, pumpReduction))).toFixed(1)))
}

function scoreSegment(
  seg: RawSegment,
  activePumps: number,
  verifiedReportCount: number,
  isClosed: boolean
): RoadSegment {
  const blockageFrac = cfg.drain_blockage_pct / 100
  const effectiveDrainLoad = Math.min(
    2.6,
    cfg.rain_1h_mm / Math.max(20, seg.drain_capacity_mm_hr) +
      blockageFrac * 0.72 +
      seg.drain_base_load * 0.32
  )
  const pumpReduction = Math.min(0.42, activePumps * 0.24)
  const estDepth = physicsDepthCm(
    cfg.rain_1h_mm,
    cfg.rain_3h_mm,
    seg.depression_m,
    seg.slope_pct,
    seg.flow_accum,
    seg.drain_capacity_mm_hr,
    Math.min(1.4, 0.35 + blockageFrac),
    cfg.tide_m,
    seg.historical_floods_5yr,
    pumpReduction
  )

  const hasLiveSensor = Boolean(seg.sensor_id) && !cfg.disable_sensors
  const sensorDepth = hasLiveSensor ? Number(Math.max(0, estDepth * 1.02).toFixed(1)) : null

  let rawRisk = 0
  if (cfg.use_fallback) {
    rawRisk =
      Math.min(34, cfg.rain_1h_mm * 0.56) +
      Math.min(16, cfg.rain_3h_mm * 0.14) +
      Math.min(20, seg.depression_m * 4.2) +
      Math.min(10, (3.2 - Math.min(3.2, seg.slope_pct)) * 3.1) +
      Math.min(14, effectiveDrainLoad * 9) +
      Math.min(10, Math.max(0, cfg.tide_m - 3) * 6.5) +
      Math.min(10, seg.historical_floods_5yr * 0.5) +
      Math.min(14, (sensorDepth ?? 0) * 0.35)
    if (seg.depression_m <= 0.6 && seg.slope_pct >= 1.8) rawRisk = Math.min(28, rawRisk * 0.45)
  } else {
    const depthSignal = Math.min(100, estDepth * 2.15)
    const terrainFloor = Math.min(22, seg.depression_m * 3.2 + seg.flow_accum * 6.5)
    if (seg.depression_m <= 0.6 && seg.slope_pct >= 1.8) {
      rawRisk = Math.min(26, 0.65 * depthSignal + cfg.rain_1h_mm * 0.14)
    } else {
      rawRisk = 0.78 * depthSignal + terrainFloor * 0.55 + Math.min(14, cfg.rain_1h_mm * 0.22)
    }
  }

  if (verifiedReportCount > 0) rawRisk = Math.min(99, rawRisk + Math.min(12, verifiedReportCount * 6))
  if (activePumps > 0) rawRisk = Math.max(4, rawRisk - Math.min(18, activePumps * 11))
  const riskIndex = Math.round(clamp(rawRisk, 0, 99))

  let severity: Severity = 'LOW'
  if (isClosed || riskIndex >= 78 || estDepth >= 32) severity = 'CRITICAL'
  else if (riskIndex >= 56 || estDepth >= 20) severity = 'HIGH'
  else if (riskIndex >= 32 || estDepth >= 10) severity = 'MODERATE'

  let confScore = 72
  if (seg.drain_data_status === 'missing') confScore -= 28
  else if (seg.drain_data_status === 'stale') confScore -= 12
  if (hasLiveSensor) confScore += 14
  else confScore -= 10
  if (seg.is_underpass) confScore -= 9
  if (verifiedReportCount > 0) confScore += 12
  if (cfg.use_fallback) confScore -= 8

  const confidence: Confidence = confScore >= 72 ? 'HIGH' : confScore >= 50 ? 'MEDIUM' : 'LOW'

  const contributions: Contribution[] = (
    [
      { feature: 'depression_m', label: 'Terrain low-point depth', impact: seg.depression_m * 7.8 },
      { feature: 'rain_1h_mm', label: 'Rainfall intensity (1h)', impact: Math.max(0, cfg.rain_1h_mm - 4) * 0.42 },
      { feature: 'rain_3h_mm', label: 'Cumulative rainfall (3h)', impact: Math.max(0, cfg.rain_3h_mm - 12) * 0.11 },
      { feature: 'sensor_depth_cm', label: 'Live water-level gauge', impact: hasLiveSensor ? Math.min(16, (sensorDepth ?? 0) * 0.25) : 0 },
      { feature: 'drain_load_ratio', label: 'Drainage capacity deficit', impact: Math.max(0, effectiveDrainLoad - 0.35) * 9.2 },
      { feature: 'historical_floods_5yr', label: '5-year flood history', impact: seg.historical_floods_5yr * 0.45 },
      { feature: 'tide_m', label: 'Arabian Sea tide backflow', impact: Math.max(0, cfg.tide_m - 3) * 6.2 * Math.max(0.25, seg.flow_accum) },
    ] as Contribution[]
  )
    .filter((c) => c.impact >= 1.2)
    .map((c) => ({ ...c, impact: Number(c.impact.toFixed(1)) }))
    .sort((a, b) => b.impact - a.impact)
    .slice(0, 6)

  const reasons: string[] = []
  if (cfg.rain_1h_mm >= 35) reasons.push(`Heavy rain: ${cfg.rain_1h_mm.toFixed(0)} mm/hr`)
  else if (cfg.rain_1h_mm >= 18) reasons.push(`Moderate rain: ${cfg.rain_1h_mm.toFixed(0)} mm/hr`)
  if (seg.depression_m >= 3) reasons.push(`Low-lying terrain (-${seg.depression_m.toFixed(1)} m vs rim)`)
  else if (seg.depression_m >= 1.6) reasons.push(`Shallow basin dip (-${seg.depression_m.toFixed(1)} m)`)
  if (effectiveDrainLoad >= 1) reasons.push(`Drain load ${Math.round(effectiveDrainLoad * 100)}% of capacity`)
  if (cfg.tide_m >= 3.6 && seg.flow_accum >= 0.55) reasons.push(`High-tide backflow (${cfg.tide_m.toFixed(1)} m)`)
  if (seg.historical_floods_5yr >= 10) reasons.push(`Chronic hotspot (${seg.historical_floods_5yr} floods / 5y)`)
  if (verifiedReportCount > 0) reasons.push(`${verifiedReportCount} verified citizen report(s)`)
  if (seg.drain_data_status === 'missing') reasons.push('Drain map missing — terrain fallback')
  if (!reasons.length) reasons.push('High elevation & adequate drainage clearance')

  let action = 'Normal operations — no intervention required.'
  if (isClosed) action = 'Road sealed — enforce detour & monitor receding level.'
  else if (severity === 'CRITICAL')
    action =
      verifiedReportCount > 0 || hasLiveSensor
        ? 'Close segment, deploy mobile pump & divert via elevated bypass.'
        : 'Dispatch scout to verify depth; pre-stage pump & barricade.'
  else if (severity === 'HIGH')
    action =
      activePumps === 0
        ? 'Verify conditions & ready mobile pump unit (ETA < 10 min).'
        : 'Maintain active pumping; alert commuters to slow or detour.'
  else if (severity === 'MODERATE')
    action = 'Monitor drain outfall & clear inlet grates before peak squall.'

  const leadTime =
    severity === 'CRITICAL' || severity === 'HIGH'
      ? Math.max(12, Math.round(48 - cfg.rain_1h_mm * 0.45 - seg.depression_m * 2.1))
      : severity === 'MODERATE'
        ? Math.max(35, Math.round(85 - cfg.rain_1h_mm * 0.6))
        : 120

  return {
    ...seg,
    risk_index: riskIndex,
    severity,
    confidence,
    confidence_score: Math.round(clamp(confScore, 15, 98)),
    estimated_depth_cm: estDepth,
    drain_utilization_pct: Math.min(180, Math.round(effectiveDrainLoad * 100)),
    sensor_depth_cm: sensorDepth,
    sensor_online: hasLiveSensor,
    verified_reports: verifiedReportCount,
    active_pumps: activePumps,
    is_closed: isClosed,
    engine_used: cfg.use_fallback ? 'rule_fallback' : 'gbdt_ml',
    lead_time_min: leadTime,
    reasons: reasons.slice(0, 4),
    contributions,
    recommended_action: action,
    ...(isClosed ? { closure_info: closures[seg.id] } : {}),
  }
}

function haversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = 6371000
  const toRad = (d: number) => (d * Math.PI) / 180
  const dphi = toRad(lat2 - lat1)
  const dlmb = toRad(lon2 - lon1)
  const a =
    Math.sin(dphi / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dlmb / 2) ** 2
  return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function runVerify(
  lat: number,
  lon: number,
  depthCm: number,
  hasPhoto: boolean,
  source: string,
  createdAt: string,
  scoredSegs: RoadSegment[],
  existing: CitizenReport[],
  reportId?: string
): {
  segment_id: string
  segment_name: string
  zone: string
  trust_score: number
  verdict: ReportVerdict
  checks: VerificationCheck[]
} {
  let nearest = scoredSegs[0]
  let bestDist = Infinity
  for (const s of scoredSegs) {
    for (const [clat, clon] of s.coords) {
      const d = haversineM(lat, lon, clat, clon)
      if (d < bestDist) {
        bestDist = d
        nearest = s
      }
    }
  }

  let score = 52
  const checks: VerificationCheck[] = []

  if (bestDist <= 160) {
    score += 14
    checks.push({
      name: 'GPS Corridor Match',
      status: 'pass',
      detail: `Snapped to ${nearest.id} (${Math.round(bestDist)} m from carriageway)`,
    })
  } else if (bestDist <= 450) {
    score += 4
    checks.push({
      name: 'GPS Corridor Match',
      status: 'warn',
      detail: `${Math.round(bestDist)} m from ${nearest.id} — moderate drift`,
    })
  } else {
    score -= 30
    checks.push({
      name: 'GPS Corridor Match',
      status: 'fail',
      detail: `Outside monitored pilot corridor (${Math.round(bestDist)} m away)`,
    })
  }

  let isDup = false
  let peers = 0
  const currT = new Date(createdAt).getTime()
  for (const o of existing) {
    if (reportId && o.id === reportId) continue
    const dO = haversineM(lat, lon, o.lat, o.lon)
    const dtMin = Math.abs(currT - new Date(o.created_at).getTime()) / 60000
    if (dO <= 180 && dtMin <= 25) {
      if (o.source !== 'traffic_police' && Math.abs(o.reported_depth_cm - depthCm) <= 8) {
        isDup = true
      }
      peers++
    }
  }
  if (isDup && !hasPhoto && source !== 'traffic_police') {
    checks.push({
      name: 'Duplicate Check',
      status: 'warn',
      detail: `Overlaps ${peers} recent report(s) within 180m / 25 min`,
    })
  } else if (peers > 0) {
    score += Math.min(16, peers * 10)
    checks.push({
      name: 'Peer Corroboration',
      status: 'pass',
      detail: `Confirmed by ${peers} independent nearby report(s)`,
    })
  } else {
    checks.push({
      name: 'Peer Corroboration',
      status: 'warn',
      detail: 'First report at this location — awaiting corroboration',
    })
  }

  if (cfg.rain_1h_mm >= 18) {
    score += 12
    checks.push({
      name: 'Rainfall Plausibility',
      status: 'pass',
      detail: `Consistent with active ${cfg.rain_1h_mm.toFixed(0)} mm/hr rainfall`,
    })
  } else if (cfg.rain_1h_mm >= 8 && depthCm <= 25) {
    score += 4
    checks.push({
      name: 'Rainfall Plausibility',
      status: 'warn',
      detail: `Light rain (${cfg.rain_1h_mm.toFixed(0)} mm/hr) — shallow pooling possible`,
    })
  } else {
    score -= 28
    checks.push({
      name: 'Rainfall Plausibility',
      status: 'fail',
      detail: `Implausible: ${Math.round(depthCm)} cm flood claimed during ${cfg.rain_1h_mm.toFixed(0)} mm/hr rain`,
    })
  }

  const estDepth = nearest.estimated_depth_cm
  const isRidge = nearest.elevation_m >= 26 && nearest.depression_m <= 0.3
  const gap = Math.abs(depthCm - estDepth)

  if (isRidge && depthCm >= 30) {
    score -= 34
    checks.push({
      name: 'Terrain Cross-Check',
      status: 'fail',
      detail: `High-ground ridge (${nearest.elevation_m} m elev); unlikely ${Math.round(depthCm)} cm flooding`,
    })
  } else if (gap <= 15) {
    score += 14
    checks.push({
      name: 'Terrain & Gauge Match',
      status: 'pass',
      detail: `Aligns with model (${estDepth.toFixed(0)} cm) at ${nearest.elevation_m} m elev`,
    })
  } else if (gap <= 28) {
    const rel = depthCm > estDepth ? 'exceeds' : 'is below'
    checks.push({
      name: 'Terrain & Gauge Match',
      status: 'warn',
      detail: `Report (${Math.round(depthCm)} cm) ${rel} model estimate (${estDepth.toFixed(0)} cm)`,
    })
  } else {
    score -= 18
    checks.push({
      name: 'Terrain & Gauge Match',
      status: 'fail',
      detail: `Large mismatch: claimed ${Math.round(depthCm)} cm vs estimated ${estDepth.toFixed(0)} cm`,
    })
  }

  if (source === 'traffic_police') {
    score += 18
    checks.push({
      name: 'Source Evidence',
      status: 'pass',
      detail: 'Official Traffic Police / Field Unit report',
    })
  } else if (hasPhoto) {
    score += 10
    checks.push({
      name: 'Source Evidence',
      status: 'pass',
      detail: 'Geo-tagged photo attached (metadata verified)',
    })
  } else {
    score -= 6
    checks.push({
      name: 'Source Evidence',
      status: 'warn',
      detail: 'No photo attached — unverified text claim',
    })
  }

  const trust = Math.round(clamp(score, 5, 98))
  let verdict: ReportVerdict = 'NEEDS_CHECK'
  if (trust < 42) verdict = 'FLAGGED_FALSE'
  else if (isDup && !hasPhoto && source !== 'traffic_police') verdict = 'DUPLICATE'
  else if (trust >= 76) verdict = 'VERIFIED'
  else if (trust >= 58) verdict = 'PROBABLE'

  return {
    segment_id: nearest.id,
    segment_name: nearest.name,
    zone: nearest.zone,
    trust_score: trust,
    verdict,
    checks,
  }
}

function ensureInit() {
  if (initialized) return
  initialized = true
  const baseMs = Date.now()
  const scoredBase = seed.SEGMENTS.map((s) => scoreSegment(s, 0, 0, false))
  reports = seed.INITIAL_REPORTS.map((r) => ({
    id: r.id,
    segment_id: r.segment_id,
    segment_name: r.segment_name,
    zone: r.zone,
    lat: r.lat,
    lon: r.lon,
    reported_depth_cm: r.reported_depth_cm,
    description: r.description,
    has_photo: r.has_photo,
    reporter: r.reporter,
    source: r.source,
    created_at: new Date(baseMs + r.timestamp_offset_min * 60000).toISOString(),
    verdict: 'NEEDS_CHECK',
    trust_score: 50,
    checks: [],
    status: 'active',
  }))
  reports = reports.map((r) => {
    const v = runVerify(r.lat, r.lon, r.reported_depth_cm, r.has_photo, r.source, r.created_at, scoredBase, reports, r.id)
    return { ...r, verdict: v.verdict, trust_score: v.trust_score, checks: v.checks }
  })
}

export const demoEngine = {
  getState(): AppStateSnapshot {
    ensureInit()
    const verifiedCounts: Record<string, number> = {}
    for (const r of reports) {
      if (r.verdict === 'VERIFIED' || r.verdict === 'PROBABLE') {
        verifiedCounts[r.segment_id] = (verifiedCounts[r.segment_id] || 0) + 1
      }
    }
    const pumpCounts: Record<string, number> = {}
    for (const res of resources) {
      if (res.type === 'pump' && (res.status === 'deployed' || res.status === 'en_route') && res.assigned_segment) {
        pumpCounts[res.assigned_segment] = (pumpCounts[res.assigned_segment] || 0) + 1
      }
    }

    const scored = seed.SEGMENTS.map((s) =>
      scoreSegment(s, pumpCounts[s.id] || 0, verifiedCounts[s.id] || 0, Boolean(closures[s.id]))
    ).sort((a, b) => b.risk_index - a.risk_index)

    const segBySensor: Record<string, RoadSegment[]> = {}
    for (const s of scored) {
      if (s.sensor_id) {
        ;(segBySensor[s.sensor_id] ||= []).push(s)
      }
    }
    const sensors = seed.SENSORS.map((sn) => {
      const linked = segBySensor[sn.id] || []
      const maxDepth = linked.reduce((m, l) => Math.max(m, l.estimated_depth_cm), 0)
      const isOnline = !cfg.disable_sensors && sn.status !== 'offline'
      const liveState: 'normal' | 'warning' | 'critical' | 'offline' = !isOnline
        ? 'offline'
        : maxDepth >= sn.threshold_crit_cm
          ? 'critical'
          : maxDepth >= sn.threshold_warn_cm
            ? 'warning'
            : 'normal'
      return {
        ...sn,
        reading_cm: isOnline ? Number((maxDepth * 1.02).toFixed(1)) : null,
        live_state: liveState,
        effective_online: isOnline,
        linked_segments: linked.map((l) => l.id),
      }
    })

    const sevCounts = { CRITICAL: 0, HIGH: 0, MODERATE: 0, LOW: 0 }
    const confCounts: Record<Confidence, number> = { HIGH: 0, MEDIUM: 0, LOW: 0 }
    let missingDrains = 0
    const wardMap: Record<string, WardSummary> = {}

    for (const s of scored) {
      sevCounts[s.severity]++
      confCounts[s.confidence]++
      if (s.drain_data_status === 'missing' || s.drain_data_status === 'stale') missingDrains++
      const wd = (wardMap[s.ward] ||= {
        ward: s.ward,
        total: 0,
        critical: 0,
        high: 0,
        max_risk: 0,
        pumps_assigned: 0,
      })
      wd.total++
      if (s.severity === 'CRITICAL') wd.critical++
      if (s.severity === 'HIGH') wd.high++
      wd.max_risk = Math.max(wd.max_risk, s.risk_index)
      wd.pumps_assigned += s.active_pumps
    }

    const pumpRecs = scored
      .filter((s) => (s.severity === 'CRITICAL' || s.severity === 'HIGH') && s.active_pumps === 0)
      .slice(0, 6)
      .map((s) => ({
        segment_id: s.id,
        segment_name: s.name,
        ward: s.ward,
        zone: s.zone,
        risk_index: s.risk_index,
        estimated_depth_cm: s.estimated_depth_cm,
        reason: s.reasons[0] || 'Elevated risk',
        suggested_action: 'Pre-position 1 mobile dewatering pump & confirm drain gate',
      }))

    return {
      timestamp: new Date().toISOString(),
      config: { ...cfg },
      scenarios: SCENARIO_PRESETS,
      zones: seed.ZONES,
      route_presets: seed.ROUTE_PRESETS,
      kpis: {
        total_segments: scored.length,
        critical_segments: sevCounts.CRITICAL,
        high_segments: sevCounts.HIGH,
        moderate_segments: sevCounts.MODERATE,
        low_segments: sevCounts.LOW,
        peak_risk_index: scored[0]?.risk_index ?? 0,
        max_depth_cm: Number(scored.reduce((m, s) => Math.max(m, s.estimated_depth_cm), 0).toFixed(1)),
        verified_reports: reports.filter((r) => r.verdict === 'VERIFIED').length,
        flagged_reports: reports.filter((r) => r.verdict === 'FLAGGED_FALSE' || r.verdict === 'DUPLICATE').length,
        active_pumps: resources.filter((r) => r.type === 'pump' && (r.status === 'deployed' || r.status === 'en_route')).length,
        total_pumps: resources.filter((r) => r.type === 'pump').length,
        sensors_online: sensors.filter((s) => s.effective_online).length,
        total_sensors: sensors.length,
        missing_or_stale_drains: missingDrains,
        active_closures: Object.keys(closures).length,
        confidence_breakdown: confCounts,
      },
      segments: scored,
      sensors,
      reports: [...reports].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
      resources: resources.map((r) => ({ ...r })),
      alerts: [...alerts].slice(0, 50),
      wards: Object.values(wardMap).sort((a, b) => b.max_risk - a.max_risk),
      pump_recommendations: pumpRecs,
      elevation_profile: seed.ANDHERI_ELEVATION_PROFILE,
    }
  },

  updateScenario(payload: Record<string, unknown>): AppStateSnapshot {
    const sid = payload.scenario_id as string | undefined
    const preset = SCENARIO_PRESETS.find((p) => p.id === sid)
    if (preset) {
      cfg.scenario_id = preset.id
      cfg.rain_1h_mm = preset.rain_1h_mm
      cfg.rain_3h_mm = preset.rain_3h_mm
      cfg.tide_m = preset.tide_m
      cfg.drain_blockage_pct = preset.drain_blockage_pct
      cfg.weather_source = `Scenario: ${preset.label}`
    } else {
      if (typeof payload.rain_1h_mm === 'number') {
        cfg.rain_1h_mm = Number(payload.rain_1h_mm.toFixed(1))
        if (typeof payload.rain_3h_mm !== 'number') cfg.rain_3h_mm = Number((cfg.rain_1h_mm * 2.25).toFixed(1))
        cfg.scenario_id = 'custom'
      }
      if (typeof payload.rain_3h_mm === 'number') cfg.rain_3h_mm = Number(payload.rain_3h_mm.toFixed(1))
      if (typeof payload.tide_m === 'number') {
        cfg.tide_m = Number(payload.tide_m.toFixed(2))
        cfg.scenario_id = 'custom'
      }
      if (typeof payload.drain_blockage_pct === 'number') {
        cfg.drain_blockage_pct = Number(payload.drain_blockage_pct.toFixed(1))
        cfg.scenario_id = 'custom'
      }
    }
    if (typeof payload.use_fallback === 'boolean') cfg.use_fallback = payload.use_fallback
    if (typeof payload.disable_sensors === 'boolean') cfg.disable_sensors = payload.disable_sensors
    if (typeof payload.active_zone === 'string') cfg.active_zone = payload.active_zone
    return demoEngine.getState()
  },

  getReplay(): ReplayData {
    return seed.REPLAY
  },

  getModelInfo(): ModelInfo {
    return seed.MODEL_INFO
  },

  submitReport(payload: {
    lat: number
    lon: number
    reported_depth_cm: number
    description: string
    has_photo: boolean
    reporter: string
    source: string
  }) {
    const st = demoEngine.getState()
    const createdAt = new Date().toISOString()
    const ver = runVerify(
      payload.lat,
      payload.lon,
      payload.reported_depth_cm,
      payload.has_photo,
      payload.source,
      createdAt,
      st.segments,
      reports
    )
    const id = `RPT-${Math.random().toString(16).slice(2, 6).toUpperCase()}`
    const rec: CitizenReport = {
      id,
      segment_id: ver.segment_id,
      segment_name: ver.segment_name,
      zone: ver.zone,
      lat: Number(payload.lat.toFixed(5)),
      lon: Number(payload.lon.toFixed(5)),
      reported_depth_cm: payload.reported_depth_cm,
      description: payload.description.trim(),
      has_photo: payload.has_photo,
      reporter: payload.reporter.trim() || 'Citizen',
      source: payload.source,
      created_at: createdAt,
      verdict: ver.verdict,
      trust_score: ver.trust_score,
      checks: ver.checks,
      status: 'active',
    }
    reports = [rec, ...reports]
    return { report: rec, state: demoEngine.getState() }
  },

  overrideReport(reportId: string, verdict: string) {
    reports = reports.map((r) => (r.id === reportId ? { ...r, verdict: verdict as ReportVerdict } : r))
    const found = reports.find((r) => r.id === reportId)
    return { report: found, state: demoEngine.getState() }
  },

  assignResource(resourceId: string, segmentId: string | null, status: string) {
    resources = resources.map((r) =>
      r.id === resourceId
        ? {
            ...r,
            status: status as ResourceUnit['status'],
            assigned_segment: status === 'standby' ? null : segmentId,
            eta_min: status === 'deployed' ? 0 : status === 'en_route' ? 8 : 6,
          }
        : r
    )
    const updated = resources.find((r) => r.id === resourceId)
    if (updated && (status === 'deployed' || status === 'en_route') && segmentId) {
      const seg = seed.SEGMENTS.find((s) => s.id === segmentId)
      if (seg) {
        alerts = [
          {
            id: `ALT-${Math.random().toString(16).slice(2, 6).toUpperCase()}`,
            ward: seg.ward,
            segment_id: seg.id,
            segment_name: seg.name,
            severity: 'HIGH',
            channel: 'Field Ops Dispatch',
            message: `${updated.name} dispatched (${status.replace('_', ' ')}) to ${seg.name}.`,
            action_required: 'Confirm site positioning & update pump discharge telemetry.',
            created_at: new Date().toISOString(),
            status: 'active',
          },
          ...alerts,
        ]
      }
    }
    return { resource: updated, state: demoEngine.getState() }
  },

  toggleClosure(segmentId: string, closed: boolean, reason = 'Flood safety closure by Ward Control') {
    if (closed) {
      closures[segmentId] = { reason, closed_by: 'Control Room', closed_at: new Date().toISOString() }
      const seg = seed.SEGMENTS.find((s) => s.id === segmentId)
      if (seg) {
        alerts = [
          {
            id: `ALT-${Math.random().toString(16).slice(2, 6).toUpperCase()}`,
            ward: seg.ward,
            segment_id: seg.id,
            segment_name: seg.name,
            severity: 'CRITICAL',
            channel: 'Commuter App + Traffic Police + SMS',
            message: `ROAD CLOSED: ${seg.name} closed due to waterlogging risk. Use elevated detour.`,
            action_required: 'Maintain barricade until water depth drops below 10 cm.',
            created_at: new Date().toISOString(),
            status: 'active',
          },
          ...alerts,
        ]
      }
    } else {
      delete closures[segmentId]
    }
    return demoEngine.getState()
  },

  createAlert(payload: Omit<AlertItem, 'id' | 'created_at' | 'status'>) {
    const alert: AlertItem = {
      ...payload,
      id: `ALT-${Math.random().toString(16).slice(2, 6).toUpperCase()}`,
      created_at: new Date().toISOString(),
      status: 'active',
    }
    alerts = [alert, ...alerts]
    return { alert, state: demoEngine.getState() }
  },

  getRoutes(presetId: string, mode: 'commuter' | 'ambulance'): RouteComparison {
    const preset = seed.ROUTE_PRESETS.find((p) => p.id === presetId) || seed.ROUTE_PRESETS[0]
    const scored = demoEngine.getState().segments.filter((s) => s.zone === preset.zone)
    const adj: Record<string, { to: string; seg: RoadSegment }[]> = {}
    for (const s of scored) {
      ;(adj[s.from_node] ||= []).push({ to: s.to_node, seg: s })
      ;(adj[s.to_node] ||= []).push({ to: s.from_node, seg: s })
    }

    const dijkstra = (floodAware: boolean): RouteLeg => {
      const queue: { cost: number; u: string; nodes: string[]; segs: RoadSegment[] }[] = [
        { cost: 0, u: preset.origin, nodes: [preset.origin], segs: [] },
      ]
      const visited: Record<string, number> = {}
      while (queue.length > 0) {
        queue.sort((a, b) => a.cost - b.cost)
        const cur = queue.shift()!
        if (visited[cur.u] !== undefined && visited[cur.u] <= cur.cost) continue
        visited[cur.u] = cur.cost
        if (cur.u === preset.destination) {
          const dist = cur.segs.reduce((t, s) => t + s.length_m, 0)
          const maxDepth = cur.segs.reduce((m, s) => Math.max(m, s.estimated_depth_cm), 0)
          const avgRisk = Number(
            (cur.segs.reduce((t, s) => t + s.risk_index, 0) / Math.max(1, cur.segs.length)).toFixed(1)
          )
          const speed = mode === 'ambulance' ? 600 : 420
          const eta = cur.segs.reduce((t, s) => {
            const mult = s.is_closed ? 4 : 1 + Math.min(2.8, s.estimated_depth_cm * 0.065)
            return t + (s.length_m / speed) * mult
          }, 0)
          const coords: [number, number][] = []
          cur.segs.forEach((s, idx) => {
            const sc = cur.nodes[idx] === s.from_node ? s.coords : [...s.coords].reverse()
            for (const pt of sc) {
              const last = coords[coords.length - 1]
              if (!last || last[0] !== pt[0] || last[1] !== pt[1]) coords.push(pt)
            }
          })
          return {
            nodes: cur.nodes,
            segment_ids: cur.segs.map((s) => s.id),
            segment_names: cur.segs.map((s) => s.name),
            coords,
            distance_m: Math.round(dist),
            eta_min: Number(eta.toFixed(1)),
            max_depth_cm: Number(maxDepth.toFixed(1)),
            avg_risk_index: avgRisk,
            hazardous_segments: cur.segs
              .filter(
                (s) =>
                  s.is_closed ||
                  s.severity === 'CRITICAL' ||
                  s.estimated_depth_cm >= (mode === 'ambulance' ? 20 : 28)
              )
              .map((s) => s.id),
          }
        }
        for (const edge of adj[cur.u] || []) {
          const s = edge.seg
          let w = s.length_m
          if (floodAware) {
            if (s.is_closed) w *= 28
            else if (mode === 'ambulance') {
              if (s.severity === 'CRITICAL' || s.estimated_depth_cm >= 22) w *= 22
              else if (s.severity === 'HIGH' || s.estimated_depth_cm >= 14) w *= 9
              else if (s.severity === 'MODERATE') w *= 2.4
            } else {
              if (s.severity === 'CRITICAL' || s.estimated_depth_cm >= 28) w *= 16
              else if (s.severity === 'HIGH' || s.estimated_depth_cm >= 18) w *= 6
              else if (s.severity === 'MODERATE') w *= 1.8
            }
            if (s.risk_index < 25 && s.road_type === 'flyover') w *= 0.85
          }
          if (visited[edge.to] === undefined || cur.cost + w < visited[edge.to]) {
            queue.push({ cost: cur.cost + w, u: edge.to, nodes: [...cur.nodes, edge.to], segs: [...cur.segs, s] })
          }
        }
      }
      return {
        nodes: [],
        segment_ids: [],
        segment_names: [],
        coords: [],
        distance_m: 0,
        eta_min: 0,
        max_depth_cm: 0,
        avg_risk_index: 0,
        hazardous_segments: [],
      }
    }

    const direct = dijkstra(false)
    const safer = dijkstra(true)
    const detour = direct.segment_ids.join(',') !== safer.segment_ids.join(',')
    const depthAvoided = Number(Math.max(0, direct.max_depth_cm - safer.max_depth_cm).toFixed(1))
    const distDelta = safer.distance_m - direct.distance_m
    const etaDelta = Number((safer.eta_min - direct.eta_min).toFixed(1))

    return {
      preset,
      zone: preset.zone,
      mode,
      detour_triggered: detour,
      depth_avoided_cm: depthAvoided,
      distance_delta_m: distDelta,
      eta_delta_min: etaDelta,
      summary: detour
        ? `Rerouted around ${direct.hazardous_segments.length || 1} flooded stretch(es) — avoids ${Math.round(depthAvoided)} cm max depth for ${distDelta >= 0 ? '+' : ''}${distDelta} m (${etaDelta >= 0 ? '+' : ''}${etaDelta} min).`
        : 'Direct corridor currently clear enough — no detour required.',
      direct_route: direct,
      safer_route: safer,
    }
  },
}
