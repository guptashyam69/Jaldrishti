import React, { useState } from 'react'
import {
  Camera,
  CheckCircle2,
  MapPin,
  ShieldAlert,
  ShieldCheck,
  AlertTriangle,
  Copy,
  Send,
  XCircle,
} from 'lucide-react'
import type { AppStateSnapshot, CitizenReport, ReportVerdict } from '../types'
import { api, formatTimeAgo, verdictBadgeClass } from '../lib/api'

interface ReportsViewProps {
  state: AppStateSnapshot
  onStateChange: (next: AppStateSnapshot) => void
  onToast: (msg: string, tone?: 'info' | 'success' | 'warn') => void
}

const DEMO_PRESETS = [
  {
    id: 'legit',
    label: 'Legit Subway Flood',
    badge: 'Expect VERIFIED',
    tone: 'border-green-600 bg-green-50 text-green-800',
    lat: 19.1197,
    lon: 72.8468,
    depth: 36,
    hasPhoto: true,
    source: 'citizen_app',
    reporter: 'V. Joshi',
    desc: 'Knee-deep water near Andheri Subway center arch; cars reversing.',
  },
  {
    id: 'fake',
    label: 'Fake High-Ridge Claim',
    badge: 'Expect FLAGGED',
    tone: 'border-red-500 bg-red-50 text-red-800',
    lat: 19.1228,
    lon: 72.8398,
    depth: 72,
    hasPhoto: false,
    source: 'social_media',
    reporter: 'anon_fake99',
    desc: 'Massive 70cm flood on top of Azad Nagar ridge road!',
  },
  {
    id: 'dup',
    label: 'Duplicate Spam Ping',
    badge: 'Expect DUPLICATE',
    tone: 'border-slate-400 bg-slate-100 text-slate-700',
    lat: 19.1198,
    lon: 72.8467,
    depth: 39,
    hasPhoto: false,
    source: 'citizen_app',
    reporter: 'RepeatUser',
    desc: 'Andheri subway flooded again, same water level.',
  },
]

