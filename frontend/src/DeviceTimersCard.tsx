import { useState } from 'react'
import { Clock, Plus, Trash2 } from 'lucide-react'
import type { Device } from './types'

export type DeviceTimerItem = {
  id: string
  deviceId: number
  deviceName: string
  action: 'turn_on' | 'turn_off'
  triggerAt: number // epoch ms
}

type DeviceTimersCardProps = {
  devices: Device[]
  timers: DeviceTimerItem[]
  onAddTimer: (item: DeviceTimerItem) => void
  onDeleteTimer: (id: string) => void
}

export function DeviceTimersCard({
  devices,
  timers,
  onAddTimer,
  onDeleteTimer,
}: DeviceTimersCardProps) {
  const [selectedDevId, setSelectedDevId] = useState<number>(devices[0]?.id || 0)
  const [action, setAction] = useState<'turn_on' | 'turn_off'>('turn_off')
  const [minutes, setMinutes] = useState<number>(15)

  const effectiveDevId = devices.some((d) => d.id === selectedDevId) ? selectedDevId : (devices[0]?.id || 0)
  const targetDevice = devices.find((d) => d.id === effectiveDevId)

  function handleCreate() {
    if (!targetDevice) return
    onAddTimer({
      id: `tm-${Date.now()}`,
      deviceId: targetDevice.id,
      deviceName: targetDevice.name,
      action,
      triggerAt: Date.now() + minutes * 60 * 1000,
    })
  }

  return (
    <div style={{ marginTop: 22 }}>
      <div className="section-head-row">
        <h3 style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: 7 }}>
          <Clock size={16} color="var(--accent-light)" />
          Scheduling & Timers ({timers.length})
        </h3>
      </div>

      <div className="room-master-card" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 0.9fr 0.9fr auto', gap: 8, alignItems: 'center' }} className="timer-builder-grid">
          <select
            className="sheet-input"
            style={{ marginBottom: 0 }}
            value={effectiveDevId}
            onChange={(e) => setSelectedDevId(Number(e.target.value))}
          >
            {devices.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>

          <select
            className="sheet-input"
            style={{ marginBottom: 0 }}
            value={action}
            onChange={(e) => setAction(e.target.value as 'turn_on' | 'turn_off')}
          >
            <option value="turn_off">Turn OFF</option>
            <option value="turn_on">Turn ON</option>
          </select>

          <select
            className="sheet-input"
            style={{ marginBottom: 0 }}
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value))}
          >
            <option value={1}>In 1 min</option>
            <option value={5}>In 5 mins</option>
            <option value={15}>In 15 mins</option>
            <option value={30}>In 30 mins</option>
            <option value={60}>In 1 hour</option>
            <option value={120}>In 2 hours</option>
          </select>

          <button
            className="btn-primary"
            style={{ padding: '10px 14px', display: 'inline-flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap' }}
            disabled={!targetDevice}
            onClick={handleCreate}
          >
            <Plus size={14} /> Set Timer
          </button>
        </div>

        {timers.length > 0 && (
          <div style={{ display: 'grid', gap: 8, marginTop: 4 }}>
            {timers.map((tm) => {
              const minsLeft = Math.max(1, Math.ceil((tm.triggerAt - Date.now()) / 60000))
              return (
                <div key={tm.id} className="timer-row-pill">
                  <div>
                    <b style={{ fontSize: 12 }}>{tm.deviceName}</b>
                    <span style={{ fontSize: 11, color: 'var(--muted)', marginLeft: 8 }}>
                      {tm.action === 'turn_on' ? 'Turn ON' : 'Turn OFF'} in ~{minsLeft} min (at {new Date(tm.triggerAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})
                    </span>
                  </div>
                  <button
                    className="icon-pill-btn"
                    style={{ width: 28, height: 28, color: 'var(--red)' }}
                    onClick={() => onDeleteTimer(tm.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
