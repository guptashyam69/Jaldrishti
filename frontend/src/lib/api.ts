import type {
  AppStateSnapshot,
  ModelInfo,
  ReplayData,
  RouteComparison,
} from '../types'
import { demoEngine } from './demoEngine'

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')

let useDemoMode = false
const demoListeners = new Set<(mode: boolean) => void>()

export function isDemoMode(): boolean {
  return useDemoMode
}

export function onDemoModeChange(cb: (mode: boolean) => void): () => void {
  demoListeners.add(cb)
  return () => {
    demoListeners.delete(cb)
  }
}

function setDemoMode(next: boolean) {
  if (useDemoMode === next) return
  useDemoMode = next
  demoListeners.forEach((cb) => cb(next))
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${url}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(text || `HTTP ${res.status}`)
  }
  const contentType = res.headers.get('content-type') || ''
  if (!contentType.includes('application/json')) {
    throw new Error('Non-JSON response (static host)')
  }
  return res.json()
}

export function getWebSocketUrl(): string {
  if (API_BASE) {
    return `${API_BASE.replace(/^http/i, 'ws')}/ws`
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocol}//${window.location.host}/ws`
}

export const api = {
  getState: async (): Promise<AppStateSnapshot> => {
    if (useDemoMode) return demoEngine.getState()
    try {
      const data = await request<AppStateSnapshot>('/api/state')
      setDemoMode(false)
      return data
    } catch {
      setDemoMode(true)
      return demoEngine.getState()
    }
  },
  updateScenario: async (payload: Record<string, unknown>): Promise<AppStateSnapshot> => {
    if (useDemoMode) return demoEngine.updateScenario(payload)
    try {
      return await request<AppStateSnapshot>('/api/scenario', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
    } catch {
      setDemoMode(true)
      return demoEngine.updateScenario(payload)
    }
  },
  getLiveWeather: async () => {
    if (!useDemoMode) {
      try {
        return await request<{
          source: string
          live: boolean
          rain_1h_mm: number
          rain_3h_mm: number
          humidity_pct?: number
          wind_kmh?: number
          pressure_hpa?: number
          observed_at?: string
        }>('/api/weather/live')
      } catch {
        setDemoMode(true)
      }
    }
    // Direct CORS-friendly Open-Meteo call from browser in static demo mode
    try {
      const url =
        'https://api.open-meteo.com/v1/forecast' +
        '?latitude=19.1197&longitude=72.8468' +
        '&current=precipitation,rain,relative_humidity_2m,surface_pressure,wind_speed_10m' +
        '&hourly=precipitation&forecast_days=1&timezone=Asia/Kolkata'
      const res = await fetch(url)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json()
      const cur = data.current || {}
      const rainNow = Number(cur.precipitation ?? cur.rain ?? 0)
      const hourlyPrec: number[] = (data.hourly?.precipitation || []).slice(0, 3)
      const rain3h = hourlyPrec.reduce((a, b) => a + Number(b || 0), 0)
      return {
        source: 'Open-Meteo Live API (Andheri 19.12°N, 72.85°E)',
        live: true,
        rain_1h_mm: Number(rainNow.toFixed(1)),
        rain_3h_mm: Number(Math.max(rainNow, rain3h).toFixed(1)),
        humidity_pct: cur.relative_humidity_2m,
        wind_kmh: cur.wind_speed_10m,
        pressure_hpa: cur.surface_pressure,
        observed_at: cur.time,
      }
    } catch {
      const st = demoEngine.getState()
      return {
        source: 'Offline fallback (Open-Meteo unreachable)',
        live: false,
        rain_1h_mm: st.config.rain_1h_mm,
        rain_3h_mm: st.config.rain_3h_mm,
      }
    }
  },
  getReplay: async (): Promise<ReplayData> => {
    if (useDemoMode) return demoEngine.getReplay()
    try {
      return await request<ReplayData>('/api/replay')
    } catch {
      setDemoMode(true)
      return demoEngine.getReplay()
    }
  },
  getModelInfo: async (): Promise<ModelInfo> => {
    if (useDemoMode) return demoEngine.getModelInfo()
    try {
      return await request<ModelInfo>('/api/model')
    } catch {
      setDemoMode(true)
      return demoEngine.getModelInfo()
    }
  },
  getRoutes: async (presetId: string, mode: 'commuter' | 'ambulance'): Promise<RouteComparison> => {
    if (useDemoMode) return demoEngine.getRoutes(presetId, mode)
    try {
      return await request<RouteComparison>(
        `/api/routes?preset_id=${encodeURIComponent(presetId)}&mode=${mode}`
      )
    } catch {
      setDemoMode(true)
      return demoEngine.getRoutes(presetId, mode)
    }
  },
  submitReport: async (payload: {
    lat: number
    lon: number
    reported_depth_cm: number
    description: string
    has_photo: boolean
    reporter: string
    source: string
  }) => {
    if (useDemoMode) return demoEngine.submitReport(payload)
    try {
      return await request<{ report: unknown; state: AppStateSnapshot }>('/api/reports', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
    } catch {
      setDemoMode(true)
      return demoEngine.submitReport(payload)
    }
  },
  overrideReport: async (reportId: string, verdict: string) => {
    if (useDemoMode) return demoEngine.overrideReport(reportId, verdict)
    try {
      return await request<{ report: unknown; state: AppStateSnapshot }>(`/api/reports/${reportId}`, {
        method: 'PATCH',
        body: JSON.stringify({ verdict }),
      })
    } catch {
      setDemoMode(true)
      return demoEngine.overrideReport(reportId, verdict)
    }
  },
  assignResource: async (resourceId: string, segmentId: string | null, status: string) => {
    if (useDemoMode) return demoEngine.assignResource(resourceId, segmentId, status)
    try {
      return await request<{ resource: unknown; state: AppStateSnapshot }>(
        `/api/resources/${resourceId}/assign`,
        {
          method: 'POST',
          body: JSON.stringify({ segment_id: segmentId, status }),
        }
      )
    } catch {
      setDemoMode(true)
      return demoEngine.assignResource(resourceId, segmentId, status)
    }
  },
  toggleClosure: async (segmentId: string, closed: boolean, reason?: string) => {
    if (useDemoMode) return demoEngine.toggleClosure(segmentId, closed, reason)
    try {
      return await request<AppStateSnapshot>(`/api/segments/${segmentId}/closure`, {
        method: 'POST',
        body: JSON.stringify({ closed, reason }),
      })
    } catch {
      setDemoMode(true)
      return demoEngine.toggleClosure(segmentId, closed, reason)
    }
  },
  createAlert: async (payload: {
    ward: string
    segment_id: string
    segment_name: string
    severity: string
    channel: string
    message: string
    action_required: string
  }) => {
    if (useDemoMode) return demoEngine.createAlert(payload)
    try {
      return await request<{ alert: unknown; state: AppStateSnapshot }>('/api/alerts', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
    } catch {
      setDemoMode(true)
      return demoEngine.createAlert(payload)
    }
  },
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