export const ReportsView: React.FC<ReportsViewProps> = ({
  state,
  onStateChange,
  onToast,
}) => {
  const [lat, setLat] = useState(19.1197)
  const [lon, setLon] = useState(72.8468)
  const [depth, setDepth] = useState(34)
  const [description, setDescription] = useState(
    'Water pooling rapidly at Andheri Subway west approach; two-wheelers stalled.'
  )
  const [hasPhoto, setHasPhoto] = useState(true)
  const [reporter, setReporter] = useState('Citizen Volunteer')
  const [source, setSource] = useState('citizen_app')
  const [submitting, setSubmitting] = useState(false)
  const [filter, setFilter] = useState<'ALL' | ReportVerdict>('ALL')

  const loadPreset = (p: (typeof DEMO_PRESETS)[number]) => {
    setLat(p.lat)
    setLon(p.lon)
    setDepth(p.depth)
    setHasPhoto(p.hasPhoto)
    setSource(p.source)
    setReporter(p.reporter)
    setDescription(p.desc)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    try {
      const res = await api.submitReport({
        lat,
        lon,
        reported_depth_cm: depth,
        description,
        has_photo: hasPhoto,
        reporter,
        source,
      })
      onStateChange(res.state)
      const created = res.report as CitizenReport
      onToast(
        `Report ${created.id} auto-classified as ${created.verdict} (Trust ${created.trust_score}/100)`,
        created.verdict === 'VERIFIED' ? 'success' : created.verdict === 'FLAGGED_FALSE' ? 'warn' : 'info'
      )
    } catch {
      onToast('Failed to submit report', 'warn')
    } finally {
      setSubmitting(false)
    }
  }

  const handleOverride = async (id: string, verdict: ReportVerdict) => {
    try {
      const res = await api.overrideReport(id, verdict)
      onStateChange(res.state)
      onToast(`Report ${id} manually set to ${verdict}`, 'info')
    } catch {
      onToast('Override failed', 'warn')
    }
  }

  const filteredReports =
    filter === 'ALL' ? state.reports : state.reports.filter((r) => r.verdict === filter)

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
      {/* LEFT: Submit & Test Cross-Verification Engine */}
      <div className="space-y-4 xl:col-span-5">
        <div className="rounded border border-ops-border bg-ops-surface shadow-sm p-4">
          <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-gov-navy">
            Predict → Verify → Act
          </div>
          <h2 className="mt-0.5 text-base font-bold text-ops-text">
            Crowdsourced Report Intake & Auto-Verifier
          </h2>
          <p className="mt-1 text-xs text-ops-muted">
            Every report is cross-checked on 5 dimensions: GPS corridor snap, duplicate clustering,
            active rainfall plausibility, terrain/sensor match, and photo/source evidence.
          </p>

          {/* One-click test buttons for judges */}
          <div className="mt-3">
            <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-ops-muted">
              Quick Verification Test Cases
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {DEMO_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => loadPreset(p)}
                  className={`rounded border p-2 text-left transition hover:brightness-110 ${p.tone}`}
                >
                  <div className="text-[11px] font-semibold leading-tight">{p.label}</div>
                  <div className="mt-0.5 font-mono text-[9.5px] opacity-80">{p.badge}</div>
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleSubmit} className="mt-4 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[11px] text-ops-muted">Latitude</label>
                <input
                  type="number"
                  step="0.0001"
                  value={lat}
                  onChange={(e) => setLat(Number(e.target.value))}
                  className="w-full rounded border border-ops-border bg-ops-card px-2.5 py-1.5 font-mono text-xs text-ops-text outline-none focus:border-gov-navy"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-ops-muted">Longitude</label>
                <input
                  type="number"
                  step="0.0001"
                  value={lon}
                  onChange={(e) => setLon(Number(e.target.value))}
                  className="w-full rounded border border-ops-border bg-ops-card px-2.5 py-1.5 font-mono text-xs text-ops-text outline-none focus:border-gov-navy"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[11px] text-ops-muted">
                  Claimed Depth (cm)
                </label>
                <input
                  type="number"
                  min={0}
                  max={200}
                  value={depth}
                  onChange={(e) => setDepth(Number(e.target.value))}
                  className="w-full rounded border border-ops-border bg-ops-card px-2.5 py-1.5 font-mono text-xs text-ops-text outline-none focus:border-gov-navy"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-ops-muted">Source Channel</label>
                <select
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                  className="w-full rounded border border-ops-border bg-ops-card px-2.5 py-1.5 text-xs text-ops-text outline-none focus:border-gov-navy"
                >
                  <option value="citizen_app">Citizen App</option>
                  <option value="traffic_police">Traffic Police / Field Unit</option>
                  <option value="social_media">Social Media Mention</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-ops-muted">Reporter Name</label>
              <input
                type="text"
                value={reporter}
                onChange={(e) => setReporter(e.target.value)}
                className="w-full rounded border border-ops-border bg-ops-card px-2.5 py-1.5 text-xs text-ops-text outline-none focus:border-gov-navy"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-ops-muted">Observation Details</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
                className="w-full rounded border border-ops-border bg-ops-card px-2.5 py-1.5 text-xs text-ops-text outline-none focus:border-gov-navy"
              />
            </div>

            <label className="flex cursor-pointer items-center justify-between rounded border border-ops-border bg-ops-card px-3 py-2 text-xs">
              <span className="flex items-center gap-2 text-ops-text">
                <Camera className="h-4 w-4 text-gov-navy" />
                Attach geo-tagged photo evidence
              </span>
              <input
                type="checkbox"
                checked={hasPhoto}
                onChange={(e) => setHasPhoto(e.target.checked)}
                className="accent-[#0b3d6d]"
              />
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded bg-gov-navy px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-gov-navyLight disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {submitting ? 'Running Cross-Checks…' : 'Submit & Auto-Verify Report'}
            </button>
          </form>
        </div>

        {/* Summary Stats */}
        <div className="grid grid-cols-3 gap-2.5">
          <div className="rounded border border-ops-border bg-ops-surface shadow-sm p-3 text-center">
            <div className="font-mono text-xl font-bold text-green-700">
              {state.reports.filter((r) => r.verdict === 'VERIFIED').length}
            </div>
            <div className="text-[10px] uppercase tracking-wider text-ops-muted">Verified</div>
          </div>
          <div className="rounded border border-ops-border bg-ops-surface shadow-sm p-3 text-center">
            <div className="font-mono text-xl font-bold text-amber-700">
              {state.reports.filter((r) => r.verdict === 'PROBABLE' || r.verdict === 'NEEDS_CHECK').length}
            </div>
            <div className="text-[10px] uppercase tracking-wider text-ops-muted">Pending / Prob</div>
          </div>
          <div className="rounded border border-ops-border bg-ops-surface shadow-sm p-3 text-center">
            <div className="font-mono text-xl font-bold text-red-700">
              {state.reports.filter((r) => r.verdict === 'FLAGGED_FALSE' || r.verdict === 'DUPLICATE').length}
            </div>
            <div className="text-[10px] uppercase tracking-wider text-ops-muted">Blocked / Dup</div>
          </div>
        </div>
      </div>

      {/* RIGHT: Live Audit Queue */}
      <div className="flex flex-col rounded border border-ops-border bg-ops-surface shadow-sm xl:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ops-border p-4">
          <h3 className="text-sm font-bold text-ops-text">
            Verification Audit Queue ({filteredReports.length})
          </h3>
          <div className="flex flex-wrap gap-1">
            {(['ALL', 'VERIFIED', 'PROBABLE', 'NEEDS_CHECK', 'DUPLICATE', 'FLAGGED_FALSE'] as const).map(
              (f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`rounded-md border px-2 py-1 text-[10px] font-semibold transition ${
                    filter === f
                      ? 'border-gov-navy bg-gov-navy text-white'
                      : 'border-ops-border bg-ops-card text-ops-muted hover:text-gov-navy'
                  }`}
                >
                  {f.replace('_', ' ')}
                </button>
              )
            )}
          </div>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {filteredReports.map((rep) => (
            <div
              key={rep.id}
              className="rounded border border-ops-border bg-ops-card p-3.5 transition hover:border-ops-borderStrong"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-ops-text">{rep.id}</span>
                    <span
                      className={`rounded border px-2 py-0.5 text-[10px] font-bold ${verdictBadgeClass(rep.verdict)}`}
                    >
                      {rep.verdict.replace('_', ' ')}
                    </span>
                    <span className="font-mono text-[11px] text-gov-navy">
                      Trust {rep.trust_score}/100
                    </span>
                    {rep.has_photo && (
                      <span className="flex items-center gap-1 rounded bg-ops-elevated px-1.5 py-0.5 text-[10px] text-ops-muted">
                        <Camera className="h-3 w-3 text-gov-navy" /> Photo
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-ops-text">
                    <MapPin className="h-3.5 w-3.5 text-gov-navy" />
                    {rep.segment_name} ({rep.segment_id})
                  </div>
                  <p className="mt-1 text-xs text-ops-muted">“{rep.description}”</p>
                </div>

                <div className="text-right">
                  <div className="font-mono text-sm font-bold text-ops-text">
                    {rep.reported_depth_cm} cm
                  </div>
                  <div className="text-[10.5px] text-ops-muted">
                    {rep.reporter} · {formatTimeAgo(rep.created_at)}
                  </div>
                </div>
              </div>

              {/* 5-point Automated Verification Checklist */}
              <div className="mt-3 grid grid-cols-1 gap-1.5 border-t border-ops-border/60 pt-2.5 sm:grid-cols-2">
                {rep.checks.map((chk, idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-2 rounded-md bg-slate-50 px-2.5 py-1.5 text-[10.5px]"
                  >
                    {chk.status === 'pass' ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-green-700" />
                    ) : chk.status === 'fail' ? (
                      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-700" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                    )}
                    <div>
                      <span className="font-semibold text-ops-text">{chk.name}: </span>
                      <span className="text-ops-muted">{chk.detail}</span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Authority Override Actions */}
              <div className="mt-2.5 flex items-center justify-end gap-2">
                <span className="mr-auto font-mono text-[10px] text-ops-muted">
                  Source: {rep.source.replace('_', ' ')} · ({rep.lat}, {rep.lon})
                </span>
                <button
                  onClick={() => handleOverride(rep.id, 'VERIFIED')}
                  className="flex items-center gap-1 rounded border border-green-600 bg-green-50 px-2 py-1 text-[10px] font-semibold text-green-800 hover:bg-green-100"
                >
                  <ShieldCheck className="h-3 w-3" /> Verify
                </button>
                <button
                  onClick={() => handleOverride(rep.id, 'DUPLICATE')}
                  className="flex items-center gap-1 rounded border border-slate-500/35 bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-500/20"
                >
                  <Copy className="h-3 w-3" /> Dup
                </button>
                <button
                  onClick={() => handleOverride(rep.id, 'FLAGGED_FALSE')}
                  className="flex items-center gap-1 rounded border border-red-500 bg-red-50 px-2 py-1 text-[10px] font-semibold text-red-800 hover:bg-red-100"
                >
                  <ShieldAlert className="h-3 w-3" /> Reject
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
