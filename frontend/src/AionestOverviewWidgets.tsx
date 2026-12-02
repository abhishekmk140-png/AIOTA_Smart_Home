import {
  Activity, AirVent, ArrowRight, Droplets, Fan, Leaf, Lightbulb,
  Mic, Sparkles, Thermometer, Users, Zap
} from 'lucide-react'
import type { Activity as ActivityItem, Device, Room, Telemetry } from './types'

type AionestKpiRowProps = {
  displayTemp: number
  displayHum: number
  displayAqi: number
  todayKwh: number
  liveWatts: number
}

export function AionestKpiRow({
  displayTemp,
  displayHum,
  displayAqi,
  todayKwh,
  liveWatts,
}: AionestKpiRowProps) {
  const aqiWord = displayAqi <= 50 ? 'Good' : displayAqi <= 100 ? 'Moderate' : 'Elevated'

  return (
    <div className="aionest-kpi-grid">
      {/* Temperature KPI */}
      <div className="aionest-kpi-card kpi-temp">
        <div className="aionest-kpi-top">
          <div className="aionest-kpi-icon">
            <Thermometer size={20} color="#60a5fa" />
          </div>
          <div>
            <div className="aionest-kpi-val">{displayTemp}°C</div>
            <div className="aionest-kpi-lbl">Temperature</div>
          </div>
        </div>
        <svg className="aionest-spark" viewBox="0 0 180 28" preserveAspectRatio="none">
          <path d="M0,22 C28,20 42,10 72,14 C102,18 122,7 150,12 C164,14 172,9 180,11" fill="none" stroke="#38bdf8" strokeWidth="2.2" />
        </svg>
      </div>

      {/* Humidity KPI */}
      <div className="aionest-kpi-card kpi-hum">
        <div className="aionest-kpi-top">
          <div className="aionest-kpi-icon">
            <Droplets size={20} color="#38bdf8" />
          </div>
          <div>
            <div className="aionest-kpi-val">{displayHum}%</div>
            <div className="aionest-kpi-lbl">Humidity</div>
          </div>
        </div>
        <svg className="aionest-spark" viewBox="0 0 180 28" preserveAspectRatio="none">
          <path d="M0,18 C30,12 58,23 90,15 C118,8 144,21 180,13" fill="none" stroke="#0ea5e9" strokeWidth="2.2" />
        </svg>
      </div>

      {/* Air Quality KPI */}
      <div className="aionest-kpi-card kpi-air">
        <div className="aionest-kpi-top">
          <div className="aionest-kpi-icon">
            <Leaf size={20} color="#34d399" />
          </div>
          <div>
            <div className="aionest-kpi-val">{aqiWord}</div>
            <div className="aionest-kpi-lbl">Air Quality ({displayAqi} AQI)</div>
          </div>
        </div>
        <svg className="aionest-spark" viewBox="0 0 180 28" preserveAspectRatio="none">
          <path d="M0,20 C35,24 65,11 98,16 C132,21 154,8 180,14" fill="none" stroke="#10b981" strokeWidth="2.2" />
        </svg>
      </div>

      {/* Energy Today KPI */}
      <div className="aionest-kpi-card kpi-energy">
        <div className="aionest-kpi-top">
          <div className="aionest-kpi-icon">
            <Zap size={20} color="#facc15" />
          </div>
          <div>
            <div className="aionest-kpi-val">{todayKwh.toFixed(1)} kWh</div>
            <div className="aionest-kpi-lbl">Energy Today · {liveWatts}W</div>
          </div>
        </div>
        <svg className="aionest-spark" viewBox="0 0 180 28" preserveAspectRatio="none">
          <path d="M0,21 C25,13 55,22 86,13 C118,6 146,20 180,10" fill="none" stroke="#f59e0b" strokeWidth="2.2" />
        </svg>
      </div>
    </div>
  )
}

type AionestRightColumnProps = {
  todayKwh: number
  liveWatts: number
  displayTemp: number
  displayHum: number
  displayAqi: number
  telemetry: Telemetry[]
  onOpenAnalytics: () => void
}

