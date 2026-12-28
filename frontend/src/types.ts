export type Severity = 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL'
export type Confidence = 'LOW' | 'MEDIUM' | 'HIGH'
export type ReportVerdict = 'VERIFIED' | 'PROBABLE' | 'NEEDS_CHECK' | 'DUPLICATE' | 'FLAGGED_FALSE'

export interface Contribution {
  feature: string
  label: string
  impact: number
}

export interface RoadSegment {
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
  risk_index: number
  severity: Severity
  confidence: Confidence
  confidence_score: number
  estimated_depth_cm: number
  drain_utilization_pct: number
  sensor_depth_cm: number | null
  sensor_online: boolean
  verified_reports: number
  active_pumps: number
  is_closed: boolean
  engine_used: 'gbdt_ml' | 'rule_fallback'
  lead_time_min: number
  reasons: string[]
  contributions: Contribution[]
  recommended_action: string
  closure_info?: {
    reason: string
    closed_by: string
    closed_at: string
  }
}

export interface Sensor {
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
  reading_cm: number | null
  live_state: 'normal' | 'warning' | 'critical' | 'offline'
  effective_online: boolean
  linked_segments: string[]
}

export interface VerificationCheck {
  name: string
  status: 'pass' | 'warn' | 'fail'
  detail: string
}

export interface CitizenReport {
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
  source: string
  created_at: string
  verdict: ReportVerdict
  trust_score: number
  checks: VerificationCheck[]
  status: string
}

export interface ResourceUnit {
  id: string
  name: string
  type: 'pump' | 'barricade' | 'ambulance' | 'rescue'
  capacity: string
  ward: string
  zone: string
  lat: number
  lon: number
  status: 'standby' | 'en_route' | 'deployed'
  assigned_segment: string | null
  eta_min: number
}

export interface AlertItem {
  id: string
  ward: string
  segment_id: string
  segment_name: string
  severity: string
  channel: string
  message: string
  action_required: string
  created_at: string
  status: string
}

export interface ScenarioPreset {
  id: string
  label: string
  rain_1h_mm: number
  rain_3h_mm: number
  tide_m: number
  drain_blockage_pct: number
  description: string
}

export interface ZoneInfo {
  id: string
  name: string
  ward: string
  center: [number, number]
  zoom: number
}

export interface RoutePreset {
  id: string
  label: string
  zone: string
  origin: string
  destination: string
  description: string
}

export interface WardSummary {
  ward: string
  total: number
  critical: number
  high: number
  max_risk: number
  pumps_assigned: number
}

export interface PumpRecommendation {
  segment_id: string
  segment_name: string
  ward: string
  zone: string
  risk_index: number
  estimated_depth_cm: number
  reason: string
  suggested_action: string
}

export interface ElevationPoint {
  lon: number
  distance_m: number
  srtm_m: number
  adjusted_m: number
  landmark: string
}

export interface AppStateSnapshot {
  timestamp: string
  config: {
    scenario_id: string
    rain_1h_mm: number
    rain_3h_mm: number
    tide_m: number
    drain_blockage_pct: number
    use_fallback: boolean
    disable_sensors: boolean
    active_zone: string
    weather_source: string
  }
  scenarios: ScenarioPreset[]
  zones: ZoneInfo[]
  route_presets: RoutePreset[]
  kpis: {
    total_segments: number
    critical_segments: number
    high_segments: number
    moderate_segments: number
    low_segments: number
    peak_risk_index: number
    max_depth_cm: number
    verified_reports: number
    flagged_reports: number
    active_pumps: number
    total_pumps: number
    sensors_online: number
    total_sensors: number
    missing_or_stale_drains: number
    active_closures: number
    confidence_breakdown: Record<Confidence, number>
  }
  segments: RoadSegment[]
  sensors: Sensor[]
  reports: CitizenReport[]
  resources: ResourceUnit[]
  alerts: AlertItem[]
  wards: WardSummary[]
  pump_recommendations: PumpRecommendation[]
  elevation_profile: ElevationPoint[]
}

export interface RouteLeg {
  nodes: string[]
  segment_ids: string[]
  segment_names: string[]
  coords: [number, number][]
  distance_m: number
  eta_min: number
  max_depth_cm: number
  avg_risk_index: number
  hazardous_segments: string[]
}

export interface RouteComparison {
  preset: RoutePreset
  zone: string
  mode: 'commuter' | 'ambulance'
  detour_triggered: boolean
  depth_avoided_cm: number
  distance_delta_m: number
  eta_delta_min: number
  summary: string
  direct_route: RouteLeg
  safer_route: RouteLeg
}

export interface ReplayData {
  event_name: string
  rainfall_totals: { colaba_mm_24h: number; santacruz_mm_24h: number }
  total_segments: number
  jaldrishti: {
    tp: number
    fp: number
    fn: number
    tn: number
    precision: number
    recall: number
    f1: number
    false_alarm_rate: number
    avg_lead_time_min: number
  }
  baseline_rainfall_only: {
    tp: number
    fp: number
    fn: number
    tn: number
    precision: number
    recall: number
    f1: number
    false_alarm_rate: number
    avg_lead_time_min: number
  }
  delta_summary: {
    precision_gain_pts: number
    false_alarm_reduction_pts: number
    lead_time_gain_min: number
  }
  hourly: {
    hour: number
    label: string
    phase: string
    rain_santacruz_mm: number
    rain_colaba_mm: number
    tide_m: number
    drain_blockage_pct: number
    actual_flooded_streets: number
    jaldrishti_flagged: number
    baseline_flagged: number
  }[]
  frames: {
    hour: number
    label: string
    segments: Record<
      string,
      {
        risk_index: number
        severity: Severity
        estimated_depth_cm: number
        ground_truth_flood: boolean
        baseline_alert: boolean
      }
    >
  }[]
  caveat: string
}

export interface ModelInfo {
  metrics: {
    model_type: string
    training_samples: number
    holdout_samples: number
    accuracy: number
    precision: number
    recall: number
    f1: number
    positive_rate: number
    note: string
  }
  feature_importances: { feature: string; label: string; importance_pct: number }[]
  drain_audit: { verified: number; stale: number; missing: number }
  underpass_count: number
  dem_source: string
  risk_semantics: string
  elevation_profile: ElevationPoint[]
  production_architecture: {
    ingest: string[]
    storage: string
    model: string
    delivery: string
  }
  nodes_count: number
}
