import { useState } from 'react'
import { Clock, Shield, Trash2, UserCheck, UserPlus, Users, X } from 'lucide-react'
import type { FamilyMember } from './types'

type FamilyAccessModalProps = {
  open: boolean
  members: FamilyMember[]
  activeMember: FamilyMember | null
  onSelectMember: (member: FamilyMember) => void
  onCreateMember: (payload: {
    name: string
    role: 'admin' | 'guest'
    pin?: string
    duration_hours?: number | null
  }) => Promise<void>
  onToggleMemberActive: (member: FamilyMember) => Promise<void>
  onDeleteMember: (member: FamilyMember) => Promise<void>
  onClose: () => void
  onHaptic?: () => void
}

function formatExpiry(expiresAt: string | null): string | null {
  if (!expiresAt) return null
  const ms = new Date(expiresAt + (expiresAt.endsWith('Z') ? '' : 'Z')).getTime() - Date.now()
  if (Number.isNaN(ms) || ms <= 0) return 'Expired'
  const mins = Math.round(ms / 60000)
  if (mins < 60) return `${mins}m left`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ${mins % 60}m left`
  const days = Math.floor(hrs / 24)
  return `${days}d ${hrs % 24}h left`
}

export function FamilyAccessModal({
  open,
  members,
  activeMember,
  onSelectMember,
  onCreateMember,
  onToggleMemberActive,
  onDeleteMember,
  onClose,
  onHaptic,
}: FamilyAccessModalProps) {
  const [name, setName] = useState('')
  const [role, setRole] = useState<'admin' | 'guest'>('guest')
  const [durationHours, setDurationHours] = useState<string>('24')
  const [busy, setBusy] = useState(false)

  if (!open) return null

  const isCurrentAdmin = (activeMember?.role ?? 'admin') === 'admin'

  async function handleAdd() {
    if (!name.trim() || busy) return
    setBusy(true)
    onHaptic?.()
    try {
      const parsedDuration =
        role === 'guest' && durationHours !== 'permanent' ? Number(durationHours) : null
      await onCreateMember({
        name: name.trim(),
        role,
        duration_hours: parsedDuration,
      })
      setName('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="bottom-sheet-backdrop" onClick={onClose}>
      <div className="bottom-sheet" style={{ maxWidth: 520, maxHeight: '88vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="sheet-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Users size={18} color="var(--accent-light)" />
            <h3 style={{ margin: 0 }}>Family & Guest Access</h3>
          </div>
          <button onClick={onClose}><X size={18} /></button>
        </div>

        <p style={{ margin: '0 0 12px', fontSize: 12, color: 'var(--muted)' }}>
          Switch active profile or invite family admins and temporary guests with automatic expiry.
        </p>

        {/* Member List */}
        <div style={{ marginBottom: 16 }}>
          {members.map((m) => {
            const isActiveUser = activeMember?.id === m.id
            const expiryText = formatExpiry(m.expires_at)
            return (
              <div key={m.id} className={`member-row-card ${isActiveUser ? 'active-member' : ''}`}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <div className="tile-icon-bubble" style={{ width: 34, height: 34, flexShrink: 0 }}>
                    {m.role === 'admin' ? <Shield size={16} /> : <UserCheck size={16} />}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <b style={{ fontSize: 13 }}>{m.name}</b>
                      <span className={`role-chip ${m.role}`}>{m.role}</span>
                      {expiryText && (
                        <span className="tile-meta-chip">
                          <Clock size={10} /> {expiryText}
                        </span>
                      )}
                      {!m.is_active && (
                        <span className="role-chip guest">Paused</span>
                      )}
                    </div>
                    <small style={{ color: 'var(--muted)', fontSize: 11 }}>
                      {m.role === 'admin'
                        ? 'Full access: devices, rooms, rules & users'
                        : 'Guest access: toggle appliances & run scenes'}
                    </small>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  {isActiveUser ? (
                    <span className="node-pulse-badge" style={{ fontSize: 10, padding: '3px 8px' }}>
                      Active
                    </span>
                  ) : (
                    <button
                      className="btn-secondary"
                      style={{ fontSize: 11, padding: '5px 10px' }}
                      disabled={!m.is_active}
                      onClick={() => {
                        onHaptic?.()
                        onSelectMember(m)
                      }}
                    >
                      Switch
                    </button>
                  )}

                  {isCurrentAdmin && !isActiveUser && (
                    <>
                      <button
                        className="btn-secondary"
                        style={{ fontSize: 10, padding: '5px 8px' }}
                        onClick={() => {
                          onHaptic?.()
                          onToggleMemberActive(m)
                        }}
                      >
                        {m.is_active ? 'Pause' : 'Enable'}
                      </button>
                      <button
                        className="icon-pill-btn"
                        style={{ width: 28, height: 28, color: 'var(--red)' }}
                        title="Remove member"
                        onClick={() => {
                          onHaptic?.()
                          onDeleteMember(m)
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            )
          })}
        </div>

        {/* Invite Family / Temporary Guest (Admin Only) */}
        {isCurrentAdmin ? (
          <div className="room-master-card" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10, marginBottom: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <UserPlus size={15} color="var(--accent-light)" />
              <b style={{ fontSize: 13 }}>Add Family Member or Temporary Guest</b>
            </div>

            <input
              className="sheet-input"
              style={{ marginBottom: 0 }}
              placeholder="Member or guest name (e.g. Alex, Visitor Pass)..."
              value={name}
              onChange={(e) => setName(e.target.value)}
            />

            <div style={{ display: 'grid', gridTemplateColumns: role === 'guest' ? '1fr 1fr' : '1fr', gap: 8 }}>
              <select
                className="sheet-input"
                style={{ marginBottom: 0 }}
                value={role}
                onChange={(e) => setRole(e.target.value as 'admin' | 'guest')}
              >
                <option value="guest">Guest (Controls & Scenes)</option>
                <option value="admin">Admin (Full Access)</option>
              </select>

              {role === 'guest' && (
                <select
                  className="sheet-input"
                  style={{ marginBottom: 0 }}
                  value={durationHours}
                  onChange={(e) => setDurationHours(e.target.value)}
                >
                  <option value="1">Temporary · 1 Hour</option>
                  <option value="6">Temporary · 6 Hours</option>
                  <option value="24">Temporary · 24 Hours</option>
                  <option value="168">Temporary · 7 Days</option>
                  <option value="permanent">Permanent Guest</option>
                </select>
              )}
            </div>

            <button
              className="btn-primary"
              disabled={!name.trim() || busy}
              onClick={handleAdd}
              style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
            >
              <UserPlus size={15} />
              {busy ? 'Creating...' : role === 'guest' && durationHours !== 'permanent' ? 'Create Temporary Pass' : 'Add Member'}
            </button>
          </div>
        ) : (
          <div className="mobile-alert info" style={{ margin: 0 }}>
            <span>Guest accounts cannot add or remove members. Switch to an Admin profile to manage users.</span>
          </div>
        )}
      </div>
    </div>
  )
}
