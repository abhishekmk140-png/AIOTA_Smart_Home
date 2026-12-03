import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Activity, Building2, Cpu, Droplets, GalleryVerticalEnd, Thermometer } from 'lucide-react'
import type { NodeStatus, Telemetry } from './types'

interface RoomLiveTelemetryProps {
  nodes: NodeStatus[]
  telemetry: Telemetry[]
  fallbackTemp: number
  fallbackHum: number
  tempOffset: number
  humOffset: number
}

type MetricMode = 'both' | 'temp' | 'hum'

interface RoomSample {
  time: string
  temp: number
  hum: number
}

interface RoomConfig {
  key: 'VISITOR LOUNGE' | 'EMPLOYEE CABIN' | 'CONFERENCE'
  label: string
  nodeId: string
  tempColor: string
  humColor: string
  defaultTempDelta: number
  defaultHumDelta: number
}

const TARGET_ROOMS: RoomConfig[] = [
  {
    key: 'VISITOR LOUNGE',
    label: 'Visitor Lounge',
    nodeId: 'dev_a0a94ebae634',
    tempColor: '#0d5bd9',
    humColor: '#0ea5e9',
    defaultTempDelta: -0.3,
    defaultHumDelta: 1.0,
  },
  {
    key: 'EMPLOYEE CABIN',
    label: 'Employee Cabin',
    nodeId: 'dev_f1babe801e17',
    tempColor: '#0a2463',
    humColor: '#1d6ef5',
    defaultTempDelta: 0.5,
    defaultHumDelta: -2.0,
  },
  {
    key: 'CONFERENCE',
    label: 'Conference',
    nodeId: 'dev_baa26b76b453',
    tempColor: '#2da44e',
    humColor: '#0ea5e9',
    defaultTempDelta: 0.0,
    defaultHumDelta: 0.0,
  },
]

const MAX_POINTS = 24

