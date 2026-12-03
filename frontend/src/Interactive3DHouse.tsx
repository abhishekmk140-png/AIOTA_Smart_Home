import { memo, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import {
  Activity, Box, Maximize2, Minimize2, Thermometer, Users, UserCheck
} from 'lucide-react'
import type { Device, NodeStatus, Room, Telemetry } from './types'

interface Interactive3DHouseProps {
  theme: 'dark' | 'light'
  rooms: Room[]
  devices: Device[]
  nodes: NodeStatus[]
  telemetry: Telemetry[]
  selectedRoomId: number
  onSelectRoom: (roomId: number) => void
  onRoomLightFocus?: (roomId: number) => void
  onToggleRoom: (roomId: number, isOn: boolean) => void
  onToggleDevice?: (device: Device, explicitState?: boolean) => void
  displayTemp: number
  displayHum: number
  isOccupied: boolean
  wattageMap: Record<string, number>
}

interface RoomMeshHandles {
  roomIndex: number
  roomId: number
  padMat: THREE.MeshBasicMaterial
  bulbMats: THREE.MeshStandardMaterial[]
  bulbHalos: THREE.Mesh[]
  fanRotors: THREE.Group[]
  acStreams: THREE.Mesh[]
  acLedMat: THREE.MeshBasicMaterial
  pointLight: THREE.PointLight
  fanSpeed: number
  hasAcOn: boolean
}

function createWoodPlankTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 512
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#dec9aa'
  ctx.fillRect(0, 0, 512, 512)
  const plankH = 32
  for (let y = 0; y < 512; y += plankH) {
    const shade = (y / plankH) % 3 === 0 ? '#d8c09e' : (y / plankH) % 2 === 0 ? '#e3cfb2' : '#d2b895'
    ctx.fillStyle = shade
    ctx.fillRect(0, y, 512, plankH - 1)
    ctx.fillStyle = 'rgba(130, 96, 58, 0.22)'
    ctx.fillRect(0, y + plankH - 1, 512, 1)
    const splitX = ((y * 7) % 380) + 64
    ctx.fillRect(splitX, y, 1, plankH)
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(3, 3)
  return tex
}

function createTileTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#e5e9ef'
  ctx.fillRect(0, 0, 256, 256)
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)'
  ctx.lineWidth = 2
  for (let i = 0; i <= 256; i += 64) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 256); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(256, i); ctx.stroke()
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(2, 2)
  return tex
}

