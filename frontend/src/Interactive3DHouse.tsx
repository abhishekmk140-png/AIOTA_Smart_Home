import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import {
  Activity, AirVent, Box, Eye, Fan, Lightbulb, Pause, Play, PlugZap, Radio,
  RotateCcw, Thermometer, Users, UserCheck, Zap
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
  onToggleDevice: (device: Device, explicitState?: boolean) => void
  onToggleRoom: (roomId: number, isOn: boolean) => void
  displayTemp: number
  displayHum: number
  displayAqi: number
  isOccupied: boolean
  wattageMap: Record<string, number>
}

interface RoomMeshHandles {
  roomIndex: number
  roomId: number
  padMat: THREE.MeshBasicMaterial
  neonFrameMat: THREE.LineBasicMaterial
  backGlowMat: THREE.MeshBasicMaterial
  bulbMats: THREE.MeshStandardMaterial[]
  bulbHalos: THREE.Mesh[]
  fanRotors: THREE.Group[]
  acStreams: THREE.Mesh[]
  acLedMat: THREE.MeshBasicMaterial
  pointLight: THREE.PointLight
}

export function Interactive3DHouse({
  rooms,
  devices,
  nodes,
  selectedRoomId,
  onSelectRoom,
  onRoomLightFocus,
  onToggleDevice,
  onToggleRoom,
  displayTemp,
  displayHum,
  displayAqi,
  isOccupied,
  wattageMap,
}: Interactive3DHouseProps) {
  const mountRef = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState(true)
  const [autoRotate, setAutoRotate] = useState(true)
  const autoRotateRef = useRef(true)
  const yawRef = useRef(-0.42)
  const targetYawRef = useRef(-0.42)
  const isDraggingRef = useRef(false)
  const dragMovedRef = useRef(false)
  const dragStartXRef = useRef(0)

  useEffect(() => {
    autoRotateRef.current = autoRotate
  }, [autoRotate])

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

  useEffect(() => {
    roomsRef.current = threeRooms
  }, [threeRooms])

  useEffect(() => {
    devicesRef.current = devices
  }, [devices])

  useEffect(() => {
    selectedIdRef.current = selectedRoomId
  }, [selectedRoomId])

  useEffect(() => {
    onSelectRoomRef.current = onSelectRoom
    onRoomLightFocusRef.current = onRoomLightFocus
  }, [onSelectRoom, onRoomLightFocus])

  useEffect(() => {
    if (!expanded) return
    const container = mountRef.current
    if (!container) return

    const scene = new THREE.Scene()
    // Deep midnight futuristic hologram backdrop matching reference
    scene.background = new THREE.Color(0x050b18)
    scene.fog = new THREE.FogExp2(0x050b18, 0.018)

    const width = Math.max(280, container.clientWidth)
    const height = Math.max(250, container.clientHeight)
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100)
    camera.position.set(0, 6.2, 16.2)
    camera.lookAt(0, 2.0, 0)

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setSize(width, height)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.25
    container.appendChild(renderer.domElement)

    // Atmospheric Cool Ambient + Rim Light
    scene.add(new THREE.AmbientLight(0x64748b, 0.9))
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.35)
    rimLight.position.set(-10, 12, 10)
    scene.add(rimLight)
    const fillLight = new THREE.DirectionalLight(0xfef3c7, 0.7)
    fillLight.position.set(10, 8, 8)
    scene.add(fillLight)

    const houseGroup = new THREE.Group()
    scene.add(houseGroup)

    // Reflective Dark Ground Stage & Glowing Cyan Perimeter Line
    const stageGround = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 36),
      new THREE.MeshStandardMaterial({ color: 0x070f20, roughness: 0.35, metalness: 0.4 })
    )
    stageGround.rotation.x = -Math.PI / 2
    stageGround.position.y = -0.02
    houseGroup.add(stageGround)

    // Helper: Add glowing neon cyan wireframe edges to architectural slabs
    const addCyanEdges = (mesh: THREE.Mesh, color = 0x38bdf8, opacity = 0.85) => {
      const edges = new THREE.EdgesGeometry(mesh.geometry)
      const line = new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({ color, transparent: true, opacity })
      )
      mesh.add(line)
      return line.material as THREE.LineBasicMaterial
    }

    // Shared Modern Villa Materials
    const slabMat = new THREE.MeshStandardMaterial({ color: 0x1a2438, roughness: 0.4, metalness: 0.25 })
    const darkGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.14,
      roughness: 0.08,
      metalness: 0.15,
    })
    const interiorFloorMat = new THREE.MeshStandardMaterial({ color: 0x9c8265, roughness: 0.65 })
    const interiorWallMat = new THREE.MeshStandardMaterial({ color: 0xd6cfc4, roughness: 0.7 })
    const sofaCreamMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.65 })
    const cushionMat = new THREE.MeshStandardMaterial({ color: 0xf87171, roughness: 0.75 })
    const woodMat = new THREE.MeshStandardMaterial({ color: 0xb98b5c, roughness: 0.5 })
    const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.6 })
    const acWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.25 })
    const plantMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.75 })

    // =========================================================================
    // ARCHITECTURAL STRUCTURE (Cantilevered 2-Level Modern Glass Smart Villa)
    // =========================================================================
    // Ground Foundation Slab + Glowing Cyan Base Trim
    const baseSlab = new THREE.Mesh(new THREE.BoxGeometry(15.2, 0.22, 6.8), slabMat)
    baseSlab.position.set(0, 0.11, 0)
    addCyanEdges(baseSlab, 0x38bdf8, 0.95)
    houseGroup.add(baseSlab)

    // Upper Cantilevered Floor Slab (Left & Center Rooms)
    const upperSlab = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.24, 6.4), slabMat)
    upperSlab.position.set(-1.6, 2.75, 0)
    addCyanEdges(upperSlab, 0x38bdf8, 0.9)
    houseGroup.add(upperSlab)

    // Flat Roof Slab with Overhang
    const roofSlab = new THREE.Mesh(new THREE.BoxGeometry(14.8, 0.22, 6.7), slabMat)
    roofSlab.position.set(-0.2, 5.25, 0)
    addCyanEdges(roofSlab, 0x38bdf8, 0.95)
    houseGroup.add(roofSlab)

    // Exterior Structural Pillars & Cyan Glass Wireframe Frames
    ;[
      [-7.4, 2.65, 3.2],
      [-7.4, 2.65, -3.2],
      [-2.1, 2.65, 3.2],
      [3.2, 2.65, 3.2],
      [7.1, 2.65, 3.2],
      [7.1, 2.65, -3.2],
    ].forEach(([px, py, pz]) => {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.16, 5.05, 0.16), darkMetalMat)
      col.position.set(px, py, pz)
      addCyanEdges(col, 0x22d3ee, 0.8)
      houseGroup.add(col)
    })

    // Exterior Architectural Glass Windows (Cutaway Open Front + Side Glass Panels)
    const leftGlass = new THREE.Mesh(new THREE.BoxGeometry(0.06, 4.9, 6.2), darkGlassMat)
    leftGlass.position.set(-7.35, 2.65, 0)
    addCyanEdges(leftGlass, 0x38bdf8, 0.65)
    const rightGlass = new THREE.Mesh(new THREE.BoxGeometry(0.06, 4.9, 6.2), darkGlassMat)
    rightGlass.position.set(7.05, 2.65, 0)
    addCyanEdges(rightGlass, 0x38bdf8, 0.65)
    const backGlass = new THREE.Mesh(new THREE.BoxGeometry(14.5, 4.9, 0.08), darkGlassMat)
    backGlass.position.set(-0.15, 2.65, -3.15)
    addCyanEdges(backGlass, 0x38bdf8, 0.45)
    houseGroup.add(leftGlass, rightGlass, backGlass)

    // Signature Exterior Right-Wing Staircase (matching reference right side)
    for (let s = 0; s < 7; s++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 1.3), slabMat)
      step.position.set(6.05 + s * 0.34, 0.45 + s * 0.36, 1.55)
      addCyanEdges(step, 0x38bdf8, 0.75)
      houseGroup.add(step)
    }

    // Floating Futuristic IoT HUD Rings & Nodes around Exterior Glass
    const hudOrbs: THREE.Mesh[] = []
    const hudNodes = [
      [-6.8, 1.8, 3.45],
      [-4.1, 4.1, 3.45],
      [0.4, 2.75, 3.45],
      [4.5, 3.6, 3.45],
      [6.9, 1.4, 2.8],
    ]
    hudNodes.forEach(([hx, hy, hz]) => {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.24, 0.3, 24),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.75, side: THREE.DoubleSide })
      )
      ring.position.set(hx, hy, hz)
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.09, 12, 10),
        new THREE.MeshBasicMaterial({ color: 0x7dd3fc })
      )
      core.position.set(hx, hy, hz)
      houseGroup.add(ring, core)
      hudOrbs.push(ring)
    })

    // =========================================================================
    // 3 CLICKABLE ROOM ZONES (Warm Illuminated Interiors + LED Bulbs + Fans + AC)
    // =========================================================================
    // Zone 0 (Ground Left: THE GALLERY), Zone 1 (Upper Suite: ENGINEERING HUB), Zone 2 (Right Wing: CONFERENCE)
    const zonesSpec = [
      { cx: -4.75, yBase: 0.22, z: 0, w: 5.0, h: 2.5, d: 6.2, fanPos: [-4.6, 2.48, 0.5], acPos: [-4.8, 2.1, -2.85] },
      { cx: -1.8, yBase: 2.87, z: 0, w: 8.6, h: 2.35, d: 6.0, fanPos: [-1.4, 4.98, 0.4], acPos: [-1.8, 4.55, -2.8] },
      { cx: 4.9, yBase: 0.22, z: 0, w: 4.4, h: 4.95, d: 6.2, fanPos: [4.8, 4.95, 0.3], acPos: [4.9, 4.2, -2.85] },
    ]

    const pickTargets: THREE.Mesh[] = []
    const roomHandles: RoomMeshHandles[] = []

    // ZONE 0 FURNISHINGS (Ground-Left Warm Living Lounge + Bookcase & Oven Wall)
    {
      const gFloor = new THREE.Mesh(new THREE.PlaneGeometry(5.0, 6.0), interiorFloorMat)
      gFloor.rotation.x = -Math.PI / 2
      gFloor.position.set(-4.75, 0.24, 0)
      houseGroup.add(gFloor)

      const sofa = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.42, 0.95), sofaCreamMat)
      sofa.position.set(-5.8, 0.45, -1.35)
      const cushion1 = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.26, 0.25), cushionMat)
      cushion1.position.set(-6.2, 0.72, -1.55)
      const cushion2 = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.26, 0.25), cushionMat)
      cushion2.position.set(-5.3, 0.72, -1.55)
      const chair = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.45, 0.85), sofaCreamMat)
      chair.position.set(-4.6, 0.46, 0.9)
      const coffeeTable = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.32, 0.65), woodMat)
      coffeeTable.position.set(-5.7, 0.4, 0.15)
      const shelf = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.9, 0.55), woodMat)
      shelf.position.set(-3.1, 1.18, -2.4)
      houseGroup.add(sofa, cushion1, cushion2, chair, coffeeTable, shelf)
    }

    // ZONE 1 FURNISHINGS (Upper Cantilevered Level: Suite Bed + Central Media/Conference Lounge)
    {
      const uFloor = new THREE.Mesh(new THREE.PlaneGeometry(8.5, 5.8), interiorFloorMat)
      uFloor.rotation.x = -Math.PI / 2
      uFloor.position.set(-1.8, 2.89, 0)
      houseGroup.add(uFloor)

      // Upper-Left Bedroom / Rest Nook
      const bedBase = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.38, 2.2), sofaCreamMat)
      bedBase.position.set(-5.2, 3.08, -0.5)
      const headboard = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.95, 0.16), darkMetalMat)
      headboard.position.set(-5.2, 3.45, -1.55)
      // Upper-Center Living / Hub Lounge + Wall TV
      const hubSofa = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.4, 0.9), sofaCreamMat)
      hubSofa.position.set(-0.9, 3.09, 0.8)
      const tvPanel = new THREE.Mesh(
        new THREE.BoxGeometry(1.8, 1.0, 0.08),
        new THREE.MeshBasicMaterial({ color: 0x0f172a })
      )
      tvPanel.position.set(-0.9, 3.8, -2.65)
      const tvRim = addCyanEdges(tvPanel, 0x38bdf8, 0.8)
      void tvRim
      houseGroup.add(bedBase, headboard, hubSofa, tvPanel)
    }

    // ZONE 2 FURNISHINGS (Right Wing: Kitchen Island + Dining Table + Plants)
    {
      const rFloor = new THREE.Mesh(new THREE.PlaneGeometry(4.3, 6.0), interiorFloorMat)
      rFloor.rotation.x = -Math.PI / 2
      rFloor.position.set(4.9, 0.24, 0)
      houseGroup.add(rFloor)

      const kitchenCounter = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.85, 0.85), sofaCreamMat)
      kitchenCounter.position.set(4.8, 0.65, -2.1)
      const diningTable = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 1.0), woodMat)
      diningTable.position.set(4.4, 0.95, 0.55)
      const diningLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.25, 0.72, 10), darkMetalMat)
      diningLeg.position.set(4.4, 0.58, 0.55)
      const p1 = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8), plantMat)
      p1.position.set(6.4, 0.7, -1.6)
      houseGroup.add(kitchenCounter, diningTable, diningLeg, p1)
    }

    // BUILD INTERACTIVE HANDLES (Click Hitbox, Glow Backdrop, LED Bulbs, Rotating Fan, AC) FOR EACH ROOM
    zonesSpec.forEach((z, idx) => {
      const roomObj = roomsRef.current[idx]
      const rId = roomObj ? roomObj.id : -(idx + 1)

      // Floor highlight pad
      const padMat = new THREE.MeshBasicMaterial({
        color: 0xfde68a,
        transparent: true,
        opacity: 0.08,
      })
      const pad = new THREE.Mesh(new THREE.PlaneGeometry(z.w - 0.2, z.d - 0.2), padMat)
      pad.rotation.x = -Math.PI / 2
      pad.position.set(z.cx, z.yBase + 0.03, z.z)
      houseGroup.add(pad)

      // Subtle warm backwall panel inside each room (glows golden warm when bulbs ON!)
      const backGlowMat = new THREE.MeshBasicMaterial({
        color: 0xfef3c7,
        transparent: true,
        opacity: 0.05,
        side: THREE.DoubleSide,
      })
      const backPanel = new THREE.Mesh(new THREE.PlaneGeometry(z.w - 0.3, z.h - 0.3), backGlowMat)
      backPanel.position.set(z.cx, z.yBase + z.h / 2, -2.95)
      houseGroup.add(backPanel)

      // Neon Hologram Frame outlining each clickable room bay
      const roomFrame = new THREE.Mesh(
        new THREE.BoxGeometry(z.w, z.h, z.d),
        new THREE.MeshBasicMaterial({ visible: false })
      )
      roomFrame.position.set(z.cx, z.yBase + z.h / 2, z.z)
      roomFrame.userData = { roomIndex: idx }
      const neonFrameMat = addCyanEdges(roomFrame, 0x38bdf8, 0.35)
      houseGroup.add(roomFrame)
      pickTargets.push(roomFrame)

      // 3 Hanging 3D LED Bulbs per Room
      const bulbMats: THREE.MeshStandardMaterial[] = []
      const bulbHalos: THREE.Mesh[] = []
      const bulbY = z.yBase + z.h - 0.32
      ;[
        [z.cx - z.w * 0.28, bulbY, -1.2],
        [z.cx + z.w * 0.26, bulbY, -0.8],
        [z.cx, bulbY, 1.35],
      ].forEach(([bx, by, bz]) => {
        const bGroup = new THREE.Group()
        bGroup.position.set(bx, by, bz)
        const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.28, 8), darkMetalMat)
        cord.position.y = 0.14
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.09, 10), darkMetalMat)
        cap.position.y = 0.02
        const bMat = new THREE.MeshStandardMaterial({
          color: 0x64748b,
          emissive: 0x000000,
          emissiveIntensity: 0,
          roughness: 0.2,
        })
        const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 14), bMat)
        sphere.position.y = -0.12
        const halo = new THREE.Mesh(
          new THREE.SphereGeometry(0.38, 14, 12),
          new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.42 })
        )
        halo.position.y = -0.12
        halo.visible = false
        bGroup.add(cord, cap, sphere, halo)
        houseGroup.add(bGroup)
        bulbMats.push(bMat)
        bulbHalos.push(halo)
      })

      // Rotating Ceiling Fan
      const rotor = new THREE.Group()
      rotor.position.set(z.fanPos[0], z.fanPos[1], z.fanPos[2])
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.09, 12), darkMetalMat)
      rotor.add(hub)
      for (let b = 0; b < 4; b++) {
        const bw = new THREE.Group()
        bw.rotation.y = (b * Math.PI) / 2
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.02, 0.14), darkMetalMat)
        blade.position.x = 0.42
        bw.add(blade)
        rotor.add(bw)
      }
      houseGroup.add(rotor)

      // Wall AC + Airflow Streams
      const acBody = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.28, 0.22), acWhiteMat)
      acBody.position.set(z.acPos[0], z.acPos[1], z.acPos[2])
      const acLedMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee })
      const acLed = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 0.03), acLedMat)
      acLed.position.set(z.acPos[0] + 0.4, z.acPos[1] + 0.02, z.acPos[2] + 0.12)
      houseGroup.add(acBody, acLed)

      const acStreams: THREE.Mesh[] = []
      for (let s = 0; s < 2; s++) {
        const stream = new THREE.Mesh(
          new THREE.PlaneGeometry(0.8, 0.055),
          new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.65, side: THREE.DoubleSide })
        )
        stream.position.set(z.acPos[0], z.acPos[1] - 0.26 - s * 0.18, z.acPos[2] + 0.35 + s * 0.2)
        stream.rotation.x = -Math.PI / 3
        houseGroup.add(stream)
        acStreams.push(stream)
      }

      // Warm Interior PointLight (creates reference gold interior contrast against cyan exterior!)
      const pLight = new THREE.PointLight(0xffd98e, 0.3, 9)
      pLight.position.set(z.cx, z.yBase + z.h * 0.65, 0.2)
      houseGroup.add(pLight)

      roomHandles.push({
        roomIndex: idx,
        roomId: rId,
        padMat,
        neonFrameMat,
        backGlowMat,
        bulbMats,
        bulbHalos,
        fanRotors: [rotor],
        acStreams,
        acLedMat,
        pointLight: pLight,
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
      const w = Math.max(280, container.clientWidth)
      const h = Math.max(250, container.clientHeight)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
    }
    window.addEventListener('resize', onResize)

    let rafId = 0
    const clock = new THREE.Clock()
    let elapsed = 0

    const animate = () => {
      rafId = requestAnimationFrame(animate)
      const dt = Math.min(0.05, clock.getDelta())
      elapsed += dt

      if (autoRotateRef.current && !isDraggingRef.current) {
        targetYawRef.current += dt * 0.36
      }

      yawRef.current += (targetYawRef.current - yawRef.current) * 0.1
      houseGroup.rotation.y = yawRef.current

      // Subtle hologram HUD ring pulse
      hudOrbs.forEach((orb, oIdx) => {
        const s = 1 + Math.sin(elapsed * 2.4 + oIdx) * 0.14
        orb.scale.set(s, s, s)
      })

      roomHandles.forEach((rh, idx) => {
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

        rh.neonFrameMat.opacity = isSelected ? 0.95 : 0.25
        rh.padMat.opacity = hasAnyLightOn ? 0.22 : isSelected ? 0.12 : 0.03
        rh.backGlowMat.opacity = hasAnyLightOn ? 0.24 : isSelected ? 0.1 : 0.03

        rh.bulbMats.forEach((bMat, bIdx) => {
          const bulbOn = lightDevs[bIdx] ? lightDevs[bIdx].is_on : hasAnyLightOn
          if (bulbOn) {
            bMat.color.setHex(0xfef9c3)
            bMat.emissive.setHex(0xfacc15)
            bMat.emissiveIntensity = 1.8
            if (rh.bulbHalos[bIdx]) rh.bulbHalos[bIdx].visible = true
          } else {
            bMat.color.setHex(0x64748b)
            bMat.emissive.setHex(0x000000)
            bMat.emissiveIntensity = 0
            if (rh.bulbHalos[bIdx]) rh.bulbHalos[bIdx].visible = false
          }
        })
        rh.pointLight.intensity = hasAnyLightOn ? 3.4 : isSelected ? 0.9 : 0.22

        const fanSpeed = hasFansOn ? 10.5 : 2.2
        rh.fanRotors.forEach((r) => {
          r.rotation.y += dt * fanSpeed
        })

        rh.acLedMat.color.setHex(hasAcOn ? 0x22d3ee : 0x475569)
        rh.acStreams.forEach((st, sIdx) => {
          st.visible = hasAcOn
          if (hasAcOn) {
            st.position.y = zonesSpec[idx].acPos[1] - 0.24 - ((elapsed * 0.9 + sIdx * 0.35) % 0.6)
          }
        })
      })

      renderer.render(scene, camera)
    }
    animate()

    return () => {
      cancelAnimationFrame(rafId)
      domEl.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('resize', onResize)
      renderer.dispose()
      if (domEl.parentNode === container) {
        container.removeChild(domEl)
      }
    }
  }, [expanded])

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
    <div className="house3d-wrapper">
      <div className="house3d-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Box size={16} color="var(--accent-light)" />
          <div>
            <h3 style={{ margin: 0, fontSize: 14 }}>Interactive 3D Smart House</h3>
            <small style={{ color: 'var(--muted)', fontSize: 11 }}>
              Click any of the 3 rooms in 3D to switch LED bulbs, inspect sensors & control appliances
            </small>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            className="icon-pill-btn"
            style={{ width: 30, height: 30 }}
            title={autoRotate ? 'Pause 360° auto-rotation' : 'Resume 360° auto-rotation'}
            onClick={() => setAutoRotate((v) => !v)}
          >
            {autoRotate ? <Pause size={13} /> : <Play size={13} />}
          </button>
          <button
            className="icon-pill-btn"
            style={{ width: 30, height: 30 }}
            title="Reset 3D angle"
            onClick={() => { targetYawRef.current = -0.42; yawRef.current = -0.42 }}
          >
            <RotateCcw size={13} />
          </button>
          <button
            className="master-chip"
            style={{ padding: '4px 10px', height: 'auto', fontSize: 11, borderRadius: 8 }}
            onClick={() => setExpanded((v) => !v)}
          >
            <Eye size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />
            {expanded ? 'Hide 3D' : 'Show 3D'}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="house3d-body">
          {/* Interactive 3D Smart Villa Canvas + Clickable Room Labels */}
          <div className="house3d-stage">
            <div ref={mountRef} className="house3d-canvas" />
            <div className="house3d-room-overlay">
              {threeRooms.map((r, i) => {
                const count = devices.filter((d) => d.room_id === r.id && d.is_on).length
                const isSel = r.id === activeRoom.id
                return (
                  <button
                    key={r.id}
                    className={`house3d-room-chip ${isSel ? 'active' : ''}`}
                    onClick={() => {
                      if (r.id <= 0) return
                      if (onRoomLightFocus) onRoomLightFocus(r.id)
                      else onSelectRoom(r.id)
                    }}
                  >
                    <span className="house3d-chip-num">{i + 1}</span>
                    <span>{r.name}</span>
                    {count > 0 && <span className="house3d-chip-on">{count} ON</span>}
                  </button>
                )
              })}
            </div>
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
                <Radio size={14} color="#10b981" />
                <div>
                  <small>Air Quality</small>
                  <b>{displayAqi} AQI</b>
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

            {/* Quick Appliance Switches inside Clicked Room */}
            <div className="house3d-devices-list">
              {roomDevices.map((d) => {
                const Icon = d.kind === 'fan' ? Fan : d.kind === 'ac' ? AirVent : d.kind === 'socket' ? PlugZap : Lightbulb
                return (
                  <button
                    key={d.id}
                    className={`house3d-device-btn ${d.is_on ? 'on' : ''}`}
                    onClick={() => onToggleDevice(d)}
                  >
                    <Icon size={14} />
                    <span className="house3d-dev-name">{d.name}</span>
                    <span className="house3d-dev-state">
                      <Zap size={10} /> {d.is_on ? 'ON' : 'OFF'}
                    </span>
                  </button>
                )
              })}
              {roomDevices.length === 0 && (
                <div style={{ fontSize: 12, color: 'var(--muted)', padding: '6px 0' }}>
                  No appliances assigned to this room yet.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