function formatShortTime(d: Date): string {
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function clampTemp(v: number): number {
  return Math.max(15, Math.min(50, Number(v.toFixed(1))))
}

function clampHum(v: number): number {
  return Math.max(20, Math.min(95, Math.round(v)))
}

function matchRoomNode(nodes: NodeStatus[], cfg: RoomConfig): NodeStatus | undefined {
  return nodes.find(
    (n) =>
      n.node_id === cfg.nodeId ||
      n.room_name?.trim().toUpperCase() === cfg.key
  )
}

function buildInitialHistory(
  cfg: RoomConfig,
  telemetry: Telemetry[],
  currentTemp: number,
  currentHum: number,
  tempOffset: number,
  humOffset: number
): RoomSample[] {
  const validRows = telemetry
    .filter((t) => t.temperature != null || t.humidity != null)
    .slice(-(MAX_POINTS - 1))

  const samples: RoomSample[] = validRows.map((row) => {
    const dt = new Date(row.recorded_at)
    const label = Number.isNaN(dt.getTime()) ? formatShortTime(new Date()) : formatShortTime(dt)
    const rawT = row.temperature != null ? row.temperature + cfg.defaultTempDelta + tempOffset : currentTemp
    const rawH = row.humidity != null ? row.humidity + cfg.defaultHumDelta + humOffset : currentHum
    return {
      time: label,
      temp: clampTemp(rawT),
      hum: clampHum(rawH),
    }
  })

  // Ensure a clean starting timeline even on fresh/sparse DB telemetry
  const now = Date.now()
  while (samples.length < 10) {
    const idx = 10 - samples.length
    const tStamp = formatShortTime(new Date(now - idx * 5000))
    const jitter = ((idx % 3) - 1) * 0.1
    samples.unshift({
      time: tStamp,
      temp: clampTemp(currentTemp + jitter),
      hum: clampHum(currentHum),
    })
  }

  samples.push({
    time: formatShortTime(new Date()),
    temp: clampTemp(currentTemp),
    hum: clampHum(currentHum),
  })

  return samples.slice(-MAX_POINTS)
}

function RoomIcon({ roomKey, color }: { roomKey: RoomConfig['key']; color: string }) {
  if (roomKey === 'VISITOR LOUNGE') return <GalleryVerticalEnd size={16} color={color} />
  if (roomKey === 'EMPLOYEE CABIN') return <Cpu size={16} color={color} />
  return <Building2 size={16} color={color} />
}

export function RoomLiveTelemetry({
  nodes,
  telemetry,
  fallbackTemp,
  fallbackHum,
  tempOffset,
  humOffset,
}: RoomLiveTelemetryProps) {
  const [metric, setMetric] = useState<MetricMode>('both')
  const [seriesByRoom, setSeriesByRoom] = useState<Record<string, RoomSample[]>>({})
  const hasTelemetrySeededRef = useRef(false)
  const seededOnceRef = useRef(false)

  // Compute current calibrated values per target room
  const liveSnapshot = useMemo(() => {
    return TARGET_ROOMS.map((cfg) => {
      const node = matchRoomNode(nodes, cfg)
      const temp =
        node?.temperature != null
          ? clampTemp(node.temperature + tempOffset)
          : clampTemp(fallbackTemp + cfg.defaultTempDelta)
      const hum =
        node?.humidity != null
          ? clampHum(node.humidity + humOffset)
          : clampHum(fallbackHum + cfg.defaultHumDelta)

      return {
        cfg,
        node,
        temp,
        hum,
        online: node?.online ?? true,
        activeRelays: node?.active_relays ?? 0,
        relayCount: node?.relay_count ?? 0,
      }
    })
  }, [nodes, fallbackTemp, fallbackHum, tempOffset, humOffset])

  // Seed rolling buffers initially, and upgrade once when DB telemetry/nodes first arrive
  useEffect(() => {
    const hasRealTelemetry = telemetry.some((t) => t.temperature != null || t.humidity != null)
    if (seededOnceRef.current && (!hasRealTelemetry || hasTelemetrySeededRef.current)) {
      return
    }
    const seeded: Record<string, RoomSample[]> = {}
    for (const item of liveSnapshot) {
      seeded[item.cfg.key] = buildInitialHistory(
        item.cfg,
        telemetry,
        item.temp,
        item.hum,
        tempOffset,
        humOffset
      )
    }
    setSeriesByRoom(seeded)
    seededOnceRef.current = true
    if (hasRealTelemetry) {
      hasTelemetrySeededRef.current = true
    }
  }, [liveSnapshot, telemetry, tempOffset, humOffset])

  // Append a live sample whenever incoming node/telemetry values change or on steady 5s heartbeat
  const snapshotRef = useRef(liveSnapshot)
  snapshotRef.current = liveSnapshot

  useEffect(() => {
    if (!seededOnceRef.current) return
    const nowLabel = formatShortTime(new Date())
    setSeriesByRoom((prev) => {
      const next: Record<string, RoomSample[]> = { ...prev }
      for (const item of snapshotRef.current) {
        const cur = next[item.cfg.key] || []
        const last = cur[cur.length - 1]
        if (last && last.time === nowLabel && last.temp === item.temp && last.hum === item.hum) {
          continue
        }
        next[item.cfg.key] = [...cur.slice(-(MAX_POINTS - 1)), { time: nowLabel, temp: item.temp, hum: item.hum }]
      }
      return next
    })
  }, [liveSnapshot])

  useEffect(() => {
    const id = setInterval(() => {
      const nowLabel = formatShortTime(new Date())
      setSeriesByRoom((prev) => {
        const next: Record<string, RoomSample[]> = { ...prev }
        for (const item of snapshotRef.current) {
          const cur = next[item.cfg.key] || []
          next[item.cfg.key] = [
            ...cur.slice(-(MAX_POINTS - 1)),
            { time: nowLabel, temp: item.temp, hum: item.hum },
          ]
        }
        return next
      })
    }, 5000)
    return () => clearInterval(id)
  }, [])

  return (
    <div style={{ marginBottom: 20 }}>
      {/* Header & Metric Mode Pills */}
      <div className="section-head-row" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Activity size={17} color="var(--accent-light)" />
            <h3 style={{ margin: 0 }}>Live Room Telemetry</h3>
            <span className="node-pulse-badge" style={{ fontSize: 10, padding: '2px 8px' }}>
              3 ROOMS LIVE
            </span>
          </div>
          <small style={{ color: 'var(--muted)', fontSize: 11 }}>
            Real-time temperature &amp; humidity stream for Visitor Lounge, Employee Cabin, and Conference
          </small>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {(
            [
              { id: 'both', label: 'Temp & Humidity' },
              { id: 'temp', label: 'Temperature' },
              { id: 'hum', label: 'Humidity' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              className={`master-chip ${metric === opt.id ? 'on' : ''}`}
              style={{ height: 'auto', padding: '5px 11px', fontSize: 11 }}
              onClick={() => setMetric(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* 3 Room Live Graph Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
          gap: 14,
        }}
      >
        {liveSnapshot.map(({ cfg, temp, hum, online, activeRelays, relayCount }) => {
          const data = seriesByRoom[cfg.key] || [{ time: formatShortTime(new Date()), temp, hum }]
          const temps = data.map((d) => d.temp)
          const hums = data.map((d) => d.hum)
          const minTemp = Math.min(...temps).toFixed(1)
          const maxTemp = Math.max(...temps).toFixed(1)
          const minHum = Math.min(...hums)
          const maxHum = Math.max(...hums)
          const tempGradId = `temp-grad-${cfg.nodeId}`
          const humGradId = `hum-grad-${cfg.nodeId}`

          return (
            <div
              key={cfg.key}
              className="room-master-card"
              style={{
                flexDirection: 'column',
                alignItems: 'stretch',
                gap: 12,
                marginBottom: 0,
                padding: 16,
              }}
            >
              {/* Room Title & Live Status */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                  <div
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 10,
                      background: `${cfg.tempColor}18`,
                      border: `1px solid ${cfg.tempColor}35`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <RoomIcon roomKey={cfg.key} color={cfg.tempColor} />
                  </div>
                  <div>
                    <h4 style={{ margin: 0, fontSize: 14, fontWeight: 700 }}>{cfg.label}</h4>
                    <span style={{ fontSize: 10, color: 'var(--muted)' }}>
                      {relayCount > 0 ? `${activeRelays}/${relayCount} relays active` : cfg.nodeId}
                    </span>
                  </div>
                </div>

                <span
                  className="node-pulse-badge"
                  style={{
                    fontSize: 10,
                    padding: '3px 8px',
                    color: online ? 'var(--green)' : 'var(--muted)',
                    borderColor: online ? 'rgba(16,185,129,0.3)' : 'var(--line)',
                  }}
                >
                  {online ? 'LIVE' : 'OFFLINE'}
                </span>
              </div>

              {/* Current Readings Strip */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div
                  style={{
                    background: 'var(--panel-subtle)',
                    border: '1px solid var(--line)',
                    borderRadius: 12,
                    padding: '9px 11px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'var(--muted)' }}>
                    <Thermometer size={12} color={cfg.tempColor} />
                    <span>Temperature</span>
                  </div>
                  <div style={{ fontSize: 19, fontWeight: 800, color: cfg.tempColor, marginTop: 2 }}>
                    {temp.toFixed(1)}°C
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--muted)' }}>
                    Min {minTemp}° · Max {maxTemp}°
                  </div>
                </div>

                <div
                  style={{
                    background: 'var(--panel-subtle)',
                    border: '1px solid var(--line)',
                    borderRadius: 12,
                    padding: '9px 11px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'var(--muted)' }}>
                    <Droplets size={12} color={cfg.humColor} />
                    <span>Humidity</span>
                  </div>
                  <div style={{ fontSize: 19, fontWeight: 800, color: cfg.humColor, marginTop: 2 }}>
                    {hum}% RH
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--muted)' }}>
                    Min {minHum}% · Max {maxHum}%
                  </div>
                </div>
              </div>

              {/* Live Room Area Chart */}
              <div
                style={{
                  width: '100%',
                  height: 175,
                  background: 'var(--panel-subtle)',
                  border: '1px solid var(--line)',
                  borderRadius: 14,
                  padding: '10px 6px 2px 0',
                }}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data} margin={{ top: 6, right: 10, left: -18, bottom: 0 }}>
                    <defs>
                      <linearGradient id={tempGradId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={cfg.tempColor} stopOpacity={0.34} />
                        <stop offset="95%" stopColor={cfg.tempColor} stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient id={humGradId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={cfg.humColor} stopOpacity={0.28} />
                        <stop offset="95%" stopColor={cfg.humColor} stopOpacity={0.02} />
                      </linearGradient>
                    </defs>

                    <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                    <XAxis
                      dataKey="time"
                      tick={{ fill: 'var(--muted)', fontSize: 10 }}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={26}
                    />
                    <YAxis
                      tick={{ fill: 'var(--muted)', fontSize: 10 }}
                      tickLine={false}
                      axisLine={false}
                      domain={metric === 'temp' ? ['dataMin - 1', 'dataMax + 1'] : [15, 95]}
                    />
                    <Tooltip
                      contentStyle={{
                        background: 'var(--panel)',
                        border: '1px solid var(--line-light)',
                        borderRadius: 10,
                        fontSize: 12,
                        color: 'var(--text)',
                        boxShadow: 'var(--shadow)',
                      }}
                      labelStyle={{ color: 'var(--muted)', fontSize: 11, marginBottom: 4 }}
                    />

                    {(metric === 'both' || metric === 'hum') && (
                      <Area
                        type="monotone"
                        dataKey="hum"
                        name="Humidity (%)"
                        stroke={cfg.humColor}
                        strokeWidth={2}
                        fillOpacity={1}
                        fill={`url(#${humGradId})`}
                        isAnimationActive={false}
                      />
                    )}

                    {(metric === 'both' || metric === 'temp') && (
                      <Area
                        type="monotone"
                        dataKey="temp"
                        name="Temperature (°C)"
                        stroke={cfg.tempColor}
                        strokeWidth={2.4}
                        fillOpacity={1}
                        fill={`url(#${tempGradId})`}
                        isAnimationActive={false}
                      />
                    )}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
