import type { Device, NodeStatus, Room, Scene } from './types'

const CACHE_KEY = 'aiota-offline-snapshot-v1'

export const DEFAULT_OFFLINE_DEVICES: Device[] = [
  // 1. VISITOR LOUNGE (5 devices)
  { id: 30, name: 'LED1', kind: 'light', channel: 1, node_id: 'aiota-living', is_on: false, room_id: 1 },
  { id: 10, name: 'LED2', kind: 'light', channel: 2, node_id: 'aiota-living', is_on: false, room_id: 1 },
  { id: 12, name: 'LED3', kind: 'light', channel: 3, node_id: 'aiota-living', is_on: false, room_id: 1 },
  { id: 13, name: 'FAN1', kind: 'fan', channel: 4, node_id: 'aiota-living', is_on: false, room_id: 1 },
  { id: 14, name: 'FAN2', kind: 'fan', channel: 5, node_id: 'aiota-living', is_on: false, room_id: 1 },
  // 2. EMPLOYEE CABIN (6 devices)
  { id: 15, name: 'LED1', kind: 'light', channel: 1, node_id: 'aiota-living', is_on: false, room_id: 2 },
  { id: 17, name: 'LED2', kind: 'light', channel: 2, node_id: 'aiota-living', is_on: false, room_id: 2 },
  { id: 18, name: 'LED3', kind: 'light', channel: 3, node_id: 'aiota-living', is_on: false, room_id: 2 },
  { id: 21, name: 'FAN1', kind: 'fan', channel: 4, node_id: 'aiota-living', is_on: false, room_id: 2 },
  { id: 22, name: 'FAN2', kind: 'fan', channel: 5, node_id: 'aiota-living', is_on: false, room_id: 2 },
  { id: 28, name: 'AC', kind: 'ac', channel: 6, node_id: 'aiota-living', is_on: false, room_id: 2 },
  // 3. CONFERENCE (6 devices)
  { id: 23, name: 'LED1', kind: 'light', channel: 1, node_id: 'aiota-living', is_on: false, room_id: 3 },
  { id: 24, name: 'LED2', kind: 'light', channel: 2, node_id: 'aiota-living', is_on: false, room_id: 3 },
  { id: 25, name: 'LED3', kind: 'light', channel: 3, node_id: 'aiota-living', is_on: false, room_id: 3 },
  { id: 26, name: 'LED4', kind: 'light', channel: 4, node_id: 'aiota-living', is_on: false, room_id: 3 },
  { id: 27, name: 'FAN', kind: 'fan', channel: 5, node_id: 'aiota-living', is_on: false, room_id: 3 },
  { id: 29, name: 'AC', kind: 'light', channel: 6, node_id: 'aiota-living', is_on: false, room_id: 3 },
]

export const DEFAULT_OFFLINE_ROOMS: Room[] = [
  { id: 1, name: 'VISITOR LOUNGE', devices: DEFAULT_OFFLINE_DEVICES.filter((d) => d.room_id === 1) },
  { id: 2, name: 'EMPLOYEE CABIN', devices: DEFAULT_OFFLINE_DEVICES.filter((d) => d.room_id === 2) },
  { id: 3, name: 'CONFERENCE', devices: DEFAULT_OFFLINE_DEVICES.filter((d) => d.room_id === 3) },
]

export const DEFAULT_OFFLINE_NODES: NodeStatus[] = [
  {
    node_id: 'dev_a0a94ebae634',
    name: 'ESP32-S3 (VISITOR LOUNGE)',
    room_name: 'VISITOR LOUNGE',
    online: true,
    last_seen: null,
    ip_address: null,
    relay_count: 5,
    active_relays: 0,
    temperature: 27.2,
    humidity: 59,
    motion: false,
  },
  {
    node_id: 'dev_f1babe801e17',
    name: 'ESP32-S3 (EMPLOYEE CABIN)',
    room_name: 'EMPLOYEE CABIN',
    online: true,
    last_seen: null,
    ip_address: null,
    relay_count: 6,
    active_relays: 0,
    temperature: 28.0,
    humidity: 56,
    motion: false,
  },
  {
    node_id: 'dev_baa26b76b453',
    name: 'ESP32-S3 (CONFERENCE)',
    room_name: 'CONFERENCE',
    online: true,
    last_seen: null,
    ip_address: null,
    relay_count: 6,
    active_relays: 0,
    temperature: 27.5,
    humidity: 58,
    motion: false,
  },
]

export const DEFAULT_OFFLINE_SCENES: Scene[] = [
  {
    id: 1,
    name: 'Office Morning',
    icon: 'Sun',
    description: 'Turn on Visitor Lounge & Employee Cabin lights',
    actions: [
      { device_id: 30, is_on: true },
      { device_id: 15, is_on: true },
      { device_id: 17, is_on: true },
    ],
  },
  {
    id: 2,
    name: 'Conference Ready',
    icon: 'Zap',
    description: 'Lights & fan ON in Conference Room',
    actions: [
      { device_id: 23, is_on: true },
      { device_id: 24, is_on: true },
      { device_id: 27, is_on: true },
    ],
  },
  {
    id: 3,
    name: 'All Off',
    icon: 'Power',
    description: 'Switch off all office appliances',
    actions: DEFAULT_OFFLINE_DEVICES.map((d) => ({ device_id: d.id, is_on: false })),
  },
]

export interface CachedSnapshot {
  rooms: Room[]
  devices: Device[]
  scenes: Scene[]
  nodes: NodeStatus[]
}

export function loadCachedState(): CachedSnapshot {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CachedSnapshot>
      if (Array.isArray(parsed.rooms) && parsed.rooms.length > 0 && Array.isArray(parsed.devices)) {
        return {
          rooms: parsed.rooms,
          devices: parsed.devices,
          scenes: Array.isArray(parsed.scenes) && parsed.scenes.length > 0 ? parsed.scenes : DEFAULT_OFFLINE_SCENES,
          nodes: Array.isArray(parsed.nodes) && parsed.nodes.length > 0 ? parsed.nodes : DEFAULT_OFFLINE_NODES,
        }
      }
    }
  } catch { }
  return {
    rooms: DEFAULT_OFFLINE_ROOMS,
    devices: DEFAULT_OFFLINE_DEVICES,
    scenes: DEFAULT_OFFLINE_SCENES,
    nodes: DEFAULT_OFFLINE_NODES,
  }
}

export function saveCachedState(snapshot: Partial<CachedSnapshot>): void {
  try {
    const cur = loadCachedState()
    localStorage.setItem(CACHE_KEY, JSON.stringify({ ...cur, ...snapshot }))
  } catch { }
}
