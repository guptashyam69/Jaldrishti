import type {
  AppStateSnapshot,
  ModelInfo,
  ReplayData,
  RouteComparison,
} from '../types'

const API_BASE = ''

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${url}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(text || `HTTP ${res.status}`)
  }
  return res.json()
}

export const api = {
  getState: () => request<AppStateSnapshot>('/api/state'),
  updateScenario: (payload: Record<string, unknown>) =>
    request<AppStateSnapshot>('/api/scenario', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getLiveWeather: () =>
    request<{
      source: string
      live: boolean
      rain_1h_mm: number
      rain_3h_mm: number
      humidity_pct?: number
      wind_kmh?: number
      pressure_hpa?: number
      observed_at?: string
    }>('/api/weather/live'),
  getReplay: () => request<ReplayData>('/api/replay'),
  getModelInfo: () => request<ModelInfo>('/api/model'),
  getRoutes: (presetId: string, mode: 'commuter' | 'ambulance') =>
    request<RouteComparison>(
      `/api/routes?preset_id=${encodeURIComponent(presetId)}&mode=${mode}`
    ),
  submitReport: (payload: {
    lat: number
    lon: number
    reported_depth_cm: number
    description: string
    has_photo: boolean
    reporter: string
    source: string
  }) =>
    request<{ report: unknown; state: AppStateSnapshot }>('/api/reports', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  overrideReport: (reportId: string, verdict: string) =>
    request<{ report: unknown; state: AppStateSnapshot }>(`/api/reports/${reportId}`, {
      method: 'PATCH',
      body: JSON.stringify({ verdict }),
    }),
  assignResource: (resourceId: string, segmentId: string | null, status: string) =>
    request<{ resource: unknown; state: AppStateSnapshot }>(
      `/api/resources/${resourceId}/assign`,
      {
        method: 'POST',
        body: JSON.stringify({ segment_id: segmentId, status }),
      }
    ),
  toggleClosure: (segmentId: string, closed: boolean, reason?: string) =>
    request<AppStateSnapshot>(`/api/segments/${segmentId}/closure`, {
      method: 'POST',
      body: JSON.stringify({ closed, reason }),
    }),
  createAlert: (payload: {
    ward: string
    segment_id: string
    segment_name: string
    severity: string
    channel: string
    message: string
    action_required: string
  }) =>
    request<{ alert: unknown; state: AppStateSnapshot }>('/api/alerts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
}

// High-contrast IMD / NDMA-inspired alert colors for classic light government UI
export function severityColor(severity: string): string {
  switch (severity) {
    case 'CRITICAL':
      return '#dc2626'
    case 'HIGH':
      return '#ea580c'
    case 'MODERATE':
      return '#d97706'
    default:
      return '#15803d'
  }
}

export function severityBadgeClass(severity: string): string {
  switch (severity) {
    case 'CRITICAL':
      return 'bg-red-50 text-red-800 border-red-300'
    case 'HIGH':
      return 'bg-orange-50 text-orange-800 border-orange-300'
    case 'MODERATE':
      return 'bg-amber-50 text-amber-800 border-amber-300'
    default:
      return 'bg-green-50 text-green-800 border-green-300'
  }
}

export function verdictBadgeClass(verdict: string): string {
  switch (verdict) {
    case 'VERIFIED':
      return 'bg-green-50 text-green-800 border-green-300'
    case 'PROBABLE':
      return 'bg-blue-50 text-blue-800 border-blue-300'
    case 'DUPLICATE':
      return 'bg-slate-100 text-slate-700 border-slate-300'
    case 'FLAGGED_FALSE':
      return 'bg-red-50 text-red-800 border-red-300'
    default:
      return 'bg-amber-50 text-amber-800 border-amber-300'
  }
}

export function formatTimeAgo(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000))
  if (diffSec < 60) return `${diffSec}s ago`
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`
  return `${Math.floor(diffSec / 3600)}h ago`
}
