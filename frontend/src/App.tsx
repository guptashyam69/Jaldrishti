import React, { useCallback, useEffect, useState } from 'react'
import {
  BarChart3,
  Cpu,
  Map as MapIcon,
  MessageSquareWarning,
  Moon,
  PhoneCall,
  Siren,
  Sun,
  Volume2,
  Wifi,
  WifiOff,
  Home,
} from 'lucide-react'
import type { AppStateSnapshot, ModelInfo, ReplayData } from './types'
import { api, getWebSocketUrl, isDemoMode, onDemoModeChange } from './lib/api'
import { OperationsView } from './components/OperationsView'
import { ReplayView } from './components/ReplayView'
import { ReportsView } from './components/ReportsView'
import { ResponseView } from './components/ResponseView'
import { ModelView } from './components/ModelView'

type ViewTab = 'ops' | 'replay' | 'reports' | 'response' | 'model'
type Lang = 'en' | 'hi'

const COPY = {
  en: {
    govLine: 'Government of Maharashtra  |  Disaster Management Cell (Prototype)',
    skip: 'Skip to main content',
    dept: 'Department of Urban Flood Forecasting & Disaster Response',
    title: 'JalDrishti',
    subtitle:
      'Hyperlocal Urban Waterlogging Prediction, Verification & Emergency Coordination Portal',
    wards: 'Pilot Wards: K/W (Andheri) · K/E · F/S (Hindmata) · F/N (King’s Circle)',
    helpline: 'Emergency Helpline',
    flashLabel: 'FLASH ALERT',
    tabs: {
      ops: 'Operations Map',
      replay: '24 Jun Replay',
      reports: 'Citizen Reports',
      response: 'Response & Alerts',
      model: 'Model & Data',
    },
    footerOwner:
      'Content Owned & Maintained by Team Liminox (Leader: Shyam Gupta) · HackCrypt 2.0 · Problem Statement PS-04',
    footerNote:
      'Disclaimer: Prototype portal using sample & simulated IoT sensor feeds alongside NASA SRTM 30m terrain context. Risk Index ranks road segments by relative severity and is not a calibrated probability.',
  },
  hi: {
    govLine: 'महाराष्ट्र शासन  |  आपदा प्रबंधन कक्ष (प्रोटोटाइप)',
    skip: 'मुख्य सामग्री पर जाएं',
    dept: 'शहरी बाढ़ पूर्वानुमान एवं आपदा प्रतिक्रिया विभाग',
    title: 'जलदृष्टि (JalDrishti)',
    subtitle: 'स्थानीय जलभराव पूर्वानुमान, सत्यापन एवं आपातकालीन समन्वय पोर्टल',
    wards: 'पायलट वार्ड: K/W (अंधेरी) · K/E · F/S (हिंदमाता) · F/N (किंग्स सर्कल)',
    helpline: 'आपातकालीन हेल्पलाइन',
    flashLabel: 'ताज़ा चेतावनी',
    tabs: {
      ops: 'संचालन मानचित्र',
      replay: '24 जून रीप्ले',
      reports: 'नागरिक रिपोर्ट',
      response: 'राहत एवं अलर्ट',
      model: 'मॉडल एवं डेटा',
    },
    footerOwner:
      'सामग्री स्वामित्व एवं रखरखाव: टीम लिमिनॉक्स (श्याम गुप्ता) · HackCrypt 2.0 · समस्या कथन PS-04',
    footerNote:
      'अस्वीकरण: यह प्रोटोटाइप पोर्टल NASA SRTM 30m भू-आकृति और सिम्युलेटेड सेंसर फ़ीड पर आधारित है। जोखिम सूचकांक सड़क खंडों को सापेक्ष गंभीरता के आधार पर रैंक करता है।',
  },
}

/** Tasteful geometric civic seal SVG (original emblem — not a reproduction of the State Emblem) */
const CivicSeal: React.FC = () => (
  <svg
    viewBox="0 0 64 64"
    className="h-14 w-14 shrink-0"
    aria-label="JalDrishti Municipal Flood Portal Seal"
  >
    <circle cx="32" cy="32" r="30" fill="#0b3d6d" stroke="#d97706" strokeWidth="2.5" />
    <circle cx="32" cy="32" r="24" fill="none" stroke="#ffffff" strokeWidth="1" strokeDasharray="2 2" />
    {/* stylized wave + droplet + compass ticks */}
    <path
      d="M32 13 C32 13 21 26 21 34 a11 11 0 0 0 22 0 C43 26 32 13 32 13 Z"
      fill="#ffffff"
    />
    <path
      d="M23 36 Q27.5 32 32 36 T41 36"
      fill="none"
      stroke="#0b3d6d"
      strokeWidth="2.4"
      strokeLinecap="round"
    />
    <path
      d="M25 41 Q28.5 38 32 41 T39 41"
      fill="none"
      stroke="#138808"
      strokeWidth="2.2"
      strokeLinecap="round"
    />
    <circle cx="32" cy="28" r="2.2" fill="#ff9933" />
  </svg>
)

