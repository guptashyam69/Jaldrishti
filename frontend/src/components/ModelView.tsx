import React from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { ArrowRight, Database, Cpu, Layers, ShieldAlert, Radio } from 'lucide-react'
import type { ModelInfo } from '../types'

interface ModelViewProps {
  info: ModelInfo | null
}

export const ModelView: React.FC<ModelViewProps> = ({ info }) => {
  if (!info) {
    return (
      <div className="flex h-64 items-center justify-center rounded border border-ops-border bg-ops-surface shadow-sm text-sm text-ops-muted">
        Loading model diagnostics & telemetry…
      </div>
    )
  }

  const drainData = [
    { name: 'Verified GIS', count: info.drain_audit.verified, color: '#15803d' },
    { name: 'Stale Survey', count: info.drain_audit.stale, color: '#d97706' },
    { name: 'Missing Map', count: info.drain_audit.missing, color: '#dc2626' },
  ]

  return (
    <div className="space-y-4">
      {/* Model Identity & Honest Semantics */}
      <div className="rounded border border-ops-border bg-ops-surface shadow-sm p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-gov-navy">
              Model Card & Transparency
            </div>
            <h2 className="mt-0.5 text-lg font-bold text-ops-text">{info.metrics.model_type}</h2>
            <p className="mt-1 max-w-2xl text-xs text-ops-muted">{info.risk_semantics}</p>
          </div>
          <div className="rounded border border-amber-400 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
            <ShieldAlert className="mr-1.5 inline h-3.5 w-3.5 text-amber-700" />
            {info.metrics.note}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
          {[
            { label: 'Holdout Accuracy', val: `${(info.metrics.accuracy * 100).toFixed(1)}%` },
            { label: 'Precision', val: `${(info.metrics.precision * 100).toFixed(1)}%` },
            { label: 'Recall', val: `${(info.metrics.recall * 100).toFixed(1)}%` },
            { label: 'F1 Score', val: `${(info.metrics.f1 * 100).toFixed(1)}%` },
            { label: 'Training Rows', val: `${info.metrics.training_samples.toLocaleString()}` },
          ].map((m) => (
            <div key={m.label} className="rounded border border-ops-border bg-ops-card p-3">
              <div className="text-[10.5px] text-ops-muted">{m.label}</div>
              <div className="mt-1 font-mono text-xl font-bold text-ops-text">{m.val}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Feature Importance + Drain Audit */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="rounded border border-ops-border bg-ops-surface shadow-sm p-4 xl:col-span-7">
          <h3 className="text-sm font-bold text-ops-text">Permutation Feature Importance</h3>
          <p className="mb-3 text-[11px] text-ops-muted">
            Relative contribution of each signal to waterlogging ranking on unseen test observations.
          </p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={info.feature_importances}
                layout="vertical"
                margin={{ top: 4, right: 20, left: 6, bottom: 4 }}
              >
                <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" tick={{ fill: '#475569', fontSize: 10 }} unit="%" />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={158}
                  tick={{ fill: '#1e293b', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{ backgroundColor: '#ffffff', border: '1px solid #94a3b8', borderRadius: '8px', fontSize: '11px' }}
                />
                <Bar dataKey="importance_pct" name="Importance (%)" fill="#0b3d6d" radius={[0, 5, 5, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded border border-ops-border bg-ops-surface shadow-sm p-4 xl:col-span-5">
          <h3 className="text-sm font-bold text-ops-text">Drainage Data Quality Audit</h3>
          <p className="mb-3 text-[11px] text-ops-muted">
            Segments with missing or stale drain records are automatically flagged with lower confidence.
          </p>
          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={drainData} margin={{ top: 6, right: 12, left: -18, bottom: 0 }}>
                <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" tick={{ fill: '#334155', fontSize: 11 }} axisLine={{ stroke: '#cbd5e1' }} />
                <YAxis tick={{ fill: '#475569', fontSize: 10 }} allowDecimals={false} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#ffffff', border: '1px solid #94a3b8', borderRadius: '8px', fontSize: '11px' }}
                />
                <Bar dataKey="count" name="Road Segments" radius={[5, 5, 0, 0]}>
                  {drainData.map((d, i) => (
                    <Cell key={i} fill={d.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-3 rounded border border-ops-border bg-ops-card p-3 text-[11px] text-ops-muted">
            <strong className="text-ops-text">DEM Source:</strong> {info.dem_source}
            <br />
            <strong className="text-ops-text">Recessed underpasses adjusted:</strong>{' '}
            {info.underpass_count} segments (Andheri Subway, Hindmata, King&apos;s Circle).
          </div>
        </div>
      </div>

      {/* Full SRTM Elevation Profile */}
      <div className="rounded border border-ops-border bg-ops-surface shadow-sm p-4">
        <h3 className="text-sm font-bold text-ops-text">
          Andheri Subway Terrain Study (NASA SRTM 30m vs Survey-Adjusted Underpass)
        </h3>
        <p className="mb-3 text-[11px] text-ops-muted">
          Captures the exact terrain behavior: western ground rises above 30 m while a lower north–south trough runs through the subway corridor.
        </p>
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={info.elevation_profile} margin={{ top: 24, right: 20, left: -10, bottom: 0 }}>
              <defs>
                <linearGradient id="elevFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#0b3d6d" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#0b3d6d" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="landmark" tick={{ fill: '#334155', fontSize: 10.5 }} />
              <YAxis domain={[6, 38]} tick={{ fill: '#475569', fontSize: 10 }} unit="m" />
              <Tooltip contentStyle={{ backgroundColor: '#ffffff', border: '1px solid #94a3b8', borderRadius: '8px', fontSize: '11px' }} />
              <ReferenceLine x="Andheri Subway" stroke="#dc2626" strokeDasharray="4 3" label={{ value: 'Subway Trough', fill: '#b91c1c', fontSize: 10, position: 'top', offset: 6 }} />
              <Area type="monotone" dataKey="srtm_m" name="NASA SRTM 30m (m)" stroke="#0b3d6d" strokeWidth={2.2} fill="url(#elevFill)" />
              <Area type="monotone" dataKey="adjusted_m" name="Survey-Adjusted (m)" stroke="#dc2626" strokeWidth={2} strokeDasharray="5 3" fill="transparent" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* 4-Stage Pipeline Architecture */}
      <div className="rounded border border-ops-border bg-ops-surface shadow-sm p-4">
        <h3 className="mb-3 text-sm font-bold text-ops-text">
          How JalDrishti Scales Ward by Ward (Production Pipeline)
        </h3>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          {[
            {
              step: '01 · INGEST',
              title: 'Multi-Source Feeds',
              icon: <Radio className="h-4 w-4 text-gov-navy" />,
              body: info.production_architecture.ingest.join(' · '),
            },
            {
              step: '02 · PROCESS',
              title: 'Spatial Graph & PostGIS',
              icon: <Database className="h-4 w-4 text-green-700" />,
              body: info.production_architecture.storage,
            },
            {
              step: '03 · PREDICT',
              title: 'ML + Rule Fallback',
              icon: <Cpu className="h-4 w-4 text-amber-700" />,
              body: info.production_architecture.model,
            },
            {
              step: '04 · DELIVER',
              title: 'Command & Citizen UI',
              icon: <Layers className="h-4 w-4 text-red-700" />,
              body: info.production_architecture.delivery,
            },
          ].map((stage, i) => (
            <div key={stage.step} className="relative rounded border border-ops-border bg-ops-card p-3.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] font-bold text-gov-navy">{stage.step}</span>
                {stage.icon}
              </div>
              <div className="mt-1.5 text-xs font-bold text-ops-text">{stage.title}</div>
              <p className="mt-1 text-[11px] leading-relaxed text-ops-muted">{stage.body}</p>
              {i < 3 && (
                <ArrowRight className="absolute -right-2.5 top-1/2 hidden h-4 w-4 -translate-y-1/2 text-ops-borderStrong md:block" />
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
