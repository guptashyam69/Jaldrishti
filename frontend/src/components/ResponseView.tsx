import React, { useState } from 'react'
import {
  Ambulance,
  BellRing,
  Construction,
  Droplets,
  LifeBuoy,
  Send,
  ShieldCheck,
} from 'lucide-react'
import type { AppStateSnapshot, ResourceUnit } from '../types'
import { api, formatTimeAgo, severityBadgeClass } from '../lib/api'

interface ResponseViewProps {
  state: AppStateSnapshot
  onStateChange: (next: AppStateSnapshot) => void
  onToast: (msg: string, tone?: 'info' | 'success' | 'warn') => void
}

export const ResponseView: React.FC<ResponseViewProps> = ({
  state,
  onStateChange,
  onToast,
}) => {
  const [alertSegId, setAlertSegId] = useState(state.segments[0]?.id || 'AND-01')
  const [alertChannel, setAlertChannel] = useState('SMS + WhatsApp + Commuter App')
  const [alertMsg, setAlertMsg] = useState(
    'Localized waterlogging alert: avoid underpass lane and follow elevated detour signage.'
  )
  const [sending, setSending] = useState(false)

  const handleAssign = async (
    unit: ResourceUnit,
    segId: string | null,
    status: 'standby' | 'en_route' | 'deployed'
  ) => {
    try {
      const res = await api.assignResource(unit.id, segId, status)
      onStateChange(res.state)
      onToast(
        status === 'standby'
          ? `${unit.name} recalled to standby`
          : `${unit.name} set to ${status.replace('_', ' ')} → ${segId}`,
        'success'
      )
    } catch {
      onToast('Failed to update unit dispatch', 'warn')
    }
  }

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault()
    const seg = state.segments.find((s) => s.id === alertSegId)
    if (!seg) return
    setSending(true)
    try {
      const res = await api.createAlert({
        ward: seg.ward,
        segment_id: seg.id,
        segment_name: seg.name,
        severity: seg.severity,
        channel: alertChannel,
        message: alertMsg,
        action_required: seg.recommended_action,
      })
      onStateChange(res.state)
      onToast(`Alert dispatched to Ward ${seg.ward} (${alertChannel})`, 'success')
    } finally {
      setSending(false)
    }
  }

  const unitIcon = (type: ResourceUnit['type']) => {
    switch (type) {
      case 'pump':
        return <Droplets className="h-4 w-4 text-gov-navy" />
      case 'barricade':
        return <Construction className="h-4 w-4 text-amber-700" />
      case 'ambulance':
        return <Ambulance className="h-4 w-4 text-red-700" />
      default:
        return <LifeBuoy className="h-4 w-4 text-green-700" />
    }
  }

  return (
    <div className="space-y-4">
      {/* Ward Readiness Matrix */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {state.wards.map((w) => (
          <div key={w.ward} className="rounded border border-ops-border bg-ops-surface shadow-sm p-3.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-bold text-gov-navy">WARD {w.ward}</span>
              <span className="font-mono text-xs text-ops-muted">Peak {w.max_risk}</span>
            </div>
            <div className="mt-2 flex items-end justify-between">
              <div>
                <div className="font-mono text-xl font-bold text-ops-text">
                  {w.critical}{' '}
                  <span className="text-xs font-normal text-red-700">critical</span>
                </div>
                <div className="text-[11px] text-ops-muted">
                  {w.high} high · {w.total} segments
                </div>
              </div>
              <div className="rounded border border-green-300 bg-green-50 px-2 py-1 font-mono text-[11px] text-green-800">
                {w.pumps_assigned} pump(s)
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* LEFT: Recommended Pump Priorities & Fleet Dispatch */}
        <div className="space-y-4 xl:col-span-7">
          <div className="rounded border border-ops-border bg-ops-surface shadow-sm p-4">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-ops-text">Auto-Prioritized Pump Queue</h2>
                <p className="text-[11px] text-ops-muted">
                  High/Critical unserved road segments ranked by urgency
                </p>
              </div>
              <span className="rounded-full border border-amber-400 bg-amber-50 px-2.5 py-0.5 text-[10px] font-semibold text-amber-800">
                {state.pump_recommendations.length} Action(s) Needed
              </span>
            </div>

            {state.pump_recommendations.length === 0 ? (
              <div className="flex items-center gap-2 rounded border border-green-300 bg-green-50 p-3 text-xs text-green-800">
                <ShieldCheck className="h-4 w-4" />
                All critical/high corridors currently have pump coverage or low risk.
              </div>
            ) : (
              <div className="space-y-2">
                {state.pump_recommendations.map((rec) => {
                  const freePump =
                    state.resources.find(
                      (r) => r.type === 'pump' && r.zone === rec.zone && r.status === 'standby'
                    ) || state.resources.find((r) => r.type === 'pump' && r.status === 'standby')

                  return (
                    <div
                      key={rec.segment_id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-ops-border bg-ops-card p-3"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-ops-text">
                            {rec.segment_id}
                          </span>
                          <span className="text-xs font-semibold text-ops-text">
                            {rec.segment_name}
                          </span>
                          <span className="font-mono text-[10.5px] text-red-700">
                            Risk {rec.risk_index} · {rec.estimated_depth_cm} cm
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-ops-muted">
                          {rec.reason} — {rec.suggested_action}
                        </p>
                      </div>
                      <button
                        disabled={!freePump}
                        onClick={() => freePump && handleAssign(freePump, rec.segment_id, 'deployed')}
                        className="rounded-md border border-green-700 bg-green-50 px-3 py-1.5 text-[11px] font-semibold text-green-800 transition hover:bg-green-100 disabled:opacity-40"
                      >
                        {freePump ? `Deploy ${freePump.id}` : 'No Standby Pump'}
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <div className="rounded border border-ops-border bg-ops-surface shadow-sm p-4">
            <h2 className="mb-3 text-sm font-bold text-ops-text">
              Field Fleet & Emergency Units ({state.resources.length})
            </h2>
            <div className="space-y-2">
              {state.resources.map((unit) => (
                <div
                  key={unit.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded border border-ops-border bg-ops-card p-3"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded border border-ops-border bg-ops-surface shadow-sm">
                      {unitIcon(unit.type)}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-ops-text">{unit.name}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold uppercase ${
                            unit.status === 'deployed'
                              ? 'bg-green-100 text-green-800'
                              : unit.status === 'en_route'
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-slate-200 text-slate-800'
                          }`}
                        >
                          {unit.status.replace('_', ' ')}
                        </span>
                      </div>
                      <div className="text-[11px] text-ops-muted">
                        {unit.capacity} · Ward {unit.ward}
                        {unit.assigned_segment && (
                          <span className="ml-1.5 font-mono text-gov-navy">
                            → {unit.assigned_segment}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      defaultValue={unit.assigned_segment || state.segments[0]?.id}
                      onChange={(e) => handleAssign(unit, e.target.value, 'deployed')}
                      className="rounded border border-ops-border bg-ops-surface shadow-sm px-2 py-1 font-mono text-[10.5px] text-ops-text outline-none"
                    >
                      {state.segments.slice(0, 12).map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.id} ({s.severity})
                        </option>
                      ))}
                    </select>
                    {unit.status !== 'standby' && (
                      <button
                        onClick={() => handleAssign(unit, null, 'standby')}
                        className="rounded border border-ops-border bg-ops-surface shadow-sm px-2 py-1 text-[10.5px] text-ops-muted hover:text-gov-navy"
                      >
                        Recall
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* RIGHT: Early Warning Broadcast Composer + Alert Feed */}
        <div className="space-y-4 xl:col-span-5">
          <div className="rounded border border-ops-border bg-ops-surface shadow-sm p-4">
            <div className="mb-3 flex items-center gap-2">
              <BellRing className="h-4 w-4 text-amber-700" />
              <h2 className="text-sm font-bold text-ops-text">Issue Localized Early-Warning</h2>
            </div>

            <form onSubmit={handleBroadcast} className="space-y-3">
              <div>
                <label className="mb-1 block text-[11px] text-ops-muted">Target Road Segment</label>
                <select
                  value={alertSegId}
                  onChange={(e) => setAlertSegId(e.target.value)}
                  className="w-full rounded border border-ops-border bg-ops-card px-2.5 py-1.5 text-xs text-ops-text outline-none focus:border-gov-navy"
                >
                  {state.segments.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.id} · {s.name} ({s.severity})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-ops-muted">Broadcast Channels</label>
                <select
                  value={alertChannel}
                  onChange={(e) => setAlertChannel(e.target.value)}
                  className="w-full rounded border border-ops-border bg-ops-card px-2.5 py-1.5 text-xs text-ops-text outline-none focus:border-gov-navy"
                >
                  <option>SMS + WhatsApp + Commuter App</option>
                  <option>BMC Control Room + Traffic Police</option>
                  <option>Ward Siren + PA System</option>
                  <option>Hospital & Ambulance 108 Feed</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-ops-muted">Alert Message</label>
                <textarea
                  rows={2}
                  value={alertMsg}
                  onChange={(e) => setAlertMsg(e.target.value)}
                  required
                  className="w-full rounded border border-ops-border bg-ops-card px-2.5 py-1.5 text-xs text-ops-text outline-none focus:border-gov-navy"
                />
              </div>
              <button
                type="submit"
                disabled={sending}
                className="flex w-full items-center justify-center gap-2 rounded bg-amber-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-amber-800 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                Broadcast Ward Alert
              </button>
            </form>
          </div>

          <div className="rounded border border-ops-border bg-ops-surface shadow-sm p-4">
            <h3 className="mb-3 text-sm font-bold text-ops-text">
              Active Alert & Dispatch Log ({state.alerts.length})
            </h3>
            <div className="max-h-[380px] space-y-2.5 overflow-y-auto pr-1">
              {state.alerts.map((al) => (
                <div key={al.id} className="rounded border border-ops-border bg-ops-card p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10.5px] font-bold text-ops-text">
                        {al.id}
                      </span>
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[9.5px] font-bold ${severityBadgeClass(al.severity)}`}
                      >
                        {al.severity}
                      </span>
                      <span className="font-mono text-[10px] text-gov-navy">W-{al.ward}</span>
                    </div>
                    <span className="text-[10px] text-ops-muted">{formatTimeAgo(al.created_at)}</span>
                  </div>
                  <div className="mt-1 text-xs font-semibold text-ops-text">{al.segment_name}</div>
                  <p className="mt-1 text-[11px] text-ops-muted">{al.message}</p>
                  <div className="mt-1.5 text-[10px] text-amber-800">
                    Channel: {al.channel}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
