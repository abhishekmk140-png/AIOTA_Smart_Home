import React, { useEffect, useMemo, useState } from 'react'
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts'
import { Activity, Gauge, Zap } from 'lucide-react'
import type { Device, Room } from './types'

interface LiveEnergyMeterProps {
  liveWatts: number
  todayKwh: number
  estimatedCost: string
  devices: Device[]
  rooms: Room[]
  wattageMap: Record<string, number>
}

interface MeterPoint {
  time: string
  watts: number
}

export const LiveEnergyMeter: React.FC<LiveEnergyMeterProps> = ({
  liveWatts,
  todayKwh,
  estimatedCost,
  devices,
  rooms,
  wattageMap,
}) => {
  const [tickJitter, setTickJitter] = useState(0)
  const [history, setHistory] = useState<MeterPoint[]>(() => {
    const now = Date.now()
    const points: MeterPoint[] = []
    for (let i = 15; i >= 0; i--) {
      const t = new Date(now - i * 2000).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
      points.push({ time: t, watts: liveWatts })
    }
    return points
  })

  // Sample live meter every 2 seconds for smooth real-time meter needle & waveform
  useEffect(() => {
    const sample = () => {
      const nowStr = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
      const smallJitter = Number(((Math.random() - 0.5) * 0.6).toFixed(2))
      setTickJitter(smallJitter)
      setHistory((prev) => [...prev.slice(-19), { time: nowStr, watts: liveWatts }])
    }

    sample()
    const id = setInterval(sample, 2000)
    return () => clearInterval(id)
  }, [liveWatts])

  // Real-time electrical meter parameters
  const activeCount = devices.filter((d) => d.is_on).length
  const voltage = Number((230.2 + tickJitter).toFixed(1))
  const powerFactor = activeCount > 0 ? 0.96 : 0.88
  const currentAmps = liveWatts / (voltage * powerFactor)
  const apparentVa = Math.round(voltage * currentAmps)
  const frequencyHz = (50.0 + tickJitter * 0.02).toFixed(2)

  // Scale meter gauge dynamically (5000W standard residential limit, expands if higher)
  const maxWatts = Math.max(5000, Math.ceil(liveWatts / 1000) * 1000)
  const loadRatio = Math.min(1, Math.max(0, liveWatts / maxWatts))
  const loadPct = Math.round(loadRatio * 100)

  const meterColor =
    loadRatio < 0.25 ? '#10b981' : loadRatio < 0.65 ? '#f59e0b' : '#ef4444'
  const loadStatus =
    loadRatio < 0.25 ? 'Optimal Load' : loadRatio < 0.65 ? 'Moderate Load' : 'Peak Load'

  // SVG Arc Geometry (240 deg sweep from 150 deg to 390 deg)
  const cx = 130
  const cy = 115
  const radius = 88
  const startAngle = 150
  const sweepAngle = 240
  const endAngle = startAngle + sweepAngle
  const currentAngle = startAngle + sweepAngle * loadRatio

  const polarToCartesian = (angleDeg: number, r: number = radius) => {
    const rad = (angleDeg * Math.PI) / 180
    return {
      x: cx + r * Math.cos(rad),
      y: cy + r * Math.sin(rad),
    }
  }

  const describeArc = (startDeg: number, endDeg: number, r: number = radius) => {
    const start = polarToCartesian(startDeg, r)
    const end = polarToCartesian(endDeg, r)
    const largeArcFlag = endDeg - startDeg <= 180 ? '0' : '1'
    return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArcFlag} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`
  }

  const trackPath = describeArc(startAngle, endAngle)
  const activePath = loadRatio > 0.002 ? describeArc(startAngle, currentAngle) : ''
  const needleTip = polarToCartesian(currentAngle, radius)

  // Live power draw per room
  const roomBreakdown = useMemo(() => {
    return rooms.map((room) => {
      const roomDevices = devices.filter((d) => d.room_id === room.id)
      const activeRoomDevs = roomDevices.filter((d) => d.is_on)
      const roomWatts = activeRoomDevs.reduce(
        (sum, d) => sum + (wattageMap[d.kind] || 30),
        0
      )
      return {
        id: room.id,
        name: room.name,
        watts: roomWatts,
        activeCount: activeRoomDevs.length,
        totalCount: roomDevices.length,
      }
    })
  }, [rooms, devices, wattageMap])

  const CustomTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      return (
        <div
          style={{
            background: 'rgba(13, 19, 34, 0.95)',
            border: '1px solid rgba(255, 255, 255, 0.14)',
            padding: '8px 12px',
            borderRadius: 10,
            fontSize: 12,
            boxShadow: '0 8px 20px rgba(0,0,0,0.4)',
          }}
        >
          <div style={{ color: '#94a3b8', fontSize: 10, marginBottom: 3 }}>{label}</div>
          <div style={{ color: meterColor, fontWeight: 700 }}>
            {payload[0].value} W ({(payload[0].value / 1000).toFixed(2)} kW)
          </div>
        </div>
      )
    }
    return null
  }

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {/* Main Smart Energy Meter Card */}
      <div
        className="room-master-card"
        style={{
          flexDirection: 'column',
          alignItems: 'stretch',
          padding: 20,
          gap: 18,
          marginBottom: 0,
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div
              className="tile-icon-bubble"
              style={{ width: 34, height: 34, background: 'rgba(99, 102, 241, 0.15)', color: 'var(--accent-light)' }}
            >
              <Gauge size={18} />
            </div>
            <div>
              <h4 style={{ margin: 0, fontSize: 15 }}>Live Smart Energy Meter</h4>
              <p style={{ margin: '2px 0 0', fontSize: 11, color: 'var(--muted)' }}>
                Real-time AC load gauge · {activeCount} active appliances
              </p>
            </div>
          </div>

          <span
            className="node-pulse-badge"
            style={{
              fontSize: 10,
              padding: '3px 10px',
              background: `${meterColor}22`,
              borderColor: `${meterColor}55`,
              color: meterColor,
            }}
          >
            <span className="pir-pulse-dot" style={{ width: 6, height: 6, background: meterColor }} />
            LIVE METER · {loadStatus.toUpperCase()}
          </span>
        </div>

        {/* Radial Gauge + Electrical Telemetry Grid */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
            gap: 18,
            alignItems: 'center',
          }}
        >
          {/* SVG Dial Gauge */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <svg viewBox="0 0 260 205" style={{ width: '100%', maxWidth: 260, overflow: 'visible' }}>
              <defs>
                <filter id="meter-glow" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="3.5" result="blur" />
                  <feComposite in="SourceGraphic" in2="blur" operator="over" />
                </filter>
              </defs>

              {/* Tick marks around arc */}
              {[0, 0.25, 0.5, 0.75, 1].map((frac, idx) => {
                const ang = startAngle + sweepAngle * frac
                const p1 = polarToCartesian(ang, radius - 14)
                const p2 = polarToCartesian(ang, radius - 7)
                const labelPos = polarToCartesian(ang, radius - 26)
                const tickVal = Math.round((maxWatts * frac) / 100) / 10
                return (
                  <g key={idx}>
                    <line
                      x1={p1.x}
                      y1={p1.y}
                      x2={p2.x}
                      y2={p2.y}
                      stroke="var(--muted)"
                      strokeWidth="1.8"
                      strokeOpacity="0.45"
                    />
                    <text
                      x={labelPos.x}
                      y={labelPos.y + 3}
                      textAnchor="middle"
                      fontSize="9"
                      fill="var(--muted)"
                      fontWeight="600"
                    >
                      {tickVal === 0 ? '0' : `${tickVal}k`}
                    </text>
                  </g>
                )
              })}

              {/* Background Arc */}
              <path
                d={trackPath}
                fill="none"
                stroke="var(--line)"
                strokeWidth="14"
                strokeLinecap="round"
              />

              {/* Active Power Arc */}
              {activePath && (
                <path
                  d={activePath}
                  fill="none"
                  stroke={meterColor}
                  strokeWidth="14"
                  strokeLinecap="round"
                  filter="url(#meter-glow)"
                  style={{ transition: 'all 0.45s ease' }}
                />
              )}

              {/* Live Indicator Dot */}
              <circle
                cx={needleTip.x}
                cy={needleTip.y}
                r="7"
                fill="#ffffff"
                stroke={meterColor}
                strokeWidth="3.5"
                style={{ transition: 'all 0.45s ease' }}
              />

              {/* Digital Readout inside Dial */}
              <text
                x={cx}
                y={cy - 4}
                textAnchor="middle"
                fontSize="28"
                fontWeight="800"
                fontFamily="Manrope, sans-serif"
                fill="var(--text)"
              >
                {liveWatts} W
              </text>
              <text
                x={cx}
                y={cy + 18}
                textAnchor="middle"
                fontSize="11.5"
                fontWeight="600"
                fill="var(--muted)"
              >
                {(liveWatts / 1000).toFixed(2)} kW · {loadPct}% Load
              </text>

              {/* Bottom Pill inside gauge gap */}
              <text
                x={cx}
                y={192}
                textAnchor="middle"
                fontSize="10.5"
                fontWeight="700"
                fill={meterColor}
              >
                {apparentVa} VA Apparent · Max {(maxWatts / 1000).toFixed(1)} kW
              </text>
            </svg>
          </div>

          {/* Real-Time Electrical Parameters */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div
              style={{
                background: 'var(--panel-subtle)',
                border: '1px solid var(--line)',
                borderRadius: 12,
                padding: '12px 14px',
              }}
            >
              <small style={{ color: 'var(--muted)', fontSize: 10, fontWeight: 700, textTransform: 'uppercase' }}>
                AC Voltage
              </small>
              <b style={{ display: 'block', fontSize: 18, marginTop: 4, fontFamily: 'Manrope' }}>
                {voltage} <span style={{ fontSize: 12, color: 'var(--muted)' }}>V</span>
              </b>
            </div>

            <div
              style={{
                background: 'var(--panel-subtle)',
                border: '1px solid var(--line)',
                borderRadius: 12,
                padding: '12px 14px',
              }}
            >
              <small style={{ color: 'var(--muted)', fontSize: 10, fontWeight: 700, textTransform: 'uppercase' }}>
                Line Current
              </small>
              <b style={{ display: 'block', fontSize: 18, marginTop: 4, fontFamily: 'Manrope', color: meterColor }}>
                {currentAmps.toFixed(2)} <span style={{ fontSize: 12, color: 'var(--muted)' }}>A</span>
              </b>
            </div>

            <div
              style={{
                background: 'var(--panel-subtle)',
                border: '1px solid var(--line)',
                borderRadius: 12,
                padding: '12px 14px',
              }}
            >
              <small style={{ color: 'var(--muted)', fontSize: 10, fontWeight: 700, textTransform: 'uppercase' }}>
                Power Factor
              </small>
              <b style={{ display: 'block', fontSize: 18, marginTop: 4, fontFamily: 'Manrope' }}>
                {powerFactor.toFixed(2)} <span style={{ fontSize: 12, color: 'var(--muted)' }}>PF</span>
              </b>
            </div>

            <div
              style={{
                background: 'var(--panel-subtle)',
                border: '1px solid var(--line)',
                borderRadius: 12,
                padding: '12px 14px',
              }}
            >
              <small style={{ color: 'var(--muted)', fontSize: 10, fontWeight: 700, textTransform: 'uppercase' }}>
                Grid Freq
              </small>
              <b style={{ display: 'block', fontSize: 18, marginTop: 4, fontFamily: 'Manrope' }}>
                {frequencyHz} <span style={{ fontSize: 12, color: 'var(--muted)' }}>Hz</span>
              </b>
            </div>

            <div
              style={{
                gridColumn: '1 / -1',
                background: 'var(--panel-subtle)',
                border: '1px solid var(--line)',
                borderRadius: 12,
                padding: '10px 14px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div>
                <small style={{ color: 'var(--muted)', fontSize: 10, fontWeight: 700, textTransform: 'uppercase' }}>
                  Today's Meter Reading
                </small>
                <b style={{ display: 'block', fontSize: 15, fontFamily: 'Manrope' }}>
                  {todayKwh.toFixed(3)} kWh
                </b>
              </div>
              <div style={{ textAlign: 'right' }}>
                <small style={{ color: 'var(--muted)', fontSize: 10, fontWeight: 700, textTransform: 'uppercase' }}>
                  Est. Monthly Bill
                </small>
                <b style={{ display: 'block', fontSize: 15, fontFamily: 'Manrope', color: 'var(--green)' }}>
                  ${estimatedCost}
                </b>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Real-Time Wattage Load Waveform */}
      <div
        className="room-master-card"
        style={{
          flexDirection: 'column',
          alignItems: 'stretch',
          padding: 18,
          gap: 10,
          marginBottom: 0,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Activity size={16} color={meterColor} />
            <h4 style={{ margin: 0, fontSize: 14 }}>Real-Time Load Waveform (Watts)</h4>
          </div>
          <span style={{ fontSize: 11, color: 'var(--muted)' }}>2s live sampling</span>
        </div>

        <div style={{ width: '100%', height: 180 }}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={history} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
              <defs>
                <linearGradient id="liveWattsGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={meterColor} stopOpacity={0.38} />
                  <stop offset="95%" stopColor={meterColor} stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.14)" vertical={false} />
              <XAxis
                dataKey="time"
                tick={{ fontSize: 10, fill: 'var(--muted)' }}
                tickLine={false}
                axisLine={false}
                minTickGap={24}
              />
              <YAxis
                tick={{ fontSize: 10, fill: 'var(--muted)' }}
                tickLine={false}
                axisLine={false}
                domain={[0, (dataMax: number) => Math.max(100, Math.ceil(dataMax * 1.25))]}
              />
              <Tooltip content={<CustomTooltip />} />
              <Area
                type="monotone"
                dataKey="watts"
                stroke={meterColor}
                strokeWidth={2.5}
                fillOpacity={1}
                fill="url(#liveWattsGrad)"
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Live Room Meter Distribution */}
      {roomBreakdown.length > 0 && (
        <div
          className="room-master-card"
          style={{
            flexDirection: 'column',
            alignItems: 'stretch',
            padding: 18,
            gap: 12,
            marginBottom: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Zap size={16} color="var(--accent-light)" />
            <h4 style={{ margin: 0, fontSize: 14 }}>Zone Power Load</h4>
          </div>

          <div style={{ display: 'grid', gap: 10 }}>
            {roomBreakdown.map((rm) => {
              const pct = liveWatts > 0 ? Math.min(100, Math.round((rm.watts / liveWatts) * 100)) : 0
              return (
                <div key={rm.id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                    <span style={{ fontWeight: 600 }}>
                      {rm.name}{' '}
                      <small style={{ color: 'var(--muted)', fontWeight: 400 }}>
                        ({rm.activeCount}/{rm.totalCount} active)
                      </small>
                    </span>
                    <b style={{ color: rm.watts > 0 ? meterColor : 'var(--muted)' }}>{rm.watts} W</b>
                  </div>
                  <div
                    style={{
                      width: '100%',
                      height: 6,
                      borderRadius: 999,
                      background: 'var(--panel-subtle)',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${pct}%`,
                        height: '100%',
                        borderRadius: 999,
                        background: meterColor,
                        transition: 'width 0.35s ease',
                      }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
