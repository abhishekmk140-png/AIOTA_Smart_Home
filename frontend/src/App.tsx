import { useEffect, useRef, useState } from 'react'
import {
  AirVent, Bell, Bot, Check, ChevronRight, CircleHelp, Cpu, Edit2, Fan, Home,
  Layers, Lightbulb, Moon, MoreVertical, Play, Plus, Power, Radio,
  Search, Settings, Sun, Thermometer,
  Trash2, Wifi, Zap, X, PlugZap, Activity as ActivityIcon, Sliders, Globe, RefreshCw,
  UserCheck, Users, Hand, Sparkles, Vibrate
} from 'lucide-react'
import { api, wsUrl, DEFAULT_REMOTE_BACKEND } from './api'
import type {
  Room, Device, Telemetry, Activity, AutomationRule, Scene, NodeStatus,
  FamilyMember, HomeWidgetConfig, DeviceQuickControl
} from './types'
import { LiveEnvironmentGraphs } from './LiveEnvironmentGraphs'
import { Live3DHomeBackground } from './Live3DHomeBackground'
import { LiveEnergyMeter } from './LiveEnergyMeter'
import { HomeWidgets, loadHomeWidgets } from './HomeWidgets'
import { QuickControlModal } from './QuickControlModal'
import { FamilyAccessModal } from './FamilyAccessModal'
import { OnboardingModal } from './OnboardingModal'
import aiotaLogo from './assets/aiota-logo.png'

type Tab = 'home' | 'automation' | 'energy' | 'settings'

const iconFor = (kind: string) =>
  kind === 'fan' ? Fan : kind === 'ac' ? AirVent : kind === 'socket' ? PlugZap : Lightbulb

const sceneIconFor = (icon: string) =>
  icon === 'Sun' ? Sun : icon === 'Power' ? Power : icon === 'Zap' ? Zap : icon === 'Bot' ? Bot : Moon

