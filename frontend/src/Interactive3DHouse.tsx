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
  bulbMats: THREE.MeshStandardMaterial[]
  bulbHalos: THREE.Mesh[]
  fanRotors: THREE.Group[]
  acStreams: THREE.Mesh[]
  acLedMat: THREE.MeshBasicMaterial
  pointLight: THREE.PointLight
}

export function Interactive3DHouse({
  theme,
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
  const yawRef = useRef(0)
  const targetYawRef = useRef(0)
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

    const isDark = theme === 'dark'
    const scene = new THREE.Scene()
    scene.background = new THREE.Color(isDark ? 0x0b1220 : 0xeef2f6)

    const width = Math.max(280, container.clientWidth)
    const height = Math.max(220, container.clientHeight)
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 80)
    camera.position.set(0, 9.6, 17.4)
    camera.lookAt(0, 1.0, 0)

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setSize(width, height)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    container.appendChild(renderer.domElement)

    // Lighting
    scene.add(new THREE.AmbientLight(isDark ? 0x94a3b8 : 0xffffff, isDark ? 1.45 : 1.75))
    const dirLight = new THREE.DirectionalLight(isDark ? 0xbfdbfe : 0xfffbeb, 1.8)
    dirLight.position.set(8, 14, 10)
    dirLight.castShadow = true
    scene.add(dirLight)

    // House Group (rotatable smoothly)
    const houseGroup = new THREE.Group()
    scene.add(houseGroup)

    const floorMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x1e293b : 0xf1f5f9,
      roughness: 0.48,
      metalness: 0.1,
    })
    const wallMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x334155 : 0xcbd5e1,
      roughness: 0.6,
    })
    const roofFrameMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x475569 : 0x64748b,
      roughness: 0.35,
      metalness: 0.5,
    })
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.18,
      roughness: 0.1,
    })

    // Base Foundation & Patio
    const baseMesh = new THREE.Mesh(new THREE.BoxGeometry(16.4, 0.32, 8.2), floorMat)
    baseMesh.position.set(0, -0.16, 0)
    baseMesh.receiveShadow = true
    houseGroup.add(baseMesh)

    // Back Low Wall + Panoramic Glass Upper Wall (keeps 360° view transparent from behind)
    const backWaistWall = new THREE.Mesh(new THREE.BoxGeometry(16.2, 1.25, 0.22), wallMat)
    backWaistWall.position.set(0, 0.625, -3.95)
    backWaistWall.receiveShadow = true
    const backGlass = new THREE.Mesh(new THREE.BoxGeometry(16.2, 2.35, 0.1), glassMat)
    backGlass.position.set(0, 2.42, -3.95)
    houseGroup.add(backWaistWall, backGlass)

    // Roof Gable Beams
    const ridgeBeam = new THREE.Mesh(new THREE.BoxGeometry(16.6, 0.2, 0.24), roofFrameMat)
    ridgeBeam.position.set(0, 5.15, -0.1)
    houseGroup.add(ridgeBeam)

    ;[-8.05, -2.68, 2.68, 8.05].forEach((rx) => {
      const frontRafter = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 4.45), roofFrameMat)
      frontRafter.position.set(rx, 4.38, 1.9)
      frontRafter.rotation.x = 0.36
      const backRafter = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 4.45), roofFrameMat)
      backRafter.position.set(rx, 4.38, -2.05)
      backRafter.rotation.x = -0.36
      houseGroup.add(frontRafter, backRafter)
    })

    // Glass Interior Dividers separating 3 rooms
    ;[-2.68, 2.68].forEach((px) => {
      const divider = new THREE.Mesh(new THREE.BoxGeometry(0.08, 3.55, 7.6), glassMat)
      divider.position.set(px, 1.78, -0.1)
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3.65, 0.14), roofFrameMat)
      pillar.position.set(px, 1.82, 3.7)
      houseGroup.add(divider, pillar)
    })

    const pickTargets: THREE.Mesh[] = []
    const roomHandles: RoomMeshHandles[] = []
    const xCenters = [-5.35, 0, 5.35]
    const accents = [0x6366f1, 0x06b6d4, 0x10b981]

    xCenters.forEach((cx, idx) => {
      const roomObj = roomsRef.current[idx]
      const rId = roomObj ? roomObj.id : -(idx + 1)
      const accentHex = accents[idx % accents.length]

      // Invisible-ish / tinted clickable room floor zone
      const padMat = new THREE.MeshBasicMaterial({
        color: accentHex,
        transparent: true,
        opacity: 0.16,
      })
      const hitPad = new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.12, 7.4), padMat)
      hitPad.position.set(cx, 0.04, 0)
      hitPad.userData = { roomIndex: idx }
      houseGroup.add(hitPad)
      pickTargets.push(hitPad)

      // Overhead clickable invisible hitbox so clicking anywhere in the room works
      const hitBox = new THREE.Mesh(
        new THREE.BoxGeometry(5.1, 3.4, 7.4),
        new THREE.MeshBasicMaterial({ visible: false })
      )
      hitBox.position.set(cx, 1.75, 0)
      hitBox.userData = { roomIndex: idx }
      houseGroup.add(hitBox)
      pickTargets.push(hitBox)

      // Furniture per room (visual identity)
      const furnMat = new THREE.MeshStandardMaterial({
        color: isDark ? 0x475569 : 0x94a3b8,
        roughness: 0.65,
      })
      if (idx === 0) {
        // Table / Desk
        const tbl = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.14, 3.2), furnMat)
        tbl.position.set(cx, 0.78, 0.2)
        houseGroup.add(tbl)
      } else if (idx === 1) {
        // Lounge / Hall Sofa + Coffee Table
        const sofa = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.55, 1.05), furnMat)
        sofa.position.set(cx, 0.35, -1.6)
        const ctable = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.35, 0.9), furnMat)
        ctable.position.set(cx, 0.22, 0.4)
        houseGroup.add(sofa, ctable)
      } else {
        // Workstation Desk
        const desk = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.12, 1.3), furnMat)
        desk.position.set(cx, 0.78, -1.5)
        const monitor = new THREE.Mesh(
          new THREE.BoxGeometry(1.1, 0.65, 0.08),
          new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
        )
        monitor.position.set(cx, 1.25, -1.8)
        houseGroup.add(desk, monitor)
      }

      // 3 Overhead 3D LED Bulbs (Pendant cord + socket + bulb + glow halo)
      const bulbMats: THREE.MeshStandardMaterial[] = []
      const bulbHalos: THREE.Mesh[] = []
      const bulbPositions = [
        [cx - 1.45, 3.32, -1.35],
        [cx + 1.45, 3.32, -1.35],
        [cx - 1.35, 3.32, 1.45],
      ]
      bulbPositions.forEach(([bx, by, bz]) => {
        const bulbGroup = new THREE.Group()
        bulbGroup.position.set(bx, by, bz)

        const cord = new THREE.Mesh(
          new THREE.CylinderGeometry(0.025, 0.025, 0.48, 8),
          roofFrameMat
        )
        cord.position.y = 0.24

        const cap = new THREE.Mesh(
          new THREE.CylinderGeometry(0.085, 0.1, 0.12, 14),
          roofFrameMat
        )
        cap.position.y = 0.04

        const bMat = new THREE.MeshStandardMaterial({
          color: 0x64748b,
          emissive: 0x000000,
          emissiveIntensity: 0,
          roughness: 0.25,
        })
        const bulbSphere = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 14), bMat)
        bulbSphere.position.y = -0.14

        const halo = new THREE.Mesh(
          new THREE.SphereGeometry(0.38, 16, 12),
          new THREE.MeshBasicMaterial({
            color: 0xfef08a,
            transparent: true,
            opacity: 0.34,
          })
        )
        halo.position.y = -0.14
        halo.visible = false

        bulbGroup.add(cord, cap, bulbSphere, halo)
        houseGroup.add(bulbGroup)
        bulbMats.push(bMat)
        bulbHalos.push(halo)
      })

      // Ceiling Fan
      const rotor = new THREE.Group()
      rotor.position.set(cx + 0.9, 3.35, 0.4)
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.12, 14), roofFrameMat)
      rotor.add(hub)
      for (let b = 0; b < 4; b++) {
        const bladeWrap = new THREE.Group()
        bladeWrap.rotation.y = (b * Math.PI) / 2
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.025, 0.16), roofFrameMat)
        blade.position.x = 0.48
        bladeWrap.add(blade)
        rotor.add(bladeWrap)
      }
      houseGroup.add(rotor)

      // Back Wall AC Unit
      const acBody = new THREE.Mesh(
        new THREE.BoxGeometry(1.45, 0.38, 0.32),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.3 })
      )
      acBody.position.set(cx, 2.75, -3.68)
      const acLedMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee })
      const acLed = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.04), acLedMat)
      acLed.position.set(cx + 0.48, 2.78, -3.5)
      houseGroup.add(acBody, acLed)

      const acStreams: THREE.Mesh[] = []
      for (let s = 0; s < 2; s++) {
        const stream = new THREE.Mesh(
          new THREE.PlaneGeometry(1.0, 0.07),
          new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55, side: THREE.DoubleSide })
        )
        stream.position.set(cx, 2.38 - s * 0.22, -3.25 + s * 0.22)
        stream.rotation.x = -Math.PI / 3
        houseGroup.add(stream)
        acStreams.push(stream)
      }

      const pLight = new THREE.PointLight(0xfef08a, 1.2, 8)
      pLight.position.set(cx, 3.0, 0)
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
      })
    })

    // Raycaster + drag-to-orbit handling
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
      const h = Math.max(220, container.clientHeight)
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
        targetYawRef.current += dt * 0.42
      }

      yawRef.current += (targetYawRef.current - yawRef.current) * 0.1
      houseGroup.rotation.y = yawRef.current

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

        rh.padMat.opacity = isSelected ? 0.34 : 0.1
        rh.bulbMats.forEach((bMat, bIdx) => {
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
        })
        rh.pointLight.intensity = hasAnyLightOn ? 2.6 : isSelected ? 0.55 : 0.18

        const fanSpeed = hasFansOn ? 10.5 : 2.2
        rh.fanRotors.forEach((r) => {
          r.rotation.y += dt * fanSpeed
        })

        rh.acLedMat.color.setHex(hasAcOn ? 0x22d3ee : 0x334155)
        rh.acStreams.forEach((st, sIdx) => {
          st.visible = hasAcOn
          if (hasAcOn) {
            st.position.y = 2.38 - ((elapsed * 0.9 + sIdx * 0.35) % 0.7)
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
  }, [theme, expanded])

  // Per-room sensor calibration offsets for distinct real-feel readings across the 3 rooms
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
              Click any of the 3 rooms in 3D (or drag to rotate) to inspect sensors & control appliances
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
            onClick={() => { targetYawRef.current = 0; yawRef.current = 0 }}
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
          {/* Interactive 3D Canvas + Clickable Room Labels */}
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
