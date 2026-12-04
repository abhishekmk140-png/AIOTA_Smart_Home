import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AirVent, BarChart3, Bell, Bot, Check, ChevronRight, CircleHelp, Cpu, Edit2, Fan, Home,
  Lightbulb, Moon, MoreVertical, Play, Plus, Power,
  Search, Settings, Sun, Thermometer,
  Trash2, Wifi, Zap, X, PlugZap, Activity as ActivityIcon, Sliders, Globe, RefreshCw
} from 'lucide-react'
import { api, wsUrl, DEFAULT_REMOTE_BACKEND } from './api'
import type { Room, Device, Telemetry, Activity, Scene, NodeStatus, WifiNetworkInfo } from './types'
import { GoogleAssistant, type GoogleAssistantHandle } from './GoogleAssistant'
import { Interactive3DHouse } from './Interactive3DHouse'
import { NotificationsModal, type SmartAlert } from './NotificationsModal'
import { AnalyticsView } from './AnalyticsView'
import { RoomLiveTelemetry } from './RoomLiveTelemetry'
import { loadCachedState, saveCachedState } from './offlineCache'
import aiotaLogo from './assets/aiota-logo.png'

type Tab = 'home' | 'automation' | 'analytics' | 'settings'

const WATTAGE: Record<string, number> = { light: 15, fan: 65, ac: 1400, socket: 120 }
const KIND_ORDER: Record<string, number> = { light: 0, fan: 1, ac: 2, socket: 3 }

const LiveHeaderGreeting = memo(function LiveHeaderGreeting({
  activeCount,
  totalDevices,
  onlineNodes,
}: {
  activeCount: number
  totalDevices: number
  onlineNodes: number
}) {
  const [currentTime, setCurrentTime] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  const hr = currentTime.getHours()
  const greeting =
    hr >= 5 && hr < 12
      ? { title: 'Good morning', isNight: false, sub: 'Control and monitor your smart office' }
      : hr >= 12 && hr < 17
        ? { title: 'Good afternoon', isNight: false, sub: 'Control and monitor your smart office' }
        : { title: 'Good evening', isNight: true, sub: 'Control and monitor your smart office' }

  const dayName = currentTime.toLocaleDateString('en-US', { weekday: 'long' })
  const dateStr = currentTime.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  const timeStr = currentTime.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true })

  return (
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
        <p>{greeting.sub} · {activeCount} of {totalDevices} appliances active</p>
      </div>
      <div className="node-pulse-badge">
        <span className="node-pulse-dot" />
        <span>{onlineNodes || 3} Nodes Live</span>
      </div>
    </div>
  )
})

const iconFor = (kind: string) =>
  kind === 'fan' ? Fan : kind === 'ac' ? AirVent : kind === 'socket' ? PlugZap : Lightbulb

const sceneIconFor = (icon: string) =>
  icon === 'Sun' ? Sun : icon === 'Power' ? Power : icon === 'Zap' ? Zap : icon === 'Bot' ? Bot : Moon