export function AionestRightColumn({
  todayKwh,
  liveWatts,
  displayTemp,
  displayHum,
  displayAqi,
  onOpenAnalytics,
}: AionestRightColumnProps) {
  // 14 crisp vertical bars scaling smoothly from liveWatts
  const basePct = Math.min(92, Math.max(24, Math.round((liveWatts / 1800) * 65 + 28)))
  const barHeights = [26, 32, 30, 42, 38, 48, 56, 52, 64, 70, 82, 76, basePct, Math.max(22, basePct - 24)]
  const tempPct = Math.min(100, Math.max(10, Math.round(((displayTemp - 10) / 35) * 100)))
  const humPct = Math.min(100, Math.max(10, displayHum))
  const aqiPct = Math.min(100, Math.max(20, Math.round(100 - Math.min(80, displayAqi * 0.4))))

  return (
    <div className="aionest-right-col">
      {/* Energy Consumption Card */}
      <div className="aionest-glass-card" onClick={onOpenAnalytics} style={{ cursor: 'pointer' }}>
        <div className="aionest-card-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Zap size={15} color="#facc15" />
            <b>Energy Consumption</b>
          </div>
          <span className="aionest-chip-pill">Today</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, margin: '6px 0 12px' }}>
          <span className="aionest-big-stat">{todayKwh.toFixed(1)} kWh</span>
          <span style={{ fontSize: 12, fontWeight: 700, color: '#34d399' }}>↓ {liveWatts}W live</span>
        </div>

        <div className="aionest-bars-wrap">
          {barHeights.map((h, i) => (
            <div key={i} className="aionest-bar-col">
              <div
                className={`aionest-bar-fill ${i === 10 || i === 12 ? 'peak' : ''}`}
                style={{ height: `${h}%` }}
              />
            </div>
          ))}
        </div>
        <div className="aionest-bars-axis">
          <span>12AM</span>
          <span>6AM</span>
          <span>12PM</span>
          <span>6PM</span>
          <span>12AM</span>
        </div>
      </div>

      {/* Sensor Readings Card */}
      <div className="aionest-glass-card">
        <div className="aionest-card-head" style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Activity size={15} color="#38bdf8" />
            <b>Sensor Readings</b>
          </div>
          <span className="node-pulse-badge" style={{ fontSize: 10, padding: '2px 8px' }}>
            <span className="node-pulse-dot" /> Live
          </span>
        </div>

        <div className="aionest-rings-row">
          <div className="aionest-ring-item">
            <div className="aionest-ring" style={{ ['--pct' as string]: `${tempPct}%`, ['--ring-color' as string]: '#38bdf8' }}>
              <div className="aionest-ring-inner">
                <b>{displayTemp}°C</b>
              </div>
            </div>
            <span>Temp</span>
          </div>

          <div className="aionest-ring-item">
            <div className="aionest-ring" style={{ ['--pct' as string]: `${humPct}%`, ['--ring-color' as string]: '#0ea5e9' }}>
              <div className="aionest-ring-inner">
                <b>{displayHum}%</b>
              </div>
            </div>
            <span>Humidity</span>
          </div>

          <div className="aionest-ring-item">
            <div className="aionest-ring" style={{ ['--pct' as string]: `${aqiPct}%`, ['--ring-color' as string]: '#10b981' }}>
              <div className="aionest-ring-inner">
                <b>{displayAqi <= 50 ? 'Good' : `${displayAqi}`}</b>
              </div>
            </div>
            <span>Air Quality</span>
          </div>
        </div>
      </div>
    </div>
  )
}

type AionestBottomBentoProps = {
  rooms: Room[]
  devices: Device[]
  activities: ActivityItem[]
  onToggleRoom: (roomId: number, isOn: boolean) => void
  onToggleKindInRoom: (roomId: number, kind: 'light' | 'fan' | 'ac') => void
  onSelectRoom: (roomId: number) => void
  onViewAllRooms: () => void
  onOpenAssistantListen: () => void
  onRunAssistantText: (text: string) => void
  onOpenNotifications: () => void
}

