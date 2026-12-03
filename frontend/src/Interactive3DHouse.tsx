import { memo, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import {
  Activity, Box, ChevronDown, ChevronUp, Maximize2, Minimize2, Thermometer, Users, UserCheck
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

interface LightGroupHandles {
  bulbMats: THREE.MeshStandardMaterial[]
  bulbHalos: THREE.Mesh[]
  wireMats: THREE.MeshBasicMaterial[]
}

interface FanHandle {
  rotor: THREE.Group
  speed: number
}

interface RoomMeshHandles {
  roomIndex: number
  roomId: number
  padMat: THREE.MeshBasicMaterial
  lightGroups: LightGroupHandles[]
  fans: FanHandle[]
  acStreams: THREE.Mesh[]
  acLedMat: THREE.MeshBasicMaterial
  pointLight: THREE.PointLight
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
  const [isMinimized, setIsMinimized] = useState(false)

  useEffect(() => {
    if (isMinimized) return
    const raf = requestAnimationFrame(() => window.dispatchEvent(new Event('resize')))
    const t = window.setTimeout(() => window.dispatchEvent(new Event('resize')), 60)
    return () => {
      cancelAnimationFrame(raf)
      window.clearTimeout(t)
    }
  }, [isMinimized])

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
    document.body.classList.add('house3d-fullscreen-open')
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFullscreen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      cancelAnimationFrame(raf)
      window.clearTimeout(t)
      document.body.style.overflow = prevOverflow
      document.body.classList.remove('house3d-fullscreen-open')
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
    scene.background = new THREE.Color(isDark ? 0x061126 : 0xeaf2ff)

    const width = Math.max(240, container.clientWidth)
    const height = Math.max(180, container.clientHeight)
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 140)
    const camTarget = new THREE.Vector3(0, 0.3, 0)
    const camDir = new THREE.Vector3(0, 15.2, 12.6).normalize()
    const fitCamera = (w: number, h: number) => {
      const aspect = Math.max(0.35, w / Math.max(1, h))
      const tanHalfV = Math.tan(THREE.MathUtils.degToRad(20))
      const tanHalfH = tanHalfV * aspect
      const distH = 7.0 / tanHalfH
      const distV = 9.2 / tanHalfV
      const dist = Math.min(64, Math.max(22.5, distH, distV))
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
    const glassDoorMat = new THREE.MeshStandardMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.42,
      roughness: 0.08,
      metalness: 0.25,
      depthWrite: false,
    })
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
    // BASE FLOORPLATE & ZONES (12.0 x 16.4 Office Layout matching sketch)
    // =========================================================================
    const mainWoodFloor = new THREE.Mesh(new THREE.BoxGeometry(12.0, 0.18, 16.4), woodFloorMat)
    mainWoodFloor.position.set(0, -0.09, 0)
    mainWoodFloor.receiveShadow = true
    houseGroup.add(mainWoodFloor)

    // Top-left Restroom + Kitchen tiled floor bays
    const serviceTileFloor = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.04, 5.0), tileFloorMat)
    serviceTileFloor.position.set(-3.9, 0.02, -5.7)
    serviceTileFloor.receiveShadow = true
    houseGroup.add(serviceTileFloor)

    // Top-center Corridor ("Empty area to enter Restroom / Kitchen")
    const corridorTile = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.03, 5.0), concretePatioMat)
    corridorTile.position.set(-0.8, 0.015, -5.7)
    corridorTile.receiveShadow = true
    houseGroup.add(corridorTile)

    // Subtle Conference Room carpet & Entrance mat
    const confCarpet = new THREE.Mesh(
      new THREE.BoxGeometry(6.3, 0.03, 7.4),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.9 })
    )
    confCarpet.position.set(-2.7, 0.015, 2.35)
    houseGroup.add(confCarpet)

    const entranceMat = new THREE.Mesh(
      new THREE.BoxGeometry(2.0, 0.03, 1.1),
      new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.85 })
    )
    entranceMat.position.set(-4.6, 0.015, 7.2)
    houseGroup.add(entranceMat)

    // =========================================================================
    // EXTERIOR & INTERIOR CUTAWAY WALLS (Charcoal Cap + Crisp White Side)
    // =========================================================================
    // Perimeter: Top, Bottom, Right, and Left (with bottom-left Entrance doorway)
    addCutWall(0, -8.2, 12.28, 0.28)
    addCutWall(0, 8.2, 12.28, 0.28)
    addCutWall(6.0, 0, 0.28, 16.4)
    addCutWall(-6.0, -0.8, 0.28, 14.8) // Leaves Entrance door gap at Z = +6.6 .. +8.1

    // Top row divider wall (Z = -3.2): Restroom/Kitchen <-> Corridor <-> Employee Cabin
    addCutWall(-3.9, -3.2, 4.2, 0.22)
    // Corridor bottom doorway gap at X = -1.8 .. +0.2 (two swinging partition doors)
    // Employee Cabin bottom wall (X = +1.4 .. +6.0, leaving doorway at X = +0.2 .. +1.4)
    addCutWall(3.7, -3.2, 4.6, 0.22)

    // Restroom / Kitchen horizontal divider (Z = -5.7)
    addCutWall(-3.9, -5.7, 4.2, 0.22)

    // Restroom & Kitchen right walls (X = -1.8) with doorway gaps near bottom of each room
    addCutWall(-1.8, -7.25, 0.22, 1.9)  // Restroom upper wall segment (door gap -6.3..-5.7)
    addCutWall(-1.8, -4.75, 0.22, 1.9)  // Kitchen upper wall segment (door gap -3.8..-3.2)

    // Employee Cabin left wall (X = +0.2, Z = -8.2..-3.2)
    addCutWall(0.2, -5.7, 0.22, 5.0)

    // Conference Room walls (X = -6.0 .. +0.6, Z = -1.5 .. +6.2)
    addCutWall(-2.7, -1.5, 6.6, 0.22)   // Top wall
    addCutWall(-2.7, 6.2, 6.6, 0.22)    // Bottom wall
    addCutWall(0.6, 2.95, 0.22, 6.5)    // Right wall (leaves top-right doorway Z = -1.5..-0.3)

    // Swinging Framed Glass Doors matching sketch arcs
    ;[
      [-1.8, -6.0, -0.7],   // Restroom door
      [-1.8, -3.5, -0.7],   // Kitchen door
      [-0.85, -3.2, 1.2],   // Corridor left partition door
      [-0.15, -3.2, -1.2],  // Corridor right partition door
      [0.8, -3.2, 0.85],    // Employee Cabin door
      [0.6, -0.9, -0.75],   // Conference Room top-right door
      [-5.65, 7.25, 0.85],  // Bottom-left Main Entrance door
    ].forEach(([dx, dz, rot]) => {
      const doorGroup = new THREE.Group()
      doorGroup.position.set(dx, 0, dz)
      doorGroup.rotation.y = rot

      const pane = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.78, 0.88), glassDoorMat)
      pane.position.y = 0.92
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.95), wallCapMat)
      topBar.position.y = 1.83
      const botBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.95), wallCapMat)
      botBar.position.y = 0.03
      const sideLeft = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.85, 0.05), wallCapMat)
      sideLeft.position.set(0, 0.925, -0.45)
      const sideRight = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.85, 0.05), wallCapMat)
      sideRight.position.set(0, 0.925, 0.45)
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.34, 0.03), whiteTrimMat)
      handle.position.set(0, 0.92, 0.34)

      doorGroup.add(pane, topBar, botBar, sideLeft, sideRight, handle)
      houseGroup.add(doorGroup)
    })

    // =========================================================================
    // FURNITURE & FIXTURES MATCHING HAND-DRAWN SKETCH
    // =========================================================================
    // 1. Restroom Fixtures (Top-Left)
    const toiletBase = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.45, 0.65), whiteTrimMat)
    toiletBase.position.set(-5.2, 0.23, -7.45)
    const toiletTank = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.85, 0.24), whiteTrimMat)
    toiletTank.position.set(-5.2, 0.43, -7.75)
    const restSink = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.65, 0.45), whiteTrimMat)
    restSink.position.set(-3.6, 0.33, -7.65)
    houseGroup.add(toiletBase, toiletTank, restSink)

    // 2. Kitchen Counter & Fridge (Mid-Top-Left)
    const kitchenCounter = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.78, 0.68), chairMat)
    kitchenCounter.position.set(-4.2, 0.39, -5.1)
    const kitchenFridge = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.6, 0.72), whiteTrimMat)
    kitchenFridge.position.set(-5.35, 0.8, -3.9)
    houseGroup.add(kitchenCounter, kitchenFridge)

    // 3. Employee Cabin (Engineering Hub - Top-Right): 1 Rectangular Table + 8 Chairs (4 top, 4 bottom)
    const empTable = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.09, 1.75), oakDeskMat)
    empTable.position.set(3.1, 0.72, -5.7)
    empTable.castShadow = true
    houseGroup.add(empTable)
    ;[1.9, 2.7, 3.5, 4.3].forEach((cx) => {
      addOfficeChair(cx, -6.9, 0)
      addOfficeChair(cx, -4.5, Math.PI)
    })
    addLaptop(2.2, 0.78, -6.0, 0.1)
    addLaptop(3.4, 0.78, -5.4, Math.PI - 0.1)
    addLaptop(4.1, 0.78, -6.0, -0.15)
    addPlant(5.35, -7.55)

    // 4. Conference Room (Lower-Left): Vertical Table + 8 Chairs (4 left, 4 right)
    const confTable = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.09, 4.65), oakDeskMat)
    confTable.position.set(-2.7, 0.72, 2.35)
    confTable.castShadow = true
    houseGroup.add(confTable)
    ;[0.65, 1.8, 2.95, 4.1].forEach((cz) => {
      addOfficeChair(-4.25, cz, Math.PI / 2)
      addOfficeChair(-1.15, cz, -Math.PI / 2)
    })
    addLaptop(-3.1, 0.78, 1.3, Math.PI / 2)
    addLaptop(-2.3, 0.78, 2.8, -Math.PI / 2)
    addPlant(-5.35, -0.95)
    addPlant(-5.35, 5.55)

    // 5. Visitor Lounge (The Gallery - Lower-Right): 2 Round Tables + 4 Chairs each
    const addRoundLoungeSet = (rx: number, rz: number) => {
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.88, 0.08, 24), oakDeskMat)
      top.position.set(rx, 0.72, rz)
      top.castShadow = true
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.3, 0.7, 12), fanMetalMat)
      leg.position.set(rx, 0.35, rz)
      houseGroup.add(top, leg)
      ;[
        [0, -1.28, 0],
        [0, 1.28, Math.PI],
        [-1.28, 0, Math.PI / 2],
        [1.28, 0, -Math.PI / 2],
      ].forEach(([ox, oz, rot]) => {
        addOfficeChair(rx + ox, rz + oz, rot)
      })
    }
    addRoundLoungeSet(3.3, -0.2)
    addRoundLoungeSet(3.3, 3.85)
    addPlant(5.4, 7.45)

    // =========================================================================
    // INTERACTIVE ROOM CLICK HITBOXES, 3D LED BULBS, SPINNING FANS & WALL ACS
    // =========================================================================
    const pickTargets: THREE.Mesh[] = []
    const devicePickTargets: THREE.Mesh[] = []
    const invisiblePickMat = new THREE.MeshBasicMaterial({ visible: false })
    const roomHandles: RoomMeshHandles[] = []
    const roomConfigs: Array<{
      cx: number
      cz: number
      w: number
      d: number
      accent: number
      lightGroups: Array<{
        bulbs: Array<[number, number, number]>
        wires: Array<[[number, number, number], [number, number, number]]>
      }>
      fans: Array<[number, number, number]>
      ac: [number, number, number]
    }> = [
      {
        // Room 1: Visitor Lounge & Entrance (THE GALLERY)
        cx: 3.3,
        cz: 2.5,
        w: 5.2,
        d: 11.0,
        accent: 0x0d5bd9,
        lightGroups: [
          {
            // Upper Visitor Lounge T-connected group (1 relay)
            bulbs: [
              [1.8, 2.75, -1.0],
              [4.7, 2.75, -2.0],
              [4.7, 2.75, 0.0],
            ],
            wires: [
              [[4.7, 2.9, -2.0], [4.7, 2.9, 0.0]],
              [[1.8, 2.9, -1.0], [4.7, 2.9, -1.0]],
            ],
          },
          {
            // Lower Visitor Lounge T-connected group (1 relay)
            bulbs: [
              [1.7, 2.75, 3.8],
              [4.8, 2.75, 3.8],
              [3.25, 2.75, 5.2],
            ],
            wires: [
              [[1.7, 2.9, 3.8], [4.8, 2.9, 3.8]],
              [[3.25, 2.9, 3.8], [3.25, 2.9, 5.2]],
            ],
          },
          {
            // Entrance connected light pair (1 relay)
            bulbs: [
              [-2.2, 2.75, 7.2],
              [3.2, 2.75, 7.2],
            ],
            wires: [[[ -2.2, 2.9, 7.2], [3.2, 2.9, 7.2]]],
          },
        ],
        fans: [
          [3.25, 2.65, -2.2],
          [3.25, 2.65, 2.55],
        ],
        ac: [3.3, 1.75, -2.92],
      },
      {
        // Room 2: Employee Cabin (ENGINEERING HUB)
        cx: 3.1,
        cz: -5.7,
        w: 5.6,
        d: 4.8,
        accent: 0x0ea5e9,
        lightGroups: [
          {
            // Left vertical connected pair (1 relay)
            bulbs: [
              [1.4, 2.75, -7.2],
              [1.4, 2.75, -4.2],
            ],
            wires: [[[1.4, 2.9, -7.2], [1.4, 2.9, -4.2]]],
          },
          {
            // Middle vertical connected pair (1 relay)
            bulbs: [
              [3.1, 2.75, -7.2],
              [3.1, 2.75, -4.2],
            ],
            wires: [[[3.1, 2.9, -7.2], [3.1, 2.9, -4.2]]],
          },
          {
            // Right vertical connected pair (1 relay)
            bulbs: [
              [4.8, 2.75, -7.2],
              [4.8, 2.75, -4.2],
            ],
            wires: [[[4.8, 2.9, -7.2], [4.8, 2.9, -4.2]]],
          },
        ],
        fans: [
          [2.25, 2.65, -5.7],
          [3.95, 2.65, -5.7],
        ],
        ac: [3.1, 1.75, -7.95],
      },
      {
        // Room 3: Conference Room (CONFERENCE) — 4 individual lights + 1 center fan
        cx: -2.7,
        cz: 2.35,
        w: 6.4,
        d: 7.4,
        accent: 0x2da44e,
        lightGroups: [
          { bulbs: [[-4.4, 2.75, 0.3]], wires: [] },
          { bulbs: [[-1.0, 2.75, 0.3]], wires: [] },
          { bulbs: [[-4.4, 2.75, 4.4]], wires: [] },
          { bulbs: [[-1.0, 2.75, 4.4]], wires: [] },
        ],
        fans: [[-2.7, 2.65, 2.35]],
        ac: [-2.7, 1.75, -1.25],
      },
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

      // Relay-Grouped 3D LED Bulbs + Ceiling Conduit Lines
      const lightGroups: LightGroupHandles[] = cfg.lightGroups.map((lg, gIdx) => {
        const bulbMats: THREE.MeshStandardMaterial[] = []
        const bulbHalos: THREE.Mesh[] = []
        const wireMats: THREE.MeshBasicMaterial[] = []

        lg.bulbs.forEach(([bx, by, bz]) => {
          const bGroup = new THREE.Group()
          bGroup.position.set(bx, by, bz)

          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.32, 8), fanMetalMat)
          stem.position.y = 0.16
          const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.1, 12), fanMetalMat)
          cap.position.y = 0.02

          const bMat = new THREE.MeshStandardMaterial({
            color: 0x64748b,
            emissive: 0x000000,
            emissiveIntensity: 0,
            roughness: 0.25,
          })
          const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 14), bMat)
          sphere.position.y = -0.14

          const halo = new THREE.Mesh(
            new THREE.SphereGeometry(0.35, 14, 12),
            new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.36 })
          )
          halo.position.y = -0.14
          halo.visible = false

          const bulbHit = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 10), invisiblePickMat)
          bulbHit.position.y = -0.14
          bulbHit.userData = { targetKind: 'light', roomIndex: idx, groupIndex: gIdx }
          devicePickTargets.push(bulbHit)

          bGroup.add(stem, cap, sphere, halo, bulbHit)
          houseGroup.add(bGroup)
          bulbMats.push(bMat)
          bulbHalos.push(halo)
        })

        // Connect shared-relay bulbs with ceiling conduit lines
        lg.wires.forEach(([p1, p2]) => {
          const v1 = new THREE.Vector3(p1[0], p1[1], p1[2])
          const v2 = new THREE.Vector3(p2[0], p2[1], p2[2])
          const dist = v1.distanceTo(v2)
          const wMat = new THREE.MeshBasicMaterial({ color: 0x64748b })
          const conduit = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, dist, 6), wMat)
          conduit.position.copy(v1).add(v2).multiplyScalar(0.5)
          conduit.quaternion.setFromUnitVectors(
            new THREE.Vector3(0, 1, 0),
            v2.clone().sub(v1).normalize()
          )
          houseGroup.add(conduit)
          wireMats.push(wMat)
        })

        return { bulbMats, bulbHalos, wireMats }
      })

      // Independent Ceiling Fans (1 relay each)
      const fans: FanHandle[] = cfg.fans.map(([fx, fy, fz], fIdx) => {
        const rotor = new THREE.Group()
        rotor.position.set(fx, fy, fz)
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.1, 14), fanMetalMat)
        rotor.add(hub)
        for (let b = 0; b < 3; b++) {
          const bw = new THREE.Group()
          bw.rotation.y = (b * Math.PI * 2) / 3
          const blade = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.025, 0.14), fanMetalMat)
          blade.position.x = 0.41
          bw.add(blade)
          rotor.add(bw)
        }
        houseGroup.add(rotor)

        const fanHit = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.5, 12), invisiblePickMat)
        fanHit.position.copy(rotor.position)
        fanHit.userData = { targetKind: 'fan', roomIndex: idx, fanIndex: fIdx }
        houseGroup.add(fanHit)
        devicePickTargets.push(fanHit)

        return { rotor, speed: 0 }
      })

      // Split Wall AC Unit per Room
      const acBody = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.32, 0.24), acBodyMat)
      acBody.position.set(cfg.ac[0], cfg.ac[1], cfg.ac[2])
      const acLedMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee })
      const acLed = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.03), acLedMat)
      acLed.position.set(cfg.ac[0] + 0.42, cfg.ac[1] + 0.02, cfg.ac[2] + 0.14)
      houseGroup.add(acBody, acLed)

      const acStreams: THREE.Mesh[] = []
      for (let s = 0; s < 2; s++) {
        const stream = new THREE.Mesh(
          new THREE.PlaneGeometry(0.85, 0.06),
          new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55, side: THREE.DoubleSide })
        )
        stream.position.set(cfg.ac[0], cfg.ac[1] - 0.3 - s * 0.2, cfg.ac[2] + 0.42 + s * 0.2)
        stream.rotation.x = -Math.PI / 3
        houseGroup.add(stream)
        acStreams.push(stream)
      }

      const pLight = new THREE.PointLight(0xfef08a, 0.35, 9)
      pLight.position.set(cfg.cx, 2.5, cfg.cz)
      houseGroup.add(pLight)

      roomHandles.push({
        roomIndex: idx,
        roomId: rId,
        padMat,
        lightGroups,
        fans,
        acStreams,
        acLedMat,
        pointLight: pLight,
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
        const { targetKind, roomIndex, groupIndex, fanIndex } = devHits[0].object.userData as {
          targetKind?: 'light' | 'fan'
          roomIndex?: number
          groupIndex?: number
          fanIndex?: number
        }
        if (typeof roomIndex === 'number' && roomsRef.current[roomIndex]) {
          const clickedRoom = roomsRef.current[roomIndex]
          if (clickedRoom.id > 0) {
            onSelectRoomRef.current(clickedRoom.id)
            const roomDevs = devicesRef.current.filter((d) => d.room_id === clickedRoom.id)
            if (targetKind === 'light') {
              const lightDevs = roomDevs
                .filter((d) => d.kind === 'light' && d.name.trim().toUpperCase() !== 'AC')
                .sort((a, b) => a.channel - b.channel)
              if (lightDevs.length > 0) {
                const targetLight = lightDevs[(groupIndex ?? 0) % lightDevs.length]
                onToggleDeviceRef.current?.(targetLight)
              }
            } else if (targetKind === 'fan') {
              const fanDevs = roomDevs
                .filter((d) => d.kind === 'fan')
                .sort((a, b) => a.channel - b.channel)
              if (fanDevs.length > 0) {
                const targetFan = fanDevs[(fanIndex ?? 0) % fanDevs.length]
                onToggleDeviceRef.current?.(targetFan)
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

    // Sync lights, conduits, highlights & fan speeds ONLY when React device/room state updates (0 overhead in rAF loop)
    const syncRoomVisuals = () => {
      for (let idx = 0; idx < roomHandles.length; idx++) {
        const rh = roomHandles[idx]
        const currentRoomObj = roomsRef.current[idx]
        const roomId = currentRoomObj?.id ?? rh.roomId
        const isSelected = roomId === selectedIdRef.current
        const roomDevs = devicesRef.current.filter((d) => d.room_id === roomId)

        const lightDevs = roomDevs
          .filter((d) => d.kind === 'light' && d.name.trim().toUpperCase() !== 'AC')
          .sort((a, b) => a.channel - b.channel)
        const fanDevs = roomDevs
          .filter((d) => d.kind === 'fan')
          .sort((a, b) => a.channel - b.channel)
        const hasAnyLightOn = lightDevs.some((d) => d.is_on)
        const hasAcOn = roomDevs.some((d) => d.kind === 'ac' && d.is_on)

        rh.padMat.opacity = isSelected ? 0.22 : 0.03
        for (let gIdx = 0; gIdx < rh.lightGroups.length; gIdx++) {
          const lg = rh.lightGroups[gIdx]
          const groupOn = lightDevs[gIdx] ? lightDevs[gIdx].is_on : hasAnyLightOn
          for (let bIdx = 0; bIdx < lg.bulbMats.length; bIdx++) {
            const bMat = lg.bulbMats[bIdx]
            if (groupOn) {
              bMat.color.setHex(0xfef9c3)
              bMat.emissive.setHex(0xfacc15)
              bMat.emissiveIntensity = 1.65
              if (lg.bulbHalos[bIdx]) lg.bulbHalos[bIdx].visible = true
            } else {
              bMat.color.setHex(0x64748b)
              bMat.emissive.setHex(0x000000)
              bMat.emissiveIntensity = 0
              if (lg.bulbHalos[bIdx]) lg.bulbHalos[bIdx].visible = false
            }
          }
          for (let wIdx = 0; wIdx < lg.wireMats.length; wIdx++) {
            lg.wireMats[wIdx].color.setHex(groupOn ? 0xfacc15 : 0x64748b)
          }
        }
        rh.pointLight.intensity = hasAnyLightOn ? 2.5 : isSelected ? 0.45 : 0.15
        for (let fIdx = 0; fIdx < rh.fans.length; fIdx++) {
          const fanOn = fanDevs[fIdx] ? fanDevs[fIdx].is_on : fanDevs.some((d) => d.is_on)
          rh.fans[fIdx].speed = fanOn ? 10.5 : 0
        }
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
        for (let fIdx = 0; fIdx < rh.fans.length; fIdx++) {
          if (rh.fans[fIdx].speed > 0) {
            rh.fans[fIdx].rotor.rotation.y += dt * rh.fans[fIdx].speed
          }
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
  const totalActiveCount = devices.filter((d) => d.is_on).length
  const totalOffCount = Math.max(0, devices.length - totalActiveCount)
  const totalLights = devices.filter((d) => d.kind === 'light' && d.name.trim().toUpperCase() !== 'AC')
  const totalLightsOn = totalLights.filter((d) => d.is_on).length
  const totalFans = devices.filter((d) => d.kind === 'fan')
  const totalFansOn = totalFans.filter((d) => d.is_on).length
  const roomWatts = roomDevices.reduce((s, d) => (d.is_on ? s + (wattageMap[d.kind] || 30) : s), 0)

  return (
    <div className={`house3d-wrapper ${isFullscreen ? 'has-fullscreen' : ''}`}>
      <div className="house3d-header" style={isMinimized ? { marginBottom: 0 } : undefined}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Box size={16} color="var(--accent-light)" />
          <div>
            <h3 style={{ margin: 0, fontSize: 14 }}>Interactive 3D Smart Office</h3>
          </div>
        </div>
        <button
          type="button"
          className="master-chip"
          style={{ height: 'auto', padding: '5px 10px', fontSize: 11, gap: 4 }}
          onClick={() => {
            setIsMinimized((v) => {
              if (!v) setIsFullscreen(false)
              return !v
            })
          }}
          title={isMinimized ? 'Expand 3D Smart Office' : 'Minimize 3D Smart Office'}
        >
          {isMinimized ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
          <span>{isMinimized ? 'Expand' : 'Minimize'}</span>
        </button>
      </div>

      <div className="house3d-body" style={isMinimized ? { display: 'none' } : undefined}>
          {/* Interactive 3D Floorplan Canvas */}
          <div className={`house3d-stage ${isFullscreen ? 'is-fullscreen' : ''}`}>
            <div ref={mountRef} className="house3d-canvas" />
            <button
              type="button"
              className="house3d-fullscreen-btn"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setIsFullscreen((v) => !v)}
              title={isFullscreen ? 'Minimize 3D View (Esc)' : 'Maximize 3D View'}
              aria-label={isFullscreen ? 'Minimize 3D View' : 'Maximize 3D View'}
            >
              {isFullscreen ? (
                <>
                  <Minimize2 size={16} />
                  <span>Minimize</span>
                </>
              ) : (
                <Maximize2 size={16} />
              )}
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
                {roomMotion ? <Users size={14} color="#ef4444" /> : <UserCheck size={14} color="#2da44e" />}
                <div>
                  <small>Motion</small>
                  <b>{roomMotion ? 'Detected' : 'Clear'}</b>
                </div>
              </div>
            </div>

            {/* All-Rooms Total Devices ON / OFF Summary */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div
                style={{
                  background: 'var(--green-glow)',
                  border: '1px solid rgba(45, 164, 78, 0.3)',
                  borderRadius: 12,
                  padding: '10px 12px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <div>
                  <small style={{ color: 'var(--muted)', fontSize: 11, display: 'block' }}>Total Devices ON</small>
                  <b style={{ fontSize: 20, color: 'var(--green)' }}>{totalActiveCount}</b>
                </div>
                <span style={{ fontSize: 10.5, color: 'var(--muted)', textAlign: 'right' }}>
                  {totalLightsOn} Lights<br />{totalFansOn} Fans
                </span>
              </div>

              <div
                style={{
                  background: 'var(--panel)',
                  border: '1px solid var(--line)',
                  borderRadius: 12,
                  padding: '10px 12px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <div>
                  <small style={{ color: 'var(--muted)', fontSize: 11, display: 'block' }}>Total Devices OFF</small>
                  <b style={{ fontSize: 20, color: 'var(--text)' }}>{totalOffCount}</b>
                </div>
                <span style={{ fontSize: 10.5, color: 'var(--muted)', textAlign: 'right' }}>
                  {Math.max(0, totalLights.length - totalLightsOn)} Lights<br />{Math.max(0, totalFans.length - totalFansOn)} Fans
                </span>
              </div>
            </div>
          </div>
        </div>
    </div>
  )
})