export default function App() {
  const initialCache = useMemo(() => loadCachedState(), [])
  const [tab, setTab] = useState<Tab>('home')
  const [theme, setTheme] = useState<'dark' | 'light'>(() => (localStorage.getItem('aiota-theme') as 'dark' | 'light') || 'dark')
  const [selectedRoomId, setSelectedRoomId] = useState<number>(() => initialCache.rooms[0]?.id || 1)

  const [rooms, setRooms] = useState<Room[]>(() => initialCache.rooms)
  const [devices, setDevices] = useState<Device[]>(() => initialCache.devices)
  const [telemetry, setTelemetry] = useState<Telemetry[]>([])
  const [activities, setActivities] = useState<Activity[]>([])
  const [scenes, setScenes] = useState<Scene[]>(() => initialCache.scenes)
  const [nodes, setNodes] = useState<NodeStatus[]>(() => initialCache.nodes)
  const [error, setError] = useState('')
  const [toastMsg, setToastMsg] = useState('')

  // Modals state
  const [showRoomConfig, setShowRoomConfig] = useState(false)
  const [showAddScene, setShowAddScene] = useState(false)
  const [editingScene, setEditingScene] = useState<Scene | null>(null)
  const [showDeviceModal, setShowDeviceModal] = useState(false)
  const [editingDevice, setEditingDevice] = useState<Device | null>(null)
  const [assistantOpen, setAssistantOpen] = useState(false)
  const assistantRef = useRef<GoogleAssistantHandle | null>(null)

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

  // Settings Wi-Fi & Host state
  const isRemoteBrowser =
    typeof window !== 'undefined' &&
    (window.location.hostname.endsWith('vercel.app') || window.location.hostname.includes('trycloudflare.com'))
  const [wifiStatus, setWifiStatus] = useState(
    isRemoteBrowser ? 'Client: Mobile / Remote · Checking Host Wi-Fi...' : 'Host Wi-Fi: Connected (192.168.1.11)'
  )
  const [wifiNetworks, setWifiNetworks] = useState<WifiNetworkInfo[]>(() => {
    try {
      const raw = localStorage.getItem('aiota-cached-wifi')
      return raw ? JSON.parse(raw) : []
    } catch {
      return []
    }
  })
  const [isScanningWifi, setIsScanningWifi] = useState(false)
  const [connectingSsid, setConnectingSsid] = useState<string | null>(null)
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
  const tempOffset = (() => {
    const s = localStorage.getItem('aiota-temp-offset')
    return s ? parseFloat(s) : -1.5
  })()
  const humOffset = (() => {
    const s = localStorage.getItem('aiota-hum-offset')
    return s ? parseFloat(s) : 0
  })()
  const pirInverted = localStorage.getItem('aiota-pir-inverted') === 'true'

  async function refresh() {
    try {
      const [r, d, t, a, scn, nds] = await Promise.all([
        api.rooms(),
        api.devices(),
        api.telemetry(),
        api.activities(),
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
      setScenes(scn)
      setNodes(nds)
      saveCachedState({
        rooms: r,
        devices: d,
        scenes: scn.length > 0 ? scn : undefined,
        nodes: nds.length > 0 ? nds : undefined,
      })
      setError('')
    } catch {
      console.warn('Backend sync paused, retrying...')
    }
  }

  useEffect(() => {
    refresh()
    const id = setInterval(refresh, 20000)
    return () => clearInterval(id)
  }, [])

  const scanWifiNetworks = useCallback(async () => {
    setIsScanningWifi(true)
    try {
      const res = await api.wifiNetworks()
      const nets = res.networks || []
      setWifiNetworks(nets)
      localStorage.setItem('aiota-cached-wifi', JSON.stringify(nets))
      if (res.connected?.ssid) {
        const ip = res.connected.ip_address || '192.168.1.11'
        const sig = res.connected.signal != null ? ` · ${res.connected.signal}%` : ''
        const navConn = (navigator as unknown as { connection?: { type?: string; effectiveType?: string } }).connection
        const clientTag = navConn?.type === 'cellular'
          ? 'Your Phone: Mobile Data · '
          : isRemoteBrowser
            ? 'Client: Remote · '
            : ''
        setWifiStatus(`${clientTag}Host Wi-Fi: ${res.connected.ssid} (${ip}${sig})`)
      }
    } catch {
      // Fallback 1: Try direct ESP32 Wi-Fi scan when on local HTTP
      let loaded = false
      if (typeof window !== 'undefined' && window.location.protocol === 'http:' && esp32Ip.trim()) {
        try {
          const r = await fetch(`http://${esp32Ip.trim()}/api/wifi`, { signal: AbortSignal.timeout(3500) })
          if (r.ok) {
            const data = await r.json()
            if (Array.isArray(data.networks)) {
              setWifiNetworks(data.networks)
              localStorage.setItem('aiota-cached-wifi', JSON.stringify(data.networks))
              if (data.connected?.ssid) {
                setWifiStatus(`ESP32 Connected: ${data.connected.ssid} (${esp32Ip.trim()})`)
              }
              loaded = true
            }
          }
        } catch { }
      }
      // Fallback 2: Restore last cached Wi-Fi networks when laptop backend is offline
      if (!loaded) {
        try {
          const cached = localStorage.getItem('aiota-cached-wifi')
          if (cached) setWifiNetworks(JSON.parse(cached))
        } catch { }
      }
    } finally {
      setIsScanningWifi(false)
    }
  }, [esp32Ip])

  useEffect(() => {
    if (tab !== 'settings') return
    void scanWifiNetworks()
  }, [tab, scanWifiNetworks])

  useEffect(() => {
    if (tab !== 'automation') return
    const pollNodes = async () => {
      try {
        const nds = await api.nodes()
        setNodes(nds)
      } catch { }
    }
    void pollNodes()
    const id = setInterval(pollNodes, 5000)
    return () => clearInterval(id)
  }, [tab])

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
  const liveWatts = devices.reduce((sum, d) => (d.is_on ? sum + (WATTAGE[d.kind] || 30) : sum), 12)
  const todayKwh = latest?.energy_kwh ?? (liveWatts * 0.018)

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
  }, [displayTemp, liveWatts, isArmed, isOccupied, tempAlertThreshold, powerAlertThreshold])

  const unreadAlertCount = smartAlerts.filter((a) => !a.read).length

  const filteredDevices = useMemo(
    () =>
      devices
        .filter((d) => d.room_id === selectedRoomId)
        .slice()
        .sort((a, b) => {
          const ka = KIND_ORDER[a.kind] ?? 9
          const kb = KIND_ORDER[b.kind] ?? 9
          return ka !== kb ? ka - kb : a.channel - b.channel
        }),
    [devices, selectedRoomId]
  )

  const handleSelectTab = useCallback((newTab: Tab) => {
    setTab(newTab)
  }, [])

  // 1. Instant Optimistic Toggle (0ms visual latency) - Synced per room node
  const toggle = useCallback(async (d: Device, explicitState?: boolean) => {
    const nextState = explicitState !== undefined ? explicitState : !d.is_on
    const normName = d.name.trim().toLowerCase()

    // Find all appliances sharing the exact same channel OR name in this particular room node
    let matchingPeerIds: number[] = []
    let updatedDevices: Device[] = []
    setDevices((prev) => {
      matchingPeerIds = prev
        .filter((item) =>
          (item.channel === d.channel || item.name.trim().toLowerCase() === normName) &&
          item.room_id === d.room_id &&
          item.node_id === d.node_id
        )
        .map((item) => item.id)
      updatedDevices = prev.map((item) =>
        matchingPeerIds.includes(item.id) ? { ...item, is_on: nextState } : item
      )
      return updatedDevices
    })

    try {
      await api.toggle(d.id, nextState)
      saveCachedState({ devices: updatedDevices })
    } catch {
      // Keep standalone mobile UI responsive when laptop backend is offline
      saveCachedState({ devices: updatedDevices })
    }
  }, [])

  // 2. Room Master Toggle (Instant update)
  const handleToggleRoom = useCallback(async (roomId: number, isOn: boolean) => {
    let updatedDevices: Device[] = []
    setDevices((prev) => {
      updatedDevices = prev.map((item) => (item.room_id === roomId ? { ...item, is_on: isOn } : item))
      return updatedDevices
    })
    setToastMsg(`Switched all devices in room ${isOn ? 'ON' : 'OFF'}`)
    setTimeout(() => setToastMsg(''), 2500)

    try {
      await api.toggleRoom(roomId, isOn)
      saveCachedState({ devices: updatedDevices })
    } catch {
      saveCachedState({ devices: updatedDevices })
    }
  }, [])

  // 2b. Click Room in 3D House: turn clicked room's LED bulbs ON and turn other rooms' LED bulbs OFF
  const handleRoomLightFocus = useCallback(async (targetRoomId: number) => {
    setSelectedRoomId(targetRoomId)
    const isRealLight = (d: Device) => d.kind === 'light' && d.name.trim().toUpperCase() !== 'AC'
    let changed: { device: Device; desired: boolean }[] = []

    setDevices((prev) => {
      changed = prev
        .filter((d) => isRealLight(d))
        .map((d) => ({ device: d, desired: d.room_id === targetRoomId }))
        .filter((u) => u.device.is_on !== u.desired)
      if (changed.length === 0) return prev
      const desiredById = new Map(changed.map((u) => [u.device.id, u.desired]))
      return prev.map((d) => (desiredById.has(d.id) ? { ...d, is_on: desiredById.get(d.id)! } : d))
    })

    const seenTransport = new Set<string>()
    for (const { device, desired } of changed) {
      const key = `${device.node_id}:${device.room_id}:${device.channel}`
      if (seenTransport.has(key)) continue
      seenTransport.add(key)
      api.toggle(device.id, desired).catch(() => { })
    }
  }, [])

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
      // Fallback: try direct LAN probe when opened over local HTTP
      if (typeof window !== 'undefined' && window.location.protocol === 'http:') {
        try {
          const r = await fetch(`http://${esp32Ip.trim()}/health`, { signal: AbortSignal.timeout(3000) })
          if (r.ok) {
            setEsp32Status(`Connected: Waveshare ESP32-S3 6CH (Direct LAN ${esp32Ip.trim()})`)
            setToastMsg(`Waveshare ESP32-S3 reached directly at ${esp32Ip.trim()}`)
            return
          }
        } catch { }
      }
      const isHttps = typeof window !== 'undefined' && window.location.protocol === 'https:'
      let backendOnline = false
      try {
        const h = await fetch(`${apiHostInput.trim().replace(/\/+$/, '') || window.location.origin}/api/health`, {
          signal: AbortSignal.timeout(2500),
        })
        backendOnline = h.ok
      } catch { }
      if (backendOnline) {
        setEsp32Status(`Unreachable: ESP32 not responding at ${esp32Ip.trim()}`)
        setError(`ESP32 did not respond at ${esp32Ip.trim()}`)
      } else {
        setEsp32Status(
          isHttps
            ? 'Backend offline: Deploy render.yaml to control ESP32 when laptop is off'
            : 'Unreachable: Failed to connect'
        )
        setError(
          isHttps
            ? 'Laptop backend is off. Deploy backend/ via render.yaml (MQTT) to reach ESP32 from Vercel when laptop is off.'
            : `Cannot reach ESP32 at ${esp32Ip.trim()}`
        )
      }
    } finally {
      setIsTestingEsp32(false)
    }
  }

  async function handleConnectWifi(ssid: string) {
    setConnectingSsid(ssid)
    setWifiStatus(`Connecting automatically to ${ssid}...`)
    try {
      const res = await api.connectWifi(ssid)
      await scanWifiNetworks()
      if (res.ok) {
        setToastMsg(res.message)
      } else {
        setError(res.message)
      }
      setTimeout(() => setToastMsg(''), 3500)
    } catch {
      setError(`Could not connect to ${ssid}`)
      await scanWifiNetworks()
    } finally {
      setConnectingSsid(null)
    }
  }

  return (
    <div className="mobile-app">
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
                <span className="brand-smart-home">SMART OFFICE</span>
              </div>
            </div>
            <div className="top-icons">
              <button
                className="icon-pill-btn"
                style={{ position: 'relative' }}
                title="Smart Notifications & Alerts"
                onClick={() => setShowNotifications(true)}
              >
                <Bell size={17} color={unreadAlertCount > 0 ? '#f59e0b' : 'currentColor'} />
                {unreadAlertCount > 0 && (
                  <span className="bell-badge-dot">{unreadAlertCount > 9 ? '9+' : unreadAlertCount}</span>
                )}
              </button>
              <button className="icon-pill-btn" title="Toggle theme" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
                {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
              </button>
              <button className="icon-pill-btn" title="Add device" onClick={() => openAddDevice()}>
                <Plus size={17} />
              </button>
            </div>
          </div>

          <LiveHeaderGreeting
            activeCount={activeCount}
            totalDevices={devices.length}
            onlineNodes={onlineNodes}
          />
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
            {/* 1. Live Environment Overview Strip */}
            <div className="env-strip">
              <div className="env-pill temp">
                <Thermometer size={18} />
                <div className="env-pill-info">
                  <small>Temp</small>
                  <b>{displayTemp}°C</b>
                </div>
              </div>
              <div className="env-pill hum">
                <ActivityIcon size={18} />
                <div className="env-pill-info">
                  <small>Humidity</small>
                  <b>{displayHum}%</b>
                </div>
              </div>
              <div className="env-pill power">
                <Zap size={18} />
                <div className="env-pill-info">
                  <small>Power Draw</small>
                  <b>{liveWatts} W</b>
                </div>
              </div>
            </div>

            {/* 1b. Interactive 3-Room 3D House (Click Room to Control & View Sensors) */}
            <Interactive3DHouse
              theme={theme}
              rooms={rooms}
              devices={devices}
              nodes={nodes}
              telemetry={telemetry}
              selectedRoomId={selectedRoomId}
              onSelectRoom={setSelectedRoomId}
              onRoomLightFocus={handleRoomLightFocus}
              onToggleRoom={handleToggleRoom}
              onToggleDevice={toggle}
              displayTemp={displayTemp}
              displayHum={displayHum}
              isOccupied={isOccupied}
              wattageMap={WATTAGE}
            />

            {/* 2. Room Navigation Pills */}
            <div className="room-filter-bar" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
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
          </>
        )}

        {/* 2. AUTOMATION TAB */}
        {tab === 'automation' && (
          <div className="app-section">
            <RoomLiveTelemetry
              nodes={nodes}
              telemetry={telemetry}
              fallbackTemp={displayTemp}
              fallbackHum={displayHum}
              tempOffset={tempOffset}
              humOffset={humOffset}
            />

            <div className="section-head-row">
              <h3>Automation Scenes ({scenes.length})</h3>
              <button className="section-action-link" onClick={() => openSceneModal()}>
                + New Scene
              </button>
            </div>

            {scenes.length > 0 ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 }}>
                {scenes.map((s) => {
                  const SIcon = sceneIconFor(s.icon)
                  return (
                    <div key={s.id} className="mobile-scene-card" style={{ width: '100%' }}>
                      <div className="scene-card-top">
                        <div className="scene-icon-bubble">
                          <SIcon size={16} />
                        </div>
                        <button
                          className="icon-pill-btn"
                          style={{ width: 26, height: 26 }}
                          title="Configure scene rooms & actions"
                          onClick={() => openSceneModal(s)}
                        >
                          <Sliders size={12} />
                        </button>
                      </div>
                      <div onClick={() => handleApplyScene(s.id)} style={{ cursor: 'pointer' }}>
                        <b>{s.name}</b>
                        <span>{s.actions.length} channels configured</span>
                      </div>
                      <button
                        className="master-chip on"
                        style={{ marginTop: 8, width: '100%', padding: '6px 0', fontSize: 11 }}
                        onClick={() => handleApplyScene(s.id)}
                      >
                        ACTIVATE
                      </button>
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="room-master-card" style={{ justifyContent: 'center', color: 'var(--muted)', fontSize: 12 }}>
                No scenes configured yet. Tap "+ New Scene" to group appliances across rooms for one-tap control.
              </div>
            )}
          </div>
        )}

        {/* 3. DEDICATED ANALYTICS PAGE */}
        {tab === 'analytics' && (
          <AnalyticsView
            liveWatts={liveWatts}
            todayKwh={todayKwh}
            devices={devices}
            rooms={rooms}
            displayTemp={displayTemp}
            displayHum={displayHum}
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
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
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

                {/* Available Wi-Fi Networks (Tap to auto-connect without password) */}
                <div style={{ borderTop: '1px solid var(--line)', paddingTop: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', letterSpacing: 0.4 }}>
                      AVAILABLE WI-FI NETWORKS ({wifiNetworks.length})
                    </span>
                    <button
                      className="master-chip"
                      style={{ height: 'auto', padding: '4px 10px', fontSize: 11, gap: 5 }}
                      onClick={() => void scanWifiNetworks()}
                      disabled={isScanningWifi}
                    >
                      <RefreshCw size={11} style={isScanningWifi ? { animation: 'spin 1s linear infinite' } : undefined} />
                      {isScanningWifi ? 'Scanning...' : 'Scan'}
                    </button>
                  </div>

                  <div style={{ display: 'grid', gap: 6, maxHeight: 230, overflowY: 'auto', paddingRight: 2 }}>
                    {wifiNetworks.map((net) => {
                      const isConnecting = connectingSsid === net.ssid
                      return (
                        <button
                          key={net.ssid}
                          type="button"
                          disabled={Boolean(connectingSsid)}
                          onClick={() => void handleConnectWifi(net.ssid)}
                          style={{
                            width: '100%',
                            justifyContent: 'space-between',
                            padding: '9px 11px',
                            borderRadius: 11,
                            background: net.connected ? 'var(--green-glow)' : 'var(--panel-subtle)',
                            border: `1px solid ${net.connected ? 'rgba(16,185,129,0.4)' : 'var(--line)'}`,
                            textAlign: 'left',
                            gap: 8,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                            <Wifi
                              size={15}
                              color={net.connected ? 'var(--green)' : 'var(--accent-light)'}
                            />
                            <div style={{ minWidth: 0 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <span style={{ fontSize: 12.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {net.ssid}
                                </span>
                                {net.connected && (
                                  <span style={{ fontSize: 9, fontWeight: 800, padding: '1px 6px', borderRadius: 99, background: 'rgba(16,185,129,0.2)', color: 'var(--green)' }}>
                                    CONNECTED
                                  </span>
                                )}
                              </div>
                              <div style={{ fontSize: 10, color: 'var(--muted)', marginTop: 1 }}>
                                {[net.band, net.signal != null ? `${net.signal}% signal` : null, net.saved ? 'Auto-Connect Ready' : net.authentication]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, fontSize: 11 }}>
                            {net.connected ? (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--green)', fontWeight: 700 }}>
                                <Check size={13} /> Active
                              </span>
                            ) : (
                              <span className="master-chip on" style={{ padding: '4px 10px', height: 'auto', fontSize: 10.5 }}>
                                {isConnecting ? 'Connecting...' : 'Connect'}
                              </span>
                            )}
                          </div>
                        </button>
                      )
                    })}

                    {wifiNetworks.length === 0 && (
                      <div style={{ padding: '12px', textAlign: 'center', fontSize: 11, color: 'var(--muted)', background: 'var(--panel-subtle)', borderRadius: 10, border: '1px solid var(--line)' }}>
                        {isScanningWifi ? 'Scanning nearby Wi-Fi networks...' : 'No available Wi-Fi networks detected. Tap Scan to retry.'}
                      </div>
                    )}
                  </div>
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
      )
}
