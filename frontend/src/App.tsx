import { useEffect, useRef, useState } from 'react'
import {
  AirVent, BarChart3, Bell, Bot, Box, Check, ChevronRight, CircleHelp, Cpu, DoorOpen, Edit2, Fan, Home,
  Lightbulb, Lock, Mic, Moon, MoreVertical, Play, Plus, Power,
  Search, Settings, ShieldCheck, Sparkles, Sun,
  Trash2, Unlock, Wifi, Zap, X, PlugZap, Activity as ActivityIcon, Sliders, Globe, RefreshCw
} from 'lucide-react'
import { api, wsUrl, DEFAULT_REMOTE_BACKEND } from './api'
import type { Room, Device, Telemetry, Activity, AutomationRule, Scene, NodeStatus } from './types'
import { GoogleAssistant, type GoogleAssistantHandle } from './GoogleAssistant'
import { Interactive3DHouse } from './Interactive3DHouse'
import { NotificationsModal, type SmartAlert } from './NotificationsModal'
import { AnalyticsView } from './AnalyticsView'
import { DeviceTimersCard, type DeviceTimerItem } from './DeviceTimersCard'
import { AionestKpiRow, AionestRightColumn, AionestBottomBento } from './AionestOverviewWidgets'
import aiotaLogo from './assets/aiota-logo.png'

type Tab = 'home' | 'automation' | 'analytics' | 'settings'

const iconFor = (kind: string) =>
  kind === 'fan' ? Fan : kind === 'ac' ? AirVent : kind === 'socket' ? PlugZap : Lightbulb

const sceneIconFor = (icon: string) =>
  icon === 'Sun' ? Sun : icon === 'Power' ? Power : icon === 'Zap' ? Zap : icon === 'Bot' ? Bot : Moon

