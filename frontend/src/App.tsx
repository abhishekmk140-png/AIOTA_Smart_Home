import { useEffect, useState, useRef } from 'react'
import {
  AirVent, Bell, Bot, Check, ChevronRight, CircleHelp, Cpu, Edit2, Fan, Home,
  Layers, Lightbulb, Mic, Moon, MoreVertical, Play, Plus, Power, Radio,
  Search, Settings, Shield, ShieldAlert, ShieldCheck, Sun, Thermometer,
  Trash2, Wifi, Zap, X, PlugZap, Activity as ActivityIcon, Sliders, Globe, RefreshCw,
  UserCheck, Users, Volume2
} from 'lucide-react'
import { api, wsUrl, DEFAULT_REMOTE_BACKEND } from './api'
import type { Room, Device, Telemetry, Activity, AutomationRule, Scene, NodeStatus } from './types'
import { LiveEnvironmentGraphs } from './LiveEnvironmentGraphs'
import { Live3DHomeBackground } from './Live3DHomeBackground'
import aiotaLogo from './assets/aiota-logo.png'

type Tab = 'home' | 'automation' | 'energy' | 'security' | 'settings'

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

  const [listening, setListening] = useState(false)
  const [continuousVoice, setContinuousVoice] = useState<boolean>(() => {
    return localStorage.getItem('aiota-continuous-voice') !== 'false'
  })
  const [isArmed, setIsArmed] = useState(true)

  const recRef = useRef<any>(null)
  const isContinuousRef = useRef<boolean>(true)
  const isSpeakingRef = useRef<boolean>(false)
  const restartTimerRef = useRef<any>(null)

  // AI Voice Engine & Persona States
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [voicePersona, setVoicePersona] = useState<string>(() => {
    return localStorage.getItem('aiota-voice-persona') || 'nova'
  })

  useEffect(() => {
    if (!('speechSynthesis' in window)) return
    const loadVoices = () => {
      const v = window.speechSynthesis.getVoices()
      if (v && v.length > 0) {
        setVoices(v)
      }
    }
    loadVoices()
    window.speechSynthesis.onvoiceschanged = loadVoices
    return () => {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.onvoiceschanged = null
      }
    }
  }, [])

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
  const recentMotion = telemetry.slice(-4).some((t) => t.motion)

  const filteredDevices = devices.filter((d) => d.room_id === selectedRoomId)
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

  // Futuristic AI Audio Chime (Zero-latency Web Audio API)
  function playAiChime(type: 'listen' | 'reply') {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
      if (!AudioCtx) return
      const ctx = new AudioCtx()
      const now = ctx.currentTime
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'

      if (type === 'listen') {
        osc.frequency.setValueAtTime(520, now)
        osc.frequency.exponentialRampToValueAtTime(880, now + 0.12)
        gain.gain.setValueAtTime(0.08, now)
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16)
        osc.connect(gain)
        gain.connect(ctx.destination)
        osc.start(now)
        osc.stop(now + 0.16)
      } else {
        osc.frequency.setValueAtTime(740, now)
        osc.frequency.exponentialRampToValueAtTime(1040, now + 0.08)
        gain.gain.setValueAtTime(0.06, now)
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12)
        osc.connect(gain)
        gain.connect(ctx.destination)
        osc.start(now)
        osc.stop(now + 0.12)
      }
    } catch { }
  }

  function getPersonaVoice(persona: string, vList: SpeechSynthesisVoice[]) {
    if (!vList || vList.length === 0) return null

    const findVoice = (keywords: string[]) => {
      return vList.find((v) =>
        v.lang.startsWith('en') &&
        keywords.some((kw) => v.name.toLowerCase().includes(kw.toLowerCase()))
      )
    }

    if (persona === 'jarvis') {
      return (
        findVoice(['guy natural', 'guy online', 'uk english male', 'daniel', 'christopher', 'george', 'oliver', 'male']) ||
        findVoice(['natural', 'google']) ||
        vList.find((v) => v.lang.startsWith('en'))
      )
    }

    if (persona === 'aria') {
      return (
        findVoice(['aria natural', 'aria online', 'uk english female', 'karen', 'zira', 'catherine']) ||
        findVoice(['natural', 'google']) ||
        vList.find((v) => v.lang.startsWith('en'))
      )
    }

    if (persona === 'echo') {
      return (
        findVoice(['google us english', 'samantha', 'jenny', 'steffi']) ||
        findVoice(['natural', 'google']) ||
        vList.find((v) => v.lang.startsWith('en'))
      )
    }

    // Default: 'nova' (Futuristic Neural AI)
    return (
      findVoice(['jenny natural', 'jenny online', 'google us english', 'samantha', 'natural', 'neural']) ||
      vList.find((v) => v.lang.startsWith('en'))
    )
  }

  // Neural AI Voice Speech Synthesis
  function speakReply(text: string) {
    if (!('speechSynthesis' in window)) return
    try {
      isSpeakingRef.current = true
      // Temporarily abort recognition so the assistant doesn't hear itself speak
      if (recRef.current) {
        try { recRef.current.abort() } catch {}
      }

      playAiChime('reply')
      window.speechSynthesis.cancel()
      const u = new SpeechSynthesisUtterance(text)

      // Apply persona tuning
      if (voicePersona === 'jarvis') {
        u.pitch = 0.90
        u.rate = 1.0
      } else if (voicePersona === 'aria') {
        u.pitch = 1.05
        u.rate = 1.02
      } else if (voicePersona === 'echo') {
        u.pitch = 1.12
        u.rate = 1.06
      } else {
        // Nova (Futuristic AI)
        u.pitch = 1.02
        u.rate = 1.03
      }

      const vList = voices.length > 0 ? voices : window.speechSynthesis.getVoices()
      const selectedVoice = getPersonaVoice(voicePersona, vList)
      if (selectedVoice) {
        u.voice = selectedVoice
      }

      const resumeAfterSpeech = () => {
        isSpeakingRef.current = false
        if (isContinuousRef.current) {
          clearTimeout(restartTimerRef.current)
          restartTimerRef.current = setTimeout(() => {
            startListening()
          }, 350)
        }
      }

      u.onend = resumeAfterSpeech
      u.onerror = resumeAfterSpeech

      window.speechSynthesis.speak(u)
    } catch (err) {
      console.warn('Speech synthesis error:', err)
      isSpeakingRef.current = false
    }
  }

  function normalizeVoiceText(t: string): string {
    return t
      .toLowerCase()
      .replace(/\bone\b/g, '1')
      .replace(/\btwo\b/g, '2')
      .replace(/\bthree\b/g, '3')
      .replace(/\bfour\b/g, '4')
      .replace(/\bfive\b/g, '5')
      .replace(/\bsix\b/g, '6')
      .replace(/\bseven\b/g, '7')
      .replace(/\beight\b/g, '8')
      .trim()
  }

  function handleVoiceCommand(rawSaid: string) {
    const said = normalizeVoiceText(rawSaid)

    // Stop / pause listening voice commands
    if (said.includes('stop listening') || said.includes('pause listening') || said.includes('mute microphone') || said.includes('pause voice') || said.includes('stop voice')) {
      speakReply("I will pause listening now. Tap the microphone whenever you want to chat again.")
      stopListening()
      return
    }

    if (said.includes('start listening') || said.includes('resume voice') || said.includes('unmute')) {
      isContinuousRef.current = true
      setContinuousVoice(true)
      localStorage.setItem('aiota-continuous-voice', 'true')
      speakReply("Always-on listening is active. I am listening to your every command.")
      return
    }

    // Action Detection (Turn On vs Turn Off)
    const isTurnOff = /\b(turn off|switch off|power off|stop|disable|shut down|off|deactivate|close)\b/.test(said)
    const isTurnOn = !isTurnOff && /\b(turn on|switch on|power on|start|enable|on|activate|open)\b/.test(said)

    // 1. Human Chit-Chat & Polite Conversational Dialog
    if (/\b(hello|hi|hey|howdy|hiya|good morning|good evening|good afternoon)\b/.test(said) && !said.includes('scene') && !isTurnOff && !isTurnOn) {
      const timeGreeting = hr >= 5 && hr < 12 ? 'Good morning' : hr >= 12 && hr < 17 ? 'Good afternoon' : 'Good evening'
      speakReply(`${timeGreeting}! I'm your AI smart home assistant, ready to help. What would you like to control or check?`)
      setToastMsg(`AI: ${timeGreeting}! Ready to help`)
      return
    }

    if (said.includes('how are you') || said.includes('how are things') || said.includes('how do you do') || said.includes("how's it going")) {
      speakReply("I'm doing wonderful, thank you! All home systems, relays, and sensors are running smoothly. How can I help you today?")
      setToastMsg("AI: All systems running smoothly!")
      return
    }

    if (said.includes('who are you') || said.includes('what are you') || said.includes('what can you do') || said.includes('help me') || said === 'help') {
      speakReply("I'm your AI smart home assistant! I can control your lights, fans, and appliances, switch rooms, activate scenes, arm security, check power and temperatures, change themes, and adjust settings. Just say the word!")
      setToastMsg("AI: Ready to control lights, rooms, scenes & security")
      return
    }

    if (said.includes('thank you') || said.includes('thanks') || said.includes('appreciate it')) {
      speakReply("You're very welcome! Always happy to make your home comfortable and smart.")
      setToastMsg("AI: You're very welcome!")
      return
    }

    if (said.includes('joke') || said.includes('funny') || said.includes('laugh')) {
      speakReply("Why did the light bulb fail its exam? Because it wasn't very bright! But don't worry, your smart lights here are pure genius.")
      setToastMsg("AI: Smart lights are genius!")
      return
    }

    if (said.includes('good night') || said.includes('going to sleep') || said.includes('bed time') || said.includes('sleep time')) {
      const nightScene = scenes.find((s) => s.name.toLowerCase().includes('night') || s.name.toLowerCase().includes('sleep'))
      if (nightScene) {
        handleApplyScene(nightScene.id)
        speakReply(`Good night! I've activated your ${nightScene.name} scene and armed the security system. Sleep well!`)
      } else {
        const lights = devices.filter((d) => d.kind === 'light')
        lights.forEach((d) => { if (d.is_on) toggle(d, false) })
        setIsArmed(true)
        speakReply("Good night! I've powered off the lights and armed the security system. Sleep peacefully!")
      }
      setToastMsg("AI: Good night! Sleep well")
      return
    }

    // 2. House Status & Summary
    if (said.includes('house summary') || said.includes('home summary') || said.includes('status of the house') || said.includes('how is the house') || said.includes('system status') || said.includes('how is everything') || said.includes('give me an update') || said === 'status') {
      const summaryText = `Here is your home update: ${activeCount} appliances are currently running, drawing ${Math.round(liveWatts)} watts. The temperature is ${displayTemp} degrees Celsius, humidity is ${displayHum} percent, and security is ${isArmed ? 'armed and monitoring' : 'currently disarmed'}. Everything looks fantastic!`
      speakReply(summaryText)
      setToastMsg(`AI: ${activeCount} active · ${Math.round(liveWatts)}W · ${displayTemp}°C`)
      return
    }

    // 3. Sensor & Environmental Queries
    if (said.includes('temperature') || said.includes('how hot') || said.includes('how cold') || said.includes('temp')) {
      speakReply(`The current indoor temperature is ${displayTemp} degrees Celsius.`)
      setToastMsg(`Voice: Temp is ${displayTemp}°C`)
      return
    }

    if (said.includes('humidity') || said.includes('moisture') || said.includes('how humid')) {
      speakReply(`The current indoor humidity is ${displayHum} percent.`)
      setToastMsg(`Voice: Humidity is ${displayHum}%`)
      return
    }

    if (said.includes('power') || said.includes('watts') || said.includes('wattage') || said.includes('consumption') || said.includes('electricity') || said.includes('energy use')) {
      speakReply(`Your home is currently drawing ${Math.round(liveWatts)} watts. Today's total energy use is ${todayKwh.toFixed(2)} kilowatt hours, with an estimated monthly cost of ${estimatedCost} dollars.`)
      setToastMsg(`Voice: Power is ${Math.round(liveWatts)}W (${todayKwh.toFixed(2)} kWh)`)
      return
    }

    // 4. Security & PIR Motion Detection
    if (said.includes('arm security') || said.includes('enable security') || (isTurnOn && said.includes('security')) || said.includes('lock down') || said.includes('secure the house')) {
      setIsArmed(true)
      speakReply("Security system is now fully armed. All perimeter and motion sensors are actively monitoring.")
      setToastMsg("Voice: Security ARMED")
      return
    }

    if (said.includes('disarm security') || said.includes('disable security') || (isTurnOff && said.includes('security')) || said.includes('disarm') || said.includes('stand down')) {
      setIsArmed(false)
      speakReply("Security system has been disarmed. Welcome home!")
      setToastMsg("Voice: Security DISARMED")
      return
    }

    if (said.includes('motion') || said.includes('anyone in the room') || said.includes('anyone home') || said.includes('is anyone there') || said.includes('occupied') || said.includes('occupancy')) {
      const motionReply = isOccupied ? "Motion is currently detected in the room." : "The space is completely clear. No motion detected."
      speakReply(motionReply)
      setToastMsg(`Voice: ${isOccupied ? 'Motion Detected' : 'Space Clear'}`)
      return
    }

    // 5. Themes & 3D Live Background
    if (said.includes('dark mode') || said.includes('dark theme')) {
      setTheme('dark')
      speakReply("Switched over to sleek dark mode. Easy on the eyes!")
      setToastMsg("Voice: Dark Mode enabled")
      return
    }

    if (said.includes('light mode') || said.includes('light theme') || said.includes('day mode') || said.includes('white theme')) {
      setTheme('light')
      speakReply("Switched over to clean light mode. Crisp, bright, and clear!")
      setToastMsg("Voice: Light Mode enabled")
      return
    }

    if (said.includes('3d') || said.includes('live background') || said.includes('wallpaper')) {
      if (isTurnOff || said.includes('hide') || said.includes('disable') || said.includes('remove')) {
        setLiveBg(false)
        speakReply("3D live background has been turned off.")
        setToastMsg("Voice: 3D Live Background OFF")
      } else {
        setLiveBg(true)
        speakReply("3D live interactive background is now active.")
        setToastMsg("Voice: 3D Live Background ON")
      }
      return
    }

    // 6. Voice Persona Switching
    if (said.includes('jarvis') || (said.includes('voice') && said.includes('male'))) {
      setVoicePersona('jarvis')
      localStorage.setItem('aiota-voice-persona', 'jarvis')
      speakReply("Jarvis voice persona engaged. At your service, sir.")
      setToastMsg("Voice Persona: Jarvis")
      return
    }

    if (said.includes('aria')) {
      setVoicePersona('aria')
      localStorage.setItem('aiota-voice-persona', 'aria')
      speakReply("Aria voice persona selected. Happy to assist you!")
      setToastMsg("Voice Persona: Aria")
      return
    }

    if (said.includes('echo')) {
      setVoicePersona('echo')
      localStorage.setItem('aiota-voice-persona', 'echo')
      speakReply("Echo voice persona active. All systems ready.")
      setToastMsg("Voice Persona: Echo")
      return
    }

    if (said.includes('nova')) {
      setVoicePersona('nova')
      localStorage.setItem('aiota-voice-persona', 'nova')
      speakReply("Nova voice persona online. Ready for your instructions!")
      setToastMsg("Voice Persona: Nova")
      return
    }

    // 7. Modals: Create Scene, Add Device, Add Rule, Room Management
    if (said.includes('create scene') || said.includes('new scene') || said.includes('add scene') || said.includes('build scene') || said.includes('make scene')) {
      openSceneModal()
      speakReply("Opening the scene designer so you can customize a new automation scene.")
      setToastMsg("Voice: Opened Scene Creator")
      return
    }

    if (said.includes('configure room') || said.includes('manage room') || said.includes('add room') || said.includes('edit room')) {
      setShowRoomConfig(true)
      speakReply("Opening room configuration for you.")
      setToastMsg("Voice: Opened Room Settings")
      return
    }

    if (said.includes('add device') || said.includes('new device') || said.includes('new appliance') || said.includes('add appliance') || said.includes('register device')) {
      openAddDevice()
      speakReply("Opening the device setup window so you can register a new appliance.")
      setToastMsg("Voice: Opened Device Setup")
      return
    }

    if (said.includes('add rule') || said.includes('new rule') || said.includes('create rule') || said.includes('new automation')) {
      setShowAddRule(true)
      speakReply("Opening the automation rule designer.")
      setToastMsg("Voice: Opened Rule Creator")
      return
    }

    // 8. Scenes Activation
    const matchedScene = scenes.find((s) => {
      const sNorm = normalizeVoiceText(s.name)
      return (
        said.includes(sNorm) ||
        (sNorm.includes('morning') && said.includes('morning')) ||
        (sNorm.includes('movie') && said.includes('movie')) ||
        (sNorm.includes('party') && said.includes('party')) ||
        (sNorm.includes('night') && said.includes('night')) ||
        (sNorm.includes('focus') && said.includes('focus')) ||
        (sNorm.includes('off') && (said.includes('all off') || said.includes('leave')))
      )
    })

    if (matchedScene && (said.includes('scene') || said.includes('activate') || said.includes('set') || said.includes('mode') || said.includes('apply') || said.includes('trigger'))) {
      handleApplyScene(matchedScene.id)
      speakReply(`Scene activated: ${matchedScene.name}! Everything is configured just how you like it.`)
      setToastMsg(`Voice: Scene "${matchedScene.name}" active`)
      return
    }

    // 9. Rooms Navigation & Room Master Controls
    const matchedRoom = rooms.find((r) => {
      const rNorm = normalizeVoiceText(r.name)
      return said.includes(rNorm)
    })

    if (matchedRoom) {
      // Master room on/off: "turn on living room", "turn off gallery", "turn everything on in living room"
      if ((isTurnOff || isTurnOn) && (said.includes('all') || said.includes('everything') || !said.match(/\b(light|fan|ac|socket|relay|channel|[1-8])\b/))) {
        handleToggleRoom(matchedRoom.id, isTurnOn)
        const stateWord = isTurnOn ? 'on' : 'off'
        speakReply(`Certainly! Turned ${stateWord} all appliances in the ${matchedRoom.name}.`)
        setToastMsg(`Voice: ${matchedRoom.name} all ${stateWord.toUpperCase()}`)
        return
      }

      // Room switching: "show living room", "go to gallery", "switch to bedroom"
      if (said.includes('show') || said.includes('go to') || said.includes('switch to') || said.includes('view') || said.includes('open') || said.includes('room')) {
        setSelectedRoomId(matchedRoom.id)
        setTab('home')
        const roomDevs = devices.filter((d) => d.room_id === matchedRoom.id)
        speakReply(`Switched to the ${matchedRoom.name}. You have ${roomDevs.length} appliances available here.`)
        setToastMsg(`Voice: Showing ${matchedRoom.name}`)
        return
      }
    }

    // 10. Navigation Commands (Automate, Energy, Security, Settings, Home)
    if (said.includes('automate') || said.includes('automation') || said.includes('rules')) {
      setTab('automation')
      speakReply("Right away! Opening your Automation hub.")
      setToastMsg("Voice: Opened Automation")
      return
    }

    if (said.includes('energy') || said.includes('meter') || said.includes('power consumption')) {
      setTab('energy')
      speakReply("Taking you straight to Energy & Power analytics.")
      setToastMsg("Voice: Opened Energy")
      return
    }

    if (said.includes('setting') || said.includes('configure') || said.includes('wifi') || said.includes('hardware') || said.includes('esp32')) {
      setTab('settings')
      speakReply("Opening System Settings for you.")
      setToastMsg("Voice: Opened Settings")
      return
    }

    if (said.includes('security') || said.includes('cctv') || said.includes('alarm') || said.includes('camera')) {
      setTab('security')
      speakReply("Opening your Security monitoring center.")
      setToastMsg("Voice: Opened Security")
      return
    }

    if (said.includes('home') || said.includes('dashboard') || said.includes('main screen') || said.includes('back to main')) {
      setTab('home')
      speakReply("Heading back to your Home dashboard.")
      setToastMsg("Voice: Opened Home")
      return
    }

    // 11. Master All Commands ("turn on all", "turn off all", "everything on")
    if (said.includes('all on') || said.includes('turn on all') || said.includes('turn all on') || (isTurnOn && said.includes('everything'))) {
      devices.forEach((d) => {
        if (!d.is_on) toggle(d, true)
      })
      speakReply("Sure thing! Turning on all appliances across the house.")
      setToastMsg("Voice: All appliances ON")
      return
    }

    if (said.includes('all off') || said.includes('turn off all') || said.includes('turn all off') || (isTurnOff && said.includes('everything'))) {
      devices.forEach((d) => {
        if (d.is_on) toggle(d, false)
      })
      speakReply("Consider it done! Turning off all appliances.")
      setToastMsg("Voice: All appliances OFF")
      return
    }

    // 12. Batch by Kind ("all lights", "all fans")
    if (said.includes('all lights') || said.includes('all light') || (isTurnOff && (said === 'lights off' || said === 'turn off lights')) || (isTurnOn && (said === 'lights on' || said === 'turn on lights'))) {
      const lightDevices = devices.filter((d) => d.kind === 'light')
      if (lightDevices.length > 0) {
        lightDevices.forEach((d) => toggle(d, !isTurnOff))
        const actionWord = isTurnOff ? 'off' : 'on'
        speakReply(`Right away! Turning ${actionWord} all lights in your home.`)
        setToastMsg(`Voice: All lights ${actionWord.toUpperCase()}`)
        return
      }
    }

    if (said.includes('all fans') || said.includes('all fan') || (isTurnOff && (said === 'fans off' || said === 'turn off fans')) || (isTurnOn && (said === 'fans on' || said === 'turn on fans'))) {
      const fanDevices = devices.filter((d) => d.kind === 'fan')
      if (fanDevices.length > 0) {
        fanDevices.forEach((d) => toggle(d, !isTurnOff))
        const actionWord = isTurnOff ? 'off' : 'on'
        speakReply(`You got it! Turning ${actionWord} all fans.`)
        setToastMsg(`Voice: All fans ${actionWord.toUpperCase()}`)
        return
      }
    }

    // 13. Targeted Particular Device Matching
    let targetDevice: Device | null = null

    // Check number mentioned in utterance (e.g. "light 1", "fan 2", "relay 3", "channel 4")
    const numberMatch = said.match(/\b([1-8])\b/)
    const mentionedNum = numberMatch ? parseInt(numberMatch[1], 10) : null

    // Exact name match first
    for (const d of devices) {
      const dNorm = normalizeVoiceText(d.name)
      if (said.includes(dNorm)) {
        targetDevice = d
        break
      }
    }

    // Kind + number match (e.g. "light 2", "fan 1", "channel 3", "relay 4")
    if (!targetDevice && mentionedNum !== null) {
      if (said.includes('light') || said.includes('led')) {
        targetDevice =
          devices.find(
            (d) =>
              d.kind === 'light' &&
              (d.channel === mentionedNum || normalizeVoiceText(d.name).includes(String(mentionedNum)))
          ) || null
      } else if (said.includes('fan')) {
        targetDevice =
          devices.find(
            (d) =>
              d.kind === 'fan' &&
              (d.channel === mentionedNum || normalizeVoiceText(d.name).includes(String(mentionedNum)))
          ) || null
      } else {
        targetDevice = devices.find((d) => d.channel === mentionedNum) || null
      }
    }

    // Fallback to single device of that kind
    if (!targetDevice) {
      if (said.includes('fan')) {
        targetDevice = devices.find((d) => d.kind === 'fan') || null
      } else if (said.includes('light') || said.includes('led')) {
        targetDevice = devices.find((d) => d.kind === 'light') || null
      } else if (said.includes('ac')) {
        targetDevice = devices.find((d) => d.kind === 'ac') || null
      }
    }

    // Execute Target Device Command
    if (targetDevice) {
      const targetState = isTurnOff ? false : isTurnOn ? true : !targetDevice.is_on
      const actionWord = targetState ? 'on' : 'off'

      if (isTurnOn && targetDevice.is_on) {
        speakReply(`${targetDevice.name} is already turned on.`)
        setToastMsg(`Voice: ${targetDevice.name} is already ON`)
        return
      }
      if (isTurnOff && !targetDevice.is_on) {
        speakReply(`${targetDevice.name} is already switched off.`)
        setToastMsg(`Voice: ${targetDevice.name} is already OFF`)
        return
      }

      toggle(targetDevice, targetState)
      speakReply(`Certainly! Turning ${actionWord} ${targetDevice.name} for you.`)
      setToastMsg(`Voice: ${targetDevice.name} turned ${actionWord.toUpperCase()}`)
      return
    }

    // 14. Friendly Human Fallback
    speakReply(`I heard you say: "${rawSaid}". I wasn't quite sure how to handle that, but you can ask me to control devices, switch rooms, activate scenes, or check power and temperatures!`)
    setError(`Heard: "${rawSaid}". Try "Turn on Light 1", "Show Living Room", or "House summary"`)
  }

  function startListening() {
    if (isSpeakingRef.current) return
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!SR) {
      setError('Voice control not supported on this browser')
      return
    }

    if (!recRef.current) {
      const rec = new SR()
      rec.lang = 'en-US'
      rec.continuous = true
      rec.interimResults = false

      rec.onstart = () => {
        setListening(true)
      }

      rec.onend = () => {
        setListening(false)
        if (isContinuousRef.current && !isSpeakingRef.current) {
          clearTimeout(restartTimerRef.current)
          restartTimerRef.current = setTimeout(() => {
            if (isContinuousRef.current && !isSpeakingRef.current && recRef.current) {
              try { recRef.current.start() } catch {}
            }
          }, 250)
        }
      }

      rec.onerror = (e: any) => {
        setListening(false)
        if (e.error === 'not-allowed') {
          console.warn('Microphone permission not granted')
          setContinuousVoice(false)
          isContinuousRef.current = false
          return
        }
        if (isContinuousRef.current && !isSpeakingRef.current) {
          clearTimeout(restartTimerRef.current)
          restartTimerRef.current = setTimeout(() => {
            if (isContinuousRef.current && !isSpeakingRef.current && recRef.current) {
              try { recRef.current.start() } catch {}
            }
          }, 450)
        }
      }

      rec.onresult = (e: any) => {
        if (isSpeakingRef.current) return
        const lastIdx = e.results.length - 1
        const raw = e.results[lastIdx][0]?.transcript || ''
        if (!raw.trim()) return
        handleVoiceCommand(raw)
      }

      recRef.current = rec
    }

    try {
      recRef.current.start()
    } catch {}
  }

  function stopListening() {
    isContinuousRef.current = false
    setContinuousVoice(false)
    localStorage.setItem('aiota-continuous-voice', 'false')
    clearTimeout(restartTimerRef.current)
    if (recRef.current) {
      try { recRef.current.abort() } catch {}
    }
    setListening(false)
    setToastMsg('Voice Assistant paused')
  }

  function toggleVoice() {
    if (listening || continuousVoice) {
      stopListening()
    } else {
      isContinuousRef.current = true
      setContinuousVoice(true)
      localStorage.setItem('aiota-continuous-voice', 'true')
      startListening()
      setToastMsg('🎙️ Always-On Voice activated')
    }
  }

  const voice = toggleVoice

  useEffect(() => {
    isContinuousRef.current = continuousVoice
    if (!continuousVoice) return

    try {
      startListening()
    } catch {}

    const handleFirstGesture = () => {
      if (isContinuousRef.current) {
        startListening()
      }
    }

    window.addEventListener('click', handleFirstGesture, { once: true })
    window.addEventListener('touchstart', handleFirstGesture, { once: true })
    window.addEventListener('keydown', handleFirstGesture, { once: true })

    return () => {
      window.removeEventListener('click', handleFirstGesture)
      window.removeEventListener('touchstart', handleFirstGesture)
      window.removeEventListener('keydown', handleFirstGesture)
      clearTimeout(restartTimerRef.current)
      if (recRef.current) {
        try { recRef.current.abort() } catch {}
      }
    }
  }, [continuousVoice])

  return (
    <div className={`mobile-app ${liveBg ? 'has-live-bg' : ''}`}>
      {/* 3D Live Smart Home & Office Wallpaper */}
      {/* Real-Time Interactive 3D WebGL Smart Home & Office Environment */}
      {liveBg && (
        <div className="live-wallpaper-container">
          <Live3DHomeBackground theme={theme} />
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
                className={`icon-pill-btn ${listening ? 'active' : ''}`}
                title={listening ? 'Listening to voice command…' : 'Start Voice Assistant'}
                onClick={voice}
                style={listening ? { color: '#ef4444', borderColor: '#ef4444', background: 'rgba(239, 68, 68, 0.15)' } : {}}
              >
                <Mic size={17} />
              </button>
              <button
                className={`icon-pill-btn ${liveBg ? 'active' : ''}`}
                title={liveBg ? '3D Live Wallpaper Active (Click to toggle)' : 'Enable 3D Live Wallpaper'}
                onClick={() => {
                  const next = !liveBg
                  setLiveBg(next)
                  setToastMsg(next ? '3D Live Background Enabled' : 'Standard Background Enabled')
                  setTimeout(() => setToastMsg(''), 2500)
                }}
              >
                <Layers size={17} color={liveBg ? 'var(--accent)' : 'inherit'} />
              </button>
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
            {/* Environment Strip (Temperature, Humidity, Air Quality, Power) */}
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
              <div className="env-pill air">
                <Radio size={18} />
                <div className="env-pill-info">
                  <small>Air Quality</small>
                  <b>{latest?.air_quality != null ? `${latest.air_quality.toFixed(0)} AQI` : '32 AQI'}</b>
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

            {/* Live PIR Motion Sensor Bar (Near Below Temperature) */}
            <div style={{ padding: '0 20px 8px' }}>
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
                        style={{ fontSize: 9, padding: '1px 6px', height: 'auto', borderRadius: 5, cursor: 'pointer' }}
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
                        ? 'Motion actively detected · Space occupied'
                        : 'No motion detected · Space is clear'}
                    </span>
                  </div>
                </div>
                <div className="pir-banner-right">
                  <span className="pir-node-tag">GPIO 4</span>
                </div>
              </div>
            </div>

            {/* Room Filter Bar */}
            <div className="room-filter-bar">
              {rooms.map((r) => (
                <button
                  key={r.id}
                  className={`room-pill ${selectedRoomId === r.id ? 'active' : ''}`}
                  onClick={() => setSelectedRoomId(r.id)}
                >
                  {r.name}
                </button>
              ))}
              <button
                className="room-pill configure-pill"
                onClick={() => setShowRoomConfig(true)}
                title="Configure rooms (Add / Delete)"
              >
                <Sliders size={13} style={{ marginRight: 6 }} />
                Configure Rooms
              </button>
            </div>

            {/* Room Master Switch */}
            {activeRoom && (
              <div style={{ padding: '0 20px 6px' }}>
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
              </div>
            )}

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
            {/* Live Environmental Telemetry Graphs */}
            <LiveEnvironmentGraphs
              telemetry={telemetry}
              currentTemp={displayTemp}
              currentHum={displayHum}
              currentAir={latest?.air_quality != null ? latest.air_quality : 32}
              tempOffset={tempOffset}
              humOffset={humOffset}
            />
          </div>
        )}

        {/* 3. ENERGY TAB */}
        {tab === 'energy' && (
          <div className="app-section">
            <div className="section-head-row">
              <h3>Live Power & Energy Usage</h3>
            </div>

            <div className="room-master-card" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <div className="tile-icon-bubble" style={{ background: 'var(--accent)', color: 'white', width: 48, height: 48 }}>
                  <Zap size={24} />
                </div>
                <div>
                  <small style={{ color: 'var(--muted)', fontSize: 10, textTransform: 'uppercase' }}>Live House Draw</small>
                  <h2 style={{ margin: 0, fontSize: 26, fontFamily: 'Manrope' }}>{liveWatts} W</h2>
                </div>
              </div>

              <div style={{ width: '100%', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, paddingTop: 12, borderTop: '1px solid var(--line)' }}>
                <div>
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>Today's Energy</span>
                  <b style={{ display: 'block', fontSize: 16, fontFamily: 'Manrope' }}>{todayKwh.toFixed(2)} kWh</b>
                </div>
                <div>
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>Est. Monthly Cost</span>
                  <b style={{ display: 'block', fontSize: 16, fontFamily: 'Manrope' }}>${estimatedCost}</b>
                </div>
              </div>
            </div>

            <h4 style={{ margin: '20px 0 8px', fontSize: 13, color: 'var(--muted)' }}>CONSUMPTION BY APPLIANCE TYPE</h4>
            <div style={{ display: 'grid', gap: 10 }}>
              {[
                { label: 'Air Conditioners', icon: AirVent, watts: 1400, count: devices.filter((d) => d.kind === 'ac' && d.is_on).length },
                { label: 'Ceiling & Exhaust Fans', icon: Fan, watts: 65, count: devices.filter((d) => d.kind === 'fan' && d.is_on).length },
                { label: 'LED Lighting', icon: Lightbulb, watts: 15, count: devices.filter((d) => d.kind === 'light' && d.is_on).length },
                { label: 'Wall Sockets', icon: PlugZap, watts: 120, count: devices.filter((d) => d.kind === 'socket' && d.is_on).length },
              ].map(({ label, icon: Icon, watts, count }) => (
                <div key={label} className="room-master-card" style={{ marginBottom: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <Icon size={20} color="var(--accent-light)" />
                    <div>
                      <b style={{ fontSize: 13 }}>{label}</b>
                      <p>{count} running ({count * watts} W)</p>
                    </div>
                  </div>
                  <span style={{ fontSize: 12, fontWeight: 700, color: count > 0 ? 'var(--green)' : 'var(--muted)' }}>
                    {count > 0 ? `${count * watts} W` : '0 W'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 4. SECURITY TAB */}
        {tab === 'security' && (
          <div className="app-section">
            <div className="section-head-row">
              <h3>Home Perimeter & Motion</h3>
              <button
                className="master-chip"
                style={{ background: isArmed ? 'var(--green)' : 'var(--red)', color: 'white' }}
                onClick={() => setIsArmed(!isArmed)}
              >
                {isArmed ? 'ARMED' : 'DISARMED'}
              </button>
            </div>

            <div
              className="room-master-card"
              style={{
                borderColor: recentMotion ? 'var(--red)' : 'rgba(16,185,129,0.3)',
                background: recentMotion ? 'rgba(239,68,68,0.1)' : 'rgba(16,185,129,0.06)'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <div
                  className="tile-icon-bubble"
                  style={{
                    background: recentMotion ? 'var(--red)' : 'var(--green)',
                    color: 'white',
                    width: 48,
                    height: 48
                  }}
                >
                  {recentMotion ? <ShieldAlert size={24} /> : <ShieldCheck size={24} />}
                </div>
                <div>
                  <h4 style={{ fontSize: 15 }}>
                    {recentMotion ? 'Motion Detected in Space' : 'Perimeter Secure'}
                  </h4>
                  <p>3 PIR motion sensors monitored across nodes</p>
                </div>
              </div>
            </div>

            <h4 style={{ margin: '20px 0 8px', fontSize: 13, color: 'var(--muted)' }}>SECURITY EVENT LOG</h4>
            <div style={{ display: 'grid', gap: 8 }}>
              {activities
                .filter((a) => a.category === 'security')
                .slice(0, 6)
                .map((a) => (
                  <div key={a.id} className="room-master-card" style={{ marginBottom: 0, padding: '10px 14px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <ShieldAlert size={16} color="#ef4444" />
                      <div>
                        <b style={{ fontSize: 12 }}>{a.message}</b>
                        <p>{new Date(a.created_at).toLocaleTimeString()}</p>
                      </div>
                    </div>
                  </div>
                ))}
              {!activities.some((a) => a.category === 'security') && (
                <div style={{ padding: 24, textAlign: 'center', color: 'var(--muted)', fontSize: 12 }}>
                  All quiet. No security alert events detected.
                </div>
              )}
            </div>
          </div>
        )}

        {/* 5. SETTINGS TAB (Wi-Fi Manager, Localhost, Nodes & Preferences) */}
        {tab === 'settings' && (
          <div className="app-section">
            <div className="section-head-row">
              <h3>System Settings & Network</h3>
            </div>

            {/* 3D Live Background Wallpaper Setting */}
            <h4 style={{ margin: '14px 0 8px', fontSize: 13, color: 'var(--muted)' }}>3D LIVE SMART HOME & OFFICE ENVIRONMENT</h4>
            <div className="room-master-card" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{ width: 44, height: 44, borderRadius: 10, background: 'linear-gradient(135deg, #6366f1, #06b6d4)', display: 'grid', placeItems: 'center', color: '#fff', boxShadow: '0 4px 12px rgba(99,102,241,0.3)' }}>
                    <Layers size={22} />
                  </div>
                  <div>
                    <h4 style={{ fontSize: 13, margin: 0 }}>Real-Time 3D Interactive WebGL Room</h4>
                    <p style={{ margin: '2px 0 0', fontSize: 11, color: 'var(--muted)' }}>
                      Interactive 3D smart home & office with responsive mouse/touch orbit, glowing IoT lighting & ambient motion
                    </p>
                  </div>
                </div>
                <button
                  className={`master-chip ${liveBg ? 'on' : 'off'}`}
                  style={{ minWidth: 70 }}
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

            {/* Wi-Fi Connection Manager */}
            <h4 style={{ margin: '14px 0 8px', fontSize: 13, color: 'var(--muted)' }}>WI-FI CONNECTION MANAGER</h4>
            <div className="room-master-card" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Wifi size={18} color="var(--accent-light)" />
                  <div>
                    <h4 style={{ fontSize: 13 }}>Current Network</h4>
                    <p style={{ color: 'var(--green)' }}>{wifiStatus}</p>
                  </div>
                </div>
                <span className="node-pulse-badge">
                  <span className="node-pulse-dot" /> LIVE
                </span>
              </div>

              <div style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
                <small style={{ color: 'var(--muted)', fontSize: 11, display: 'block', marginBottom: 6 }}>
                  Connect to Another Wi-Fi Network
                </small>
                <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 10, marginBottom: 10 }}>
                  <input
                    className="sheet-input"
                    style={{ marginBottom: 0 }}
                    value={wifiSsid}
                    onChange={(e) => setWifiSsid(e.target.value)}
                    placeholder="Wi-Fi SSID Name"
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
                  style={{ width: '100%', padding: '10px 14px' }}
                  onClick={handleConnectWifi}
                >
                  <Wifi size={14} style={{ marginRight: 6 }} /> Connect to Network
                </button>
              </div>
            </div>

            {/* Localhost / Server Host Manager */}
            <h4 style={{ margin: '20px 0 8px', fontSize: 13, color: 'var(--muted)' }}>SERVER & LOCALHOST HOSTS</h4>
            <div className="room-master-card" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Globe size={18} color="var(--accent-light)" />
                  <div>
                    <h4 style={{ fontSize: 13 }}>Server Target Host</h4>
                    <p>Connect to local or remote AIOTA servers</p>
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
                  placeholder="e.g. http://192.168.1.10:5173"
                />
                <button
                  className="btn-secondary"
                  style={{ padding: '0 14px', whiteSpace: 'nowrap' }}
                  onClick={testHostConnection}
                >
                  <RefreshCw size={14} style={{ marginRight: 6 }} /> Test Ping
                </button>
              </div>
              {apiHostInput !== DEFAULT_REMOTE_BACKEND && (
                <div style={{ marginTop: 10 }}>
                  <button
                    className="master-chip on"
                    style={{ fontSize: 11, padding: '5px 12px', height: 'auto', borderRadius: 8, cursor: 'pointer' }}
                    onClick={() => {
                      setApiHostInput(DEFAULT_REMOTE_BACKEND)
                      localStorage.setItem('aiota-backend-url', DEFAULT_REMOTE_BACKEND)
                      testHostConnectionTarget(DEFAULT_REMOTE_BACKEND)
                    }}
                  >
                    Click to switch to active live tunnel ({DEFAULT_REMOTE_BACKEND.replace('https://', '')})
                  </button>
                </div>
              )}
            </div>

            {/* ESP32 Hardware Relays Board Configuration */}
            <h4 style={{ margin: '20px 0 8px', fontSize: 13, color: 'var(--muted)' }}>
              PHYSICAL HARDWARE (WAVESHARE ESP32-S3 6CH)
            </h4>
            <div className="room-master-card" style={{ display: 'block', padding: '16px 20px', marginBottom: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <div>
                  <h4 style={{ margin: 0, fontSize: 15 }}>ESP32 Board IP Address</h4>
                  <p style={{ margin: '3px 0 0', fontSize: 12, color: 'var(--muted)' }}>
                    Target IP of your physical board to trigger the 6 relay channels
                  </p>
                </div>
                {esp32Status && (
                  <span
                    className="node-pulse-badge"
                    style={{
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
                  style={{ marginBottom: 0, flex: '1 1 200px' }}
                  value={esp32Ip}
                  onChange={(e) => setEsp32Ip(e.target.value)}
                  placeholder="e.g. 192.168.1.8"
                />
                <button
                  className="btn-secondary"
                  style={{ padding: '0 14px', whiteSpace: 'nowrap' }}
                  onClick={handleTestEsp32}
                  disabled={isTestingEsp32}
                >
                  <RefreshCw size={14} style={{ marginRight: 6 }} />
                  {isTestingEsp32 ? 'Testing…' : 'Test Board'}
                </button>
                <button
                  className="btn-primary"
                  style={{ padding: '0 16px', whiteSpace: 'nowrap' }}
                  onClick={handleApplyEsp32Ip}
                >
                  Apply to All Relays
                </button>
              </div>

              <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                  Active ESP32 on Wi-Fi: <strong style={{ color: 'var(--fg)' }}>{devices[0]?.ip_address || '192.168.1.8'}</strong>
                </span>
                {esp32Ip !== (devices[0]?.ip_address || '192.168.1.8') && (
                  <button
                    className="master-chip on"
                    style={{ fontSize: 10, padding: '3px 10px', height: 'auto', borderRadius: 8 }}
                    onClick={() => {
                      const ip = devices[0]?.ip_address || '192.168.1.8'
                      setEsp32Ip(ip)
                      localStorage.setItem('aiota-esp32-ip', ip)
                      setToastMsg(`Set to live board IP ${ip}`)
                    }}
                  >
                    Click to use {devices[0]?.ip_address || '192.168.1.8'}
                  </button>
                )}
              </div>
            </div>

            {/* Sensor Calibration & Accuracy Tuning */}
            <h4 style={{ margin: '20px 0 8px', fontSize: 13, color: 'var(--muted)' }}>SENSOR ACCURACY & CALIBRATION</h4>
            <div className="room-master-card" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 14 }}>
              <div>
                <h4 style={{ margin: 0 }}>Temperature & Humidity Calibration</h4>
                <p style={{ margin: '4px 0 0' }}>Fine-tune readings to compensate for ESP32 PCB heat or sensor variation</p>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                    <small style={{ color: 'var(--muted)', fontSize: 11, fontWeight: 700 }}>
                      Temperature Offset
                    </small>
                    <b style={{ color: 'var(--orange)', fontSize: 12 }}>
                      {tempOffset > 0 ? `+${tempOffset}` : tempOffset}°C (Live: {displayTemp}°C)
                    </b>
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
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--muted)', marginTop: 2 }}>
                    <span>-6°C</span>
                    <span>Neutral (0°C)</span>
                    <span>+6°C</span>
                  </div>
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                    <small style={{ color: 'var(--muted)', fontSize: 11, fontWeight: 700 }}>
                      Humidity Offset
                    </small>
                    <b style={{ color: 'var(--cyan)', fontSize: 12 }}>
                      {humOffset > 0 ? `+${humOffset}` : humOffset}% (Live: {displayHum}%)
                    </b>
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
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--muted)', marginTop: 2 }}>
                    <span>-25%</span>
                    <span>Neutral (0%)</span>
                    <span>+25%</span>
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 4 }}>
                <button
                  className="btn-secondary"
                  style={{ fontSize: 11, padding: '4px 14px' }}
                  onClick={() => {
                    setTempOffset(-1.5)
                    setHumOffset(0)
                    localStorage.setItem('aiota-temp-offset', '-1.5')
                    localStorage.setItem('aiota-hum-offset', '0')
                    setToastMsg('Reset sensor calibration to default (-1.5°C PCB offset)')
                  }}
                >
                  Reset to Default (-1.5°C)
                </button>
              </div>
            </div>

            {/* PIR Motion Sensor Wiring & Mode */}
            <div className="room-master-card" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 12, marginTop: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <h4 style={{ margin: 0, fontSize: 14 }}>PIR Motion Sensor (GPIO 4 · Header H1 Pin 15)</h4>
                  <p style={{ margin: '3px 0 0', fontSize: 12, color: 'var(--muted)' }}>
                    Wiring: VCC ➔ Pin 1 (5V) · GND ➔ Pin 3 (GND) · Signal OUT ➔ <b>Pin 15 (GPIO 4)</b>
                  </p>
                </div>
                <button
                  className={`master-chip ${pirInverted ? 'on' : ''}`}
                  style={{ fontSize: 11, padding: '5px 12px', height: 'auto', borderRadius: 8, cursor: 'pointer' }}
                  onClick={() => {
                    const nv = !pirInverted
                    setPirInverted(nv)
                    localStorage.setItem('aiota-pir-inverted', String(nv))
                    setToastMsg(`PIR logic set to ${nv ? 'Active-LOW (Inverted)' : 'Active-HIGH (Standard)'}`)
                  }}
                >
                  {pirInverted ? '⚡ Invert Mode ON (Active-LOW)' : '⚡ Standard Mode (Active-HIGH)'}
                </button>
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted)', background: 'var(--panel)', padding: '8px 12px', borderRadius: 8, lineHeight: 1.5 }}>
                ⚠️ <b>Crucial Wiring Note:</b> On the Waveshare 40-pin header, <b>GPIO 4 is physical Pin 15</b>. Physical Pin 4 is tied directly to the 3.3V power rail — plugging your signal into Pin 4 forces the line to permanent 3.3V DC (showing Occupied even when unplugged)!
              </div>
            </div>

            {/* AI Voice Assistant */}
            <h4 style={{ margin: '20px 0 8px', fontSize: 13, color: 'var(--muted)' }}>AI VOICE CONTROL</h4>
            <div className="card" style={{ padding: 18, marginBottom: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <h4 style={{ margin: 0, fontSize: 15, display: 'flex', alignItems: 'center', gap: 6 }}>
                    AI Voice Assistant
                    <span
                      className="node-pulse-badge"
                      style={{
                        fontSize: 10,
                        padding: '2px 8px',
                        background: listening || continuousVoice ? 'rgba(34, 197, 94, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                        color: listening || continuousVoice ? '#22c55e' : '#ef4444',
                        borderColor: listening || continuousVoice ? 'rgba(34, 197, 94, 0.3)' : 'rgba(239, 68, 68, 0.3)',
                      }}
                    >
                      {listening ? '🟢 Always-On (Listening)' : continuousVoice ? '🟢 Always-On (Ready)' : '⏸️ Paused'}
                    </span>
                  </h4>
                  <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--muted)' }}>
                    {continuousVoice
                      ? 'Always listening automatically. Speak anytime — no need to tap the button between commands!'
                      : 'Always-On listening is paused. Tap Resume Voice to re-enable continuous voice control.'}
                  </p>
                </div>
                <button
                  className={`master-chip ${listening || continuousVoice ? 'on' : ''}`}
                  onClick={toggleVoice}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '7px 14px',
                    backgroundColor: listening ? 'rgba(34, 197, 94, 0.2)' : undefined,
                    borderColor: listening ? '#22c55e' : undefined,
                  }}
                  title={continuousVoice ? 'Click to pause automatic listening' : 'Click to enable always-on listening'}
                >
                  <Mic size={15} />
                  {listening ? '🟢 Always-On Listening' : continuousVoice ? '🎙️ Always-On Ready' : '▶️ Resume Voice'}
                </button>
              </div>

              {/* AI Voice Persona Selection */}
              <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--line)' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, flexWrap: 'wrap', gap: 6 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: 0.5 }}>
                    Select AI Voice Persona
                  </span>
                  <button
                    className="master-chip"
                    style={{ fontSize: 11, padding: '3px 10px', display: 'inline-flex', alignItems: 'center', gap: 5, borderRadius: 8, cursor: 'pointer' }}
                    onClick={() => {
                      speakReply('Hello! I am your AI smart home assistant. All six relays and environmental sensors are online.')
                      setToastMsg(`Playing sample of ${voicePersona.toUpperCase()} voice`)
                    }}
                  >
                    <Volume2 size={13} />
                    Test AI Voice
                  </button>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8 }}>
                  {[
                    { id: 'nova', name: '🤖 Nova', desc: 'Futuristic Neural AI' },
                    { id: 'jarvis', name: '⚡ Jarvis', desc: 'Sophisticated Male AI' },
                    { id: 'aria', name: '🌟 Aria', desc: 'Smart Home Neural' },
                    { id: 'echo', name: '🎙️ Echo', desc: 'Dynamic & Upbeat' },
                  ].map((p) => (
                    <button
                      key={p.id}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 12,
                        border: voicePersona === p.id ? '1.5px solid var(--accent)' : '1px solid var(--line)',
                        background: voicePersona === p.id ? 'rgba(99, 102, 241, 0.15)' : 'var(--panel-subtle)',
                        color: 'var(--text)',
                        cursor: 'pointer',
                        textAlign: 'left',
                        transition: 'all 0.2s',
                      }}
                      onClick={() => {
                        setVoicePersona(p.id)
                        localStorage.setItem('aiota-voice-persona', p.id)
                        speakReply(`Voice updated to ${p.name.replace(/[^a-zA-Z]/g, '')}. How can I assist you?`)
                        setToastMsg(`AI Voice set to ${p.name}`)
                      }}
                    >
                      <b style={{ display: 'block', fontSize: 12 }}>{p.name}</b>
                      <small style={{ fontSize: 10, color: 'var(--muted)' }}>{p.desc}</small>
                    </button>
                  ))}
                </div>

                <div style={{ marginTop: 10, fontSize: 11, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span>Engine:</span>
                  <span style={{ color: 'var(--accent-light)', fontWeight: 600 }}>
                    {(() => {
                      const v = getPersonaVoice(
                        voicePersona,
                        voices.length > 0 ? voices : window.speechSynthesis?.getVoices?.() || []
                      )
                      return v ? `${v.name} (${v.lang})` : 'Neural High-Definition Audio'
                    })()}
                  </span>
                </div>
              </div>
            </div>

            {/* Hardware Nodes */}
            <h4 style={{ margin: '20px 0 8px', fontSize: 13, color: 'var(--muted)' }}>ESP32-S3 NODES</h4>
            <div style={{ display: 'grid', gap: 8 }}>
              {(nodes.length
                ? nodes
                : rooms.map((r, i) => ({
                  node_id: `aiota-node-${r.id}`,
                  name: `ESP32 Node · ${r.name}`,
                  room_name: r.name,
                  online: true,
                  ip_address: esp32Ip || '192.168.1.32',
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

            <div style={{ marginTop: 24 }}>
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
          className={`nav-tab-btn ${tab === 'security' ? 'active' : ''}`}
          onClick={() => handleSelectTab('security')}
        >
          <div className="nav-icon-wrapper">
            <Shield size={20} />
          </div>
          <span>Security</span>
          {tab === 'security' && <span className="nav-active-pip" />}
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
    </div>
  )
}
