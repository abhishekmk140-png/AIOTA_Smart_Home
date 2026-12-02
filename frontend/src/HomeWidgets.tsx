import { useEffect, useState } from 'react'
import {
  Activity, ArrowDown, ArrowUp, CloudSun, Lock, Radio, ShieldCheck,
  ShieldAlert, SlidersHorizontal, Thermometer, Unlock, X, Zap
} from 'lucide-react'
import type { HomeWidgetConfig, HomeWidgetId } from './types'

export const DEFAULT_HOME_WIDGETS: HomeWidgetConfig[] = [
  { id: 'temperature', label: 'Indoor Climate', enabled: true },
  { id: 'weather', label: 'Outdoor Weather', enabled: true },
  { id: 'security', label: 'Security Status', enabled: true },
  { id: 'energy', label: 'Power Draw', enabled: true },
  { id: 'air_quality', label: 'Air Quality', enabled: false },
]

export function loadHomeWidgets(): HomeWidgetConfig[] {
  try {
    const raw = localStorage.getItem('aiota-home-widgets')
    if (!raw) return DEFAULT_HOME_WIDGETS
    const parsed = JSON.parse(raw) as HomeWidgetConfig[]
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_HOME_WIDGETS
    const known = new Set(parsed.map((w) => w.id))
    const missing = DEFAULT_HOME_WIDGETS.filter((w) => !known.has(w.id))
    return [...parsed, ...missing]
  } catch {
    return DEFAULT_HOME_WIDGETS
  }
}

type WeatherInfo = {
  temp: number
  summary: string
  wind: number
}

function describeWmoCode(code: number): string {
  if (code === 0) return 'Clear Sky'
  if (code <= 3) return 'Partly Cloudy'
  if (code <= 48) return 'Misty'
  if (code <= 67) return 'Light Rain'
  if (code <= 82) return 'Rain Showers'
  return 'Thunderstorm'
}

type HomeWidgetsProps = {
  widgets: HomeWidgetConfig[]
  onSaveWidgets: (next: HomeWidgetConfig[]) => void
  displayTemp: number
  displayHum: number
  aqi: number
  liveWatts: number
  todayKwh: number
  isOccupied: boolean
  securityArmed: boolean
  onToggleSecurityArmed: () => void
  canAdmin: boolean
  onlineNodes: number
  onHaptic?: () => void
}