export const Interactive3DHouse = memo(function Interactive3DHouse({
  theme,
  rooms,
  devices,
  nodes,
  selectedRoomId,
  onSelectRoom,
  onRoomLightFocus,
  onToggleRoom,
  onToggleDevice,
  displayTemp,
  displayHum,
  isOccupied,
  wattageMap,
}: Interactive3DHouseProps) {
  const mountRef = useRef<HTMLDivElement>(null)
  const yawRef = useRef(0)
  const targetYawRef = useRef(0)
  const isDraggingRef = useRef(false)
  const dragMovedRef = useRef(false)
  const dragStartXRef = useRef(0)
  const [isFullscreen, setIsFullscreen] = useState(false)

  useEffect(() => {
    const raf = requestAnimationFrame(() => window.dispatchEvent(new Event('resize')))
    const t = window.setTimeout(() => window.dispatchEvent(new Event('resize')), 60)
    if (!isFullscreen) {
      return () => {
        cancelAnimationFrame(raf)
        window.clearTimeout(t)
      }
    }
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFullscreen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      cancelAnimationFrame(raf)
      window.clearTimeout(t)
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKey)
    }
  }, [isFullscreen])

  const threeRooms = useMemo(() => {
    if (rooms.length >= 3) return rooms.slice(0, 3)
    const fallbackNames = ['Conference Room', 'Hall', 'Development Area']
    const base = [...rooms]
    while (base.length < 3) {
      base.push({ id: -(base.length + 1), name: fallbackNames[base.length], devices: [] })
    }
    return base
  }, [rooms])

  const selectedIndex = Math.max(
    0,
    threeRooms.findIndex((r) => r.id === selectedRoomId)
  )
  const activeRoom = threeRooms[selectedIndex] || threeRooms[0]

  const roomsRef = useRef(threeRooms)
  const devicesRef = useRef(devices)
  const selectedIdRef = useRef(selectedRoomId)
  const onSelectRoomRef = useRef(onSelectRoom)
  const onRoomLightFocusRef = useRef(onRoomLightFocus)
  const onToggleDeviceRef = useRef(onToggleDevice)
  const syncVisualsRef = useRef<() => void>(() => {})

  useEffect(() => {
    roomsRef.current = threeRooms
    syncVisualsRef.current()
  }, [threeRooms])

  useEffect(() => {
    devicesRef.current = devices
    syncVisualsRef.current()
  }, [devices])

  useEffect(() => {
    selectedIdRef.current = selectedRoomId
    syncVisualsRef.current()
  }, [selectedRoomId])

  useEffect(() => {
    onSelectRoomRef.current = onSelectRoom
    onRoomLightFocusRef.current = onRoomLightFocus
    onToggleDeviceRef.current = onToggleDevice
  }, [onSelectRoom, onRoomLightFocus, onToggleDevice])

  useEffect(() => {
    const container = mountRef.current
    if (!container) return

    const isDark = theme === 'dark'
    const isMobileGpu =
      window.innerWidth <= 820 ||
      (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches)
    const scene = new THREE.Scene()
    scene.background = new THREE.Color(isDark ? 0x0b1220 : 0xf1f5f9)

    const width = Math.max(240, container.clientWidth)
    const height = Math.max(180, container.clientHeight)
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 140)
    const camTarget = new THREE.Vector3(0, 0.4, 0.2)
    const camDir = new THREE.Vector3(0, 12.6, 13.8).normalize()
    const fitCamera = (w: number, h: number) => {
      const aspect = Math.max(0.35, w / Math.max(1, h))
      const tanHalfV = Math.tan(THREE.MathUtils.degToRad(20))
      const tanHalfH = tanHalfV * aspect
      const distH = 9.0 / tanHalfH
      const distV = 6.2 / tanHalfV
      const dist = Math.min(62, Math.max(19.2, distH, distV))
      camera.aspect = w / h
      camera.position.copy(camTarget).addScaledVector(camDir, dist)
      camera.lookAt(camTarget)
      camera.updateProjectionMatrix()
    }
    fitCamera(width, height)

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    })
    renderer.setSize(width, height)
    renderer.setPixelRatio(isMobileGpu ? Math.min(window.devicePixelRatio, 1.3) : Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = !isMobileGpu
    if (!isMobileGpu) {
      renderer.shadowMap.type = THREE.PCFSoftShadowMap
    }
    container.appendChild(renderer.domElement)

    // Lighting
    scene.add(new THREE.AmbientLight(0xffffff, isDark ? 1.25 : 1.6))
    const sunLight = new THREE.DirectionalLight(0xfffbeb, 1.45)
    sunLight.position.set(8, 18, 11)
    if (!isMobileGpu) {
      sunLight.castShadow = true
      sunLight.shadow.mapSize.set(1024, 1024)
    }
    scene.add(sunLight)

    const houseGroup = new THREE.Group()
    scene.add(houseGroup)

    // Materials matching architectural cutaway floor plan
    const woodTex = createWoodPlankTexture()
    const tileTex = createTileTexture()

    const woodFloorMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.55 })
    const tileFloorMat = new THREE.MeshStandardMaterial({ map: tileTex, roughness: 0.4 })
    const concretePatioMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.75 })
    const wallBodyMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.6 })
    const wallCapMat = new THREE.MeshStandardMaterial({ color: 0x3b4454, roughness: 0.45 })
    const oakDeskMat = new THREE.MeshStandardMaterial({ color: 0xe6d3b5, roughness: 0.42 })
    const chairMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 })
    const woodDoorMat = new THREE.MeshStandardMaterial({ color: 0x6b2f24, roughness: 0.5 })
    const whiteTrimMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 })
    const laptopMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.4, roughness: 0.3 })
    const screenGlowMat = new THREE.MeshBasicMaterial({ color: 0x93c5fd })
    const plantGreenMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.7 })
    const potMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6 })
    const acBodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.28 })
    const fanMetalMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.6 })

    // Helper: Cutaway wall segment (light plaster sides + crisp charcoal top cap)
    const addCutWall = (x: number, z: number, w: number, d: number, h = 2.05) => {
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallBodyMat)
      body.position.set(x, h / 2, z)
      body.castShadow = true
      body.receiveShadow = true
      const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.01, 0.07, d + 0.01), wallCapMat)
      cap.position.set(x, h + 0.035, z)
      houseGroup.add(body, cap)
    }

    // Helper: Black ergonomic rolling office chair
    const addOfficeChair = (x: number, z: number, rotY = 0) => {
      const g = new THREE.Group()
      g.position.set(x, 0, z)
      g.rotation.y = rotY
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.09, 0.46), chairMat)
      seat.position.y = 0.42
      seat.castShadow = true
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.5, 0.09), chairMat)
      back.position.set(0, 0.68, -0.21)
      back.castShadow = true
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.2, 0.38, 8), chairMat)
      base.position.y = 0.2
      g.add(seat, back, base)
      houseGroup.add(g)
    }

    // Helper: Laptop prop on desk
    const addLaptop = (x: number, y: number, z: number, rotY = 0) => {
      const g = new THREE.Group()
      g.position.set(x, y, z)
      g.rotation.y = rotY
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.025, 0.26), laptopMat)
      const lid = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.24, 0.02), screenGlowMat)
      lid.position.set(0, 0.12, -0.12)
      lid.rotation.x = -0.22
      g.add(base, lid)
      houseGroup.add(g)
    }

    // Helper: Potted office plant
    const addPlant = (x: number, z: number) => {
      const g = new THREE.Group()
      g.position.set(x, 0, z)
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.14, 0.28, 12), potMat)
      pot.position.y = 0.14
      const foliage = new THREE.Mesh(new THREE.DodecahedronGeometry(0.3, 0), plantGreenMat)
      foliage.position.y = 0.42
      foliage.castShadow = true
      g.add(pot, foliage)
      houseGroup.add(g)
    }

    // =========================================================================
    // BASE FLOORPLATE & ZONES (15.6 x 9.6 layout matching reference floorplan)
    // =========================================================================
    const mainWoodFloor = new THREE.Mesh(new THREE.BoxGeometry(15.2, 0.18, 9.2), woodFloorMat)
    mainWoodFloor.position.set(0, -0.09, 0)
    mainWoodFloor.receiveShadow = true
    houseGroup.add(mainWoodFloor)

    // Top-left Pantry / Kitchenette tile bay (part of Room 1)
    const pantryTile = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.04, 2.7), tileFloorMat)
    pantryTile.position.set(-5.1, 0.02, -3.1)
    pantryTile.receiveShadow = true
    houseGroup.add(pantryTile)

    // Bottom-left Blue Lounge Mat + Beanbags
    const blueLoungeMat = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 0.03, 1.35),
      new THREE.MeshStandardMaterial({ color: 0x4b648a, roughness: 0.85 })
    )
    blueLoungeMat.position.set(-5.1, 0.015, 3.65)
    houseGroup.add(blueLoungeMat)

    const blueBeanbag = new THREE.Mesh(
      new THREE.SphereGeometry(0.45, 14, 12),
      new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.75 })
    )
    blueBeanbag.scale.set(1.1, 0.75, 1.1)
    blueBeanbag.position.set(-6.45, 0.28, 3.65)
    const yellowBeanbag = new THREE.Mesh(
      new THREE.SphereGeometry(0.45, 14, 12),
      new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.75 })
    )
    yellowBeanbag.scale.set(1.1, 0.75, 1.1)
    yellowBeanbag.position.set(-5.55, 0.28, 3.65)
    houseGroup.add(blueBeanbag, yellowBeanbag)

    // Top-right Stairwell + Restroom tile bay (part of Room 3)
    const stairsFloor = new THREE.Mesh(new THREE.BoxGeometry(4.7, 0.04, 2.7), tileFloorMat)
    stairsFloor.position.set(5.1, 0.02, -3.1)
    const bathTile = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.04, 1.9), tileFloorMat)
    bathTile.position.set(5.9, 0.02, -0.75)
    houseGroup.add(stairsFloor, bathTile)

    // Bottom-center Front Outdoor Patio Terrace + Lounge Sofa + 2 Chairs
    const frontPatio = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.14, 2.1), concretePatioMat)
    frontPatio.position.set(-0.3, -0.07, 5.45)
    frontPatio.receiveShadow = true
    houseGroup.add(frontPatio)

    const sofaMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.65 })
    const patioSofaSeat = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.28, 0.72), sofaMat)
    patioSofaSeat.position.set(-0.2, 0.16, 5.08)
    const patioSofaBack = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.45, 0.14), sofaMat)
    patioSofaBack.position.set(-0.2, 0.36, 4.78)
    houseGroup.add(patioSofaSeat, patioSofaBack)

    ;[
      [-2.05, 5.4, 0.4],
      [1.55, 5.4, -0.5],
    ].forEach(([ax, az, rot]) => {
      const chair = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.34, 0.65), oakDeskMat)
      chair.position.set(ax, 0.18, az)
      chair.rotation.y = rot
      houseGroup.add(chair)
    })

    // =========================================================================
    // EXTERIOR & INTERIOR CUTAWAY WALLS (Charcoal Cap + Crisp White Side)
    // =========================================================================
    // Back Perimeter Wall
    addCutWall(0, -4.55, 15.4, 0.28)
    // Left Perimeter Wall (with recessed window opening visual)
    addCutWall(-7.55, -2.6, 0.28, 3.9)
    addCutWall(-7.55, 2.6, 0.28, 3.9)
    const leftWin = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.3, 2.2), whiteTrimMat)
    leftWin.position.set(-7.55, 1.0, 0.05)
    houseGroup.add(leftWin)

    // Right Perimeter Wall + Exterior Window
    addCutWall(7.55, -2.5, 0.28, 4.1)
    addCutWall(7.55, 2.4, 0.28, 4.4)
    const rightWin = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.3, 1.8), whiteTrimMat)
    rightWin.position.set(7.55, 1.0, 0.1)
    houseGroup.add(rightWin)

    // Front Perimeter Walls + Front Window & Patio Opening
    addCutWall(-5.2, 4.55, 4.9, 0.28)
    addCutWall(5.1, 4.55, 5.1, 0.28)
    const frontCenterWin = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.25, 0.3), whiteTrimMat)
    frontCenterWin.position.set(-0.2, 0.9, 4.55)
    const frontRightWin = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.25, 0.3), whiteTrimMat)
    frontRightWin.position.set(5.2, 0.9, 4.55)
    houseGroup.add(frontCenterWin, frontRightWin)

    // Interior Divider: Pantry bottom wall & Right Wing vertical wall (with open doorways)
    addCutWall(-5.1, -1.68, 4.4, 0.22)
    addCutWall(-2.85, -3.1, 0.22, 2.8)
    // Right Wing vertical divider (Hall <-> Executive/Stairs)
    addCutWall(2.65, -3.2, 0.24, 2.7)
    addCutWall(2.65, 2.6, 0.24, 3.9)
    // Executive room divider + Restroom divider
    addCutWall(5.1, -1.7, 4.7, 0.22)
    addCutWall(5.9, 0.25, 3.1, 0.22)

    // Angled Wood Doors (matching reference open doors)
    ;[
      [-2.85, -2.5, -0.55],
      [2.65, -1.25, 0.65],
      [2.65, 0.55, 0.45],
      [4.7, -0.55, 0.9],
    ].forEach(([dx, dz, rot]) => {
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.85, 0.95), woodDoorMat)
      door.position.set(dx, 0.92, dz)
      door.rotation.y = rot
      houseGroup.add(door)
    })

    // =========================================================================
    // FURNITURE & ARCHITECTURE PER 3 CLICKABLE ROOM ZONES
    // =========================================================================
    // ZONE 1 (LEFT WING): Kitchenette Counter + Long 6-Seat Workstation + Plants
    const pantryCounter = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.72, 0.65), chairMat)
    pantryCounter.position.set(-5.1, 0.36, -4.05)
    const fridge = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.55, 0.75), whiteTrimMat)
    fridge.position.set(-6.95, 0.78, -3.95)
    houseGroup.add(pantryCounter, fridge)

    const leftTable = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.09, 1.45), oakDeskMat)
    leftTable.position.set(-5.15, 0.72, 0.75)
    leftTable.castShadow = true
    houseGroup.add(leftTable)
    ;[-6.4, -5.15, -3.9].forEach((cx) => {
      addOfficeChair(cx, -0.25, 0)
      addOfficeChair(cx, 1.75, Math.PI)
    })
    addLaptop(-6.1, 0.78, 0.55, 0.25)
    addLaptop(-5.15, 0.78, 1.05, Math.PI - 0.15)
    addLaptop(-4.0, 0.78, 0.6, -0.3)
    addPlant(-7.0, -1.2)
    addPlant(-3.4, -1.1)

    // ZONE 2 (CENTER WING): Conference / Collaboration Hub (Upper Meeting Table + Lower Desk)
    const centerMeetingTable = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.09, 3.15), oakDeskMat)
    centerMeetingTable.position.set(-0.2, 0.72, -2.35)
    centerMeetingTable.castShadow = true
    houseGroup.add(centerMeetingTable)
    ;[-3.1, -1.75].forEach((cz) => {
      addOfficeChair(-1.28, cz, Math.PI / 2)
      addOfficeChair(0.88, cz, -Math.PI / 2)
    })
    addLaptop(-0.4, 0.78, -3.2, 0.3)
    addLaptop(0.2, 0.78, -2.1, -0.4)

    const centerLowerDesk = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.09, 1.55), oakDeskMat)
    centerLowerDesk.position.set(-0.2, 0.72, 2.35)
    centerLowerDesk.castShadow = true
    houseGroup.add(centerLowerDesk)
    addOfficeChair(-0.2, 1.2, 0)
    addOfficeChair(-1.25, 2.45, Math.PI / 2)
    addOfficeChair(0.85, 2.45, -Math.PI / 2)
    addLaptop(-0.15, 0.78, 2.45, Math.PI)
    addPlant(-2.3, -4.0)

    // ZONE 3 (RIGHT WING): Staircase + Sink + Executive/Conference Office
    for (let st = 0; st < 8; st++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.14 + st * 0.12, 1.15), whiteTrimMat)
      step.position.set(3.8 + st * 0.42, (0.14 + st * 0.12) / 2, -3.7)
      houseGroup.add(step)
    }
    const execDesk = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.09, 1.4), oakDeskMat)
    execDesk.position.set(5.25, 0.72, 2.45)
    execDesk.castShadow = true
    const cabinet = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.1, 0.42), whiteTrimMat)
    cabinet.position.set(5.55, 0.55, 0.65)
    const bathSink = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.65, 0.45), whiteTrimMat)
    bathSink.position.set(5.9, 0.33, -1.3)
    houseGroup.add(execDesk, cabinet, bathSink)
    addOfficeChair(4.2, 2.45, Math.PI / 2)
    addOfficeChair(6.25, 2.45, -Math.PI / 2)
    addLaptop(5.25, 0.78, 2.45, -Math.PI / 2)
    addPlant(4.2, 0.85)

    // =========================================================================
    // INTERACTIVE ROOM CLICK HITBOXES, 3D LED BULBS, SPINNING FANS & WALL ACS
    // =========================================================================
    const pickTargets: THREE.Mesh[] = []
    const devicePickTargets: THREE.Mesh[] = []
    const invisiblePickMat = new THREE.MeshBasicMaterial({ visible: false })
    const roomHandles: RoomMeshHandles[] = []
    const roomConfigs = [
      { cx: -5.1, cz: 0.1, w: 4.8, d: 8.6, accent: 0x6366f1 }, // Room 1: Left Wing
      { cx: -0.1, cz: 0.1, w: 4.9, d: 8.6, accent: 0x06b6d4 }, // Room 2: Center Wing
      { cx: 5.1, cz: 0.1, w: 4.8, d: 8.6, accent: 0x10b981 },  // Room 3: Right Wing
    ]

    roomConfigs.forEach((cfg, idx) => {
      const roomObj = roomsRef.current[idx]
      const rId = roomObj ? roomObj.id : -(idx + 1)

      // Subtle room highlight pad on floor
      const padMat = new THREE.MeshBasicMaterial({
        color: cfg.accent,
        transparent: true,
        opacity: 0.08,
      })
      const floorHighlight = new THREE.Mesh(new THREE.PlaneGeometry(cfg.w, cfg.d), padMat)
      floorHighlight.rotation.x = -Math.PI / 2
      floorHighlight.position.set(cfg.cx, 0.03, cfg.cz)
      floorHighlight.userData = { roomIndex: idx }
      houseGroup.add(floorHighlight)
      pickTargets.push(floorHighlight)

      // Full-height invisible raycast hitbox for effortless room clicking from any angle
      const hitBox = new THREE.Mesh(
        new THREE.BoxGeometry(cfg.w, 3.0, cfg.d),
        new THREE.MeshBasicMaterial({ visible: false })
      )
      hitBox.position.set(cfg.cx, 1.5, cfg.cz)
      hitBox.userData = { roomIndex: idx }
      houseGroup.add(hitBox)
      pickTargets.push(hitBox)

      // 3 Hanging 3D LED Bulbs per Room
      const bulbMats: THREE.MeshStandardMaterial[] = []
      const bulbHalos: THREE.Mesh[] = []
      const bulbCoords = [
        [cfg.cx - 1.35, 2.75, -1.6],
        [cfg.cx + 1.25, 2.75, -1.2],
        [cfg.cx - 0.8, 2.75, 2.1],
      ]
      bulbCoords.forEach(([bx, by, bz], bIdx) => {
        const bGroup = new THREE.Group()
        bGroup.position.set(bx, by, bz)

        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.35, 8), fanMetalMat)
        stem.position.y = 0.18
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.1, 12), fanMetalMat)
        cap.position.y = 0.02

        const bMat = new THREE.MeshStandardMaterial({
          color: 0x64748b,
          emissive: 0x000000,
          emissiveIntensity: 0,
          roughness: 0.25,
        })
        const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 14), bMat)
        sphere.position.y = -0.14

        const halo = new THREE.Mesh(
          new THREE.SphereGeometry(0.36, 14, 12),
          new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.36 })
        )
        halo.position.y = -0.14
        halo.visible = false

        // Touch-friendly invisible tap target for toggling this LED bulb
        const bulbHit = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 10), invisiblePickMat)
        bulbHit.position.y = -0.14
        bulbHit.userData = { targetKind: 'light', roomIndex: idx, bulbIndex: bIdx }
        devicePickTargets.push(bulbHit)

        bGroup.add(stem, cap, sphere, halo, bulbHit)
        houseGroup.add(bGroup)
        bulbMats.push(bMat)
        bulbHalos.push(halo)
      })

      // Spinning Ceiling Fan per Room
      const rotor = new THREE.Group()
      rotor.position.set(cfg.cx + 0.55, 2.65, 0.45)
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.1, 14), fanMetalMat)
      rotor.add(hub)
      for (let b = 0; b < 4; b++) {
        const bw = new THREE.Group()
        bw.rotation.y = (b * Math.PI) / 2
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.025, 0.15), fanMetalMat)
        blade.position.x = 0.44
        bw.add(blade)
        rotor.add(bw)
      }
      houseGroup.add(rotor)

      // Touch-friendly invisible tap target for toggling this room's ceiling fan
      const fanHit = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 0.5, 12), invisiblePickMat)
      fanHit.position.copy(rotor.position)
      fanHit.userData = { targetKind: 'fan', roomIndex: idx }
      houseGroup.add(fanHit)
      devicePickTargets.push(fanHit)

      // Split Wall AC Unit per Room
      const acBody = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.32, 0.24), acBodyMat)
      acBody.position.set(cfg.cx, 1.75, -4.32)
      const acLedMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee })
      const acLed = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.03), acLedMat)
      acLed.position.set(cfg.cx + 0.42, 1.77, -4.18)
      houseGroup.add(acBody, acLed)

      const acStreams: THREE.Mesh[] = []
      for (let s = 0; s < 2; s++) {
        const stream = new THREE.Mesh(
          new THREE.PlaneGeometry(0.85, 0.06),
          new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55, side: THREE.DoubleSide })
        )
        stream.position.set(cfg.cx, 1.45 - s * 0.2, -3.9 + s * 0.2)
        stream.rotation.x = -Math.PI / 3
        houseGroup.add(stream)
        acStreams.push(stream)
      }

      const pLight = new THREE.PointLight(0xfef08a, 0.35, 9)
      pLight.position.set(cfg.cx, 2.5, 0)
      houseGroup.add(pLight)

      roomHandles.push({
        roomIndex: idx,
        roomId: rId,
        padMat,
        bulbMats,
        bulbHalos,
        fanRotors: [rotor],
        acStreams,
        acLedMat,
        pointLight: pLight,
        fanSpeed: 2.2,
        hasAcOn: false,
      })
    })

    // Raycaster + Drag-to-Orbit
    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    const domEl = renderer.domElement

    const onPointerDown = (e: PointerEvent) => {
      isDraggingRef.current = true
      dragMovedRef.current = false
      dragStartXRef.current = e.clientX
    }

    const onPointerMove = (e: PointerEvent) => {
      if (!isDraggingRef.current) return
      const dx = e.clientX - dragStartXRef.current
      if (Math.abs(dx) > 6) {
        dragMovedRef.current = true
        dragStartXRef.current = e.clientX
        targetYawRef.current += dx * 0.006
      }
    }

    const onPointerUp = (e: PointerEvent) => {
      const wasClick = !dragMovedRef.current
      isDraggingRef.current = false
      if (!wasClick) return

      const rect = domEl.getBoundingClientRect()
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointer, camera)

      // 1. Prioritize direct taps on 3D LED bulbs & ceiling fans
      const devHits = raycaster.intersectObjects(devicePickTargets, false)
      if (devHits.length > 0) {
        const { targetKind, roomIndex, bulbIndex } = devHits[0].object.userData as {
          targetKind?: 'light' | 'fan'
          roomIndex?: number
          bulbIndex?: number
        }
        if (typeof roomIndex === 'number' && roomsRef.current[roomIndex]) {
          const clickedRoom = roomsRef.current[roomIndex]
          if (clickedRoom.id > 0) {
            onSelectRoomRef.current(clickedRoom.id)
            const roomDevs = devicesRef.current.filter((d) => d.room_id === clickedRoom.id)
            if (targetKind === 'light') {
              const lightDevs = roomDevs.filter(
                (d) => d.kind === 'light' && d.name.trim().toUpperCase() !== 'AC'
              )
              if (lightDevs.length > 0) {
                const targetLight = lightDevs[(bulbIndex ?? 0) % lightDevs.length]
                onToggleDeviceRef.current?.(targetLight)
              }
            } else if (targetKind === 'fan') {
              const fanDevs = roomDevs.filter((d) => d.kind === 'fan')
              if (fanDevs.length > 0) {
                const nextState = !fanDevs.some((d) => d.is_on)
                fanDevs.forEach((f) => onToggleDeviceRef.current?.(f, nextState))
              }
            }
          }
        }
        return
      }

      // 2. Otherwise handle room floor/wall selection
      const hits = raycaster.intersectObjects(pickTargets, false)
      if (hits.length > 0) {
        const roomIdx = hits[0].object.userData?.roomIndex
        if (typeof roomIdx === 'number' && roomsRef.current[roomIdx]) {
          const clickedRoom = roomsRef.current[roomIdx]
          if (clickedRoom.id > 0) {
            if (onRoomLightFocusRef.current) {
              onRoomLightFocusRef.current(clickedRoom.id)
            } else {
              onSelectRoomRef.current(clickedRoom.id)
            }
          }
        }
      }
    }

    domEl.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)

    const onResize = () => {
      if (!container) return
      const w = Math.max(240, container.clientWidth)
      const h = Math.max(180, container.clientHeight)
      fitCamera(w, h)
      renderer.setSize(w, h)
    }
    window.addEventListener('resize', onResize)
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null
    ro?.observe(container)

    // Sync lights, highlights & fan speeds ONLY when React device/room state updates (0 overhead in rAF loop)
    const syncRoomVisuals = () => {
      for (let idx = 0; idx < roomHandles.length; idx++) {
        const rh = roomHandles[idx]
        const currentRoomObj = roomsRef.current[idx]
        const roomId = currentRoomObj?.id ?? rh.roomId
        const isSelected = roomId === selectedIdRef.current
        const roomDevs = devicesRef.current.filter((d) => d.room_id === roomId)

        const lightDevs = roomDevs.filter(
          (d) => d.kind === 'light' && d.name.trim().toUpperCase() !== 'AC'
        )
        const hasAnyLightOn = lightDevs.some((d) => d.is_on)
        const hasFansOn = roomDevs.some((d) => d.kind === 'fan' && d.is_on)
        const hasAcOn = roomDevs.some((d) => d.kind === 'ac' && d.is_on)

        rh.padMat.opacity = isSelected ? 0.22 : 0.03
        for (let bIdx = 0; bIdx < rh.bulbMats.length; bIdx++) {
          const bMat = rh.bulbMats[bIdx]
          const bulbOn = lightDevs[bIdx] ? lightDevs[bIdx].is_on : hasAnyLightOn
          if (bulbOn) {
            bMat.color.setHex(0xfef9c3)
            bMat.emissive.setHex(0xfacc15)
            bMat.emissiveIntensity = 1.65
            if (rh.bulbHalos[bIdx]) rh.bulbHalos[bIdx].visible = true
          } else {
            bMat.color.setHex(0x64748b)
            bMat.emissive.setHex(0x000000)
            bMat.emissiveIntensity = 0
            if (rh.bulbHalos[bIdx]) rh.bulbHalos[bIdx].visible = false
          }
        }
        rh.pointLight.intensity = hasAnyLightOn ? 2.5 : isSelected ? 0.45 : 0.15
        rh.fanSpeed = hasFansOn ? 10.5 : 0
        rh.hasAcOn = hasAcOn
        rh.acLedMat.color.setHex(hasAcOn ? 0x22d3ee : 0x475569)
        for (let sIdx = 0; sIdx < rh.acStreams.length; sIdx++) {
          rh.acStreams[sIdx].visible = hasAcOn
        }
      }
    }
    syncVisualsRef.current = syncRoomVisuals
    syncRoomVisuals()

    let rafId = 0
    const clock = new THREE.Clock()
    let elapsed = 0

    const animate = () => {
      rafId = requestAnimationFrame(animate)
      if (document.hidden) {
        clock.getDelta()
        return
      }
      const dt = Math.min(0.05, clock.getDelta())
      elapsed += dt

      yawRef.current += (targetYawRef.current - yawRef.current) * 0.1
      houseGroup.rotation.y = yawRef.current

      for (let idx = 0; idx < roomHandles.length; idx++) {
        const rh = roomHandles[idx]
        const rotors = rh.fanRotors
        for (let rIdx = 0; rIdx < rotors.length; rIdx++) {
          rotors[rIdx].rotation.y += dt * rh.fanSpeed
        }
        if (rh.hasAcOn) {
          const streams = rh.acStreams
          for (let sIdx = 0; sIdx < streams.length; sIdx++) {
            streams[sIdx].position.y = 1.45 - ((elapsed * 0.9 + sIdx * 0.35) % 0.65)
          }
        }
      }

      renderer.render(scene, camera)
    }
    animate()

    return () => {
      syncVisualsRef.current = () => {}
      cancelAnimationFrame(rafId)
      domEl.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      ro?.disconnect()
      window.removeEventListener('resize', onResize)
      woodTex.dispose()
      tileTex.dispose()
      renderer.dispose()
      if (domEl.parentNode === container) {
        container.removeChild(domEl)
      }
    }
  }, [theme])

  // Per-room sensor calibration offsets
  const roomNode = nodes.find((n) => n.room_name?.toLowerCase() === activeRoom.name.toLowerCase())
  const roomTemp = roomNode?.temperature != null
    ? Number(roomNode.temperature.toFixed(1))
    : Number((displayTemp + (selectedIndex - 1) * 0.6).toFixed(1))
  const roomHum = roomNode?.humidity != null
    ? Math.round(roomNode.humidity)
    : Math.max(30, Math.min(88, Math.round(displayHum + (selectedIndex - 1) * 2)))
  const roomMotion = roomNode?.motion ?? (selectedIndex === 0 ? isOccupied : false)
  const roomDevices = devices.filter((d) => d.room_id === activeRoom.id)
  const roomActiveCount = roomDevices.filter((d) => d.is_on).length
  const roomWatts = roomDevices.reduce((s, d) => (d.is_on ? s + (wattageMap[d.kind] || 30) : s), 0)

  return (
    <div className={`house3d-wrapper ${isFullscreen ? 'has-fullscreen' : ''}`}>
      <div className="house3d-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Box size={16} color="var(--accent-light)" />
          <div>
            <h3 style={{ margin: 0, fontSize: 14 }}>Interactive 3D Smart House</h3>
          </div>
        </div>
      </div>

      <div className="house3d-body">
          {/* Interactive 3D Floorplan Canvas */}
          <div className={`house3d-stage ${isFullscreen ? 'is-fullscreen' : ''}`}>
            <div ref={mountRef} className="house3d-canvas" />
            <button
              type="button"
              className="house3d-fullscreen-btn"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setIsFullscreen((v) => !v)}
              title={isFullscreen ? 'Exit Fullscreen (Esc)' : 'Fullscreen 3D View'}
              aria-label={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen 3D View'}
            >
              {isFullscreen ? <Minimize2 size={17} /> : <Maximize2 size={16} />}
            </button>
          </div>

          {/* Selected Room Sensor & Appliance Panel */}
          <div className="house3d-inspector">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div>
                <h4 style={{ margin: 0, fontSize: 15 }}>{activeRoom.name}</h4>
                <small style={{ color: 'var(--muted)', fontSize: 11 }}>
                  {roomActiveCount} of {roomDevices.length} appliances active · {roomWatts}W
                </small>
              </div>
              {activeRoom.id > 0 && (
                <div style={{ display: 'flex', gap: 6 }}>
                  <button className="master-chip on" onClick={() => onToggleRoom(activeRoom.id, true)}>
                    ALL ON
                  </button>
                  <button className="master-chip off" onClick={() => onToggleRoom(activeRoom.id, false)}>
                    ALL OFF
                  </button>
                </div>
              )}
            </div>

            {/* Room Sensor Readings Strip */}
            <div className="house3d-sensors-grid">
              <div className="house3d-sensor-pill">
                <Thermometer size={14} color="#f59e0b" />
                <div>
                  <small>Temp</small>
                  <b>{roomTemp}°C</b>
                </div>
              </div>
              <div className="house3d-sensor-pill">
                <Activity size={14} color="#06b6d4" />
                <div>
                  <small>Humidity</small>
                  <b>{roomHum}%</b>
                </div>
              </div>
              <div className="house3d-sensor-pill">
                {roomMotion ? <Users size={14} color="#ef4444" /> : <UserCheck size={14} color="#10b981" />}
                <div>
                  <small>Motion</small>
                  <b>{roomMotion ? 'Detected' : 'Clear'}</b>
                </div>
              </div>
            </div>
          </div>
        </div>
    </div>
  )
})