export default function App() {
  const [tab, setTab] = useState<Tab>('home')
  const [theme, setTheme] = useState<'dark' | 'light'>(() => (localStorage.getItem('aiota-theme') as 'dark' | 'light') || 'dark')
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
  const [assistantOpen, setAssistantOpen] = useState(false)
  const assistantRef = useRef<GoogleAssistantHandle | null>(null)
  const house3dSectionRef = useRef<HTMLDivElement | null>(null)
  const roomsSectionRef = useRef<HTMLDivElement | null>(null)
  const [sidebarView, setSidebarView] = useState<string>('overview')

  // Smart Notifications & Alerts
  const [showNotifications, setShowNotifications] = useState(false)
  const [isArmed, setIsArmed] = useState<boolean>(() => localStorage.getItem('aiota-alerts-armed') !== 'false')
  const [smartAlerts, setSmartAlerts] = useState<SmartAlert[]>(() => [
    {
      id: 'init-ready',
      title: 'AIOTA Guard Active',
      message: 'Smart telemetry, motion monitoring, and load alerts are online.',
      severity: 'info',
      category: 'system',
      createdAt: new Date().toISOString(),
      read: true,
    },
  ])
  const [tempAlertThreshold, setTempAlertThreshold] = useState<number>(() => Number(localStorage.getItem('aiota-temp-alert') || 31))
  const [powerAlertThreshold, setPowerAlertThreshold] = useState<number>(() => Number(localStorage.getItem('aiota-power-alert') || 2200))
  const [pushEnabled, setPushEnabled] = useState<boolean>(() => localStorage.getItem('aiota-push-alerts') === 'true')
  const alertCooldownRef = useRef<Record<string, number>>({})

  // Scheduling & Timers
  const [timers, setTimers] = useState<DeviceTimerItem[]>(() => {
    try {
      const raw = localStorage.getItem('aiota-device-timers')
      return raw ? JSON.parse(raw) : []
    } catch {
      return []
    }
  })

  // Phase 4: Diagnostics & Optional PIN Security Lock
  const [wsConnected, setWsConnected] = useState(false)
  const [diagReport, setDiagReport] = useState<string>('')
  const [securityPin, setSecurityPin] = useState<string>(() => localStorage.getItem('aiota-security-pin') || '')
  const [isLocked, setIsLocked] = useState<boolean>(() => Boolean(localStorage.getItem('aiota-security-pin')))
  const [pinEntry, setPinEntry] = useState('')
  const [pinSetupInput, setPinSetupInput] = useState('')
  const [pinError, setPinError] = useState('')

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

  async function refresh() {
    try {
      const [r, d, t, a, rul, scn, nds] = await Promise.all([
        api.rooms(),
        api.devices(),
        api.telemetry(),
        api.activities(),
        api.rules().catch(() => []),
        api.scenes().catch(() => []),
        api.nodes().catch(() => []),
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
      ws.onopen = () => setWsConnected(true)
      ws.onclose = () => setWsConnected(false)
      ws.onerror = () => setWsConnected(false)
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
            setSmartAlerts((prev) => [
              {
                id: `ws-${Date.now()}`,
                title: data.type === 'scene' ? 'Scene Triggered' : 'Automation Triggered',
                message: data.message,
                severity: 'info',
                category: 'automation',
                createdAt: new Date().toISOString(),
                read: false,
              },
              ...prev.slice(0, 39),
            ])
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

  // Live Power & Climate calculations
  const WATTAGE: Record<string, number> = { light: 15, fan: 65, ac: 1400, socket: 120 }
  const liveWatts = devices.reduce((sum, d) => (d.is_on ? sum + (WATTAGE[d.kind] || 30) : sum), 12)
  const todayKwh = latest?.energy_kwh ?? (liveWatts * 0.018)
  const displayAqi = latest?.air_quality != null ? Math.round(latest.air_quality) : 32

  // Smart Alert Rule Evaluation
  function pushSmartAlert(key: string, alert: Omit<SmartAlert, 'id' | 'createdAt' | 'read'>) {
    const now = Date.now()
    if (now - (alertCooldownRef.current[key] || 0) < 120_000) return
    alertCooldownRef.current[key] = now
    const item: SmartAlert = {
      ...alert,
      id: `${key}-${now}`,
      createdAt: new Date().toISOString(),
      read: false,
    }
    setSmartAlerts((prev) => [item, ...prev.slice(0, 39)])
    if (pushEnabled && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        new Notification(`AIOTA: ${alert.title}`, { body: alert.message })
      } catch { }
    }
  }

  useEffect(() => {
    if (displayTemp >= tempAlertThreshold) {
      pushSmartAlert('high-temp', {
        title: 'High Temperature Alert',
        message: `Indoor temperature reached ${displayTemp}°C (threshold ${tempAlertThreshold}°C). Consider turning on AC or fans.`,
        severity: 'warning',
        category: 'alert',
      })
    }
    if (displayAqi >= 100) {
      pushSmartAlert('high-aqi', {
        title: 'Air Quality Warning',
        message: `Indoor air quality is ${displayAqi} AQI. Ventilation recommended.`,
        severity: 'warning',
        category: 'alert',
      })
    }
    if (liveWatts >= powerAlertThreshold) {
      pushSmartAlert('high-power', {
        title: 'Peak Power Load Alert',
        message: `Live consumption hit ${liveWatts}W (limit ${powerAlertThreshold}W).`,
        severity: 'warning',
        category: 'alert',
      })
    }
    if (isArmed && isOccupied) {
      pushSmartAlert('pir-motion', {
        title: 'Motion Detected (Armed)',
        message: 'PIR sensor triggered motion while motion alerts are armed.',
        severity: 'critical',
        category: 'alert',
      })
    }
  }, [displayTemp, displayAqi, liveWatts, isArmed, isOccupied, tempAlertThreshold, powerAlertThreshold])

  // Device Countdown Timer Executor (runs every 5s)
  useEffect(() => {
    localStorage.setItem('aiota-device-timers', JSON.stringify(timers))
    if (timers.length === 0) return
    const id = setInterval(() => {
      const now = Date.now()
      const due = timers.filter((t) => t.triggerAt <= now)
      if (due.length === 0) return
      setTimers((prev) => prev.filter((t) => t.triggerAt > now))
      due.forEach((tm) => {
        const target = devices.find((d) => d.id === tm.deviceId)
        if (target) {
          void toggle(target, tm.action === 'turn_on')
          setToastMsg(`Timer executed: ${tm.deviceName} ${tm.action === 'turn_on' ? 'ON' : 'OFF'}`)
          setTimeout(() => setToastMsg(''), 3000)
        }
      })
    }, 5000)
    return () => clearInterval(id)
  }, [timers, devices])

  const unreadAlertCount = smartAlerts.filter((a) => !a.read).length

  const KIND_ORDER: Record<string, number> = { light: 0, fan: 1, ac: 2, socket: 3 }
  const filteredDevices = devices
    .filter((d) => d.room_id === selectedRoomId)
    .slice()
    .sort((a, b) => {
      const ka = KIND_ORDER[a.kind] ?? 9
      const kb = KIND_ORDER[b.kind] ?? 9
      return ka !== kb ? ka - kb : a.channel - b.channel
    })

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
    setTab(newTab)
  }

  // 1. Instant Optimistic Toggle (0ms visual latency) - Synced per room node
  async function toggle(d: Device, explicitState?: boolean) {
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

  // 2b. Click Room in 3D House: turn clicked room's LED bulbs ON and turn other rooms' LED bulbs OFF
  async function handleRoomLightFocus(targetRoomId: number) {
    setSelectedRoomId(targetRoomId)
    const isRealLight = (d: Device) => d.kind === 'light' && d.name.trim().toUpperCase() !== 'AC'
    const updates = devices
      .filter((d) => isRealLight(d))
      .map((d) => ({ device: d, desired: d.room_id === targetRoomId }))
      .filter((u) => u.device.is_on !== u.desired)

    if (updates.length === 0) return

    const desiredById = new Map(updates.map((u) => [u.device.id, u.desired]))
    setDevices((prev) =>
      prev.map((d) => (desiredById.has(d.id) ? { ...d, is_on: desiredById.get(d.id)! } : d))
    )

    const seenTransport = new Set<string>()
    for (const { device, desired } of updates) {
      const key = `${device.node_id}:${device.room_id}:${device.channel}`
      if (seenTransport.has(key)) continue
      seenTransport.add(key)
      api.toggle(device.id, desired).catch(() => { })
    }
  }

  // 2c. Toggle specific kind (Light / Fan / AC) across a room
  async function handleToggleKindInRoom(roomId: number, kind: 'light' | 'fan' | 'ac') {
    const matches = devices.filter((d) => {
      if (d.room_id !== roomId) return false
      if (kind === 'light') return d.kind === 'light' && d.name.trim().toUpperCase() !== 'AC'
      if (kind === 'ac') return d.kind === 'ac' || d.name.trim().toUpperCase() === 'AC'
      return d.kind === kind
    })
    if (matches.length === 0) return
    const nextState = !matches.some((d) => d.is_on)
    const ids = new Set(matches.map((d) => d.id))
    setDevices((prev) => prev.map((d) => (ids.has(d.id) ? { ...d, is_on: nextState } : d)))

    const seen = new Set<string>()
    for (const dev of matches) {
      const key = `${dev.node_id}:${dev.room_id}:${dev.channel}`
      if (seen.has(key)) continue
      seen.add(key)
      api.toggle(dev.id, nextState).catch(() => { })
    }
  }

  // 2d. Run quick assistant prompt from Dashboard card
  async function handleRunAssistantPrompt(text: string) {
    try {
      const res = await api.assistantCommand(text, selectedRoomId)
      if (res.navigate_tab) {
        setTab(res.navigate_tab)
        setSidebarView(res.navigate_tab === 'analytics' ? 'energy' : res.navigate_tab)
      }
      if (res.select_room_id) setSelectedRoomId(res.select_room_id)
      setToastMsg(res.reply)
      setTimeout(() => setToastMsg(''), 3500)
      if (res.executed && res.executed.length > 0) {
        await refresh()
      }
    } catch {
      setError('Assistant unavailable right now')
    }
  }

  // 3. Scene Apply (Instant update)
  async function handleApplyScene(sceneId: number) {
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
    <div className="mobile-app">
      <div className="aionest-layout">
        {/* Desktop Sidebar matching AIONEST Reference */}
        <aside className="aionest-sidebar">
          <div>
            <div className="aionest-brand-block">
              <div className="aionest-brand-icon">
                <Home size={20} />
              </div>
              <div>
                <div style={{ fontSize: 15, fontWeight: 800, letterSpacing: 0.6 }}>AIONEST</div>
                <div style={{ fontSize: 10, color: 'var(--muted)' }}>AIOTA Smart Home</div>
              </div>
            </div>

            <nav className="aionest-nav-list">
              <button
                className={`aionest-nav-item ${tab === 'home' && sidebarView === 'overview' ? 'active' : ''}`}
                onClick={() => {
                  setSidebarView('overview')
                  handleSelectTab('home')
                  window.scrollTo({ top: 0, behavior: 'smooth' })
                }}
              >
                <Home size={16} /> <span>Overview</span>
              </button>
              <button
                className={`aionest-nav-item ${tab === 'home' && sidebarView === '3d' ? 'active' : ''}`}
                onClick={() => {
                  setSidebarView('3d')
                  handleSelectTab('home')
                  setTimeout(() => house3dSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60)
                }}
              >
                <Box size={16} /> <span>3D Home</span>
              </button>
              <button
                className={`aionest-nav-item ${tab === 'home' && sidebarView === 'rooms' ? 'active' : ''}`}
                onClick={() => {
                  setSidebarView('rooms')
                  handleSelectTab('home')
                  setTimeout(() => roomsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
                }}
              >
                <DoorOpen size={16} /> <span>Rooms</span>
              </button>
              <button
                className={`aionest-nav-item ${assistantOpen ? 'active' : ''}`}
                onClick={() => assistantRef.current?.openAndListen()}
              >
                <Sparkles size={16} /> <span>AI Assistant</span>
              </button>
              <button
                className={`aionest-nav-item ${tab === 'analytics' && sidebarView === 'energy' ? 'active' : ''}`}
                onClick={() => {
                  setSidebarView('energy')
                  handleSelectTab('analytics')
                }}
              >
                <Zap size={16} /> <span>Energy Monitoring</span>
              </button>
              <button
                className={`aionest-nav-item ${tab === 'analytics' && sidebarView === 'sensors' ? 'active' : ''}`}
                onClick={() => {
                  setSidebarView('sensors')
                  handleSelectTab('analytics')
                }}
              >
                <ActivityIcon size={16} /> <span>Sensor Analytics</span>
              </button>
              <button
                className={`aionest-nav-item ${tab === 'automation' ? 'active' : ''}`}
                onClick={() => {
                  setSidebarView('automation')
                  handleSelectTab('automation')
                }}
              >
                <Bot size={16} /> <span>Automation</span>
              </button>
              <button
                className={`aionest-nav-item ${tab === 'settings' && sidebarView === 'devices' ? 'active' : ''}`}
                onClick={() => {
                  setSidebarView('devices')
                  handleSelectTab('settings')
                }}
              >
                <Cpu size={16} /> <span>Device Management</span>
              </button>
              <button
                className={`aionest-nav-item ${tab === 'settings' && sidebarView === 'settings' ? 'active' : ''}`}
                onClick={() => {
                  setSidebarView('settings')
                  handleSelectTab('settings')
                }}
              >
                <Settings size={16} /> <span>Settings</span>
              </button>
            </nav>
          </div>

          <div className="aionest-sidebar-footer">
            <div style={{ fontSize: 12, fontWeight: 700, color: '#f8fafc' }}>Smart Living</div>
            <div style={{ fontSize: 11, color: '#38bdf8' }}>Smarter Tomorrow</div>
          </div>
        </aside>

        <div className="aionest-main-pane">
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
                className="icon-pill-btn"
                style={{ position: 'relative' }}
                title="Smart Notifications & Alerts"
                onClick={() => setShowNotifications(true)}
              >
                <Bell size={17} color={unreadAlertCount > 0 ? '#f59e0b' : 'inherit'} />
                {unreadAlertCount > 0 && (
                  <span className="bell-badge-dot">{unreadAlertCount > 9 ? '9+' : unreadAlertCount}</span>
                )}
              </button>
              <button
                className={`icon-pill-btn ${assistantOpen ? 'active' : ''}`}
                title="AI Voice Assistant (Google Assistant style)"
                onClick={() => assistantRef.current?.openAndListen()}
              >
                <Mic size={17} color="#60a5fa" />
              </button>
              {securityPin && (
                <button
                  className="icon-pill-btn"
                  title="Lock dashboard with PIN"
                  onClick={() => {
                    setPinEntry('')
                    setPinError('')
                    setIsLocked(true)
                  }}
                >
                  <Lock size={16} color="var(--green)" />
                </button>
              )}
              <button className="icon-pill-btn" title="Toggle theme" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
                {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
              </button>
              <button className="icon-pill-btn" title="Add device" onClick={() => openAddDevice()}>
                <Plus size={17} />
              </button>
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
              <span>System Online · {onlineNodes || 3} Nodes</span>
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

        {/* 1. HOME TAB (AIONEST Overview Bento) */}
        {tab === 'home' && (
          <>
            {/* 1. Top 4 Glowing KPI Cards with Sparklines */}
            <AionestKpiRow
              displayTemp={displayTemp}
              displayHum={displayHum}
              displayAqi={displayAqi}
              todayKwh={todayKwh}
              liveWatts={liveWatts}
            />

            {/* 2. Center Interactive 3D Smart House + Right Energy/Sensor Stack */}
            <div className="aionest-hero-grid" ref={house3dSectionRef}>
              <Interactive3DHouse
                theme={theme}
                rooms={rooms}
                devices={devices}
                nodes={nodes}
                telemetry={telemetry}
                selectedRoomId={selectedRoomId}
                onSelectRoom={setSelectedRoomId}
                onRoomLightFocus={handleRoomLightFocus}
                onToggleDevice={toggle}
                onToggleRoom={handleToggleRoom}
                displayTemp={displayTemp}
                displayHum={displayHum}
                displayAqi={displayAqi}
                isOccupied={isOccupied}
                wattageMap={WATTAGE}
              />

              <AionestRightColumn
                todayKwh={todayKwh}
                liveWatts={liveWatts}
                displayTemp={displayTemp}
                displayHum={displayHum}
                displayAqi={displayAqi}
                telemetry={telemetry}
                onOpenAnalytics={() => {
                  setSidebarView('energy')
                  handleSelectTab('analytics')
                }}
              />
            </div>

            {/* 3. Bottom Bento Row: Room Controls + AI Assistant + Recent Activity */}
            <AionestBottomBento
              rooms={rooms}
              devices={devices}
              activities={activities}
              onToggleRoom={handleToggleRoom}
              onToggleKindInRoom={handleToggleKindInRoom}
              onSelectRoom={setSelectedRoomId}
              onViewAllRooms={() => {
                setSidebarView('rooms')
                roomsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }}
              onOpenAssistantListen={() => assistantRef.current?.openAndListen()}
              onRunAssistantText={handleRunAssistantPrompt}
              onOpenNotifications={() => setShowNotifications(true)}
            />

            {/* 4. Room Filter Bar & Detailed Appliances Grid */}
            <div ref={roomsSectionRef} className="room-filter-bar" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', gap: 8, overflowX: 'auto' }}>
                {rooms.map((r) => (
                  <button
                    key={r.id}
                    className={`room-pill ${selectedRoomId === r.id ? 'active' : ''}`}
                    onClick={() => setSelectedRoomId(r.id)}
                  >
                    {r.name}
                  </button>
                ))}
              </div>
              <button
                className="room-pill configure-pill"
                onClick={() => setShowRoomConfig(true)}
                title="Configure rooms (Add / Delete)"
              >
                <Sliders size={13} style={{ marginRight: 6 }} />
                Configure Rooms
              </button>
            </div>

            {/* Native Responsive Device Grid (Fullscreen Laptop / 2-Col Mobile) */}
            <div className="app-section">
              <div className="section-head-row">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <h3 style={{ margin: 0 }}>Appliances ({filteredDevices.length})</h3>
                  <button
                    onClick={() => setTab('settings')}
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
                <button className="section-action-link" onClick={() => openAddDevice()}>
                  + Add Appliance
                </button>
              </div>

              <div className="device-grid-2col">
                {filteredDevices.map((d) => {
                  const Icon = iconFor(d.kind)
                  const isLighting = d.kind === 'light'
                  const isFan = d.kind === 'fan'
                  const isAc = d.kind === 'ac'

                  return (
                    <div
                      key={d.id}
                      className={`device-tile ${d.is_on ? 'is-on' : ''} ${isLighting ? 'kind-light' : isFan ? 'kind-fan' : isAc ? 'kind-ac' : 'kind-socket'}`}
                      onClick={() => toggle(d)}
                    >
                      <div className="tile-top">
                        <div className="tile-icon-bubble">
                          <Icon size={18} />
                        </div>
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
            {/* Smart Automation Rules */}
            <div className="section-head-row">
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

            {/* Scheduling & Countdown Timers */}
            <DeviceTimersCard
              devices={devices}
              timers={timers}
              onAddTimer={(tm) => {
                setTimers((prev) => [...prev, tm])
                setToastMsg(`Timer scheduled for ${tm.deviceName}`)
                setTimeout(() => setToastMsg(''), 2500)
              }}
              onDeleteTimer={(id) => setTimers((prev) => prev.filter((t) => t.id !== id))}
            />
          </div>
        )}

        {/* 3. DEDICATED ANALYTICS PAGE */}
        {tab === 'analytics' && (
          <AnalyticsView
            liveWatts={liveWatts}
            todayKwh={todayKwh}
            devices={devices}
            rooms={rooms}
            telemetry={telemetry}
            displayTemp={displayTemp}
            displayHum={displayHum}
            displayAqi={displayAqi}
            tempOffset={tempOffset}
            humOffset={humOffset}
            wattageMap={WATTAGE}
          />
        )}

        {/* 4. SETTINGS TAB (Organized 2-Column Dashboard Grid) */}
        {tab === 'settings' && (
          <div className="app-section">
            <div className="section-head-row">
              <h3>System Settings & Network</h3>
            </div>

            <h4 style={{ margin: '10px 0 8px', fontSize: 12, color: 'var(--muted)', letterSpacing: 0.6 }}>
              APPEARANCE & HARDWARE
            </h4>
            <div className="settings-grid">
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

            {/* Production Readiness: Device Diagnostics & Security Auth */}
            <h4 style={{ margin: '18px 0 8px', fontSize: 12, color: 'var(--muted)', letterSpacing: 0.6 }}>
              DIAGNOSTICS & SECURITY
            </h4>
            <div className="settings-grid">
              <div className="room-master-card" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <h4 style={{ margin: 0, fontSize: 14 }}>System & Device Diagnostics</h4>
                    <p style={{ margin: '2px 0 0', fontSize: 11 }}>
                      WebSocket: <b>{wsConnected ? 'Live Connected' : 'Standby / Polling'}</b> · Latency: <b>{pingLatency || '—'}</b>
                    </p>
                  </div>
                  <button
                    className="btn-secondary"
                    style={{ fontSize: 11, padding: '6px 11px' }}
                    onClick={async () => {
                      const t0 = performance.now()
                      try {
                        await api.nodes()
                        const ms = Math.round(performance.now() - t0)
                        setDiagReport(`API OK (${ms}ms) · ${nodes.filter((n) => n.online).length || rooms.length} nodes · ${devices.length} relays synced`)
                      } catch {
                        setDiagReport('Backend check failed — inspect tunnel/server URL')
                      }
                    }}
                  >
                    Run Diagnostics
                  </button>
                </div>
                {diagReport && (
                  <div style={{ fontSize: 11, color: 'var(--green)', background: 'var(--panel)', padding: '7px 10px', borderRadius: 8 }}>
                    {diagReport}
                  </div>
                )}
              </div>

              <div className="room-master-card" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {securityPin ? <Lock size={16} color="var(--green)" /> : <Unlock size={16} color="var(--muted)" />}
                    <div>
                      <h4 style={{ margin: 0, fontSize: 14 }}>Dashboard PIN Security</h4>
                      <p style={{ margin: '2px 0 0', fontSize: 11 }}>
                        {securityPin ? 'PIN Protection Active' : 'Optional 4-digit access PIN'}
                      </p>
                    </div>
                  </div>
                  {securityPin && (
                    <button
                      className="btn-secondary"
                      style={{ fontSize: 11, padding: '5px 10px', color: 'var(--red)' }}
                      onClick={() => {
                        setSecurityPin('')
                        localStorage.removeItem('aiota-security-pin')
                        setToastMsg('PIN protection removed')
                        setTimeout(() => setToastMsg(''), 2200)
                      }}
                    >
                      Disable PIN
                    </button>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    className="sheet-input"
                    style={{ marginBottom: 0, flex: 1 }}
                    type="password"
                    maxLength={6}
                    value={pinSetupInput}
                    onChange={(e) => setPinSetupInput(e.target.value.replace(/\D/g, ''))}
                    placeholder={securityPin ? 'Enter new 4-digit PIN...' : 'Set 4-digit PIN (e.g. 1234)'}
                  />
                  <button
                    className="btn-primary"
                    style={{ padding: '8px 14px' }}
                    disabled={pinSetupInput.length < 4}
                    onClick={() => {
                      setSecurityPin(pinSetupInput)
                      localStorage.setItem('aiota-security-pin', pinSetupInput)
                      setPinSetupInput('')
                      setToastMsg('Dashboard PIN Lock enabled!')
                      setTimeout(() => setToastMsg(''), 2500)
                    }}
                  >
                    Save PIN
                  </button>
                </div>
              </div>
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
          className={`nav-tab-btn ${tab === 'analytics' ? 'active' : ''}`}
          onClick={() => handleSelectTab('analytics')}
        >
          <div className="nav-icon-wrapper">
            <BarChart3 size={20} />
          </div>
          <span>Analytics</span>
          {tab === 'analytics' && <span className="nav-active-pip" />}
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

      {/* Smart Notifications & Alerts Center */}
      <NotificationsModal
        open={showNotifications}
        onClose={() => setShowNotifications(false)}
        alerts={smartAlerts}
        activities={activities}
        onMarkAllRead={() => setSmartAlerts((prev) => prev.map((a) => ({ ...a, read: true })))}
        onClearAlerts={() => setSmartAlerts([])}
        securityArmed={isArmed}
        onToggleSecurityArmed={() => {
          setIsArmed((v) => {
            const next = !v
            localStorage.setItem('aiota-alerts-armed', String(next))
            return next
          })
        }}
        tempAlertThreshold={tempAlertThreshold}
        onChangeTempThreshold={(v) => {
          setTempAlertThreshold(v)
          localStorage.setItem('aiota-temp-alert', String(v))
        }}
        powerAlertThreshold={powerAlertThreshold}
        onChangePowerThreshold={(v) => {
          setPowerAlertThreshold(v)
          localStorage.setItem('aiota-power-alert', String(v))
        }}
        pushEnabled={pushEnabled}
        onEnablePush={async () => {
          if (typeof Notification === 'undefined') {
            setError('Browser notifications are unavailable in this browser.')
            return
          }
          const perm = await Notification.requestPermission()
          const ok = perm === 'granted'
          setPushEnabled(ok)
          localStorage.setItem('aiota-push-alerts', String(ok))
          setToastMsg(ok ? 'Browser push alerts enabled' : 'Push permission denied')
          setTimeout(() => setToastMsg(''), 2500)
        }}
      />

      {/* Optional Dashboard PIN Lock Screen */}
      {isLocked && securityPin && (
        <div className="pin-lock-overlay">
          <div className="pin-lock-card">
            <div style={{ width: 48, height: 48, borderRadius: 14, background: 'rgba(99, 102, 241, 0.18)', color: 'var(--accent-light)', display: 'grid', placeItems: 'center', margin: '0 auto 12px' }}>
              <ShieldCheck size={24} />
            </div>
            <h3 style={{ margin: '0 0 6px' }}>AIOTA Security Lock</h3>
            <p style={{ margin: '0 0 14px', fontSize: 12, color: 'var(--muted)' }}>
              Enter your security PIN to access controls
            </p>
            <input
              className="sheet-input"
              type="password"
              maxLength={6}
              autoFocus
              style={{ textAlign: 'center', letterSpacing: 6, fontSize: 18 }}
              value={pinEntry}
              onChange={(e) => {
                setPinError('')
                setPinEntry(e.target.value.replace(/\D/g, ''))
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (pinEntry === securityPin) {
                    setIsLocked(false)
                    setPinEntry('')
                  } else {
                    setPinError('Incorrect PIN')
                  }
                }
              }}
              placeholder="••••"
            />
            {pinError && <p style={{ color: 'var(--red)', fontSize: 12, margin: '0 0 10px' }}>{pinError}</p>}
            <button
              className="btn-primary"
              style={{ width: '100%' }}
              onClick={() => {
                if (pinEntry === securityPin) {
                  setIsLocked(false)
                  setPinEntry('')
                } else {
                  setPinError('Incorrect PIN')
                }
              }}
            >
              Unlock Dashboard
            </button>
          </div>
        </div>
      )}

      {/* Google Assistant-Style AI Voice Command */}
      <GoogleAssistant
        ref={assistantRef}
        open={assistantOpen}
        onOpenChange={setAssistantOpen}
        currentRoomId={selectedRoomId}
        onCommandApplied={async (res) => {
          if (res.navigate_tab) {
            setTab(res.navigate_tab)
          }
          if (res.select_room_id) {
            setSelectedRoomId(res.select_room_id)
          }
          if (res.executed && res.executed.length > 0) {
            setToastMsg(res.reply)
            setTimeout(() => setToastMsg(''), 3000)
            await refresh()
          }
        }}
      />
        </div>
      </div>
    </div>
  )
}
