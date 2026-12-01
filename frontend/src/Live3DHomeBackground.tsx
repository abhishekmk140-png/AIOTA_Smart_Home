import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import type { Device, Room } from './types'

interface Live3DHomeBackgroundProps {
  theme?: 'dark' | 'light'
  devices?: Device[]
  rooms?: Room[]
}

interface ZoneHardwareHandles {
  zoneKey: 'conference' | 'hall' | 'development'
  fanRotors: THREE.Group[]
  lightMats: THREE.MeshBasicMaterial[]
  zoneLight: THREE.PointLight
  acLedMat: THREE.MeshBasicMaterial
  acAirStreams: THREE.Mesh[]
}

export function Live3DHomeBackground({
  theme = 'dark',
  devices = [],
  rooms = [],
}: Live3DHomeBackgroundProps) {
  const mountRef = useRef<HTMLDivElement>(null)
  const devicesRef = useRef<Device[]>(devices)
  const roomsRef = useRef<Room[]>(rooms)

  useEffect(() => {
    devicesRef.current = devices
  }, [devices])

  useEffect(() => {
    roomsRef.current = rooms
  }, [rooms])

  useEffect(() => {
    const container = mountRef.current
    if (!container) return

    const isDark = theme === 'dark'

    // 1. Scene, Camera, Renderer
    const scene = new THREE.Scene()
    scene.background = new THREE.Color(isDark ? 0x0f172a : 0xeef2f6)
    scene.fog = new THREE.FogExp2(isDark ? 0x0f172a : 0xeef2f6, isDark ? 0.011 : 0.016)

    const aspect = Math.max(0.4, container.clientWidth / Math.max(1, container.clientHeight))
    const isPortrait = aspect < 1.0
    const camera = new THREE.PerspectiveCamera(isPortrait ? 56 : 44, aspect, 0.1, 120)
    const baseCamPos = isPortrait
      ? new THREE.Vector3(0, 12.5, 19.5)
      : new THREE.Vector3(0, 8.6, 15.6)
    camera.position.copy(baseCamPos)
    camera.lookAt(0, 1.3, -0.4)

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setSize(container.clientWidth, container.clientHeight)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = isDark ? 1.35 : 1.08
    renderer.domElement.style.position = 'absolute'
    renderer.domElement.style.inset = '0'
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    renderer.domElement.style.pointerEvents = 'none'
    renderer.domElement.style.zIndex = '0'
    container.appendChild(renderer.domElement)

    // 2. Global Office Lighting
    const ambientLight = new THREE.AmbientLight(
      isDark ? 0x94a3b8 : 0xf1f5f9,
      isDark ? 1.65 : 1.95
    )
    scene.add(ambientLight)

    const sunLight = new THREE.DirectionalLight(
      isDark ? 0x93c5fd : 0xfff7ed,
      isDark ? 2.1 : 2.2
    )
    sunLight.position.set(8, 14, 9)
    sunLight.castShadow = true
    sunLight.shadow.mapSize.width = 1024
    sunLight.shadow.mapSize.height = 1024
    sunLight.shadow.camera.near = 1
    sunLight.shadow.camera.far = 40
    sunLight.shadow.camera.left = -12
    sunLight.shadow.camera.right = 12
    sunLight.shadow.camera.top = 10
    sunLight.shadow.camera.bottom = -10
    scene.add(sunLight)

    // 3. Shared Architectural Materials
    const floorMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x243047 : 0xe2e8f0,
      roughness: 0.42,
      metalness: 0.12,
    })
    const backWallMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x1e293b : 0xf8fafc,
      roughness: 0.78,
    })
    const frameMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x334155 : 0x475569,
      metalness: 0.6,
      roughness: 0.35,
    })
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: isDark ? 0x67e8f9 : 0x93c5fd,
      transparent: true,
      opacity: isDark ? 0.16 : 0.22,
      roughness: 0.1,
      metalness: 0.05,
    })
    const woodDeskMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x334155 : 0xcbd5e1,
      roughness: 0.35,
      metalness: 0.2,
    })
    const darkTrimMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x0f172a : 0x334155,
      roughness: 0.3,
      metalness: 0.5,
    })
    const chairMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x475569 : 0x64748b,
      roughness: 0.75,
    })
    const acBodyMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0xe2e8f0 : 0xffffff,
      roughness: 0.25,
      metalness: 0.15,
    })
    const fanBodyMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0xcbd5e1 : 0x334155,
      roughness: 0.3,
      metalness: 0.55,
    })
    const fanBladeMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x94a3b8 : 0x475569,
      roughness: 0.4,
      metalness: 0.35,
    })

    // Helper: Create 3D Sign Plaque via CanvasTexture
    const createZoneSign = (label: string, accentHex: string) => {
      const canvas = document.createElement('canvas')
      canvas.width = 512
      canvas.height = 112
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = isDark ? '#0f172a' : '#1e293b'
      ctx.fillRect(0, 0, 512, 112)
      ctx.strokeStyle = accentHex
      ctx.lineWidth = 8
      ctx.strokeRect(4, 4, 504, 104)
      ctx.fillStyle = '#f8fafc'
      ctx.font = 'bold 38px Segoe UI, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(label, 256, 58)

      const tex = new THREE.CanvasTexture(canvas)
      const mat = new THREE.MeshBasicMaterial({ map: tex })
      const plaque = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.56), mat)
      return plaque
    }

    // Helper: Create Ceiling Fan (downrod + hub + 4 angled blades)
    const createCeilingFan = (x: number, y: number, z: number) => {
      const group = new THREE.Group()
      group.position.set(x, y, z)

      const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.08, 16), darkTrimMat)
      canopy.position.y = 0.38
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.42, 10), frameMat)
      rod.position.y = 0.18

      const rotor = new THREE.Group()
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.14, 20), fanBodyMat)
      rotor.add(hub)

      const bladeGeo = new THREE.BoxGeometry(0.95, 0.025, 0.2)
      for (let b = 0; b < 4; b++) {
        const bladeHolder = new THREE.Group()
        bladeHolder.rotation.y = (b * Math.PI) / 2
        const blade = new THREE.Mesh(bladeGeo, fanBladeMat)
        blade.position.set(0.58, 0, 0)
        blade.rotation.x = 0.18
        blade.castShadow = true
        bladeHolder.add(blade)
        rotor.add(bladeHolder)
      }

      group.add(canopy, rod, rotor)
      scene.add(group)
      return rotor
    }

    // Helper: Create Ceiling LED Light Panel
    const createCeilingLight = (x: number, y: number, z: number, colorHex: number) => {
      const fixture = new THREE.Group()
      fixture.position.set(x, y, z)

      const housing = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.08, 0.55), darkTrimMat)
      housing.position.y = 0.04
      const lensMat = new THREE.MeshBasicMaterial({ color: colorHex })
      const lens = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.03, 0.44), lensMat)
      lens.position.y = -0.01

      fixture.add(housing, lens)
      scene.add(fixture)
      return lensMat
    }

    // Helper: Create 1 Split AC Unit on Back Wall + Animated Cool Airflow Strips
    const createWallAC = (x: number, y: number, z: number) => {
      const acGroup = new THREE.Group()
      acGroup.position.set(x, y, z)

      const body = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.46, 0.36), acBodyMat)
      body.castShadow = true
      const vent = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.07, 0.08), darkTrimMat)
      vent.position.set(0, -0.17, 0.17)
      vent.rotation.x = 0.35

      const acLedMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee })
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.045, 0.02), acLedMat)
      led.position.set(0.58, 0.05, 0.185)

      acGroup.add(body, vent, led)
      scene.add(acGroup)

      // Cool air flow ribbons below AC
      const airStreams: THREE.Mesh[] = []
      for (let i = 0; i < 3; i++) {
        const streamMat = new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.45,
          side: THREE.DoubleSide,
        })
        const stream = new THREE.Mesh(new THREE.PlaneGeometry(1.15 - i * 0.18, 0.08), streamMat)
        stream.position.set(x, y - 0.42 - i * 0.25, z + 0.36 + i * 0.24)
        stream.rotation.x = -Math.PI / 3
        scene.add(stream)
        airStreams.push(stream)
      }

      return { acLedMat, acAirStreams: airStreams }
    }

    // 4. Office Floorplate & Walls
    const floor = new THREE.Mesh(new THREE.BoxGeometry(20, 0.25, 11.5), floorMat)
    floor.position.set(0, -0.125, 0)
    floor.receiveShadow = true
    scene.add(floor)

    // Subtle zone floor accent pads
    const padColors = [0x6366f1, 0x06b6d4, 0x10b981]
    const zoneCenters = [-6.2, 0, 6.2]
    zoneCenters.forEach((zx, idx) => {
      const pad = new THREE.Mesh(
        new THREE.PlaneGeometry(5.5, 9.2),
        new THREE.MeshBasicMaterial({
          color: padColors[idx],
          transparent: true,
          opacity: isDark ? 0.09 : 0.07,
        })
      )
      pad.rotation.x = -Math.PI / 2
      pad.position.set(zx, 0.015, 0.1)
      scene.add(pad)
    })

    // Back Wall & Side Framing
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(20, 4.7, 0.25), backWallMat)
    backWall.position.set(0, 2.35, -5.2)
    backWall.receiveShadow = true
    scene.add(backWall)

    // Top ceiling perimeter beams (cut-away architectural beams so fans & lights stay visible)
    const backBeam = new THREE.Mesh(new THREE.BoxGeometry(20, 0.18, 0.4), frameMat)
    backBeam.position.set(0, 4.65, -5.05)
    const midBeam = new THREE.Mesh(new THREE.BoxGeometry(20, 0.14, 0.22), frameMat)
    midBeam.position.set(0, 4.65, 0)
    const frontBeam = new THREE.Mesh(new THREE.BoxGeometry(20, 0.14, 0.24), frameMat)
    frontBeam.position.set(0, 4.65, 4.6)
    scene.add(backBeam, midBeam, frontBeam)

    // Glass Partition Walls separating Conference | Hall | Development Area
    ;[-3.1, 3.1].forEach((px) => {
      const glass = new THREE.Mesh(new THREE.BoxGeometry(0.06, 4.5, 9.6), glassMat)
      glass.position.set(px, 2.25, -0.3)
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 9.8), frameMat)
      topBar.position.set(px, 4.55, -0.3)
      const botBar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 9.8), frameMat)
      botBar.position.set(px, 0.06, -0.3)
      const postFront = new THREE.Mesh(new THREE.BoxGeometry(0.14, 4.6, 0.14), frameMat)
      postFront.position.set(px, 2.3, 4.55)
      scene.add(glass, topBar, botBar, postFront)
    })

    // Outer left and right low glass walls
    ;[-9.4, 9.4].forEach((px) => {
      const outerGlass = new THREE.Mesh(new THREE.BoxGeometry(0.08, 3.8, 9.6), glassMat)
      outerGlass.position.set(px, 1.9, -0.3)
      const outerPost = new THREE.Mesh(new THREE.BoxGeometry(0.14, 4.6, 0.14), frameMat)
      outerPost.position.set(px, 2.3, 4.55)
      scene.add(outerGlass, outerPost)
    })

    const zones: ZoneHardwareHandles[] = []

    // =========================================================================
    // ZONE 1: CONFERENCE ROOM (Left: x = -6.2)
    // =========================================================================
    {
      const cx = -6.2
      const sign = createZoneSign('1. CONFERENCE ROOM', '#818cf8')
      sign.position.set(cx, 3.05, -5.05)
      scene.add(sign)

      // Wall Presentation Screen
      const tvFrame = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.35, 0.08), darkTrimMat)
      tvFrame.position.set(cx, 1.85, -5.04)
      const tvScreen = new THREE.Mesh(
        new THREE.PlaneGeometry(2.6, 1.18),
        new THREE.MeshBasicMaterial({ color: isDark ? 0x38bdf8 : 0x0ea5e9 })
      )
      tvScreen.position.set(cx, 1.85, -4.99)
      scene.add(tvFrame, tvScreen)

      // Long Conference Table
      const confTop = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.12, 4.6), woodDeskMat)
      confTop.position.set(cx, 0.85, 0.3)
      confTop.castShadow = true
      confTop.receiveShadow = true
      const confPedestal1 = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 0.7), darkTrimMat)
      confPedestal1.position.set(cx, 0.4, -1.1)
      const confPedestal2 = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 0.7), darkTrimMat)
      confPedestal2.position.set(cx, 0.4, 1.7)
      scene.add(confTop, confPedestal1, confPedestal2)

      // 6 Conference Chairs (3 left, 3 right)
      ;[-1.2, 0.3, 1.8].forEach((cz) => {
        ;[-1.45, 1.45].forEach((offsetX) => {
          const seat = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.1, 0.55), chairMat)
          seat.position.set(cx + offsetX, 0.52, cz)
          const back = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.62, 0.52), chairMat)
          back.position.set(cx + offsetX + (offsetX > 0 ? 0.24 : -0.24), 0.86, cz)
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.16, 0.48, 8), darkTrimMat)
          stem.position.set(cx + offsetX, 0.24, cz)
          scene.add(seat, back, stem)
        })
      })

      // Lights, Fans & 1 AC
      const l1 = createCeilingLight(cx - 1.35, 4.5, -1.3, 0xfef08a)
      const l2 = createCeilingLight(cx + 1.35, 4.5, 1.6, 0xfef08a)
      const fan1 = createCeilingFan(cx, 4.2, -1.1)
      const fan2 = createCeilingFan(cx, 4.2, 1.7)
      const ac = createWallAC(cx, 4.05, -4.9)

      const zoneLight = new THREE.PointLight(0xfde68a, isDark ? 3.2 : 1.5, 10)
      zoneLight.position.set(cx, 3.8, 0.2)
      scene.add(zoneLight)

      zones.push({
        zoneKey: 'conference',
        fanRotors: [fan1, fan2],
        lightMats: [l1, l2],
        zoneLight,
        acLedMat: ac.acLedMat,
        acAirStreams: ac.acAirStreams,
      })
    }

    // =========================================================================
    // ZONE 2: HALL (Center: x = 0)
    // =========================================================================
    {
      const hx = 0
      const sign = createZoneSign('2. OFFICE HALL', '#22d3ee')
      sign.position.set(hx, 3.05, -5.05)
      scene.add(sign)

      // Reception / Welcome Console Desk near Back
      const recDesk = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.05, 0.85), woodDeskMat)
      recDesk.position.set(hx, 0.525, -3.1)
      recDesk.castShadow = true
      const recTrim = new THREE.Mesh(new THREE.BoxGeometry(3.22, 0.1, 0.05), new THREE.MeshBasicMaterial({ color: 0x06b6d4 }))
      recTrim.position.set(hx, 0.88, -2.66)
      const recMonitor = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.55, 0.05), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }))
      recMonitor.position.set(hx, 1.42, -3.15)
      scene.add(recDesk, recTrim, recMonitor)

      // Hall Lounge Sofa + Coffee Table
      const sofaSeat = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.42, 1.05), chairMat)
      sofaSeat.position.set(hx, 0.26, 2.2)
      sofaSeat.castShadow = true
      const sofaBack = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.72, 0.28), chairMat)
      sofaBack.position.set(hx, 0.65, 2.62)
      const coffeeTable = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 0.08, 24), woodDeskMat)
      coffeeTable.position.set(hx, 0.45, 0.65)
      const tableStand = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.28, 0.42, 12), darkTrimMat)
      tableStand.position.set(hx, 0.21, 0.65)
      scene.add(sofaSeat, sofaBack, coffeeTable, tableStand)

      // Decorative Office Plant
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.24, 0.65, 14), darkTrimMat)
      pot.position.set(-2.2, 0.325, -3.6)
      scene.add(pot)
      const leafMat = new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.55 })
      for (let l = 0; l < 6; l++) {
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 8), leafMat)
        leaf.scale.set(1, 0.16, 0.55)
        const ang = (l / 6) * Math.PI * 2
        leaf.position.set(-2.2 + Math.cos(ang) * 0.28, 0.78 + l * 0.08, -3.6 + Math.sin(ang) * 0.28)
        leaf.rotation.y = ang
        scene.add(leaf)
      }

      // Lights, Fans & 1 AC
      const l1 = createCeilingLight(hx - 1.4, 4.5, -1.2, 0xe0f2fe)
      const l2 = createCeilingLight(hx + 1.4, 4.5, 1.5, 0xe0f2fe)
      const fan1 = createCeilingFan(hx, 4.2, -1.0)
      const fan2 = createCeilingFan(hx, 4.2, 1.7)
      const ac = createWallAC(hx, 4.05, -4.9)

      const zoneLight = new THREE.PointLight(0x67e8f9, isDark ? 3.2 : 1.4, 10)
      zoneLight.position.set(hx, 3.8, 0.2)
      scene.add(zoneLight)

      zones.push({
        zoneKey: 'hall',
        fanRotors: [fan1, fan2],
        lightMats: [l1, l2],
        zoneLight,
        acLedMat: ac.acLedMat,
        acAirStreams: ac.acAirStreams,
      })
    }

    // =========================================================================
    // ZONE 3: DEVELOPMENT AREA (Right: x = +6.2)
    // =========================================================================
    {
      const dx = 6.2
      const sign = createZoneSign('3. DEVELOPMENT AREA', '#34d399')
      sign.position.set(dx, 3.05, -5.05)
      scene.add(sign)

      // IoT / Dev Server Rack against Back Wall
      const rack = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.2, 0.75), darkTrimMat)
      rack.position.set(dx + 2.0, 1.1, -4.4)
      rack.castShadow = true
      scene.add(rack)
      for (let s = 0; s < 5; s++) {
        const ledBar = new THREE.Mesh(
          new THREE.BoxGeometry(0.65, 0.04, 0.02),
          new THREE.MeshBasicMaterial({ color: s % 2 === 0 ? 0x10b981 : 0x38bdf8 })
        )
        ledBar.position.set(dx + 2.0, 0.45 + s * 0.34, -4.01)
        scene.add(ledBar)
      }

      // 2 Developer Workstation Bays (4 desks + monitors + chairs)
      ;[-1.1, 1.7].forEach((rowZ) => {
        const desk = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.1, 1.25), woodDeskMat)
        desk.position.set(dx, 0.82, rowZ)
        desk.castShadow = true
        scene.add(desk)

        ;[-1.8, 1.8].forEach((lx) => {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.8, 1.1), darkTrimMat)
          leg.position.set(dx + lx, 0.4, rowZ)
          scene.add(leg)
        })

        // Two Developer Monitors + Chairs per row
        ;[-1.05, 1.05].forEach((mx) => {
          const mon = new THREE.Mesh(
            new THREE.BoxGeometry(1.15, 0.62, 0.05),
            new THREE.MeshBasicMaterial({ color: isDark ? 0x38bdf8 : 0x0284c7 })
          )
          mon.position.set(dx + mx, 1.28, rowZ - 0.32)
          const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.35, 8), darkTrimMat)
          stand.position.set(dx + mx, 1.0, rowZ - 0.32)
          const chairSeat = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.1, 0.55), chairMat)
          chairSeat.position.set(dx + mx, 0.5, rowZ + 0.78)
          const chairBack = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.65, 0.1), chairMat)
          chairBack.position.set(dx + mx, 0.84, rowZ + 1.02)
          scene.add(mon, stand, chairSeat, chairBack)
        })
      })

      // Lights, Fans & 1 AC
      const l1 = createCeilingLight(dx - 1.35, 4.5, -1.1, 0xd1fae5)
      const l2 = createCeilingLight(dx + 1.35, 4.5, 1.7, 0xd1fae5)
      const fan1 = createCeilingFan(dx, 4.2, -1.0)
      const fan2 = createCeilingFan(dx, 4.2, 1.7)
      const ac = createWallAC(dx, 4.05, -4.9)

      const zoneLight = new THREE.PointLight(0x34d399, isDark ? 3.2 : 1.4, 10)
      zoneLight.position.set(dx, 3.8, 0.2)
      scene.add(zoneLight)

      zones.push({
        zoneKey: 'development',
        fanRotors: [fan1, fan2],
        lightMats: [l1, l2],
        zoneLight,
        acLedMat: ac.acLedMat,
        acAirStreams: ac.acAirStreams,
      })
    }

    // 5. Mouse / Touch Parallax
    let targetRotX = 0
    let targetRotY = 0
    const handlePointerMove = (e: MouseEvent | TouchEvent) => {
      const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX
      const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY
      targetRotY = ((clientX / window.innerWidth) - 0.5) * 2
      targetRotX = ((clientY / window.innerHeight) - 0.5) * 2
    }
    window.addEventListener('mousemove', handlePointerMove, { passive: true })
    window.addEventListener('touchmove', handlePointerMove, { passive: true })

    // Helper: Map room + devices in dashboard to each 3D office zone
    const getZoneState = (zoneKey: 'conference' | 'hall' | 'development') => {
      const allRooms = roomsRef.current
      const allDevs = devicesRef.current
      const matchedRoom = allRooms.find((r) => {
        const n = r.name.toLowerCase()
        if (zoneKey === 'conference') return n.includes('conf')
        if (zoneKey === 'hall') return n.includes('hall') || n.includes('gallery') || n.includes('living')
        return n.includes('dev') || n.includes('eng')
      })

      const roomDevs = matchedRoom ? allDevs.filter((d) => d.room_id === matchedRoom.id) : []
      if (roomDevs.length === 0) {
        return { lightsOn: true, fansOn: true, acOn: true }
      }
      const lights = roomDevs.filter((d) => d.kind === 'light')
      const fans = roomDevs.filter((d) => d.kind === 'fan')
      const acs = roomDevs.filter((d) => d.kind === 'ac')
      return {
        lightsOn: lights.length === 0 || lights.some((d) => d.is_on),
        fansOn: fans.length === 0 || fans.some((d) => d.is_on),
        acOn: acs.length === 0 || acs.some((d) => d.is_on),
      }
    }

    // 6. 60 FPS Render Loop
    let animationFrameId: number
    const clock = new THREE.Clock()

    const animate = () => {
      animationFrameId = requestAnimationFrame(animate)
      const elapsed = clock.getElapsedTime()

      // Gentle camera sway + parallax
      const swayX = Math.sin(elapsed * 0.25) * 0.55
      const swayY = Math.cos(elapsed * 0.2) * 0.22
      camera.position.x += (baseCamPos.x + swayX + targetRotY * 1.9 - camera.position.x) * 0.04
      camera.position.y += (baseCamPos.y + swayY - targetRotX * 1.1 - camera.position.y) * 0.04
      camera.lookAt(0, 1.3, -0.4)

      // Update each office zone's Lights, Fans, and AC in real time
      zones.forEach((z) => {
        const state = getZoneState(z.zoneKey)

        // Ceiling Fans: fast spin when ON, gentle idle drift when OFF so fans stay visibly live
        const fanSpeed = state.fansOn ? 0.16 : 0.025
        z.fanRotors.forEach((rotor, idx) => {
          rotor.rotation.y += fanSpeed * (idx % 2 === 0 ? 1 : -1)
        })

        // Ceiling LED Lights & Zone Illumination
        z.zoneLight.intensity = state.lightsOn ? (isDark ? 3.4 : 1.6) : (isDark ? 1.1 : 0.7)
        z.lightMats.forEach((mat) => {
          mat.color.setHex(
            state.lightsOn
              ? z.zoneKey === 'conference'
                ? 0xfef08a
                : z.zoneKey === 'hall'
                  ? 0xe0f2fe
                  : 0xd1fae5
              : isDark
                ? 0x475569
                : 0x94a3b8
          )
        })

        // Split AC LED & Cool Air Flow Animation
        z.acLedMat.color.setHex(state.acOn ? 0x22d3ee : 0x64748b)
        z.acAirStreams.forEach((stream, idx) => {
          const mat = stream.material as THREE.MeshBasicMaterial
          if (state.acOn) {
            const wave = (elapsed * 1.6 + idx * 0.35) % 1
            mat.opacity = 0.52 * (1 - wave * 0.7)
            stream.position.y = 3.63 - idx * 0.25 - wave * 0.18
            stream.position.z = -4.54 + idx * 0.24 + wave * 0.28
          } else {
            mat.opacity = 0.08
          }
        })
      })

      renderer.render(scene, camera)
    }

    animate()

    // 7. Resize Handler
    const handleResize = () => {
      if (!container) return
      const newAspect = Math.max(0.4, container.clientWidth / Math.max(1, container.clientHeight))
      const portrait = newAspect < 1.0
      camera.fov = portrait ? 56 : 44
      camera.aspect = newAspect
      camera.updateProjectionMatrix()
      renderer.setSize(container.clientWidth, container.clientHeight)
    }
    window.addEventListener('resize', handleResize)

    return () => {
      window.removeEventListener('resize', handleResize)
      window.removeEventListener('mousemove', handlePointerMove)
      window.removeEventListener('touchmove', handlePointerMove)
      cancelAnimationFrame(animationFrameId)
      renderer.dispose()
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement)
      }
    }
  }, [theme])

  return (
    <div
      ref={mountRef}
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        zIndex: 0,
        pointerEvents: 'none',
        overflow: 'hidden',
      }}
    />
  )
}