export function HomeWidgets({
  widgets,
  onSaveWidgets,
  displayTemp,
  displayHum,
  aqi,
  liveWatts,
  todayKwh,
  isOccupied,
  securityArmed,
  onToggleSecurityArmed,
  canAdmin,
  onlineNodes,
  onHaptic,
}: HomeWidgetsProps) {
  const [showCustomize, setShowCustomize] = useState(false)
  const [weather, setWeather] = useState<WeatherInfo>({ temp: 27.4, summary: 'Partly Cloudy', wind: 9 })

  useEffect(() => {
    let active = true
    fetch('https://api.open-meteo.com/v1/forecast?latitude=12.9716&longitude=77.5946&current=temperature_2m,weather_code,wind_speed_10m')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.current) return
        setWeather({
          temp: Number(data.current.temperature_2m ?? 27.4),
          summary: describeWmoCode(Number(data.current.weather_code ?? 1)),
          wind: Math.round(Number(data.current.wind_speed_10m ?? 9)),
        })
      })
      .catch(() => {})
    return () => { active = false }
  }, [])

  const enabledWidgets = widgets.filter((w) => w.enabled)

  function toggleWidget(id: HomeWidgetId) {
    onHaptic?.()
    const next = widgets.map((w) => (w.id === id ? { ...w, enabled: !w.enabled } : w))
    onSaveWidgets(next)
  }

  function moveWidget(index: number, dir: -1 | 1) {
    const target = index + dir
    if (target < 0 || target >= widgets.length) return
    onHaptic?.()
    const copy = [...widgets]
    const [item] = copy.splice(index, 1)
    copy.splice(target, 0, item)
    onSaveWidgets(copy)
  }

  return (
    <>
      <div className="widgets-header-row">
        <span className="widgets-header-label">Home Widgets ({enabledWidgets.length})</span>
        <button
          className="widgets-customize-btn"
          onClick={() => {
            onHaptic?.()
            setShowCustomize(true)
          }}
        >
          <SlidersHorizontal size={12} />
          Customize Widgets
        </button>
      </div>

      {enabledWidgets.length > 0 && (
        <div className="widgets-grid">
          {enabledWidgets.map((w) => {
            if (w.id === 'temperature') {
              return (
                <div key={w.id} className="widget-card w-temp">
                  <div className="widget-card-top">
                    <span className="widget-label">Climate</span>
                    <div className="widget-icon-pill"><Thermometer size={15} /></div>
                  </div>
                  <div className="widget-value">{displayTemp}°C</div>
                  <div className="widget-sub">
                    <Activity size={11} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                    Humidity {displayHum}%
                  </div>
                </div>
              )
            }

            if (w.id === 'weather') {
              return (
                <div key={w.id} className="widget-card w-weather">
                  <div className="widget-card-top">
                    <span className="widget-label">Weather</span>
                    <div className="widget-icon-pill"><CloudSun size={15} /></div>
                  </div>
                  <div className="widget-value">{weather.temp.toFixed(1)}°C</div>
                  <div className="widget-sub">{weather.summary} · {weather.wind} km/h</div>
                </div>
              )
            }

            if (w.id === 'security') {
              const alertActive = securityArmed && isOccupied
              return (
                <div
                  key={w.id}
                  className={`widget-card w-security ${alertActive ? 'is-alert' : ''}`}
                  style={{ cursor: canAdmin ? 'pointer' : 'default' }}
                  onClick={() => {
                    if (!canAdmin) return
                    onHaptic?.()
                    onToggleSecurityArmed()
                  }}
                  title={canAdmin ? 'Click to Arm / Disarm Security Status' : 'Guest view only'}
                >
                  <div className="widget-card-top">
                    <span className="widget-label">Security</span>
                    <div className="widget-icon-pill">
                      {alertActive ? <ShieldAlert size={15} /> : <ShieldCheck size={15} />}
                    </div>
                  </div>
                  <div className="widget-value" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span>{securityArmed ? 'Armed' : 'Disarmed'}</span>
                    {securityArmed ? <Lock size={14} /> : <Unlock size={14} />}
                  </div>
                  <div className="widget-sub" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                    <span>{isOccupied ? 'PIR: Motion' : 'PIR: Clear'}</span>
                    <span className="widget-status-badge">{onlineNodes || 3} Nodes</span>
                  </div>
                </div>
              )
            }

            if (w.id === 'energy') {
              return (
                <div key={w.id} className="widget-card w-energy">
                  <div className="widget-card-top">
                    <span className="widget-label">Power</span>
                    <div className="widget-icon-pill"><Zap size={15} /></div>
                  </div>
                  <div className="widget-value">{liveWatts} W</div>
                  <div className="widget-sub">{todayKwh.toFixed(2)} kWh today</div>
                </div>
              )
            }

            return (
              <div key={w.id} className="widget-card w-air">
                <div className="widget-card-top">
                  <span className="widget-label">Air Quality</span>
                  <div className="widget-icon-pill"><Radio size={15} /></div>
                </div>
                <div className="widget-value">{aqi} AQI</div>
                <div className="widget-sub">{aqi <= 50 ? 'Good · Fresh Air' : aqi <= 100 ? 'Moderate' : 'Ventilate Room'}</div>
              </div>
            )
          })}
        </div>
      )}

      {showCustomize && (
        <div className="bottom-sheet-backdrop" onClick={() => setShowCustomize(false)}>
          <div className="bottom-sheet" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
            <div className="sheet-handle" />
            <div className="sheet-head">
              <h3>Customize Home Widgets</h3>
              <button onClick={() => setShowCustomize(false)}><X size={18} /></button>
            </div>
            <p style={{ margin: '0 0 12px', fontSize: 12, color: 'var(--muted)' }}>
              Toggle which cards appear on your Home dashboard and reorder them.
            </p>

            {widgets.map((w, idx) => (
              <div key={w.id} className="widget-customize-row">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <input
                    type="checkbox"
                    checked={w.enabled}
                    onChange={() => toggleWidget(w.id)}
                    style={{ width: 16, height: 16, accentColor: 'var(--accent)', cursor: 'pointer' }}
                  />
                  <b style={{ fontSize: 13 }}>{w.label}</b>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    className="icon-pill-btn"
                    style={{ width: 28, height: 28 }}
                    disabled={idx === 0}
                    onClick={() => moveWidget(idx, -1)}
                    title="Move Up"
                  >
                    <ArrowUp size={13} />
                  </button>
                  <button
                    className="icon-pill-btn"
                    style={{ width: 28, height: 28 }}
                    disabled={idx === widgets.length - 1}
                    onClick={() => moveWidget(idx, 1)}
                    title="Move Down"
                  >
                    <ArrowDown size={13} />
                  </button>
                </div>
              </div>
            ))}

            <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
              <button
                className="btn-secondary"
                style={{ flex: 1 }}
                onClick={() => {
                  onHaptic?.()
                  onSaveWidgets(DEFAULT_HOME_WIDGETS)
                }}
              >
                Reset Default
              </button>
              <button
                className="btn-primary"
                style={{ flex: 1 }}
                onClick={() => setShowCustomize(false)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
