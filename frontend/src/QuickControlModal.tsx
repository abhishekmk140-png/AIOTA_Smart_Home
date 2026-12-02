import { AirVent, Fan, Lightbulb, PlugZap, Power, Sun, Thermometer, Timer, X } from 'lucide-react'
import type { Device, DeviceQuickControl } from './types'

const COLOR_PRESETS = [
  { label: 'Warm White', hex: '#fde68a' },
  { label: 'Daylight', hex: '#f8fafc' },
  { label: 'Indigo', hex: '#818cf8' },
  { label: 'Cyan', hex: '#22d3ee' },
  { label: 'Amber', hex: '#f59e0b' },
  { label: 'Emerald', hex: '#34d399' },
  { label: 'Rose', hex: '#fb7185' },
]

const AC_MODES = ['Cool', 'Dry', 'Fan', 'Auto']
const SOCKET_TIMERS = ['Manual', '15m', '30m', '1h']

type QuickControlModalProps = {
  device: Device | null
  control: DeviceQuickControl
  onChangeControl: (deviceId: number, patch: Partial<DeviceQuickControl>) => void
  onTogglePower: (device: Device, explicitState?: boolean) => void
  onClose: () => void
  onHaptic?: () => void
}

export function QuickControlModal({
  device,
  control,
  onChangeControl,
  onTogglePower,
  onClose,
  onHaptic,
}: QuickControlModalProps) {
  if (!device) return null

  const brightness = control.brightness ?? 85
  const color = control.color ?? '#fde68a'
  const speed = control.speed ?? 2
  const targetTemp = control.targetTemp ?? 23
  const mode = control.mode ?? (device.kind === 'ac' ? 'Cool' : 'Manual')

  function updateSetting(patch: Partial<DeviceQuickControl>) {
    onHaptic?.()
    onChangeControl(device!.id, patch)
    if (!device!.is_on) {
      onTogglePower(device!, true)
    }
  }

  return (
    <div className="bottom-sheet-backdrop" onClick={onClose}>
      <div className="bottom-sheet" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="sheet-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="tile-icon-bubble" style={{ width: 38, height: 38 }}>
              {device.kind === 'light' && <Lightbulb size={18} color={device.is_on ? color : undefined} />}
              {device.kind === 'fan' && <Fan size={18} />}
              {device.kind === 'ac' && <AirVent size={18} />}
              {device.kind !== 'light' && device.kind !== 'fan' && device.kind !== 'ac' && <PlugZap size={18} />}
            </div>
            <div>
              <h3 style={{ margin: 0 }}>{device.name}</h3>
              <small style={{ color: 'var(--muted)', fontSize: 11 }}>
                Quick Gesture Controls · CH{device.channel}
              </small>
            </div>
          </div>
          <button onClick={onClose}><X size={18} /></button>
        </div>

        {/* Master Power Row */}
        <div
          className="room-master-card"
          style={{ marginBottom: 14, padding: '10px 14px' }}
        >
          <div>
            <b style={{ fontSize: 13 }}>Appliance Power</b>
            <p style={{ margin: '2px 0 0', fontSize: 11 }}>
              Status: {device.is_on ? 'Running' : 'Standby'}
            </p>
          </div>
          <button
            className={`master-chip ${device.is_on ? 'on' : 'off'}`}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px', height: 'auto' }}
            onClick={() => {
              onHaptic?.()
              onTogglePower(device)
            }}
          >
            <Power size={13} />
            {device.is_on ? 'Turn OFF' : 'Turn ON'}
          </button>
        </div>

        {/* Light Quick Controls */}
        {device.kind === 'light' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                <span style={{ fontSize: 12, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Sun size={14} color="var(--orange)" /> Brightness
                </span>
                <b style={{ fontSize: 13, color: 'var(--accent-light)' }}>{brightness}%</b>
              </div>
              <input
                type="range"
                min={10}
                max={100}
                step={5}
                value={brightness}
                onChange={(e) => updateSetting({ brightness: Number(e.target.value) })}
                style={{ width: '100%', accentColor: color }}
              />
            </div>

            <div>
              <span style={{ fontSize: 12, fontWeight: 700, display: 'block' }}>
                Color & Temperature
              </span>
              <div className="color-swatch-row">
                {COLOR_PRESETS.map((preset) => (
                  <button
                    key={preset.hex}
                    className={`color-swatch-btn ${color === preset.hex ? 'active' : ''}`}
                    style={{ background: preset.hex }}
                    title={preset.label}
                    onClick={() => updateSetting({ color: preset.hex })}
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Fan Quick Controls */}
        {device.kind === 'fan' && (
          <div>
            <span style={{ fontSize: 12, fontWeight: 700 }}>Fan Speed Level</span>
            <div className="speed-pill-row">
              {[1, 2, 3, 4].map((lvl) => (
                <button
                  key={lvl}
                  className={`speed-pill-btn ${speed === lvl ? 'active' : ''}`}
                  onClick={() => updateSetting({ speed: lvl })}
                >
                  {lvl === 1 ? '1 · Low' : lvl === 2 ? '2 · Med' : lvl === 3 ? '3 · High' : '4 · Max'}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* AC Quick Controls */}
        {device.kind === 'ac' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                <span style={{ fontSize: 12, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Thermometer size={14} color="var(--cyan)" /> Target Temperature
                </span>
                <b style={{ fontSize: 15, color: 'var(--cyan)' }}>{targetTemp}°C</b>
              </div>
              <input
                type="range"
                min={16}
                max={30}
                step={1}
                value={targetTemp}
                onChange={(e) => updateSetting({ targetTemp: Number(e.target.value) })}
                style={{ width: '100%', accentColor: 'var(--cyan)' }}
              />
            </div>

            <div>
              <span style={{ fontSize: 12, fontWeight: 700 }}>Cooling Mode</span>
              <div className="speed-pill-row">
                {AC_MODES.map((m) => (
                  <button
                    key={m}
                    className={`speed-pill-btn ${mode === m ? 'active' : ''}`}
                    onClick={() => updateSetting({ mode: m })}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Socket Quick Controls */}
        {device.kind !== 'light' && device.kind !== 'fan' && device.kind !== 'ac' && (
          <div>
            <span style={{ fontSize: 12, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Timer size={14} color="var(--accent-light)" /> Auto-Off Timer Preset
            </span>
            <div className="speed-pill-row">
              {SOCKET_TIMERS.map((t) => (
                <button
                  key={t}
                  className={`speed-pill-btn ${mode === t ? 'active' : ''}`}
                  onClick={() => updateSetting({ mode: t })}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
        )}

        <button className="btn-primary" style={{ width: '100%', marginTop: 18 }} onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  )
}