export default function App() {
  const [tab, setTab] = useState<Tab>('home')
  const [theme, setTheme] = useState<'dark' | 'light'>(() => (localStorage.getItem('aiota-theme') as 'dark' | 'light') || 'dark')
  const [liveBg, setLiveBg] = useState<boolean>(() => localStorage.getItem('aiota-live-bg') !== 'false')
  const [selectedRoomId, setSelectedRoomId] = useState<number>(1)

  const [rooms, setRooms] = useState<Room[]>([])
  const [devices, setDevices] = useState<Device[]>([])
  const [telemetry, setTelemetry] = useState<Telemetry[]>([])
  const [activities, setActivities] = useState<Activity[]>([])
  const [rules, setRules] = useState<AutomationRule[]>([])
  const [scenes, setScenes] = useState<Scene[]>([])
  const [nodes, setNodes] = useState<NodeStatus[]>([])
  const [error, setError] = useState('')
  const [toastMsg, setToastMsg] = useState('')

  // Modals state
  const [showRoomConfig, setShowRoomConfig] = useState(false)
  const [showAddScene, setShowAddScene] = useState(false)
  const [editingScene, setEditingScene] = useState<Scene | null>(null)
  const [showAddRule, setShowAddRule] = useState(false)
  const [showDeviceModal, setShowDeviceModal] = useState(false)
  const [editingDevice, setEditingDevice] = useState<Device | null>(null)

  // Forms state
  const [roomName, setRoomName] = useState('')
  const [sceneName, setSceneName] = useState('')
  const [sceneDesc, setSceneDesc] = useState('')
  const [sceneIcon, setSceneIcon] = useState('Sun')
  const [sceneActions, setSceneActions] = useState<Record<number, { included: boolean; is_on: boolean }>>({})

  const [devName, setDevName] = useState('')
  const [devKind, setDevKind] = useState('light')
  const [devChannel, setDevChannel] = useState(1)
  const [devNodeId, setDevNodeId] = useState('aiota-living')
  const [devRoomId, setDevRoomId] = useState<number | null>(null)
  const [devIp, setDevIp] = useState('')

  const [newRuleName, setNewRuleName] = useState('')
  const [newRuleSensor, setNewRuleSensor] = useState('temperature')
  const [newRuleOp, setNewRuleOp] = useState('>')
  const [newRuleThreshold, setNewRuleThreshold] = useState('28')
  const [newRuleDevice, setNewRuleDevice] = useState<number>(0)
  const [newRuleAction, setNewRuleAction] = useState('turn_on')

  // Settings Wi-Fi & Host state
  const [wifiSsid, setWifiSsid] = useState('Airtel_AIOTA.tech')
  const [wifiPassword, setWifiPassword] = useState('')
  const [wifiStatus, setWifiStatus] = useState('Connected (192.168.1.10)')
  const [apiHostInput, setApiHostInput] = useState(() => {
    let saved = localStorage.getItem('aiota-backend-url')
    if (saved && saved.includes('trycloudflare.com') && saved !== DEFAULT_REMOTE_BACKEND) {
      localStorage.setItem('aiota-backend-url', DEFAULT_REMOTE_BACKEND)
      saved = DEFAULT_REMOTE_BACKEND
    }
    if (saved) return saved
    if (typeof window !== 'undefined' && window.location.hostname.endsWith('vercel.app')) {
      return DEFAULT_REMOTE_BACKEND
    }
    return typeof window !== 'undefined' ? window.location.origin : ''
  })
  const [pingLatency, setPingLatency] = useState<string | null>('2 ms')

  // ESP32 Hardware IP state
  const [esp32Ip, setEsp32Ip] = useState(() => {
    const saved = localStorage.getItem('aiota-esp32-ip')
    return saved && saved !== '192.168.1.100' && saved !== '192.168.1.32' && saved !== '192.168.1.11' && saved !== '192.168.1.8' ? saved : '192.168.1.22'
  })
  const [esp32Status, setEsp32Status] = useState<string | null>(null)
  const [isTestingEsp32, setIsTestingEsp32] = useState(false)

  // Temperature & Humidity Sensor Calibration Offsets
  const [tempOffset, setTempOffset] = useState<number>(() => {
    const s = localStorage.getItem('aiota-temp-offset')
    return s ? parseFloat(s) : -1.5
  })
  const [humOffset, setHumOffset] = useState<number>(() => {
    const s = localStorage.getItem('aiota-hum-offset')
    return s ? parseFloat(s) : 0
  })
  const [pirInverted, setPirInverted] = useState<boolean>(() => localStorage.getItem('aiota-pir-inverted') === 'true')

  const [isArmed, setIsArmed] = useState(true)

  // 1. Multi-user access (Admin / Guest / Temporary Guest)
  const [familyMembers, setFamilyMembers] = useState<FamilyMember[]>([])
  const [activeMemberId, setActiveMemberId] = useState<number>(() => {
    const saved = localStorage.getItem('aiota-active-member-id')
    return saved ? Number(saved) : 1
  })
  const [showFamilyModal, setShowFamilyModal] = useState(false)

  // 2. Haptics & tactile feedback
  const [hapticsEnabled, setHapticsEnabled] = useState<boolean>(() => localStorage.getItem('aiota-haptics') !== 'false')

  // 3. Gestures (Swipe rooms & Long-press quick controls)
  const [deviceQuickControls, setDeviceQuickControls] = useState<Record<number, DeviceQuickControl>>(() => {
    try {
      const raw = localStorage.getItem('aiota-device-controls')
      return raw ? JSON.parse(raw) : {}
    } catch {
      return {}
    }
  })
  const [quickControlDevice, setQuickControlDevice] = useState<Device | null>(null)
  const [holdingDeviceId, setHoldingDeviceId] = useState<number | null>(null)
  const [roomSlideDir, setRoomSlideDir] = useState<'left' | 'right' | ''>('')
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null)
  const longPressTimerRef = useRef<number | null>(null)
  const longPressTriggeredRef = useRef(false)

  // 4. Customizable Home Screen Widgets
  const [widgets, setWidgets] = useState<HomeWidgetConfig[]>(() => loadHomeWidgets())

  // 5. Guided Onboarding Flow
  const [showOnboarding, setShowOnboarding] = useState(false)
  const onboardingCheckedRef = useRef(false)

  function triggerHaptic(pattern: number | number[] = 14) {
    if (!hapticsEnabled) return
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(pattern)
      } catch { }
    }
  }

  const activeMember = familyMembers.find((m) => m.id === activeMemberId && m.is_active) || familyMembers[0] || null
  const isAdmin = (activeMember?.role ?? 'admin') === 'admin'

  function requireAdmin(): boolean {
    if (isAdmin) return true
    triggerHaptic([12, 40, 12])
    setError(`Guest mode (${activeMember?.name || 'Guest'}): Switch to an Admin profile to modify configuration.`)
    return false
  }

  function handleSaveWidgets(next: HomeWidgetConfig[]) {
    setWidgets(next)
    localStorage.setItem('aiota-home-widgets', JSON.stringify(next))
  }

  function handleUpdateQuickControl(deviceId: number, patch: Partial<DeviceQuickControl>) {
    setDeviceQuickControls((prev) => {
      const next = {
        ...prev,
        [deviceId]: { ...prev[deviceId], ...patch },
      }
      localStorage.setItem('aiota-device-controls', JSON.stringify(next))
      return next
    })
  }

  function switchRoomByOffset(delta: -1 | 1) {
    if (rooms.length < 2) return
    const idx = rooms.findIndex((r) => r.id === selectedRoomId)
    if (idx === -1) return
    const nextIdx = (idx + delta + rooms.length) % rooms.length
    triggerHaptic(10)
    setRoomSlideDir(delta > 0 ? 'left' : 'right')
    setSelectedRoomId(rooms[nextIdx].id)
    window.setTimeout(() => setRoomSlideDir(''), 300)
  }

  async function refresh() {
    try {
      const [r, d, t, a, rul, scn, nds, usrs] = await Promise.all([
        api.rooms(),
        api.devices(),
        api.telemetry(),
        api.activities(),
        api.rules().catch(() => []),
        api.scenes().catch(() => []),
        api.nodes().catch(() => []),
        api.users().catch(() => []),
      ])
      setRooms(r)
      setDevices(d)
      if (d.length > 0 && d[0].ip_address) {
        const boardIp = d[0].ip_address
        setEsp32Ip((prev) => (!prev || prev === '192.168.1.11' || prev === '192.168.1.34' || prev === '192.168.1.8' ? boardIp : prev))
        localStorage.setItem('aiota-esp32-ip', boardIp)
      }
      if (r.length > 0) {
        setSelectedRoomId((prev) => (r.some((room) => room.id === prev) ? prev : r[0].id))
      }
      setTelemetry(t)
      setActivities(a)
      setRules(rul)
      setScenes(scn)
      setNodes(nds)
      if (usrs.length > 0) {
        setFamilyMembers(usrs)
      }
      if (!onboardingCheckedRef.current) {
        onboardingCheckedRef.current = true
        const done = localStorage.getItem('aiota-onboarded') === 'true'
        if (!done && (d.length === 0 || scn.length === 0)) {
          setShowOnboarding(true)
        }
      }
      setError('')
      if (d.length && !newRuleDevice) setNewRuleDevice(d[0].id)
    } catch {
      console.warn('Backend sync paused, retrying...')
    }
  }

  useEffect(() => {
    refresh()
    const id = setInterval(refresh, 20000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    try {
      const ws = new WebSocket(wsUrl)
      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data)
          if (data.type === 'relay') {
            // Update ONLY the target relay state immediately; never disrupt other relays
            setDevices((prev) =>
              prev.map((dev) => (dev.id === data.device_id ? { ...dev, is_on: data.is_on } : dev))
            )
            return
          }
          if (data.type === 'telemetry') {
            // Update telemetry readings without touching device switches
            setTelemetry((prev) => [...prev.slice(-49), data as Telemetry])
            return
          }
          if (data.type === 'automation' || data.type === 'scene') {
            setToastMsg(data.message)
            setTimeout(() => setToastMsg(''), 4000)
            refresh()
            return
          }
        } catch { }
      }
      return () => ws.close()
    } catch { }
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('aiota-theme', theme)
  }, [theme])

  useEffect(() => {
    localStorage.setItem('aiota-live-bg', String(liveBg))
  }, [liveBg])

  const activeRoom = rooms.find((r) => r.id === selectedRoomId) || rooms[0]
  const activeRoomNode = nodes.find((n) => n.room_name?.toLowerCase() === activeRoom?.name?.toLowerCase())

  // Prioritize physical ESP32 telemetry from active room or 'aiota-living'
  const livingTelemetry = telemetry.filter((t) => t.node_id === 'aiota-living')
  const latest = livingTelemetry.length > 0 ? livingTelemetry[livingTelemetry.length - 1] : telemetry[telemetry.length - 1]
  const rawMotion = activeRoomNode?.motion ?? Boolean(latest?.motion)
  const isOccupied = pirInverted ? !rawMotion : rawMotion

  // Calibrate & filter temperature and humidity against sensor saturation/board self-heating
  const rawTemp = activeRoomNode?.temperature ?? latest?.temperature
  const rawHum = activeRoomNode?.humidity ?? latest?.humidity
  const displayTemp = rawTemp != null
    ? Math.max(15, Math.min(50, Number((rawTemp + tempOffset).toFixed(1))))
    : 25.4
  const displayHum = rawHum != null
    ? Math.max(20, Math.min(95, Math.round(rawHum + humOffset)))
    : 52
  const activeCount = devices.filter((d) => d.is_on).length
  const onlineNodes = nodes.filter((n) => n.online).length

  // Live Power calculations
  const WATTAGE: Record<string, number> = { light: 15, fan: 65, ac: 1400, socket: 120 }
  const liveWatts = devices.reduce((sum, d) => (d.is_on ? sum + (WATTAGE[d.kind] || 30) : sum), 12)
  const todayKwh = latest?.energy_kwh ?? (liveWatts * 0.018)
  const estimatedCost = (todayKwh * 30 * 0.12).toFixed(2)

  const KIND_ORDER: Record<string, number> = { light: 0, fan: 1, ac: 2, socket: 3 }
  const filteredDevices = devices
    .filter((d) => d.room_id === selectedRoomId)
    .slice()
    .sort((a, b) => {
      const ka = KIND_ORDER[a.kind] ?? 9
      const kb = KIND_ORDER[b.kind] ?? 9
      return ka !== kb ? ka - kb : a.channel - b.channel
    })
  const activeInRoom = activeRoom && activeRoom.devices ? activeRoom.devices.filter((d) => d.is_on).length : 0

  const [currentTime, setCurrentTime] = useState(new Date())
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  const hr = currentTime.getHours()
  const greeting =
    hr >= 5 && hr < 12
      ? { title: 'Good morning', isNight: false, sub: 'Control and monitor your smart home' }
      : hr >= 12 && hr < 17
        ? { title: 'Good afternoon', isNight: false, sub: 'Control and monitor your smart home' }
        : { title: 'Good evening', isNight: true, sub: 'Control and monitor your smart home' }

  const dayName = currentTime.toLocaleDateString('en-US', { weekday: 'long' })
  const dateStr = currentTime.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  const timeStr = currentTime.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true })

  function handleSelectTab(newTab: Tab) {
    triggerHaptic(8)
    setTab(newTab)
  }

  // 1. Instant Optimistic Toggle (0ms visual latency) - Synced per room node
  async function toggle(d: Device, explicitState?: boolean) {
    triggerHaptic(16)
    const nextState = explicitState !== undefined ? explicitState : !d.is_on
    const normName = d.name.trim().toLowerCase()

    // Find all appliances sharing the exact same channel OR name in this particular room node
    const matchingPeerIds = devices
      .filter((item) =>
        (item.channel === d.channel || item.name.trim().toLowerCase() === normName) &&
        item.room_id === d.room_id &&
        item.node_id === d.node_id
      )
      .map((item) => item.id)

    // Instant update across all matching channels in this particular room
    setDevices((prev) =>
      prev.map((item) =>
        matchingPeerIds.includes(item.id) ? { ...item, is_on: nextState } : item
      )
    )

    try {
      await api.toggle(d.id, nextState)
    } catch {
      // Revert if API fails
      setDevices((prev) =>
        prev.map((item) =>
          matchingPeerIds.includes(item.id) ? { ...item, is_on: d.is_on } : item
        )
      )
      setError('Relay command failed')
    }
  }

  // 2. Room Master Toggle (Instant update)
  async function handleToggleRoom(roomId: number, isOn: boolean) {
    triggerHaptic([12, 24, 18])
    setDevices((prev) =>
      prev.map((item) => (item.room_id === roomId ? { ...item, is_on: isOn } : item))
    )
    setToastMsg(`Switched all devices in room ${isOn ? 'ON' : 'OFF'}`)
    setTimeout(() => setToastMsg(''), 2500)

    try {
      await api.toggleRoom(roomId, isOn)
    } catch {
      setError('Failed to switch all room devices')
      refresh()
    }
  }

  // 3. Scene Apply (Instant update)
  async function handleApplyScene(sceneId: number) {
    triggerHaptic([14, 28, 20])
    const scn = scenes.find((s) => s.id === sceneId)
    if (scn) {
      const actionMap = new Map(scn.actions.map((a) => [a.device_id, a.is_on]))
      setDevices((prev) =>
        prev.map((d) => (actionMap.has(d.id) ? { ...d, is_on: actionMap.get(d.id)! } : d))
      )
    }
    setToastMsg(`Scene activated: ${scn?.name || ''}`)
    setTimeout(() => setToastMsg(''), 2500)

    try {
      await api.applyScene(sceneId)
    } catch {
      setError('Failed to trigger scene')
      refresh()
    }
  }

  async function handleDeleteScene(sceneId: number, name: string) {
    if (!confirm(`Delete scene "${name}"?`)) return
    try {
      await api.deleteScene(sceneId)
      await refresh()
    } catch {
      setError('Failed to delete scene')
    }
  }

  // Scene Configuration (Add / Edit / Add-Remove Rooms)
  function openSceneModal(sceneToEdit?: Scene) {
    const acts: Record<number, { included: boolean; is_on: boolean }> = {}
    if (sceneToEdit) {
      setEditingScene(sceneToEdit)
      setSceneName(sceneToEdit.name)
      setSceneDesc(sceneToEdit.description)
      setSceneIcon(sceneToEdit.icon)
      const actionMap = new Map(sceneToEdit.actions.map((a) => [a.device_id, a.is_on]))
      devices.forEach((d) => {
        acts[d.id] = {
          included: actionMap.has(d.id),
          is_on: actionMap.has(d.id) ? actionMap.get(d.id)! : true,
        }
      })
    } else {
      setEditingScene(null)
      setSceneName('')
      setSceneDesc('')
      setSceneIcon('Sun')
      devices.forEach((d) => {
        acts[d.id] = { included: false, is_on: true }
      })
    }
    setSceneActions(acts)
    setShowAddScene(true)
  }

  // Quick toggle all devices in a room for the scene
  function toggleRoomInScene(roomId: number, include: boolean) {
    const roomDevs = devices.filter((d) => d.room_id === roomId)
    setSceneActions((prev) => {
      const updated = { ...prev }
      roomDevs.forEach((d) => {
        updated[d.id] = { included: include, is_on: updated[d.id]?.is_on ?? true }
      })
      return updated
    })
  }

  async function handleSaveScene() {
    if (!sceneName.trim()) return
    const actions = Object.entries(sceneActions)
      .filter(([_, state]) => state.included)
      .map(([devId, state]) => ({ device_id: Number(devId), is_on: state.is_on }))

    if (!actions.length) {
      setError('Select at least one device or room for this scene')
      return
    }

    try {
      if (editingScene) {
        // Delete old and recreate with new config
        await api.deleteScene(editingScene.id)
      }
      await api.createScene({
        name: sceneName.trim(),
        description: sceneDesc.trim() || 'Custom scene',
        icon: sceneIcon,
        actions,
      })
      setShowAddScene(false)
      setToastMsg(`Saved scene "${sceneName}"`)
      setTimeout(() => setToastMsg(''), 2500)
      await refresh()
    } catch {
      setError('Failed to save scene')
    }
  }

  // Device Management
  function openAddDevice(roomId?: number) {
    if (!requireAdmin()) return
    triggerHaptic(10)
    setEditingDevice(null)
    setDevName('')
    setDevKind('light')
    setDevChannel(1)
    const targetRoomId = roomId || selectedRoomId || rooms[0]?.id || 1
    setDevRoomId(targetRoomId)
    setDevNodeId('aiota-living')
    setDevIp(devices.find(d => d.ip_address)?.ip_address || '192.168.1.32')
    setShowDeviceModal(true)
  }

  function openEditDevice(d: Device) {
    if (!requireAdmin()) return
    triggerHaptic(10)
    setEditingDevice(d)
    setDevName(d.name)
    setDevKind(d.kind)
    setDevChannel(d.channel)
    setDevRoomId(d.room_id ?? null)
    setDevNodeId(d.node_id)
    setDevIp(d.ip_address || '')
    setShowDeviceModal(true)
  }

  async function handleSaveDevice() {
    if (!devName.trim()) return
    try {
      const payload = {
        name: devName.trim(),
        kind: devKind,
        channel: Number(devChannel),
        node_id: devNodeId,
        room_id: devRoomId ? Number(devRoomId) : null,
        ip_address: devIp.trim() || null,
      }
      if (editingDevice) {
        await api.updateDevice(editingDevice.id, payload)
        setToastMsg(`Updated "${devName}"`)
      } else {
        await api.createDevice(payload)
        setToastMsg(`Added "${devName}"`)
      }
      setTimeout(() => setToastMsg(''), 2500)
      setShowDeviceModal(false)
      await refresh()
    } catch {
      setError('Failed to save device')
    }
  }

  async function handleDeleteDevice(deviceId: number, name: string) {
    if (!confirm(`Delete device "${name}"?`)) return
    try {
      await api.deleteDevice(deviceId)
      setShowDeviceModal(false)
      await refresh()
    } catch {
      setError('Failed to delete device')
    }
  }

  async function handleDeleteRoom(roomId: number, name: string) {
    if (!confirm(`Remove room "${name}"?`)) return
    try {
      await api.deleteRoom(roomId)
      if (selectedRoomId === roomId) {
        const remaining = rooms.filter((r) => r.id !== roomId)
        if (remaining.length) setSelectedRoomId(remaining[0].id)
      }
      setToastMsg(`Removed room "${name}"`)
      setTimeout(() => setToastMsg(''), 2500)
      await refresh()
    } catch {
      setError(`Failed to remove room "${name}"`)
    }
  }

  async function handleCreateRoom() {
    if (!roomName.trim()) return
    try {
      await api.createRoom(roomName.trim())
      setToastMsg(`Created room "${roomName.trim()}"`)
      setRoomName('')
      setTimeout(() => setToastMsg(''), 2500)
      await refresh()
    } catch {
      setError('Could not create room')
    }
  }

  async function handleToggleRule(ruleId: number) {
    try {
      await api.toggleRule(ruleId)
      await refresh()
    } catch {
      setError('Failed to toggle rule')
    }
  }

  async function handleDeleteRule(ruleId: number) {
    try {
      await api.deleteRule(ruleId)
      await refresh()
    } catch {
      setError('Failed to delete rule')
    }
  }

  async function handleCreateRule() {
    if (!newRuleName.trim() || !newRuleDevice) return
    try {
      await api.createRule({
        name: newRuleName.trim(),
        sensor: newRuleSensor,
        operator: newRuleOp,
        threshold_value: parseFloat(newRuleThreshold) || 0,
        target_device_id: newRuleDevice,
        action: newRuleAction,
        is_enabled: true,
      })
      setShowAddRule(false)
      setNewRuleName('')
      await refresh()
    } catch {
      setError('Failed to create rule')
    }
  }

  // Wi-Fi & Host settings functions
  async function testHostConnectionTarget(targetUrl?: string) {
    const start = performance.now()
    const target = (targetUrl || apiHostInput).trim().replace(/\/+$/, '')
    try {
      const res = await fetch(`${target}/api/health`)
      const elapsed = Math.round(performance.now() - start)
      if (res.ok) {
        setPingLatency(`${elapsed} ms · Operational`)
        localStorage.setItem('aiota-backend-url', target)
        setToastMsg(`Connected to backend (${elapsed} ms)`)
        await refresh()
      } else {
        setPingLatency('Error')
      }
    } catch {
      setPingLatency('Offline')
      setError(`Cannot reach ${target}`)
    }
  }

  async function testHostConnection() {
    return testHostConnectionTarget()
  }

  async function handleApplyEsp32Ip() {
    if (!esp32Ip.trim()) return
    try {
      await api.setBoardIp(esp32Ip.trim())
      localStorage.setItem('aiota-esp32-ip', esp32Ip.trim())
      setToastMsg(`ESP32 hardware IP set to ${esp32Ip.trim()} across all relays`)
      setTimeout(() => setToastMsg(''), 3000)
      await refresh()
    } catch {
      setError('Failed to update ESP32 IP address')
    }
  }

  async function handleTestEsp32() {
    if (!esp32Ip.trim()) return
    setIsTestingEsp32(true)
    setEsp32Status(null)
    try {
      const res = await api.pingBoard(esp32Ip.trim())
      if (res.online) {
        const activeIp = res.ip_address || esp32Ip.trim()
        if (res.ip_address && res.ip_address !== esp32Ip.trim()) {
          setEsp32Ip(res.ip_address)
          localStorage.setItem('aiota-esp32-ip', res.ip_address)
        }
        setEsp32Status(`Connected: Waveshare ESP32-S3 6CH (Active on ${activeIp})`)
        setToastMsg(`Waveshare ESP32-S3 reached at ${activeIp}`)
        await refresh()
      } else {
        setEsp32Status(`Unreachable: ${res.error || 'Connection failed'}`)
        setError(`Could not reach ESP32 at ${esp32Ip.trim()}`)
      }
    } catch {
      setEsp32Status('Unreachable: Failed to connect')
      setError(`Cannot reach ESP32 at ${esp32Ip.trim()}`)
    } finally {
      setIsTestingEsp32(false)
    }
  }

  function handleConnectWifi() {
    setWifiStatus(`Connecting to ${wifiSsid}...`)
    setTimeout(() => {
      setWifiStatus(`Connected to ${wifiSsid} (IP: 192.168.1.10)`)
      setToastMsg(`Wi-Fi connected to ${wifiSsid}`)
    }, 1500)
  }

  return (
    <div className={`mobile-app ${liveBg ? 'has-live-bg' : ''}`}>
      {/* 3D Live Smart Home & Office Wallpaper */}
      {/* Real-Time Interactive 3D WebGL Smart Home & Office Environment */}
      {liveBg && (
        <div className="live-wallpaper-container">
          <Live3DHomeBackground theme={theme} devices={devices} rooms={rooms} />
          <div className="live-wallpaper-overlay" />
        </div>
      )}

      {/* Top Header */}
      <header className="mobile-header">
        <div className="header-inner">
          <div className="mobile-top-bar">
            <div className="brand-badge">
              <img
                src={aiotaLogo}
                alt="AIOTA Logo"
                className="brand-logo-img"
              />
              <div className="brand-text">
                <span className="brand-smart-home">SMART HOME</span>
              </div>
            </div>
            <div className="top-icons">
              <button
                className="user-profile-pill"
                title="Switch family profile or invite temporary guest"
                onClick={() => {
                  triggerHaptic(10)
                  setShowFamilyModal(true)
                }}
              >
                <Users size={13} color="var(--accent-light)" />
                <span>{activeMember?.name || 'Home Owner'}</span>
                <span className={`role-chip ${isAdmin ? 'admin' : 'guest'}`}>
                  {isAdmin ? 'Admin' : 'Guest'}
                </span>
              </button>
              <button
                className="icon-pill-btn"
                title="Launch Guided Onboarding Setup"
                onClick={() => {
                  triggerHaptic(10)
                  setShowOnboarding(true)
                }}
              >
                <Sparkles size={16} color="var(--accent-light)" />
              </button>
              <button
                className={`icon-pill-btn ${liveBg ? 'active' : ''}`}
                title={liveBg ? '3D Live Wallpaper Active (Click to toggle)' : 'Enable 3D Live Wallpaper'}
                onClick={() => {
                  triggerHaptic(10)
                  const next = !liveBg
                  setLiveBg(next)
                  setToastMsg(next ? '3D Live Background Enabled' : 'Standard Background Enabled')
                  setTimeout(() => setToastMsg(''), 2500)
                }}
              >
                <Layers size={17} color={liveBg ? 'var(--accent)' : 'inherit'} />
              </button>
              <button
                className="icon-pill-btn"
                title="Toggle theme"
                onClick={() => {
                  triggerHaptic(10)
                  setTheme(theme === 'dark' ? 'light' : 'dark')
                }}
              >
                {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
              </button>
              {isAdmin && (
                <button className="icon-pill-btn" title="Add device" onClick={() => openAddDevice()}>
                  <Plus size={17} />
                </button>
              )}
            </div>
          </div>

          <div className="user-greeting">
            <div className="greeting-text">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <h2>{greeting.title}</h2>
                <span className={`greeting-icon ${greeting.isNight ? 'is-moon' : 'is-sun'}`}>
                  {greeting.isNight ? <Moon size={20} /> : <Sun size={20} />}
                </span>
              </div>
              <div className="greeting-datetime">
                <span className="datetime-day">{dayName}</span>
                <span className="datetime-sep">·</span>
                <span className="datetime-date">{dateStr}</span>
                <span className="datetime-sep">·</span>
                <span className="datetime-time">{timeStr}</span>
              </div>
              <p>{greeting.sub} · {activeCount} of {devices.length} appliances active</p>
            </div>
            <div className="node-pulse-badge">
              <span className="node-pulse-dot" />
              <span>{onlineNodes || 3} Nodes Live</span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content Area (Expands to Fullscreen on Laptop) */}
      <div className="app-content-wrapper">
        {/* Alerts & Toasts */}
        {error && (
          <div className="mobile-alert error">
            <CircleHelp size={16} />
            <span>{error}</span>
            <button style={{ marginLeft: 'auto' }} onClick={() => setError('')}><X size={14} /></button>
          </div>
        )}

        {toastMsg && (
          <div className="mobile-alert info">
            <Zap size={16} />
            <span>{toastMsg}</span>
            <button style={{ marginLeft: 'auto' }} onClick={() => setToastMsg('')}><X size={14} /></button>
          </div>
        )}

        {/* 1. HOME TAB */}
        {tab === 'home' && (
          <>
            {/* 1. Customizable Home Screen Widgets */}
            <HomeWidgets
              widgets={widgets}
              onSaveWidgets={handleSaveWidgets}
              displayTemp={displayTemp}
              displayHum={displayHum}
              aqi={latest?.air_quality != null ? Math.round(latest.air_quality) : 32}
              liveWatts={liveWatts}
              todayKwh={todayKwh}
              isOccupied={isOccupied}
              securityArmed={isArmed}
              onToggleSecurityArmed={() => {
                const next = !isArmed
                setIsArmed(next)
                setToastMsg(`Home Security ${next ? 'Armed' : 'Disarmed'}`)
                setTimeout(() => setToastMsg(''), 2500)
              }}
              canAdmin={isAdmin}
              onlineNodes={onlineNodes}
              onHaptic={() => triggerHaptic(12)}
            />

            {/* 2. Room Navigation Pills */}
            <div className="room-filter-bar" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', gap: 8, overflowX: 'auto' }}>
                {rooms.map((r) => (
                  <button
                    key={r.id}
                    className={`room-pill ${selectedRoomId === r.id ? 'active' : ''}`}
                    onClick={() => {
                      triggerHaptic(8)
                      setSelectedRoomId(r.id)
                    }}
                  >
                    {r.name}
                  </button>
                ))}
              </div>
              {isAdmin && (
                <button
                  className="room-pill configure-pill"
                  onClick={() => {
                    triggerHaptic(10)
                    setShowRoomConfig(true)
                  }}
                  title="Configure rooms (Add / Delete)"
                >
                  <Sliders size={13} style={{ marginRight: 6 }} />
                  Configure Rooms
                </button>
              )}
            </div>

            {/* Swipe-enabled Room Workspace (Swipe left/right to switch rooms) */}
            <div
              className={`room-swipe-area ${roomSlideDir === 'left' ? 'room-slide-left' : roomSlideDir === 'right' ? 'room-slide-right' : ''}`}
              onTouchStart={(e) => {
                if (e.touches.length === 1) {
                  swipeStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
                }
              }}
              onTouchEnd={(e) => {
                if (!swipeStartRef.current || e.changedTouches.length === 0) return
                const dx = e.changedTouches[0].clientX - swipeStartRef.current.x
                const dy = e.changedTouches[0].clientY - swipeStartRef.current.y
                swipeStartRef.current = null
                if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.35) {
                  switchRoomByOffset(dx < 0 ? 1 : -1)
                }
              }}
            >

            {/* 3. Paired Room Master Switch & Live PIR Motion Row */}
            <div className="home-status-pair">
              {activeRoom && (
                <div className="room-master-card">
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <h4 style={{ margin: 0 }}>{activeRoom.name}</h4>
                      {activeInRoom > 0 && (
                        <span className="node-pulse-badge" style={{ fontSize: 10, padding: '2px 7px' }}>
                          {activeInRoom} Active
                        </span>
                      )}
                    </div>
                    <p style={{ margin: '3px 0 0' }}>{activeRoom.devices.length} channels configured</p>
                  </div>
                  <div className="master-switch-btns">
                    <button className="master-chip on" onClick={() => handleToggleRoom(activeRoom.id, true)}>
                      ALL ON
                    </button>
                    <button className="master-chip off" onClick={() => handleToggleRoom(activeRoom.id, false)}>
                      ALL OFF
                    </button>
                  </div>
                </div>
              )}

              <div className={`pir-motion-banner ${isOccupied ? 'occupied' : 'vacant'}`}>
                <div className="pir-banner-left">
                  <div className="pir-icon-box">
                    {isOccupied ? <Users size={16} /> : <UserCheck size={16} />}
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span className="pir-banner-title">PIR MOTION</span>
                      <span className={`pir-status-chip ${isOccupied ? 'chip-occupied' : 'chip-vacant'}`}>
                        <span className="pir-pulse-dot" />
                        {isOccupied ? 'Occupied' : 'Clear'}
                      </span>
                      <button
                        className="master-chip"
                        style={{ fontSize: 9, padding: '2px 7px', height: 'auto', borderRadius: 6, cursor: 'pointer' }}
                        onClick={() => {
                          const nv = !pirInverted
                          setPirInverted(nv)
                          localStorage.setItem('aiota-pir-inverted', String(nv))
                          setToastMsg(`PIR logic set to ${nv ? 'Active-LOW (Inverted)' : 'Active-HIGH (Standard)'}`)
                        }}
                      >
                        {pirInverted ? 'Inverted' : 'Standard'}
                      </button>
                    </div>
                    <span className="pir-banner-sub">
                      {isOccupied
                        ? 'Motion detected · Space occupied'
                        : 'No motion · Space is clear'}
                    </span>
                  </div>
                </div>
                <div className="pir-banner-right">
                  <span className="pir-node-tag">GPIO 4</span>
                </div>
              </div>
            </div>

            {/* Native Responsive Device Grid (Fullscreen Laptop / 2-Col Mobile) */}
            <div className="app-section">
              <div className="section-head-row">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <h3 style={{ margin: 0 }}>Appliances ({filteredDevices.length})</h3>
                  <span className="gesture-hint-pill" title="Swipe horizontally to change rooms; Hold any tile for quick controls">
                    <Hand size={11} /> Swipe rooms · Hold tile
                  </span>
                  <button
                    onClick={() => handleSelectTab('settings')}
                    style={{
                      background: 'rgba(99, 102, 241, 0.12)',
                      border: '1px solid rgba(99, 102, 241, 0.25)',
                      color: 'var(--accent)',
                      borderRadius: 12,
                      padding: '2px 8px',
                      fontSize: 10,
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                    title="Click to view or set physical ESP32 IP address in Settings"
                  >
                    <Cpu size={11} />
                    ESP32: {devices[0]?.ip_address || 'Not Set'}
                  </button>
                </div>
                {isAdmin && (
                  <button className="section-action-link" onClick={() => openAddDevice()}>
                    + Add Appliance
                  </button>
                )}
              </div>

              <div className="device-grid-2col">
                {filteredDevices.map((d) => {
                  const Icon = iconFor(d.kind)
                  const isLighting = d.kind === 'light'
                  const isFan = d.kind === 'fan'
                  const isAc = d.kind === 'ac'
                  const ctrl = deviceQuickControls[d.id] || {}

                  const startHold = () => {
                    longPressTriggeredRef.current = false
                    setHoldingDeviceId(d.id)
                    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current)
                    longPressTimerRef.current = window.setTimeout(() => {
                      longPressTriggeredRef.current = true
                      setHoldingDeviceId(null)
                      triggerHaptic([14, 24, 14])
                      setQuickControlDevice(d)
                    }, 460)
                  }

                  const cancelHold = () => {
                    if (longPressTimerRef.current) {
                      window.clearTimeout(longPressTimerRef.current)
                      longPressTimerRef.current = null
                    }
                    setHoldingDeviceId(null)
                  }

                  return (
                    <div
                      key={d.id}
                      className={`device-tile ${d.is_on ? 'is-on' : ''} ${holdingDeviceId === d.id ? 'tile-holding' : ''} ${isLighting ? 'kind-light' : isFan ? 'kind-fan' : isAc ? 'kind-ac' : 'kind-socket'}`}
                      onMouseDown={startHold}
                      onMouseUp={cancelHold}
                      onMouseLeave={cancelHold}
                      onTouchStart={startHold}
                      onTouchMove={cancelHold}
                      onTouchEnd={cancelHold}
                      onContextMenu={(e) => {
                        e.preventDefault()
                        cancelHold()
                        triggerHaptic(14)
                        setQuickControlDevice(d)
                      }}
                      onClick={() => {
                        if (longPressTriggeredRef.current) {
                          longPressTriggeredRef.current = false
                          return
                        }
                        toggle(d)
                      }}
                    >
                      <div className="tile-top">
                        <div className="tile-icon-bubble">
                          <Icon size={18} color={isLighting && d.is_on && ctrl.color ? ctrl.color : undefined} />
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <button
                            className="icon-pill-btn tile-edit-btn"
                            title="Quick controls (or long-press tile)"
                            onClick={(e) => {
                              e.stopPropagation()
                              triggerHaptic(10)
                              setQuickControlDevice(d)
                            }}
                          >
                            <Sliders size={11} />
                          </button>
                          {isAdmin && (
                            <button
                              className="icon-pill-btn tile-edit-btn"
                              title="Edit appliance settings"
                              onClick={(e) => {
                                e.stopPropagation()
                                openEditDevice(d)
                              }}
                            >
                              <Edit2 size={11} />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="tile-details">
                        <b>{d.name}</b>
                        {(() => {
                          const sameChannelPeers = devices.filter(
                            (p) =>
                              p.channel === d.channel &&
                              p.room_id === d.room_id &&
                              p.node_id === d.node_id &&
                              p.id !== d.id
                          )
                          return (
                            <span>
                              CH{d.channel}
                              {sameChannelPeers.length > 0 ? ' · Synced' : ''}
                              {' · '}{WATTAGE[d.kind] || 30}W
                            </span>
                          )
                        })()}
                        {(isLighting || isFan || isAc || ctrl.mode) && (
                          <div className="tile-quick-badges">
                            {isLighting && (
                              <span className="tile-meta-chip">
                                <span className="tile-color-dot" style={{ background: ctrl.color || '#fde68a' }} />
                                {ctrl.brightness ?? 85}%
                              </span>
                            )}
                            {isFan && (
                              <span className="tile-meta-chip">Spd {ctrl.speed ?? 2}</span>
                            )}
                            {isAc && (
                              <span className="tile-meta-chip">{ctrl.targetTemp ?? 23}°C · {ctrl.mode || 'Cool'}</span>
                            )}
                            {!isLighting && !isFan && !isAc && ctrl.mode && (
                              <span className="tile-meta-chip">{ctrl.mode}</span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="tile-footer">
                        <span className="status-label">{d.is_on ? 'ON' : 'OFF'}</span>
                        <div className={`mobile-toggle ${d.is_on ? 'on' : ''}`}>
                          <span />
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
            </div>

            {/* Quick Scenes with Configure Button */}
            <div className="app-section" style={{ paddingTop: 0 }}>
              <div className="section-head-row">
                <h3 style={{ margin: 0 }}>Quick Scenes</h3>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button className="section-action-link" onClick={() => openSceneModal()}>
                    + New Scene
                  </button>
                </div>
              </div>
              <div className="scenes-scroll">
                {scenes.map((s) => {
                  const SIcon = sceneIconFor(s.icon)
                  return (
                    <div key={s.id} className="mobile-scene-card">
                      <div className="scene-card-top">
                        <div className="scene-icon-bubble">
                          <SIcon size={16} />
                        </div>
                        <button
                          className="icon-pill-btn"
                          style={{ width: 24, height: 24 }}
                          title="Configure scene rooms & actions"
                          onClick={() => openSceneModal(s)}
                        >
                          <Sliders size={11} />
                        </button>
                      </div>
                      <div onClick={() => handleApplyScene(s.id)} style={{ cursor: 'pointer' }}>
                        <b>{s.name}</b>
                        <span>{s.actions.length} channels configured</span>
                      </div>
                      <button
                        className="master-chip on"
                        style={{ marginTop: 6, width: '100%', padding: '4px 0', fontSize: 11 }}
                        onClick={() => handleApplyScene(s.id)}
                      >
                        ACTIVATE
                      </button>
                    </div>
                  )
                })}
              </div>
            </div>
          </>
        )}

        {/* 2. AUTOMATION TAB */}
        {tab === 'automation' && (
          <div className="app-section">
            {/* Live Environmental Telemetry Graphs */}
            <LiveEnvironmentGraphs
              telemetry={telemetry}
              currentTemp={displayTemp}
              currentHum={displayHum}
              currentAir={latest?.air_quality != null ? latest.air_quality : 32}
              tempOffset={tempOffset}
              humOffset={humOffset}
            />

            {/* Smart Automation Rules */}
            <div className="section-head-row" style={{ marginTop: 18 }}>
              <h3>Smart Automation Rules ({rules.length})</h3>
              <button className="section-action-link" onClick={() => setShowAddRule(true)}>
                + New Rule
              </button>
            </div>

            <div style={{ display: 'grid', gap: 10 }}>
              {rules.map((rule) => (
                <div key={rule.id} className="room-master-card" style={{ marginBottom: 0 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <h4 style={{ margin: 0 }}>{rule.name}</h4>
                      <span
                        className="node-pulse-badge"
                        style={{
                          fontSize: 10,
                          padding: '2px 8px',
                          color: rule.is_enabled ? 'var(--green)' : 'var(--muted)',
                          borderColor: rule.is_enabled ? 'rgba(16,185,129,0.3)' : 'var(--line)',
                        }}
                      >
                        {rule.is_enabled ? 'ENABLED' : 'PAUSED'}
                      </span>
                    </div>
                    <p style={{ margin: '4px 0 0' }}>
                      If <b>{rule.sensor}</b> {rule.operator} <b>{rule.threshold_value}</b> →{' '}
                      <b>{rule.action === 'turn_on' ? 'Turn ON' : 'Turn OFF'}</b>{' '}
                      {rule.target_device?.name || `Device #${rule.target_device_id}`}
                    </p>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div
                      className={`mobile-toggle ${rule.is_enabled ? 'on' : ''}`}
                      onClick={() => handleToggleRule(rule.id)}
                      title={rule.is_enabled ? 'Pause rule' : 'Enable rule'}
                    >
                      <span />
                    </div>
                    <button
                      className="icon-pill-btn"
                      style={{ color: 'var(--red)', width: 32, height: 32 }}
                      title="Delete rule"
                      onClick={() => handleDeleteRule(rule.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
              {rules.length === 0 && (
                <div className="room-master-card" style={{ justifyContent: 'center', color: 'var(--muted)', fontSize: 12 }}>
                  No automation rules configured yet. Tap "+ New Rule" to automate appliances by temperature, humidity, AQI, or PIR motion.
                </div>
              )}
            </div>
          </div>
        )}

        {/* 3. ENERGY TAB */}
        {tab === 'energy' && (
          <div className="app-section">
            <div className="section-head-row">
              <h3>Live Energy Meter</h3>
            </div>

            <LiveEnergyMeter
              liveWatts={liveWatts}
              todayKwh={todayKwh}
              estimatedCost={estimatedCost}
              devices={devices}
              rooms={rooms}
              wattageMap={WATTAGE}
            />
          </div>
        )}

        {/* 5. SETTINGS TAB (Organized 2-Column Dashboard Grid) */}
        {tab === 'settings' && (
          <div className="app-section">
            <div className="section-head-row">
              <h3>System Settings & Network</h3>
            </div>

            <h4 style={{ margin: '10px 0 8px', fontSize: 12, color: 'var(--muted)', letterSpacing: 0.6 }}>
              APPEARANCE & HARDWARE
            </h4>
            <div className="settings-grid">
              {/* 3D Live Background Wallpaper Setting */}
              <div className="room-master-card" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div style={{ width: 42, height: 42, borderRadius: 10, background: 'linear-gradient(135deg, #6366f1, #06b6d4)', display: 'grid', placeItems: 'center', color: '#fff', flexShrink: 0, boxShadow: '0 4px 12px rgba(99,102,241,0.3)' }}>
                      <Layers size={20} />
                    </div>
                    <div>
                      <h4 style={{ fontSize: 14, margin: 0 }}>3D Live Office Background</h4>
                      <p style={{ margin: '2px 0 0', fontSize: 11, color: 'var(--muted)' }}>
                        Conference Room, Hall & Development Area in real-time WebGL
                      </p>
                    </div>
                  </div>
                  <button
                    className={`master-chip ${liveBg ? 'on' : 'off'}`}
                    style={{ minWidth: 68 }}
                    onClick={() => {
                      const next = !liveBg
                      setLiveBg(next)
                      setToastMsg(next ? '3D Live WebGL Background Enabled' : 'Standard Background Enabled')
                      setTimeout(() => setToastMsg(''), 2500)
                    }}
                  >
                    {liveBg ? 'ACTIVE' : 'OFF'}
                  </button>
                </div>
              </div>

              {/* Multi-User Family & Guest Access */}
              <div className="room-master-card" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div style={{ width: 42, height: 42, borderRadius: 10, background: 'linear-gradient(135deg, #4f46e5, #8b5cf6)', display: 'grid', placeItems: 'center', color: '#fff', flexShrink: 0 }}>
                      <Users size={20} />
                    </div>
                    <div>
                      <h4 style={{ fontSize: 14, margin: 0 }}>Multi-User Family & Guests</h4>
                      <p style={{ margin: '2px 0 0', fontSize: 11, color: 'var(--muted)' }}>
                        Active: <b>{activeMember?.name || 'Home Owner'}</b> ({isAdmin ? 'Admin' : 'Guest'}) · {familyMembers.length} profiles
                      </p>
                    </div>
                  </div>
                  <button
                    className="master-chip on"
                    style={{ minWidth: 82 }}
                    onClick={() => {
                      triggerHaptic(10)
                      setShowFamilyModal(true)
                    }}
                  >
                    Manage
                  </button>
                </div>
              </div>

              {/* Haptics & Guided Onboarding */}
              <div className="room-master-card" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div style={{ width: 42, height: 42, borderRadius: 10, background: 'linear-gradient(135deg, #10b981, #06b6d4)', display: 'grid', placeItems: 'center', color: '#fff', flexShrink: 0 }}>
                      <Vibrate size={20} />
                    </div>
                    <div>
                      <h4 style={{ fontSize: 14, margin: 0 }}>Haptics & Setup Guide</h4>
                      <p style={{ margin: '2px 0 0', fontSize: 11, color: 'var(--muted)' }}>
                        Tactile vibration on switches & guided onboarding
                      </p>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      className={`master-chip ${hapticsEnabled ? 'on' : 'off'}`}
                      onClick={() => {
                        const next = !hapticsEnabled
                        setHapticsEnabled(next)
                        localStorage.setItem('aiota-haptics', String(next))
                        if (next && typeof navigator !== 'undefined' && navigator.vibrate) {
                          try { navigator.vibrate(18) } catch { }
                        }
                        setToastMsg(`Haptics ${next ? 'Enabled' : 'Muted'}`)
                        setTimeout(() => setToastMsg(''), 2200)
                      }}
                    >
                      {hapticsEnabled ? 'Haptics ON' : 'Muted'}
                    </button>
                    <button
                      className="master-chip"
                      onClick={() => {
                        triggerHaptic(10)
                        setShowOnboarding(true)
                      }}
                    >
                      Guide
                    </button>
                  </div>
                </div>
              </div>

              {/* ESP32 Hardware Relays Board Configuration */}
              <div className="room-master-card" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <div>
                    <h4 style={{ margin: 0, fontSize: 14 }}>ESP32-S3 Relay Hardware IP</h4>
                    <p style={{ margin: '2px 0 0', fontSize: 11, color: 'var(--muted)' }}>
                      Active board: <strong>{devices[0]?.ip_address || '192.168.1.22'}</strong>
                    </p>
                  </div>
                  {esp32Status && (
                    <span
                      className="node-pulse-badge"
                      style={{
                        fontSize: 10,
                        padding: '3px 8px',
                        color: esp32Status.includes('Connected') ? 'var(--green)' : 'var(--red)',
                        borderColor: esp32Status.includes('Connected') ? 'rgba(34,197,94,0.3)' : 'rgba(239,68,68,0.3)',
                      }}
                    >
                      {esp32Status}
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    className="sheet-input"
                    style={{ marginBottom: 0, flex: '1 1 140px' }}
                    value={esp32Ip}
                    onChange={(e) => setEsp32Ip(e.target.value)}
                    placeholder="e.g. 192.168.1.22"
                  />
                  <button
                    className="btn-secondary"
                    style={{ padding: '8px 12px', whiteSpace: 'nowrap' }}
                    onClick={handleTestEsp32}
                    disabled={isTestingEsp32}
                  >
                    <RefreshCw size={14} style={{ marginRight: 5 }} />
                    {isTestingEsp32 ? 'Testing…' : 'Test'}
                  </button>
                  <button
                    className="btn-primary"
                    style={{ padding: '8px 14px', whiteSpace: 'nowrap' }}
                    onClick={handleApplyEsp32Ip}
                  >
                    Apply
                  </button>
                </div>
              </div>
            </div>

            <h4 style={{ margin: '18px 0 8px', fontSize: 12, color: 'var(--muted)', letterSpacing: 0.6 }}>
              NETWORK & SERVER CONNECTIVITY
            </h4>
            <div className="settings-grid">
              {/* Wi-Fi Connection Manager */}
              <div className="room-master-card" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Wifi size={18} color="var(--accent-light)" />
                    <div>
                      <h4 style={{ fontSize: 13 }}>Wi-Fi Connection Manager</h4>
                      <p style={{ color: 'var(--green)' }}>{wifiStatus}</p>
                    </div>
                  </div>
                  <span className="node-pulse-badge">
                    <span className="node-pulse-dot" /> LIVE
                  </span>
                </div>

                <div style={{ borderTop: '1px solid var(--line)', paddingTop: 10 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 8, marginBottom: 8 }}>
                    <input
                      className="sheet-input"
                      style={{ marginBottom: 0 }}
                      value={wifiSsid}
                      onChange={(e) => setWifiSsid(e.target.value)}
                      placeholder="Wi-Fi SSID"
                    />
                    <input
                      className="sheet-input"
                      style={{ marginBottom: 0 }}
                      type="password"
                      value={wifiPassword}
                      onChange={(e) => setWifiPassword(e.target.value)}
                      placeholder="Password"
                    />
                  </div>
                  <button
                    className="btn-primary"
                    style={{ width: '100%', padding: '9px 14px' }}
                    onClick={handleConnectWifi}
                  >
                    <Wifi size={14} style={{ marginRight: 6 }} /> Connect to Network
                  </button>
                </div>
              </div>

              {/* Localhost / Server Host Manager */}
              <div className="room-master-card" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Globe size={18} color="var(--accent-light)" />
                    <div>
                      <h4 style={{ fontSize: 13 }}>Server & Tunnel Host</h4>
                      <p>Local or remote Cloudflare backend URL</p>
                    </div>
                  </div>
                  {pingLatency && (
                    <span className="node-pulse-badge" style={{ color: pingLatency.includes('ms') ? 'var(--green)' : 'var(--red)' }}>
                      {pingLatency}
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    className="sheet-input"
                    style={{ marginBottom: 0, flex: 1 }}
                    value={apiHostInput}
                    onChange={(e) => setApiHostInput(e.target.value)}
                    placeholder="e.g. http://192.168.1.11:5173"
                  />
                  <button
                    className="btn-secondary"
                    style={{ padding: '8px 14px', whiteSpace: 'nowrap' }}
                    onClick={testHostConnection}
                  >
                    <RefreshCw size={14} style={{ marginRight: 6 }} /> Test Ping
                  </button>
                </div>
                {apiHostInput !== DEFAULT_REMOTE_BACKEND && (
                  <div>
                    <button
                      className="master-chip on"
                      style={{ fontSize: 11, padding: '5px 12px', height: 'auto', borderRadius: 8 }}
                      onClick={() => {
                        setApiHostInput(DEFAULT_REMOTE_BACKEND)
                        localStorage.setItem('aiota-backend-url', DEFAULT_REMOTE_BACKEND)
                        testHostConnectionTarget(DEFAULT_REMOTE_BACKEND)
                      }}
                    >
                      Use Active Live Tunnel
                    </button>
                  </div>
                )}
              </div>
            </div>

            <h4 style={{ margin: '18px 0 8px', fontSize: 12, color: 'var(--muted)', letterSpacing: 0.6 }}>
              SENSORS & CALIBRATION
            </h4>
            <div className="settings-grid">
              {/* Sensor Calibration & Accuracy Tuning */}
              <div className="room-master-card" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 12 }}>
                <div>
                  <h4 style={{ margin: 0 }}>Temperature & Humidity Calibration</h4>
                  <p style={{ margin: '3px 0 0' }}>Compensate for PCB heat or sensor variation</p>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                      <small style={{ color: 'var(--muted)', fontSize: 10, fontWeight: 700 }}>Temp Offset</small>
                      <b style={{ color: 'var(--orange)', fontSize: 11 }}>{tempOffset > 0 ? `+${tempOffset}` : tempOffset}°C</b>
                    </div>
                    <input
                      type="range"
                      min="-6.0"
                      max="6.0"
                      step="0.5"
                      value={tempOffset}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value)
                        setTempOffset(v)
                        localStorage.setItem('aiota-temp-offset', String(v))
                      }}
                      style={{ width: '100%', accentColor: 'var(--orange)' }}
                    />
                  </div>

                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                      <small style={{ color: 'var(--muted)', fontSize: 10, fontWeight: 700 }}>Humidity Offset</small>
                      <b style={{ color: 'var(--cyan)', fontSize: 11 }}>{humOffset > 0 ? `+${humOffset}` : humOffset}%</b>
                    </div>
                    <input
                      type="range"
                      min="-25"
                      max="25"
                      step="1"
                      value={humOffset}
                      onChange={(e) => {
                        const v = parseInt(e.target.value, 10)
                        setHumOffset(v)
                        localStorage.setItem('aiota-hum-offset', String(v))
                      }}
                      style={{ width: '100%', accentColor: 'var(--cyan)' }}
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    className="btn-secondary"
                    style={{ fontSize: 11, padding: '6px 12px' }}
                    onClick={() => {
                      setTempOffset(-1.5)
                      setHumOffset(0)
                      localStorage.setItem('aiota-temp-offset', '-1.5')
                      localStorage.setItem('aiota-hum-offset', '0')
                      setToastMsg('Reset sensor calibration to default (-1.5°C PCB offset)')
                    }}
                  >
                    Reset Calibration
                  </button>
                </div>
              </div>

              {/* PIR Motion Sensor Wiring & Mode */}
              <div className="room-master-card" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <h4 style={{ margin: 0, fontSize: 14 }}>PIR Motion Sensor (GPIO 4)</h4>
                    <p style={{ margin: '2px 0 0', fontSize: 11, color: 'var(--muted)' }}>
                      Header H1 Pin 15 · Signal Logic Mode
                    </p>
                  </div>
                  <button
                    className={`master-chip ${pirInverted ? 'on' : ''}`}
                    style={{ fontSize: 11, padding: '5px 12px', height: 'auto', borderRadius: 8 }}
                    onClick={() => {
                      const nv = !pirInverted
                      setPirInverted(nv)
                      localStorage.setItem('aiota-pir-inverted', String(nv))
                      setToastMsg(`PIR logic set to ${nv ? 'Active-LOW (Inverted)' : 'Active-HIGH (Standard)'}`)
                    }}
                  >
                    {pirInverted ? '⚡ Active-LOW (Inverted)' : '⚡ Active-HIGH (Standard)'}
                  </button>
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)', background: 'var(--panel)', padding: '8px 10px', borderRadius: 8, lineHeight: 1.45 }}>
                  <b>Wiring:</b> VCC ➔ Pin 1 (5V) · GND ➔ Pin 3 (GND) · OUT ➔ <b>Pin 15 (GPIO 4)</b>. Avoid Pin 4 (3.3V rail).
                </div>
              </div>
            </div>

            {/* Hardware Nodes */}
            <h4 style={{ margin: '18px 0 8px', fontSize: 12, color: 'var(--muted)', letterSpacing: 0.6 }}>ESP32-S3 NODES</h4>
            <div className="nodes-grid">
              {(nodes.length
                ? nodes
                : rooms.map((r, i) => ({
                  node_id: `aiota-node-${r.id}`,
                  name: `ESP32 Node · ${r.name}`,
                  room_name: r.name,
                  online: true,
                  ip_address: esp32Ip || '192.168.1.22',
                  relay_count: r.devices.length,
                  active_relays: r.devices.filter((d) => d.is_on).length,
                  temperature: 24.8 + i * 0.4,
                  humidity: 52 + i * 2,
                  motion: false,
                  last_seen: null,
                }))
              ).map((n) => (
                <div key={n.node_id} className="room-master-card" style={{ marginBottom: 0, padding: '12px 16px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div className="tile-icon-bubble" style={{ width: 36, height: 36 }}>
                      <Cpu size={18} />
                    </div>
                    <div>
                      <b style={{ fontSize: 13 }}>{n.node_id}</b>
                      <p>{n.room_name} · {n.ip_address || 'DHCP'}</p>
                    </div>
                  </div>
                  <span className="node-pulse-badge">
                    <span className="node-pulse-dot" />
                    ONLINE
                  </span>
                </div>
              ))}
            </div>

            <div style={{ marginTop: 18 }}>
              <button className="btn-secondary" style={{ width: '100%' }} onClick={() => openAddDevice()}>
                + Register New Appliance
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Navigation Dock */}
      <nav className="mobile-bottom-nav">
        <button
          className={`nav-tab-btn ${tab === 'home' ? 'active' : ''}`}
          onClick={() => handleSelectTab('home')}
        >
          <div className="nav-icon-wrapper">
            <Home size={20} />
          </div>
          <span>Home</span>
          {tab === 'home' && <span className="nav-active-pip" />}
        </button>
        <button
          className={`nav-tab-btn ${tab === 'automation' ? 'active' : ''}`}
          onClick={() => handleSelectTab('automation')}
        >
          <div className="nav-icon-wrapper">
            <Bot size={20} />
          </div>
          <span>Automate</span>
          {tab === 'automation' && <span className="nav-active-pip" />}
        </button>
        <button
          className={`nav-tab-btn ${tab === 'energy' ? 'active' : ''}`}
          onClick={() => handleSelectTab('energy')}
        >
          <div className="nav-icon-wrapper">
            <Zap size={20} />
          </div>
          <span>Energy</span>
          {tab === 'energy' && <span className="nav-active-pip" />}
        </button>
        <button
          className={`nav-tab-btn ${tab === 'settings' ? 'active' : ''}`}
          onClick={() => handleSelectTab('settings')}
        >
          <div className="nav-icon-wrapper">
            <Settings size={20} />
          </div>
          <span>Settings</span>
          {tab === 'settings' && <span className="nav-active-pip" />}
        </button>
      </nav>

      {/* MODALS */}

      {/* 1. Configure Rooms Sheet (Add & Delete) */}
      {showRoomConfig && (
        <div className="bottom-sheet-backdrop" onClick={() => setShowRoomConfig(false)}>
          <div className="bottom-sheet" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
            <div className="sheet-handle" />
            <div className="sheet-head">
              <h3>Configure Rooms</h3>
              <button onClick={() => setShowRoomConfig(false)}><X size={18} /></button>
            </div>

            {/* Add Room Section */}
            <div style={{ marginBottom: 18 }}>
              <small style={{ color: 'var(--muted)', fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5, display: 'block', marginBottom: 8 }}>
                Add New Room
              </small>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="sheet-input"
                  style={{ marginBottom: 0, flex: 1 }}
                  autoFocus
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder="Room name (e.g. Master Bedroom, Hall)..."
                  onKeyDown={(e) => e.key === 'Enter' && handleCreateRoom()}
                />
                <button
                  className="btn-primary"
                  style={{ padding: '0 16px', display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}
                  onClick={handleCreateRoom}
                >
                  <Plus size={16} /> Add
                </button>
              </div>
            </div>

            {/* Existing Rooms Section */}
            <div>
              <small style={{ color: 'var(--muted)', fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5, display: 'block', marginBottom: 8 }}>
                Existing Rooms ({rooms.length})
              </small>

              {rooms.length === 0 ? (
                <div style={{ padding: '22px 14px', textAlign: 'center', color: 'var(--muted)', fontSize: 13, background: 'var(--panel)', borderRadius: 12, border: '1px dashed var(--line)' }}>
                  No rooms created yet. Add a room above to group your appliances.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 280, overflowY: 'auto' }}>
                  {rooms.map((r) => {
                    const devCount = devices.filter((d) => d.room_id === r.id).length
                    return (
                      <div
                        key={r.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '10px 14px',
                          background: 'var(--panel)',
                          border: '1px solid var(--line)',
                          borderRadius: 12,
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 14 }}>{r.name}</div>
                          <div style={{ color: 'var(--muted)', fontSize: 11 }}>
                            {devCount} {devCount === 1 ? 'appliance' : 'appliances'} assigned
                          </div>
                        </div>

                        <button
                          style={{
                            background: 'rgba(239, 68, 68, 0.12)',
                            color: '#ef4444',
                            border: '1px solid rgba(239, 68, 68, 0.25)',
                            padding: '6px 12px',
                            borderRadius: 8,
                            fontSize: 12,
                            fontWeight: 600,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 5,
                            cursor: 'pointer',
                          }}
                          onClick={() => handleDeleteRoom(r.id, r.name)}
                          title={`Delete ${r.name}`}
                        >
                          <Trash2 size={13} />
                          Delete
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            <div className="sheet-actions" style={{ marginTop: 22 }}>
              <button className="btn-secondary" style={{ width: '100%' }} onClick={() => setShowRoomConfig(false)}>
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. Add / Edit Device Sheet */}
      {showDeviceModal && (
        <div className="bottom-sheet-backdrop" onClick={() => setShowDeviceModal(false)}>
          <div className="bottom-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-handle" />
            <div className="sheet-head">
              <h3>{editingDevice ? 'Edit Appliance' : 'Add Appliance'}</h3>
              <button onClick={() => setShowDeviceModal(false)}><X size={18} /></button>
            </div>

            <input
              className="sheet-input"
              autoFocus
              value={devName}
              onChange={(e) => setDevName(e.target.value)}
              placeholder="Device Name (e.g. Bedside Light)"
            />

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <small style={{ color: 'var(--muted)', fontSize: 10, display: 'block', marginBottom: 4 }}>Type</small>
                <select className="sheet-input" value={devKind} onChange={(e) => setDevKind(e.target.value)}>
                  <option value="light">Light</option>
                  <option value="fan">Fan</option>
                  <option value="ac">Air Conditioner</option>
                  <option value="socket">Socket</option>
                </select>
              </div>
              <div>
                <small style={{ color: 'var(--muted)', fontSize: 10, display: 'block', marginBottom: 4 }}>Relay Channel</small>
                <select className="sheet-input" value={devChannel} onChange={(e) => setDevChannel(Number(e.target.value))}>
                  {[1, 2, 3, 4, 5, 6].map((ch) => (
                    <option key={ch} value={ch}>CH {ch}</option>
                  ))}
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <small style={{ color: 'var(--muted)', fontSize: 10, display: 'block', marginBottom: 4 }}>Room</small>
                <select
                  className="sheet-input"
                  value={devRoomId ?? ''}
                  onChange={(e) => setDevRoomId(e.target.value ? Number(e.target.value) : null)}
                >
                  <option value="">None (Unassigned)</option>
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <small style={{ color: 'var(--muted)', fontSize: 10, display: 'block', marginBottom: 4 }}>Node</small>
                <select className="sheet-input" value={devNodeId} onChange={(e) => setDevNodeId(e.target.value)}>
                  <option value="aiota-living">aiota-living (ESP32-S3)</option>
                  <option value="aiota-node-2">aiota-node-2</option>
                  <option value="custom">custom</option>
                </select>
              </div>
            </div>

            <div className="sheet-actions">
              {editingDevice ? (
                <>
                  <button className="btn-secondary" style={{ color: 'var(--red)' }} onClick={() => handleDeleteDevice(editingDevice.id, editingDevice.name)}>
                    Delete
                  </button>
                  <button className="btn-primary" onClick={handleSaveDevice}>
                    Save Changes
                  </button>
                </>
              ) : (
                <>
                  <button className="btn-secondary" onClick={() => setShowDeviceModal(false)}>Cancel</button>
                  <button className="btn-primary" onClick={handleSaveDevice}>Add Device</button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 3. Create / Configure Scene Sheet (With Add/Remove Rooms options) */}
      {showAddScene && (
        <div className="bottom-sheet-backdrop" onClick={() => setShowAddScene(false)}>
          <div className="bottom-sheet" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
            <div className="sheet-handle" />
            <div className="sheet-head">
              <h3>{editingScene ? `Configure Scene: ${editingScene.name}` : 'Create Custom Scene'}</h3>
              <button onClick={() => setShowAddScene(false)}><X size={18} /></button>
            </div>

            <input
              className="sheet-input"
              autoFocus
              value={sceneName}
              onChange={(e) => setSceneName(e.target.value)}
              placeholder="Scene Name (e.g. Movie Night)"
            />

            <input
              className="sheet-input"
              value={sceneDesc}
              onChange={(e) => setSceneDesc(e.target.value)}
              placeholder="Description (optional)"
            />

            <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
              {['Sun', 'Moon', 'Power', 'Zap', 'Bot'].map((ic) => {
                const SIcon = sceneIconFor(ic)
                return (
                  <button
                    key={ic}
                    className="icon-pill-btn"
                    style={{
                      border: sceneIcon === ic ? '1px solid var(--accent)' : '1px solid var(--line)',
                      color: sceneIcon === ic ? 'var(--accent-light)' : 'var(--muted)'
                    }}
                    onClick={() => setSceneIcon(ic)}
                  >
                    <SIcon size={16} />
                  </button>
                )
              })}
            </div>

            {/* Quick Room Toggle Pills (Add / Remove entire Rooms) */}
            <small style={{ color: 'var(--muted)', fontSize: 11, display: 'block', marginBottom: 8 }}>
              ADD / REMOVE ROOMS IN THIS SCENE:
            </small>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
              {rooms.map((r) => {
                const roomDevs = devices.filter((d) => d.room_id === r.id)
                const isEntireRoomIncluded = roomDevs.length > 0 && roomDevs.every((d) => sceneActions[d.id]?.included)
                return (
                  <button
                    key={r.id}
                    className={`master-chip ${isEntireRoomIncluded ? 'on' : ''}`}
                    onClick={() => toggleRoomInScene(r.id, !isEntireRoomIncluded)}
                  >
                    {isEntireRoomIncluded ? `✓ ${r.name}` : `+ ${r.name}`}
                  </button>
                )
              })}
            </div>

            <small style={{ color: 'var(--muted)', fontSize: 11, display: 'block', marginBottom: 8 }}>
              INDIVIDUAL RELAY TARGET STATES:
            </small>

            <div style={{ maxHeight: 220, overflowY: 'auto', display: 'grid', gap: 8, marginBottom: 16 }}>
              {rooms.map((r) => {
                const roomDevs = devices.filter((d) => d.room_id === r.id)
                if (!roomDevs.length) return null
                return (
                  <div key={r.id} style={{ background: 'var(--panel-subtle)', borderRadius: 12, padding: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent-light)' }}>{r.name}</span>
                      <small style={{ color: 'var(--muted)' }}>{roomDevs.length} devices</small>
                    </div>

                    <div style={{ display: 'grid', gap: 6 }}>
                      {roomDevs.map((d) => {
                        const st = sceneActions[d.id] || { included: false, is_on: true }
                        return (
                          <div
                            key={d.id}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: '8px 10px',
                              background: 'var(--panel)',
                              borderRadius: 8,
                            }}
                          >
                            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, cursor: 'pointer', margin: 0 }}>
                              <input
                                type="checkbox"
                                checked={st.included}
                                onChange={(e) =>
                                  setSceneActions((prev) => ({
                                    ...prev,
                                    [d.id]: { ...st, included: e.target.checked }
                                  }))
                                }
                              />
                              <span>{d.name} <small style={{ color: 'var(--muted)' }}>(CH{d.channel})</small></span>
                            </label>

                            {st.included && (
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <small style={{ fontSize: 10, fontWeight: 700, color: st.is_on ? 'var(--green)' : 'var(--muted)' }}>
                                  {st.is_on ? 'SET ON' : 'SET OFF'}
                                </small>
                                <div
                                  className={`mobile-toggle ${st.is_on ? 'on' : ''}`}
                                  onClick={() =>
                                    setSceneActions((prev) => ({
                                      ...prev,
                                      [d.id]: { ...st, is_on: !st.is_on }
                                    }))
                                  }
                                >
                                  <span />
                                </div>
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>

            <div className="sheet-actions">
              <button className="btn-secondary" onClick={() => setShowAddScene(false)}>Cancel</button>
              <button className="btn-primary" onClick={handleSaveScene}>Save Scene</button>
            </div>
          </div>
        </div>
      )}

      {/* 4. Create Rule Sheet */}
      {showAddRule && (
        <div className="bottom-sheet-backdrop" onClick={() => setShowAddRule(false)}>
          <div className="bottom-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-handle" />
            <div className="sheet-head">
              <h3>Create Automation Rule</h3>
              <button onClick={() => setShowAddRule(false)}><X size={18} /></button>
            </div>

            <input
              className="sheet-input"
              value={newRuleName}
              onChange={(e) => setNewRuleName(e.target.value)}
              placeholder="Rule Name (e.g. Turn Fan ON when Hot)"
            />

            <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.8fr 1fr', gap: 8, marginBottom: 12 }}>
              <select className="sheet-input" style={{ marginBottom: 0 }} value={newRuleSensor} onChange={(e) => setNewRuleSensor(e.target.value)}>
                <option value="temperature">Temp (°C)</option>
                <option value="humidity">Humidity (%)</option>
                <option value="air_quality">Air (AQI)</option>
                <option value="motion">Motion</option>
              </select>
              <select className="sheet-input" style={{ marginBottom: 0 }} value={newRuleOp} onChange={(e) => setNewRuleOp(e.target.value)}>
                <option value=">">&gt;</option>
                <option value="<">&lt;</option>
                <option value="==">==</option>
              </select>
              <input
                className="sheet-input"
                style={{ marginBottom: 0 }}
                type="number"
                value={newRuleThreshold}
                onChange={(e) => setNewRuleThreshold(e.target.value)}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: 8, marginBottom: 16 }}>
              <select className="sheet-input" style={{ marginBottom: 0 }} value={newRuleDevice} onChange={(e) => setNewRuleDevice(Number(e.target.value))}>
                {devices.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
              <select className="sheet-input" style={{ marginBottom: 0 }} value={newRuleAction} onChange={(e) => setNewRuleAction(e.target.value)}>
                <option value="turn_on">Turn ON</option>
                <option value="turn_off">Turn OFF</option>
              </select>
            </div>

            <div className="sheet-actions">
              <button className="btn-secondary" onClick={() => setShowAddRule(false)}>Cancel</button>
              <button className="btn-primary" onClick={handleCreateRule}>Save Rule</button>
            </div>
          </div>
        </div>
      )}

      {/* Long-Press Quick Control Modal */}
      <QuickControlModal
        device={quickControlDevice}
        control={quickControlDevice ? (deviceQuickControls[quickControlDevice.id] || {}) : {}}
        onChangeControl={handleUpdateQuickControl}
        onTogglePower={toggle}
        onClose={() => setQuickControlDevice(null)}
        onHaptic={() => triggerHaptic(12)}
      />

      {/* Multi-User Family & Temporary Guest Access Modal */}
      <FamilyAccessModal
        open={showFamilyModal}
        members={familyMembers}
        activeMember={activeMember}
        onSelectMember={(member) => {
          setActiveMemberId(member.id)
          localStorage.setItem('aiota-active-member-id', String(member.id))
          setToastMsg(`Switched profile to ${member.name} (${member.role})`)
          setTimeout(() => setToastMsg(''), 2500)
        }}
        onCreateMember={async (payload) => {
          const created = await api.createUser(payload)
          setFamilyMembers((prev) => [...prev, created])
          setToastMsg(`Added ${created.name} (${created.role})`)
          setTimeout(() => setToastMsg(''), 2500)
        }}
        onToggleMemberActive={async (member) => {
          const updated = await api.updateUser(member.id, { is_active: !member.is_active })
          setFamilyMembers((prev) => prev.map((m) => (m.id === updated.id ? updated : m)))
        }}
        onDeleteMember={async (member) => {
          await api.deleteUser(member.id)
          setFamilyMembers((prev) => prev.filter((m) => m.id !== member.id))
          setToastMsg(`Removed ${member.name}`)
          setTimeout(() => setToastMsg(''), 2200)
        }}
        onClose={() => setShowFamilyModal(false)}
        onHaptic={() => triggerHaptic(12)}
      />

      {/* Guided Onboarding Setup Modal */}
      <OnboardingModal
        open={showOnboarding}
        rooms={rooms}
        devices={devices}
        onCreateDevice={async (payload) => {
          const created = await api.createDevice({
            name: payload.name,
            kind: payload.kind,
            room_id: payload.room_id,
            channel: payload.channel,
            node_id: 'aiota-living',
            ip_address: devices.find((d) => d.ip_address)?.ip_address || esp32Ip || '192.168.1.22',
          })
          await refresh()
          return created
        }}
        onCreateScene={async (payload) => {
          await api.createScene({
            name: payload.name,
            description: 'Created during guided onboarding',
            icon: 'Sun',
            actions: payload.actions,
          })
          await refresh()
          setToastMsg(`Scene "${payload.name}" ready!`)
          setTimeout(() => setToastMsg(''), 2500)
        }}
        onClose={() => setShowOnboarding(false)}
        onHaptic={() => triggerHaptic(14)}
      />
    </div>
  )
}