export default function App() {
  const [tab, setTab] = useState<ViewTab>('ops')
  const [lang, setLang] = useState<Lang>('en')
  const [fontScale, setFontScale] = useState<number>(100)
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('jaldrishti_theme') === 'dark'
    } catch {
      return false
    }
  })
  const [state, setState] = useState<AppStateSnapshot | null>(null)
  const [replay, setReplay] = useState<ReplayData | null>(null)
  const [modelInfo, setModelInfo] = useState<ModelInfo | null>(null)
  const [wsLive, setWsLive] = useState(false)
  const [demoActive, setDemoActive] = useState(isDemoMode())
  const [error, setError] = useState<string | null>(null)
  const [nowIst, setNowIst] = useState<string>('')
  const [toast, setToast] = useState<{ msg: string; tone: 'info' | 'success' | 'warn' } | null>(null)

  const t = COPY[lang]

  // Apply GIGW font scaler
  useEffect(() => {
    document.documentElement.style.fontSize = `${fontScale}%`
    return () => {
      document.documentElement.style.fontSize = '100%'
    }
  }, [fontScale])

  // Apply Light / Dark theme class & persist choice
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode)
    try {
      localStorage.setItem('jaldrishti_theme', darkMode ? 'dark' : 'light')
    } catch {}
  }, [darkMode])

  // Live IST clock
  useEffect(() => {
    const tick = () => {
      try {
        setNowIst(
          new Date().toLocaleString('en-IN', {
            timeZone: 'Asia/Kolkata',
            day: '2-digit',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: true,
          }) + ' IST'
        )
      } catch {
        setNowIst(new Date().toISOString())
      }
    }
    tick()
    const id = window.setInterval(tick, 1000)
    return () => window.clearInterval(id)
  }, [])

  const showToast = useCallback((msg: string, tone: 'info' | 'success' | 'warn' = 'info') => {
    setToast({ msg, tone })
    window.clearTimeout((window as unknown as { __jdToast?: number }).__jdToast)
    ;(window as unknown as { __jdToast?: number }).__jdToast = window.setTimeout(() => {
      setToast(null)
    }, 3600)
  }, [])

  // Initial data bootstrap
  useEffect(() => {
    Promise.all([api.getState(), api.getReplay(), api.getModelInfo()])
      .then(([st, rep, mod]) => {
        setState(st)
        setReplay(rep)
        setModelInfo(mod)
        setError(null)
      })
      .catch((err) => {
        setError(
          `Cannot reach JalDrishti backend API (${err.message}). Make sure FastAPI is running on port 8000.`
        )
      })
  }, [])

  // Live WebSocket telemetry (skipped cleanly when running client-side demo engine on static host)
  useEffect(() => {
    const unsub = onDemoModeChange((m) => setDemoActive(m))
    if (demoActive) {
      setWsLive(false)
      return () => unsub()
    }
    const wsUrl = getWebSocketUrl()
    let ws: WebSocket | null = null
    let closed = false
    let pingTimer: number | undefined

    const connect = () => {
      if (closed || isDemoMode()) return
      try {
        ws = new WebSocket(wsUrl)
        ws.onopen = () => {
          setWsLive(true)
          pingTimer = window.setInterval(() => {
            if (ws?.readyState === WebSocket.OPEN) ws.send('ping')
          }, 15000)
        }
        ws.onmessage = (evt) => {
          try {
            const payload = JSON.parse(evt.data)
            if (payload.type === 'state_update' && payload.data) {
              setState(payload.data)
            }
          } catch {}
        }
        ws.onclose = () => {
          setWsLive(false)
          if (pingTimer) clearInterval(pingTimer)
          if (!closed && !isDemoMode()) setTimeout(connect, 4000)
        }
        ws.onerror = () => setWsLive(false)
      } catch {
        setWsLive(false)
      }
    }

    connect()
    return () => {
      unsub()
      closed = true
      if (pingTimer) clearInterval(pingTimer)
      ws?.close()
    }
  }, [demoActive])

  const navItems: { id: ViewTab; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'ops', label: t.tabs.ops, icon: <MapIcon className="h-3.5 w-3.5" /> },
    { id: 'replay', label: t.tabs.replay, icon: <BarChart3 className="h-3.5 w-3.5" /> },
    {
      id: 'reports',
      label: t.tabs.reports,
      icon: <MessageSquareWarning className="h-3.5 w-3.5" />,
      badge: state?.reports.length,
    },
    {
      id: 'response',
      label: t.tabs.response,
      icon: <Siren className="h-3.5 w-3.5" />,
      badge: state?.pump_recommendations.length || undefined,
    },
    { id: 'model', label: t.tabs.model, icon: <Cpu className="h-3.5 w-3.5" /> },
  ]

  // Build live ticker message string from critical/high segments
  const criticalNames = state
    ? state.segments
        .filter((s) => s.severity === 'CRITICAL' || s.is_closed)
        .slice(0, 4)
        .map((s) => `${s.id} ${s.name} (~${s.estimated_depth_cm} cm)`)
    : []
  const tickerText = state
    ? criticalNames.length > 0
      ? `IMD/Simulation Update: ${state.config.rain_1h_mm} mm/hr rainfall | High Tide ${state.config.tide_m} m | Red Alert Corridors: ${criticalNames.join('  •  ')} | Commuters advised to use elevated Gokhale Bridge & Tilak Bridge detours.  |  24×7 Disaster Control Room: 1916  •  `
      : `All monitored Mumbai pilot corridors operating normally (Rain: ${state.config.rain_1h_mm} mm/hr, Tide: ${state.config.tide_m} m). Continue monitoring weather advisories.  |  24×7 Control Room: 1916  •  `
    : 'Loading live Mumbai flood telemetry from Disaster Management Control Room…  •  '

  return (
    <div className="min-h-screen bg-ops-bg text-ops-text">
      {/* 1. Indian Tricolor Accent Bar */}
      <div className="tricolor-bar" aria-hidden="true" />

      {/* 2. Classic GIGW Top Accessibility / Utility Bar */}
      <div className="border-b border-slate-300 bg-gov-strip text-[11px] text-slate-700">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-1">
          <div className="font-medium text-slate-800">{t.govLine}</div>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href="#main-content"
              className="hidden hover:text-gov-navy hover:underline sm:inline"
            >
              {t.skip}
            </a>
            <span className="hidden h-3 w-px bg-slate-400 sm:inline" />
            {/* Font size controls */}
            <div className="flex items-center gap-1" aria-label="Text size controls">
              <button
                onClick={() => setFontScale((s) => Math.max(85, s - 5))}
                className="rounded border border-slate-400 bg-white px-1.5 py-0.5 text-[10px] font-bold hover:bg-slate-100"
                title="Decrease text size"
              >
                A-
              </button>
              <button
                onClick={() => setFontScale(100)}
                className="rounded border border-slate-400 bg-white px-1.5 py-0.5 text-[10px] font-bold hover:bg-slate-100"
                title="Reset text size"
              >
                A
              </button>
              <button
                onClick={() => setFontScale((s) => Math.min(115, s + 5))}
                className="rounded border border-slate-400 bg-white px-1.5 py-0.5 text-[10px] font-bold hover:bg-slate-100"
                title="Increase text size"
              >
                A+
              </button>
            </div>
            <span className="h-3 w-px bg-slate-400" />
            {/* Light / Dark Mode Toggle */}
            <button
              onClick={() => setDarkMode((d) => !d)}
              className="flex items-center gap-1 rounded border border-slate-400 bg-white px-2 py-0.5 text-[10.5px] font-semibold text-slate-800 transition hover:bg-slate-100"
              title={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              aria-label={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            >
              {darkMode ? (
                <>
                  <Sun className="h-3 w-3 text-amber-500" />
                  Light
                </>
              ) : (
                <>
                  <Moon className="h-3 w-3 text-gov-navy" />
                  Dark
                </>
              )}
            </button>
            <span className="h-3 w-px bg-slate-400" />
            {/* Language Toggle */}
            <div className="flex overflow-hidden rounded border border-slate-400 bg-white text-[10.5px]">
              <button
                onClick={() => setLang('en')}
                className={`px-2 py-0.5 font-semibold ${
                  lang === 'en' ? 'bg-gov-navy text-white' : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                English
              </button>
              <button
                onClick={() => setLang('hi')}
                className={`px-2 py-0.5 font-semibold ${
                  lang === 'hi' ? 'bg-gov-navy text-white' : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                हिंदी
              </button>
            </div>
            <span className="hidden font-mono text-[10px] text-slate-600 lg:inline">
              {nowIst}
            </span>
          </div>
        </div>
      </div>

      {/* 3. Official White Masthead */}
      <header className="border-b border-slate-300 bg-white">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-4 py-3">
          <div className="flex items-center gap-3.5">
            <CivicSeal />
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-gov-navy">
                {t.dept}
              </div>
              <div className="flex flex-wrap items-baseline gap-2">
                <h1 className="font-serif text-2xl font-bold tracking-tight text-gov-navyDark">
                  {t.title}
                </h1>
                <span className="rounded border border-amber-400 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-900">
                  PS-04 · HACKCRYPT 2.0
                </span>
              </div>
              <p className="text-xs text-slate-600">
                {t.subtitle} <span className="hidden text-slate-400 md:inline">|</span>{' '}
                <span className="hidden font-medium text-slate-700 md:inline">{t.wards}</span>
              </p>
            </div>
          </div>

          {/* Right Institutional Badges & Emergency Helpline */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="hidden items-center gap-2 rounded border border-slate-300 bg-slate-50 px-3 py-1.5 sm:flex">
              <PhoneCall className="h-4 w-4 text-gov-navy" />
              <div className="leading-tight">
                <div className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-500">
                  {t.helpline}
                </div>
                <div className="font-mono text-xs font-extrabold text-gov-navyDark">
                  1916 / 108 EMS
                </div>
              </div>
            </div>

            <div className="rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-center leading-tight">
              <div className="text-[9px] font-bold uppercase tracking-wider text-gov-green">
                Digital Civic Pilot
              </div>
              <div className="font-mono text-[10px] font-bold text-slate-800">
                Team Liminox
              </div>
            </div>

            <div
              title={
                wsLive
                  ? 'Connected to live FastAPI WebSocket backend'
                  : demoActive
                    ? 'Running full interactive simulation engine locally in browser (static host)'
                    : 'Connecting to backend...'
              }
              className={`flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-[10.5px] font-bold ${
                wsLive
                  ? 'border-green-300 bg-green-50 text-green-800'
                  : demoActive
                    ? 'border-amber-400 bg-amber-50 text-amber-900'
                    : 'border-slate-300 bg-slate-50 text-slate-700'
              }`}
            >
              {wsLive ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              {wsLive ? 'LIVE FEED' : demoActive ? 'DEMO ENGINE' : 'SYNCING'}
            </div>
          </div>
        </div>
      </header>

      {/* 4. Classic Solid Deep-Navy Navigation Bar */}
      <nav
        aria-label="Primary portal navigation"
        className="sticky top-0 z-[500] border-b-2 border-gov-saffron bg-gov-navy shadow-md"
      >
        <div className="mx-auto flex max-w-[1440px] items-center justify-between px-4">
          <div className="flex items-center overflow-x-auto">
            {navItems.map((item, idx) => (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap border-r border-white/15 px-3.5 py-2.5 text-xs font-semibold transition ${
                  idx === 0 ? 'border-l border-white/15' : ''
                } ${
                  tab === item.id
                    ? 'border-b-[3px] border-b-gov-saffron bg-gov-navyDark text-white'
                    : 'text-blue-100 hover:bg-gov-navyLight hover:text-white'
                }`}
              >
                {item.id === 'ops' ? <Home className="h-3.5 w-3.5" /> : item.icon}
                <span>{item.label}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`ml-0.5 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                      tab === item.id
                        ? 'bg-gov-saffron text-slate-950'
                        : 'bg-white/20 text-white'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            ))}
          </div>

          {state && (
            <div className="hidden items-center gap-2 whitespace-nowrap py-1.5 font-mono text-[11px] text-blue-100 lg:flex">
              <span>
                Rain: <strong className="text-amber-300">{state.config.rain_1h_mm} mm/hr</strong>
              </span>
              <span className="text-white/30">|</span>
              <span>
                Tide: <strong className="text-white">{state.config.tide_m} m</strong>
              </span>
              <span className="text-white/30">|</span>
              <span>
                Critical:{' '}
                <strong className="text-red-300">{state.kpis.critical_segments}</strong>
              </span>
            </div>
          )}
        </div>
      </nav>

      {/* 5. Classic Flash Alert Ticker Bar */}
      <div className="border-b border-amber-300 bg-gov-cream">
        <div className="mx-auto flex max-w-[1440px] items-center overflow-hidden px-4">
          <span className="z-10 flex shrink-0 items-center gap-1.5 bg-red-700 px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-white">
            <Volume2 className="h-3.5 w-3.5" />
            {t.flashLabel}
          </span>
          <div className="relative flex-1 overflow-hidden py-1.5 pl-3 text-xs font-medium text-slate-800">
            <div className="gov-ticker-track">
              <span className="pr-12">{tickerText}</span>
              <span className="pr-12">{tickerText}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Workspace */}
      <main id="main-content" className="mx-auto max-w-[1440px] px-4 py-4">
        {error ? (
          <div className="mx-auto my-12 max-w-lg rounded border border-red-300 bg-white p-6 text-center shadow-sm">
            <div className="text-sm font-bold text-red-800">Backend Connection Required</div>
            <p className="mt-2 text-xs text-slate-600">{error}</p>
            <button
              onClick={() => window.location.reload()}
              className="mt-4 rounded bg-gov-navy px-4 py-2 text-xs font-semibold text-white hover:bg-gov-navyLight"
            >
              Retry Connection
            </button>
          </div>
        ) : !state ? (
          <div className="flex h-[55vh] flex-col items-center justify-center gap-3 text-slate-600">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-300 border-t-gov-navy" />
            <div className="text-xs font-semibold">
              Loading Mumbai road segment risk telemetry &amp; prediction model…
            </div>
          </div>
        ) : (
          <>
            {tab === 'ops' && (
              <OperationsView state={state} onStateChange={setState} onToast={showToast} />
            )}
            {tab === 'replay' && <ReplayView replay={replay} segments={state.segments} />}
            {tab === 'reports' && (
              <ReportsView state={state} onStateChange={setState} onToast={showToast} />
            )}
            {tab === 'response' && (
              <ResponseView state={state} onStateChange={setState} onToast={showToast} />
            )}
            {tab === 'model' && <ModelView info={modelInfo} />}
          </>
        )}
      </main>

      {/* 6. Classic Indian Government Footer */}
      <footer className="mt-6 border-t-4 border-gov-saffron bg-gov-navy text-blue-100">
        <div className="mx-auto grid max-w-[1440px] grid-cols-1 gap-4 px-4 py-5 text-xs md:grid-cols-3">
          <div>
            <div className="font-serif text-sm font-bold text-white">JalDrishti Portal</div>
            <p className="mt-1.5 leading-relaxed text-blue-200">{t.footerOwner}</p>
          </div>
          <div>
            <div className="font-semibold uppercase tracking-wide text-amber-300">
              Important Links &amp; Data Sources
            </div>
            <ul className="mt-1.5 space-y-1 text-blue-200">
              <li>• IMD Rainfall Observations &amp; Open-Meteo Live Sync</li>
              <li>• NASA SRTM 30m DEM (via Open Topo Data)</li>
              <li>• OpenStreetMap Mumbai Road Segments &amp; Routing</li>
            </ul>
          </div>
          <div>
            <div className="font-semibold uppercase tracking-wide text-amber-300">
              Disclaimer &amp; Compliance
            </div>
            <p className="mt-1.5 leading-relaxed text-blue-200">{t.footerNote}</p>
          </div>
        </div>
        <div className="bg-gov-navyDark py-2.5 text-center text-[11px] text-blue-200">
          © 2026 JalDrishti — Disaster Management Prototype · Designed inspired by Guidelines for Indian Government Websites (GIGW) · Last Updated:{' '}
          <span className="font-mono text-white">{nowIst || 'IST'}</span>
        </div>
      </footer>

      {/* Official Notice Toast */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-[999] rounded border-l-4 px-4 py-2.5 text-xs font-semibold shadow-xl ${
            toast.tone === 'success'
              ? 'border-l-gov-green border border-green-300 bg-white text-green-900'
              : toast.tone === 'warn'
                ? 'border-l-red-600 border border-red-300 bg-white text-red-900'
                : 'border-l-gov-navy border border-blue-300 bg-white text-gov-navyDark'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  )
}
