import { useMemo, useState } from 'react'
import {
  BarChart, Bar, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis
} from 'recharts'
import { Calculator, IndianRupee, DollarSign, Euro, Thermometer, Wind, Zap } from 'lucide-react'
import { LiveEnergyMeter } from './LiveEnergyMeter'
import { LiveEnvironmentGraphs } from './LiveEnvironmentGraphs'
import type { Device, Room, Telemetry } from './types'

interface AnalyticsViewProps {
  liveWatts: number
  todayKwh: number
  devices: Device[]
  rooms: Room[]
  telemetry: Telemetry[]
  displayTemp: number
  displayHum: number
  displayAqi: number
  tempOffset: number
  humOffset: number
  wattageMap: Record<string, number>
}

export function AnalyticsView({
  liveWatts,
  todayKwh,
  devices,
  rooms,
  telemetry,
  displayTemp,
  displayHum,
  displayAqi,
  tempOffset,
  humOffset,
  wattageMap,
}: AnalyticsViewProps) {
  // Interactive Electricity Cost Calculator State
  const [currency, setCurrency] = useState<'₹' | '$' | '€'>(() => {
    const saved = localStorage.getItem('aiota-calc-currency')
    return saved === '$' || saved === '€' ? saved : '₹'
  })
  const [tariffRate, setTariffRate] = useState<number>(() => {
    const saved = localStorage.getItem('aiota-calc-rate')
    return saved ? Number(saved) : 7.5
  })
  const [hoursPerDay, setHoursPerDay] = useState<number>(() => {
    const saved = localStorage.getItem('aiota-calc-hours')
    return saved ? Number(saved) : 8
  })

  const liveKw = liveWatts / 1000
  const estDailyKwh = Number((liveKw * hoursPerDay).toFixed(2))
  const estDailyCost = (estDailyKwh * tariffRate).toFixed(2)
  const estMonthlyCost = (estDailyKwh * 30 * tariffRate).toFixed(2)
  const estYearlyCost = (estDailyKwh * 365 * tariffRate).toFixed(0)

  // Room-wise Energy Distribution Data
  const roomBreakdown = useMemo(() => {
    return rooms.map((r) => {
      const rDevs = devices.filter((d) => d.room_id === r.id)
      const activeWatts = rDevs.reduce((s, d) => (d.is_on ? s + (wattageMap[d.kind] || 30) : s), 0)
      const maxWatts = rDevs.reduce((s, d) => s + (wattageMap[d.kind] || 30), 0)
      return {
        name: r.name.length > 14 ? r.name.slice(0, 12) + '..' : r.name,
        activeWatts,
        capacityWatts: maxWatts,
      }
    })
  }, [rooms, devices, wattageMap])

  // Category Breakdown for Cost Calculator
  const categoryBreakdown = useMemo(() => {
    const categories = ['ac', 'fan', 'light', 'socket']
    return categories.map((kind) => {
      const matching = devices.filter((d) => d.kind === kind)
      const activeW = matching.reduce((s, d) => (d.is_on ? s + (wattageMap[d.kind] || 30) : s), 0)
      const monthlyCost = ((activeW / 1000) * hoursPerDay * 30 * tariffRate).toFixed(2)
      return {
        kind: kind === 'ac' ? 'Air Conditioning' : kind === 'fan' ? 'Ceiling Fans' : kind === 'light' ? 'Lighting' : 'Smart Sockets',
        count: matching.filter((d) => d.is_on).length,
        total: matching.length,
        watts: activeW,
        monthlyCost,
      }
    })
  }, [devices, wattageMap, hoursPerDay, tariffRate])

  const aqiStatus =
    displayAqi <= 50
      ? { label: 'Good · Clean Indoor Air', color: '#10b981' }
      : displayAqi <= 100
        ? { label: 'Moderate · Adequate Ventilation', color: '#f59e0b' }
        : { label: 'Elevated · Open Ventilation / Run Exhaust', color: '#ef4444' }

  return (
    <div className="app-section">
      {/* Analytics Top Header & KPI Strip */}
      <div className="section-head-row">
        <div>
          <h3 style={{ margin: 0 }}>Smart Analytics & Cost Insights</h3>
          <small style={{ color: 'var(--muted)', fontSize: 11 }}>
            Real-time energy monitoring, climate telemetry, air-quality trends, and tariff calculator
          </small>
        </div>
      </div>

      <div className="analytics-kpi-grid">
        <div className="analytics-kpi-card">
          <Zap size={16} color="var(--accent-light)" />
          <div>
            <small>Live Power</small>
            <b>{liveWatts} W</b>
          </div>
        </div>
        <div className="analytics-kpi-card">
          <Thermometer size={16} color="var(--orange)" />
          <div>
            <small>Temperature / RH</small>
            <b>{displayTemp}°C · {displayHum}%</b>
          </div>
        </div>
        <div className="analytics-kpi-card">
          <Wind size={16} color={aqiStatus.color} />
          <div>
            <small>Air Quality</small>
            <b>{Math.round(displayAqi)} AQI</b>
          </div>
        </div>
        <div className="analytics-kpi-card">
          <Calculator size={16} color="var(--green)" />
          <div>
            <small>Est. Monthly Bill</small>
            <b>{currency}{estMonthlyCost}</b>
          </div>
        </div>
      </div>

      {/* 1. Energy Monitoring Gauge */}
      <div style={{ marginTop: 14 }}>
        <LiveEnergyMeter
          liveWatts={liveWatts}
          todayKwh={todayKwh}
          estimatedCost={estMonthlyCost}
          devices={devices}
          rooms={rooms}
          wattageMap={wattageMap}
        />
      </div>

      {/* 2. Room Power Breakdown & Air Quality Card */}
      <div className="analytics-two-col">
        <div className="room-master-card" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h4 style={{ margin: 0, fontSize: 14 }}>Room-Wise Power Load (Watts)</h4>
            <span className="node-pulse-badge" style={{ fontSize: 10 }}>LIVE</span>
          </div>
          <div style={{ width: '100%', height: 190 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={roomBreakdown}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                <XAxis dataKey="name" tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                <YAxis tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                <Tooltip
                  contentStyle={{
                    background: 'var(--panel)',
                    border: '1px solid var(--line)',
                    borderRadius: 10,
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="activeWatts" name="Active (W)" fill="#6366f1" radius={[6, 6, 0, 0]} />
                <Bar dataKey="capacityWatts" name="Max Capacity (W)" fill="rgba(148,163,184,0.28)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Air Quality Analytics Card */}
        <div className="room-master-card" style={{ flexDirection: 'column', alignItems: 'stretch', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h4 style={{ margin: 0, fontSize: 14 }}>Air-Quality Analytics</h4>
            <span
              className="node-pulse-badge"
              style={{ fontSize: 10, color: aqiStatus.color, borderColor: aqiStatus.color }}
            >
              {Math.round(displayAqi)} AQI
            </span>
          </div>
          <div className="aqi-meter-track">
            <div
              className="aqi-meter-fill"
              style={{
                width: `${Math.min(100, Math.max(8, (displayAqi / 200) * 100))}%`,
                background: aqiStatus.color,
              }}
            />
          </div>
          <p style={{ margin: 0, fontSize: 12, color: aqiStatus.color, fontWeight: 700 }}>
            {aqiStatus.label}
          </p>
          <div style={{ fontSize: 11, color: 'var(--muted)', lineHeight: 1.5 }}>
            MQ-135 gas & particulate telemetry tracks VOCs, CO₂ buildup, and smoke across rooms. Automation rules can trigger fans or exhaust automatically when AQI crosses 100.
          </div>
        </div>
      </div>

      {/* 3. Temperature, Humidity & Air Quality Graphs */}
      <div style={{ marginTop: 14 }}>
        <LiveEnvironmentGraphs
          telemetry={telemetry}
          currentTemp={displayTemp}
          currentHum={displayHum}
          currentAir={displayAqi}
          tempOffset={tempOffset}
          humOffset={humOffset}
        />
      </div>

      {/* 4. Interactive Electricity Cost Calculator */}
      <div className="room-master-card" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 14, marginTop: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Calculator size={18} color="var(--green)" />
            <div>
              <h4 style={{ margin: 0, fontSize: 15 }}>Electricity Cost Calculator</h4>
              <p style={{ margin: '2px 0 0', fontSize: 11 }}>
                Estimate billing dynamically based on your local kWh tariff and daily usage hours
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6 }}>
            {(['₹', '$', '€'] as const).map((sym) => (
              <button
                key={sym}
                className={`master-chip ${currency === sym ? 'on' : ''}`}
                style={{ padding: '4px 10px', height: 'auto', display: 'inline-flex', alignItems: 'center', gap: 3 }}
                onClick={() => {
                  setCurrency(sym)
                  localStorage.setItem('aiota-calc-currency', sym)
                }}
              >
                {sym === '₹' ? <IndianRupee size={11} /> : sym === '$' ? <DollarSign size={11} /> : <Euro size={11} />}
                {sym}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
              <span style={{ color: 'var(--muted)' }}>Tariff Rate ({currency}/kWh)</span>
              <b>{currency}{tariffRate.toFixed(2)}</b>
            </div>
            <input
              type="range"
              min={2}
              max={25}
              step={0.5}
              value={tariffRate}
              onChange={(e) => {
                const v = Number(e.target.value)
                setTariffRate(v)
                localStorage.setItem('aiota-calc-rate', String(v))
              }}
              style={{ width: '100%', accentColor: 'var(--green)' }}
            />
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
              <span style={{ color: 'var(--muted)' }}>Daily Active Runtime</span>
              <b>{hoursPerDay} hrs / day</b>
            </div>
            <input
              type="range"
              min={1}
              max={24}
              step={1}
              value={hoursPerDay}
              onChange={(e) => {
                const v = Number(e.target.value)
                setHoursPerDay(v)
                localStorage.setItem('aiota-calc-hours', String(v))
              }}
              style={{ width: '100%', accentColor: 'var(--accent)' }}
            />
          </div>
        </div>

        <div className="calc-summary-row">
          <div className="calc-summary-box">
            <small>Daily Est.</small>
            <b>{currency}{estDailyCost}</b>
            <span>{estDailyKwh} kWh</span>
          </div>
          <div className="calc-summary-box highlight">
            <small>Monthly Est. (30d)</small>
            <b>{currency}{estMonthlyCost}</b>
            <span>{(estDailyKwh * 30).toFixed(1)} kWh</span>
          </div>
          <div className="calc-summary-box">
            <small>Annual Est.</small>
            <b>{currency}{estYearlyCost}</b>
            <span>{Math.round(estDailyKwh * 365)} kWh</span>
          </div>
        </div>

        <div className="calc-category-grid">
          {categoryBreakdown.map((cat) => (
            <div key={cat.kind} className="calc-cat-pill">
              <div>
                <b style={{ fontSize: 12 }}>{cat.kind}</b>
                <small style={{ display: 'block', color: 'var(--muted)', fontSize: 10 }}>
                  {cat.count}/{cat.total} active · {cat.watts}W
                </small>
              </div>
              <b style={{ fontSize: 13, color: 'var(--green)' }}>{currency}{cat.monthlyCost}/mo</b>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
