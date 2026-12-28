import React, { useEffect, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Clock, Pause, Play, RotateCcw, TrendingUp, AlertCircle } from 'lucide-react'
import type { ReplayData, RoadSegment } from '../types'
import { severityBadgeClass } from '../lib/api'

interface ReplayViewProps {
  replay: ReplayData | null
  segments: RoadSegment[]
}

export const ReplayView: React.FC<ReplayViewProps> = ({ replay, segments }) => {
  const [hour, setHour] = useState(7) // Peak cloudburst hour 07:00
  const [playing, setPlaying] = useState(false)

  useEffect(() => {
    if (!playing || !replay) return
    const t = setInterval(() => {
      setHour((h) => (h >= 23 ? 0 : h + 1))
    }, 900)
    return () => clearInterval(t)
  }, [playing, replay])

  if (!replay) {
    return (
      <div className="flex h-64 items-center justify-center rounded border border-ops-border bg-ops-surface shadow-sm text-sm text-ops-muted">
        Loading 24 June 2026 event replay…
      </div>
    )
  }

  const activeStep = replay.hourly[hour]
  const activeFrame = replay.frames[hour]

  const comparisonData = [
    {
      metric: 'Precision (%)',
      JalDrishti: replay.jaldrishti.precision,
      Baseline: replay.baseline_rainfall_only.precision,
    },
    {
      metric: 'Recall (%)',
      JalDrishti: replay.jaldrishti.recall,
      Baseline: replay.baseline_rainfall_only.recall,
    },
    {
      metric: 'F1 Score (%)',
      JalDrishti: replay.jaldrishti.f1,
      Baseline: replay.baseline_rainfall_only.f1,
    },
    {
      metric: 'False Alarm (%)',
      JalDrishti: replay.jaldrishti.false_alarm_rate,
      Baseline: replay.baseline_rainfall_only.false_alarm_rate,
    },
  ]

  const priorityIds = ['AND-01', 'AND-02', 'AND-05', 'AND-06', 'AND-14', 'HIN-01', 'HIN-02', 'HIN-04', 'KGC-01', 'KGC-03']
  const displaySegments = priorityIds
    .map((id) => segments.find((s) => s.id === id))
    .filter((s): s is RoadSegment => Boolean(s))

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-ops-border bg-ops-surface shadow-sm p-4">
        <div>
          <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-gov-navy">
            Historical Validation Benchmark
          </div>
          <h2 className="mt-0.5 text-lg font-bold text-ops-text">{replay.event_name}</h2>
          <p className="mt-0.5 text-xs text-ops-muted">
            Colaba <strong className="text-ops-text">{replay.rainfall_totals.colaba_mm_24h} mm</strong> ·
            Santacruz <strong className="text-ops-text">{replay.rainfall_totals.santacruz_mm_24h} mm</strong> in 24h —
            evaluated head-to-head against a citywide Rainfall-Only Baseline (≥22 mm/hr).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setPlaying((p) => !p)}
            className="flex items-center gap-1.5 rounded border border-gov-navy bg-blue-50 px-3.5 py-2 text-xs font-semibold text-gov-navy transition hover:bg-blue-100"
          >
            {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {playing ? 'Pause Replay' : 'Play 24h Storm'}
          </button>
          <button
            onClick={() => {
              setPlaying(false)
              setHour(7)
            }}
            className="flex items-center gap-1.5 rounded border border-ops-border bg-ops-card px-3 py-2 text-xs font-medium text-ops-muted transition hover:text-gov-navy"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Jump to Peak (07:00)
          </button>
        </div>
      </div>

      {/* Benchmark KPI Deltas */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded border border-ops-border border-t-2 border-t-green-700 bg-ops-surface p-3.5">
          <div className="flex items-center justify-between text-[11px] text-ops-muted">
            <span>Precision Gain</span>
            <TrendingUp className="h-4 w-4 text-green-700" />
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-green-700">
            {replay.delta_summary.precision_gain_pts >= 0 ? '+' : ''}
            {replay.delta_summary.precision_gain_pts} pts
          </div>
          <div className="mt-0.5 text-[11px] text-ops-muted">
            {replay.jaldrishti.precision}% vs {replay.baseline_rainfall_only.precision}% baseline
          </div>
        </div>

        <div className="rounded border border-ops-border border-t-2 border-t-gov-navy bg-ops-surface p-3.5">
          <div className="text-[11px] text-ops-muted">False Alarm Drop</div>
          <div className="mt-1 font-mono text-2xl font-bold text-gov-navy">
            −{replay.delta_summary.false_alarm_reduction_pts} pts
          </div>
          <div className="mt-0.5 text-[11px] text-ops-muted">
            {replay.jaldrishti.false_alarm_rate}% vs {replay.baseline_rainfall_only.false_alarm_rate}% baseline
          </div>
        </div>

        <div className="rounded border border-ops-border border-t-2 border-t-amber-600 bg-ops-surface p-3.5">
          <div className="flex items-center justify-between text-[11px] text-ops-muted">
            <span>Lead Time vs Baseline</span>
            <Clock className="h-4 w-4 text-amber-700" />
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-amber-800">
            {replay.delta_summary.lead_time_gain_min > 0
              ? `+${replay.delta_summary.lead_time_gain_min}`
              : replay.delta_summary.lead_time_gain_min < 0
                ? `−${Math.abs(replay.delta_summary.lead_time_gain_min)}`
                : '0'}{' '}
            min
          </div>
          <div className="mt-0.5 text-[11px] text-ops-muted">
            {replay.jaldrishti.avg_lead_time_min}m vs {replay.baseline_rainfall_only.avg_lead_time_min}m baseline
          </div>
        </div>

        <div className="rounded border border-ops-border border-t-2 border-t-red-700 bg-ops-surface p-3.5">
          <div className="text-[11px] text-ops-muted">F1 Score</div>
          <div className="mt-1 font-mono text-2xl font-bold text-ops-text">
            {replay.jaldrishti.f1}%
          </div>
          <div className="mt-0.5 text-[11px] text-ops-muted">
            vs {replay.baseline_rainfall_only.f1}% rainfall-only
          </div>
        </div>
      </div>

      {/* Interactive Timeline Scrubber */}
      <div className="rounded border border-ops-border bg-ops-surface shadow-sm p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-3">
            <span className="rounded bg-blue-100 px-2 py-0.5 font-mono font-bold text-gov-navy">
              {activeStep.label} IST
            </span>
            <span className="font-semibold text-ops-text">{activeStep.phase}</span>
          </div>
          <div className="flex flex-wrap gap-4 font-mono text-[11px] text-ops-muted">
            <span>Santacruz: <b className="text-gov-navy">{activeStep.rain_santacruz_mm} mm/h</b></span>
            <span>Colaba: <b className="text-blue-800">{activeStep.rain_colaba_mm} mm/h</b></span>
            <span>Tide: <b className="text-amber-800">{activeStep.tide_m} m</b></span>
            <span>Flooded: <b className="text-red-700">{activeStep.actual_flooded_streets}/{replay.total_segments}</b></span>
          </div>
        </div>

        <input
          type="range"
          min={0}
          max={23}
          step={1}
          value={hour}
          onChange={(e) => {
            setPlaying(false)
            setHour(Number(e.target.value))
          }}
          className="ops-slider w-full"
        />

        <div className="mt-4 h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={replay.hourly} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
              <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" tick={{ fill: '#475569', fontSize: 10 }} axisLine={{ stroke: '#cbd5e1' }} />
              <YAxis yAxisId="left" tick={{ fill: '#475569', fontSize: 10 }} axisLine={false} unit="mm" />
              <YAxis yAxisId="right" orientation="right" tick={{ fill: '#475569', fontSize: 10 }} axisLine={false} />
              <Tooltip
                contentStyle={{ backgroundColor: '#ffffff', border: '1px solid #94a3b8', borderRadius: '8px', fontSize: '11px' }}
              />
              <Legend wrapperStyle={{ fontSize: '11px' }} />
              <ReferenceLine yAxisId="left" x={activeStep.label} stroke="#0b3d6d" strokeWidth={2} />
              <Bar yAxisId="left" dataKey="rain_santacruz_mm" name="Santacruz Rain (mm/h)" fill="#1d4ed8" radius={[3, 3, 0, 0]} opacity={0.75} />
              <Line yAxisId="right" type="monotone" dataKey="actual_flooded_streets" name="Actual Flooded Streets" stroke="#dc2626" strokeWidth={2.5} dot={false} />
              <Line yAxisId="right" type="monotone" dataKey="jaldrishti_flagged" name="JalDrishti Flagged" stroke="#15803d" strokeWidth={2} strokeDasharray="4 2" dot={false} />
              <Line yAxisId="right" type="monotone" dataKey="baseline_flagged" name="Rainfall-Only Flagged" stroke="#d97706" strokeWidth={1.6} dot={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Bottom Split: Metrics Chart + Per-Street Replay Truth Table */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="rounded border border-ops-border bg-ops-surface shadow-sm p-4 xl:col-span-5">
          <h3 className="text-sm font-bold text-ops-text">JalDrishti vs Rainfall-Only Baseline</h3>
          <p className="mb-3 text-[11px] text-ops-muted">
            Lower False Alarm Rate & higher Precision mean crews deploy only where water actually pools.
          </p>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={comparisonData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="metric" tick={{ fill: '#334155', fontSize: 10.5 }} axisLine={{ stroke: '#cbd5e1' }} />
                <YAxis domain={[0, 100]} tick={{ fill: '#475569', fontSize: 10 }} axisLine={false} unit="%" />
                <Tooltip contentStyle={{ backgroundColor: '#ffffff', border: '1px solid #94a3b8', borderRadius: '8px', fontSize: '11px' }} />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar dataKey="JalDrishti" fill="#15803d" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Baseline" fill="#d97706" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
            <div className="rounded border border-ops-border bg-ops-card p-2.5">
              <div className="font-semibold text-green-700">JalDrishti Matrix</div>
              <div className="mt-1 font-mono text-ops-muted">
                TP {replay.jaldrishti.tp} · FP {replay.jaldrishti.fp}<br />
                FN {replay.jaldrishti.fn} · TN {replay.jaldrishti.tn}
              </div>
            </div>
            <div className="rounded border border-ops-border bg-ops-card p-2.5">
              <div className="font-semibold text-amber-700">Baseline Matrix</div>
              <div className="mt-1 font-mono text-ops-muted">
                TP {replay.baseline_rainfall_only.tp} · FP {replay.baseline_rainfall_only.fp}<br />
                FN {replay.baseline_rainfall_only.fn} · TN {replay.baseline_rainfall_only.tn}
              </div>
            </div>
          </div>
        </div>

        <div className="rounded border border-ops-border bg-ops-surface shadow-sm p-4 xl:col-span-7">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-ops-text">
                Street-Level Comparison at {activeStep.label} IST
              </h3>
              <p className="text-[11px] text-ops-muted">
                Notice how elevated ridges (AND-14, Gokhale Bridge) avoid false alarms under JalDrishti.
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-ops-border text-[10px] uppercase tracking-wider text-ops-muted">
                  <th className="pb-2 pr-3">Segment</th>
                  <th className="pb-2 pr-3">Est. Depth</th>
                  <th className="pb-2 pr-3">JalDrishti</th>
                  <th className="pb-2 pr-3">Rainfall-Only</th>
                  <th className="pb-2">Truth</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ops-border/50">
                {displaySegments.map((seg) => {
                  const frame = activeFrame.segments[seg.id]
                  if (!frame) return null
                  return (
                    <tr key={seg.id} className="hover:bg-slate-50">
                      <td className="py-2 pr-3">
                        <div className="font-mono text-[11px] font-semibold text-ops-text">{seg.id}</div>
                        <div className="max-w-[200px] truncate text-[10.5px] text-ops-muted">{seg.name}</div>
                      </td>
                      <td className="py-2 pr-3 font-mono text-[11px] tabular-nums text-ops-text">
                        {frame.estimated_depth_cm} cm
                      </td>
                      <td className="py-2 pr-3">
                        <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${severityBadgeClass(frame.severity)}`}>
                          {frame.risk_index} · {frame.severity}
                        </span>
                      </td>
                      <td className="py-2 pr-3">
                        <span className={`text-[11px] font-medium ${frame.baseline_alert ? 'text-amber-800' : 'text-ops-muted'}`}>
                          {frame.baseline_alert ? 'ALERT ALL' : 'Quiet'}
                        </span>
                      </td>
                      <td className="py-2">
                        <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${frame.ground_truth_flood ? 'bg-red-100 text-red-800' : 'bg-green-50 text-green-800 border border-green-300'}`}>
                          {frame.ground_truth_flood ? 'FLOODED' : 'DRY'}
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex items-start gap-2 rounded border border-ops-border bg-ops-card p-2.5 text-[11px] text-ops-muted">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gov-navy" />
            <span>{replay.caveat}</span>
          </div>
        </div>
      </div>
    </div>
  )
}
