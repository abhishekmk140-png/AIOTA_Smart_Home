import { useState } from 'react'
import {
  AlertTriangle, Bell, CheckCheck, Cpu, ShieldAlert, ShieldCheck,
  Thermometer, Trash2, Wind, X, Zap
} from 'lucide-react'
import type { Activity } from './types'

export type SmartAlert = {
  id: string
  title: string
  message: string
  severity: 'warning' | 'critical' | 'info'
  category: 'alert' | 'device' | 'assistant' | 'automation' | 'system'
  createdAt: string
  read: boolean
}

type NotificationsModalProps = {
  open: boolean
  onClose: () => void
  alerts: SmartAlert[]
  activities: Activity[]
  onMarkAllRead: () => void
  onClearAlerts: () => void
  securityArmed: boolean
  onToggleSecurityArmed: () => void
  tempAlertThreshold: number
  onChangeTempThreshold: (v: number) => void
  powerAlertThreshold: number
  onChangePowerThreshold: (v: number) => void
  pushEnabled: boolean
  onEnablePush: () => void
}

type FilterKind = 'all' | 'alert' | 'device' | 'assistant'

export function NotificationsModal({
  open,
  onClose,
  alerts,
  activities,
  onMarkAllRead,
  onClearAlerts,
  securityArmed,
  onToggleSecurityArmed,
  tempAlertThreshold,
  onChangeTempThreshold,
  powerAlertThreshold,
  onChangePowerThreshold,
  pushEnabled,
  onEnablePush,
}: NotificationsModalProps) {
  const [filter, setFilter] = useState<FilterKind>('all')

  if (!open) return null

  const combined = [
    ...alerts.map((a) => ({
      id: a.id,
      title: a.title,
      message: a.message,
      severity: a.severity,
      category: a.category,
      createdAt: a.createdAt,
      read: a.read,
      isSmartAlert: true,
    })),
    ...activities.slice(0, 20).map((act) => ({
      id: `act-${act.id}`,
      title: act.category.toUpperCase(),
      message: act.message,
      severity: (act.category === 'security' ? 'critical' : 'info') as 'warning' | 'critical' | 'info',
      category: (act.category === 'assistant'
        ? 'assistant'
        : act.category === 'device' || act.category === 'room'
          ? 'device'
          : act.category === 'security'
            ? 'alert'
            : 'system') as SmartAlert['category'],
      createdAt: act.created_at,
      read: true,
      isSmartAlert: false,
    })),
  ].filter((item) => (filter === 'all' ? true : item.category === filter))

  const unreadCount = alerts.filter((a) => !a.read).length

  return (
    <div className="bottom-sheet-backdrop" onClick={onClose}>
      <div className="bottom-sheet" style={{ maxWidth: 540, maxHeight: '88vh', display: 'flex', flexDirection: 'column' }} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="sheet-head" style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Bell size={18} color="var(--accent-light)" />
            <h3 style={{ margin: 0 }}>Smart Notifications & Alerts</h3>
            {unreadCount > 0 && (
              <span className="notif-unread-pill">{unreadCount} New</span>
            )}
          </div>
          <button onClick={onClose}><X size={18} /></button>
        </div>

        {/* Alert Rules & Push Controls */}
        <div className="notif-config-box">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <button
              className={`master-chip ${securityArmed ? 'on' : 'off'}`}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 10px', height: 'auto' }}
              onClick={onToggleSecurityArmed}
            >
              {securityArmed ? <ShieldCheck size={13} /> : <ShieldAlert size={13} />}
              {securityArmed ? 'Motion Alerts Armed' : 'Motion Alerts Paused'}
            </button>

            <button
              className={`master-chip ${pushEnabled ? 'on' : ''}`}
              style={{ padding: '5px 10px', height: 'auto' }}
              onClick={onEnablePush}
            >
              {pushEnabled ? 'Browser Push ON' : 'Enable Browser Push'}
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 10 }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                <span style={{ color: 'var(--muted)' }}><Thermometer size={11} /> High Temp Alert</span>
                <b>{tempAlertThreshold}°C</b>
              </div>
              <input
                type="range"
                min={25}
                max={42}
                step={1}
                value={tempAlertThreshold}
                onChange={(e) => onChangeTempThreshold(Number(e.target.value))}
                style={{ width: '100%', accentColor: 'var(--orange)' }}
              />
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                <span style={{ color: 'var(--muted)' }}><Zap size={11} /> Power Load Alert</span>
                <b>{powerAlertThreshold}W</b>
              </div>
              <input
                type="range"
                min={1000}
                max={4500}
                step={250}
                value={powerAlertThreshold}
                onChange={(e) => onChangePowerThreshold(Number(e.target.value))}
                style={{ width: '100%', accentColor: 'var(--accent)' }}
              />
            </div>
          </div>
        </div>

        {/* Filter Chips & Actions */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, margin: '12px 0 8px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {(['all', 'alert', 'device', 'assistant'] as FilterKind[]).map((f) => (
              <button
                key={f}
                className={`room-pill ${filter === f ? 'active' : ''}`}
                style={{ padding: '4px 10px', fontSize: 11 }}
                onClick={() => setFilter(f)}
              >
                {f === 'all' ? 'All' : f === 'alert' ? 'Alerts' : f === 'device' ? 'Devices' : 'Assistant'}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 6 }}>
            <button
              className="btn-secondary"
              style={{ fontSize: 11, padding: '4px 9px', display: 'inline-flex', alignItems: 'center', gap: 4 }}
              onClick={onMarkAllRead}
            >
              <CheckCheck size={12} /> Read All
            </button>
            <button
              className="btn-secondary"
              style={{ fontSize: 11, padding: '4px 9px', display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--red)' }}
              onClick={onClearAlerts}
            >
              <Trash2 size={12} /> Clear
            </button>
          </div>
        </div>

        {/* Notifications List */}
        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, minHeight: 180 }}>
          {combined.map((item) => (
            <div
              key={item.id}
              className={`notif-item-card ${item.severity} ${!item.read ? 'unread' : ''}`}
            >
              <div className="notif-icon-wrap">
                {item.severity === 'critical' ? (
                  <AlertTriangle size={15} color="#ef4444" />
                ) : item.category === 'alert' ? (
                  <Wind size={15} color="#f59e0b" />
                ) : (
                  <Cpu size={15} color="var(--accent-light)" />
                )}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <b style={{ fontSize: 12 }}>{item.title}</b>
                  <small style={{ color: 'var(--muted)', fontSize: 10 }}>
                    {new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </small>
                </div>
                <p style={{ margin: '3px 0 0', fontSize: 12, color: 'var(--muted)', lineHeight: 1.4 }}>
                  {item.message}
                </p>
              </div>
            </div>
          ))}
          {combined.length === 0 && (
            <div style={{ textAlign: 'center', padding: 28, color: 'var(--muted)', fontSize: 12 }}>
              All clear! No notifications or alerts right now.
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
