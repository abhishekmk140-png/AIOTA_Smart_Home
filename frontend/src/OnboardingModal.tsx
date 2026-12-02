import { useState } from 'react'
import { Check, ChevronRight, Hand, Layers, Plus, Sparkles, Wand2, X } from 'lucide-react'
import type { Device, Room } from './types'

type OnboardingModalProps = {
  open: boolean
  rooms: Room[]
  devices: Device[]
  onCreateDevice: (payload: {
    name: string
    kind: string
    room_id: number
    channel: number
  }) => Promise<Device | void>
  onCreateScene: (payload: {
    name: string
    actions: { device_id: number; is_on: boolean }[]
  }) => Promise<void>
  onClose: () => void
  onHaptic?: () => void
}

export function OnboardingModal({
  open,
  rooms,
  devices,
  onCreateDevice,
  onCreateScene,
  onClose,
  onHaptic,
}: OnboardingModalProps) {
  const [step, setStep] = useState(1)
  const [devName, setDevName] = useState('Smart Desk Lamp')
  const [devKind, setDevKind] = useState('light')
  const [devRoomId, setDevRoomId] = useState<number>(rooms[0]?.id ?? 1)
  const [devChannel, setDevChannel] = useState<number>(1)
  const [createdDevice, setCreatedDevice] = useState<Device | null>(null)
  const [sceneName, setSceneName] = useState('Focus Mode')
  const [sceneOnIds, setSceneOnIds] = useState<number[]>([])
  const [busy, setBusy] = useState(false)

  if (!open) return null

  const effectiveRoomId = rooms.some((r) => r.id === devRoomId) ? devRoomId : (rooms[0]?.id ?? 1)
  const availableDevices = createdDevice && !devices.some((d) => d.id === createdDevice.id)
    ? [...devices, createdDevice]
    : devices

  async function handleStepCreateDevice() {
    if (!devName.trim() || busy) return
    setBusy(true)
    onHaptic?.()
    try {
      const added = await onCreateDevice({
        name: devName.trim(),
        kind: devKind,
        room_id: effectiveRoomId,
        channel: devChannel,
      })
      if (added) {
        setCreatedDevice(added)
        setSceneOnIds((prev) => (prev.includes(added.id) ? prev : [...prev, added.id]))
      }
      setStep(3)
    } finally {
      setBusy(false)
    }
  }

  async function handleStepCreateScene() {
    if (!sceneName.trim() || busy) return
    setBusy(true)
    onHaptic?.()
    try {
      const targetIds = sceneOnIds.length
        ? sceneOnIds
        : availableDevices.slice(0, 2).map((d) => d.id)
      const actions = availableDevices.slice(0, 6).map((d) => ({
        device_id: d.id,
        is_on: targetIds.includes(d.id),
      }))
      if (actions.length > 0) {
        await onCreateScene({ name: sceneName.trim(), actions })
      }
      setStep(4)
    } finally {
      setBusy(false)
    }
  }

  function finishOnboarding() {
    onHaptic?.()
    localStorage.setItem('aiota-onboarded', 'true')
    setStep(1)
    onClose()
  }

  return (
    <div className="bottom-sheet-backdrop" onClick={finishOnboarding}>
      <div className="bottom-sheet" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="sheet-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={18} color="var(--accent-light)" />
            <h3 style={{ margin: 0 }}>AIOTA Guided Setup · Step {step}/4</h3>
          </div>
          <button onClick={finishOnboarding}><X size={18} /></button>
        </div>

        {/* Progress Bar */}
        <div className="onboarding-stepper">
          {[1, 2, 3, 4].map((s) => (
            <div
              key={s}
              className={`onboarding-step-dot ${step > s ? 'done' : step === s ? 'active' : ''}`}
            />
          ))}
        </div>

        {step === 1 && (
          <div>
            <h4 style={{ margin: '0 0 6px', fontSize: 16 }}>Welcome to Your Smart Space</h4>
            <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--muted)', lineHeight: 1.5 }}>
              Let’s get you started in under a minute. We’ll add a device, set up your first automation scene, and show quick touch gestures.
            </p>
            <div className="onboarding-tip-card">
              <Layers size={18} color="var(--accent-light)" style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <b style={{ fontSize: 13 }}>{rooms.length} Rooms & {devices.length} Appliances Ready</b>
                <p style={{ margin: '3px 0 0', fontSize: 11, color: 'var(--muted)' }}>
                  Your 3D Smart Office workspace reacts live as you toggle switches and scenes.
                </p>
              </div>
            </div>
            <button
              className="btn-primary"
              style={{ width: '100%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 8 }}
              onClick={() => {
                onHaptic?.()
                setStep(2)
              }}
            >
              Get Started <ChevronRight size={16} />
            </button>
          </div>
        )}

        {step === 2 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h4 style={{ margin: 0, fontSize: 15 }}>1. Add Your First Device</h4>
            <p style={{ margin: 0, fontSize: 12, color: 'var(--muted)' }}>
              Give the appliance a name, pick a room, and assign a relay channel.
            </p>

            <input
              className="sheet-input"
              style={{ marginBottom: 0 }}
              value={devName}
              onChange={(e) => setDevName(e.target.value)}
              placeholder="Device Name..."
            />

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <select
                className="sheet-input"
                style={{ marginBottom: 0 }}
                value={devKind}
                onChange={(e) => setDevKind(e.target.value)}
              >
                <option value="light">Light</option>
                <option value="fan">Ceiling Fan</option>
                <option value="ac">AC Unit</option>
                <option value="socket">Smart Socket</option>
              </select>

              <select
                className="sheet-input"
                style={{ marginBottom: 0 }}
                value={effectiveRoomId}
                onChange={(e) => setDevRoomId(Number(e.target.value))}
              >
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </div>

            <select
              className="sheet-input"
              style={{ marginBottom: 0 }}
              value={devChannel}
              onChange={(e) => setDevChannel(Number(e.target.value))}
            >
              {[1, 2, 3, 4, 5, 6, 7, 8].map((ch) => (
                <option key={ch} value={ch}>Relay Channel {ch}</option>
              ))}
            </select>

            <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
              <button className="btn-secondary" style={{ flex: 1 }} onClick={() => setStep(3)}>
                Skip
              </button>
              <button
                className="btn-primary"
                style={{ flex: 2, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                disabled={!devName.trim() || busy}
                onClick={handleStepCreateDevice}
              >
                <Plus size={15} /> {busy ? 'Adding...' : 'Add & Continue'}
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h4 style={{ margin: 0, fontSize: 15 }}>2. Create Your First Scene</h4>
            <p style={{ margin: 0, fontSize: 12, color: 'var(--muted)' }}>
              A scene switches multiple appliances in one tap. Select devices to power ON:
            </p>

            <input
              className="sheet-input"
              style={{ marginBottom: 0 }}
              value={sceneName}
              onChange={(e) => setSceneName(e.target.value)}
              placeholder="Scene name (e.g. Morning Focus)..."
            />

            <div style={{ maxHeight: 150, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {availableDevices.slice(0, 6).map((d) => {
                const selected = sceneOnIds.includes(d.id)
                return (
                  <label
                    key={d.id}
                    className="widget-customize-row"
                    style={{ marginBottom: 0, cursor: 'pointer' }}
                  >
                    <span style={{ fontSize: 12, fontWeight: 600 }}>{d.name} (CH{d.channel})</span>
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() => {
                        onHaptic?.()
                        setSceneOnIds((prev) =>
                          prev.includes(d.id) ? prev.filter((id) => id !== d.id) : [...prev, d.id]
                        )
                      }}
                      style={{ accentColor: 'var(--accent)', width: 15, height: 15 }}
                    />
                  </label>
                )
              })}
            </div>

            <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
              <button className="btn-secondary" style={{ flex: 1 }} onClick={() => setStep(4)}>
                Skip
              </button>
              <button
                className="btn-primary"
                style={{ flex: 2, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                disabled={!sceneName.trim() || busy}
                onClick={handleStepCreateScene}
              >
                <Wand2 size={15} /> {busy ? 'Saving...' : 'Save Scene'}
              </button>
            </div>
          </div>
        )}

        {step === 4 && (
          <div>
            <h4 style={{ margin: '0 0 8px', fontSize: 16 }}>You’re All Set!</h4>
            <div className="onboarding-tip-card">
              <Hand size={17} color="var(--accent-light)" style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <b style={{ fontSize: 12 }}>Swipe & Long-Press Gestures</b>
                <p style={{ margin: '2px 0 0', fontSize: 11, color: 'var(--muted)' }}>
                  Swipe left/right over your room grid to switch rooms. Hold any appliance tile for quick brightness, color, or fan speed controls.
                </p>
              </div>
            </div>
            <div className="onboarding-tip-card">
              <Layers size={17} color="var(--green)" style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <b style={{ fontSize: 12 }}>Custom Widgets & Family Passes</b>
                <p style={{ margin: '2px 0 0', fontSize: 11, color: 'var(--muted)' }}>
                  Tap Customize Widgets on Home to arrange Weather, Climate, and Security cards, or tap the user badge to invite temporary guests.
                </p>
              </div>
            </div>
            <button
              className="btn-primary"
              style={{ width: '100%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 6 }}
              onClick={finishOnboarding}
            >
              <Check size={16} /> Start Using AIOTA
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