export function AionestBottomBento({
  rooms,
  devices,
  activities,
  onToggleRoom,
  onToggleKindInRoom,
  onViewAllRooms,
  onOpenAssistantListen,
  onRunAssistantText,
  onOpenNotifications,
}: AionestBottomBentoProps) {
  const displayRooms = rooms.slice(0, 3)

  return (
    <div className="aionest-bottom-bento">
      {/* 1. Room Controls Card */}
      <div className="aionest-glass-card">
        <div className="aionest-card-head" style={{ marginBottom: 12 }}>
          <b>Room Controls</b>
          <button className="aionest-link-btn" onClick={onViewAllRooms}>
            View All <ArrowRight size={12} />
          </button>
        </div>

        <div className="aionest-room-cards-3">
          {displayRooms.map((r) => {
            const rDevs = devices.filter((d) => d.room_id === r.id)
            const anyOn = rDevs.some((d) => d.is_on)
            const lightOn = rDevs.some((d) => d.kind === 'light' && d.name.toUpperCase() !== 'AC' && d.is_on)
            const fanOn = rDevs.some((d) => d.kind === 'fan' && d.is_on)
            const acOn = rDevs.some((d) => (d.kind === 'ac' || d.name.toUpperCase() === 'AC') && d.is_on)

            return (
              <div key={r.id} className="aionest-mini-room-card">
                <div className="aionest-mini-room-title">{r.name}</div>
                <button
                  className={`aionest-room-state-pill ${anyOn ? 'on' : 'off'}`}
                  onClick={() => onToggleRoom(r.id, !anyOn)}
                >
                  {anyOn ? 'ON' : 'OFF'}
                </button>
                <div className="aionest-mini-icons">
                  <button
                    className={`aionest-mini-icon-btn ${lightOn ? 'active-light' : ''}`}
                    title={`Toggle lights in ${r.name}`}
                    onClick={() => onToggleKindInRoom(r.id, 'light')}
                  >
                    <Lightbulb size={13} />
                  </button>
                  <button
                    className={`aionest-mini-icon-btn ${fanOn ? 'active-fan' : ''}`}
                    title={`Toggle fans in ${r.name}`}
                    onClick={() => onToggleKindInRoom(r.id, 'fan')}
                  >
                    <Fan size={13} />
                  </button>
                  <button
                    className={`aionest-mini-icon-btn ${acOn ? 'active-ac' : ''}`}
                    title={`Toggle AC in ${r.name}`}
                    onClick={() => onToggleKindInRoom(r.id, 'ac')}
                  >
                    <AirVent size={13} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* 2. Embedded AI Assistant Card */}
      <div className="aionest-glass-card aionest-ai-card">
        <div className="aionest-card-head" style={{ marginBottom: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Sparkles size={15} color="#38bdf8" />
            <b>AI Assistant</b>
          </div>
        </div>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>
          How can I help you?
        </div>

        <div className="aionest-ai-body">
          <div className="aionest-ai-prompts">
            {[
              'Turn on lights',
              "What's the temperature?",
              'Show energy usage',
            ].map((prompt) => (
              <button
                key={prompt}
                className="aionest-ai-prompt-btn"
                onClick={() => onRunAssistantText(prompt)}
              >
                {prompt}
              </button>
            ))}
          </div>

          <button
            className="aionest-big-mic-orb"
            onClick={onOpenAssistantListen}
            title="Tap to speak with AI Assistant"
          >
            <Mic size={22} color="#ffffff" />
          </button>
        </div>
      </div>

      {/* 3. Recent Activity Card */}
      <div className="aionest-glass-card">
        <div className="aionest-card-head" style={{ marginBottom: 10 }}>
          <b>Recent Activity</b>
          <button className="aionest-link-btn" onClick={onOpenNotifications}>
            View All <ArrowRight size={12} />
          </button>
        </div>

        <div className="aionest-activity-list">
          {activities.slice(0, 4).map((act) => (
            <div key={act.id} className="aionest-activity-row">
              <div className="aionest-act-dot">
                {act.category === 'security' ? (
                  <Users size={13} color="#f59e0b" />
                ) : act.category === 'assistant' ? (
                  <Sparkles size={13} color="#38bdf8" />
                ) : (
                  <Zap size={13} color="#34d399" />
                )}
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="aionest-act-msg">{act.message}</div>
                <small style={{ color: 'var(--muted)', fontSize: 10 }}>
                  {new Date(act.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </small>
              </div>
            </div>
          ))}
          {activities.length === 0 && (
            <div style={{ fontSize: 12, color: 'var(--muted)', padding: '12px 0' }}>
              No recent activity yet.
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
