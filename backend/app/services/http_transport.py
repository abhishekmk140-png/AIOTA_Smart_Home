import asyncio
import concurrent.futures
import socket
import threading
import time
import httpx
from typing import Optional

# Reusable HTTP client with persistent connection pool & keep-alive
# Eliminates TCP 3-way handshake on every relay toggle for sub-20ms latency
_http_lock = threading.Lock()
_http_pool = httpx.Client(
    timeout=httpx.Timeout(1.5, connect=0.45),
    limits=httpx.Limits(max_keepalive_connections=20, max_connections=40, keepalive_expiry=60.0),
)

_last_known_ip = "192.168.1.22"
_discovery_lock = threading.Lock()
_last_discovery_ts = 0.0


def _get_local_subnet_prefix() -> str:
    """Detect the active LAN /24 subnet prefix (e.g. '192.168.1.')."""
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        local_ip = s.getsockname()[0]
        s.close()
        parts = local_ip.split(".")
        if len(parts) == 4:
            return f"{parts[0]}.{parts[1]}.{parts[2]}."
    except Exception:
        pass
    return "192.168.1."


def _parse_esp32_response(ip: str, path: str, res: httpx.Response) -> dict | None:
    if res.status_code != 200:
        return None
    try:
        data = res.json()
    except Exception:
        return None
    if not isinstance(data, dict):
        return None
    # Match either /api/status (node_id + relays) or /health (hardware contains ESP32)
    is_esp = (
        ("node_id" in data and "relays" in data)
        or "esp32" in str(data.get("hardware", "")).lower()
    )
    if not is_esp:
        return None
    return {
        "online": True,
        "hardware": data.get("hardware", "Waveshare ESP32-S3 6CH"),
        "node_id": data.get("node_id", "aiota-living"),
        "ip_address": ip,
        "status": "ok",
        "transport": "lan_autodiscovery" if path else "http_direct",
    }


def _probe_single_sync(ip: str) -> dict | None:
    for path in ("/api/status", "/health"):
        try:
            res = httpx.get(f"http://{ip}:80{path}", timeout=0.45)
            parsed = _parse_esp32_response(ip, path, res)
            if parsed:
                return parsed
        except Exception:
            pass
    return None


def discover_esp32_sync(force: bool = False) -> str | None:
    """Fast threaded LAN scan to relocate ESP32 after router DHCP reassignment."""
    global _last_known_ip, _last_discovery_ts
    now = time.monotonic()
    if not force and (now - _last_discovery_ts) < 15.0:
        return None
    if not _discovery_lock.acquire(blocking=False):
        return None
    try:
        _last_discovery_ts = time.monotonic()
        prefix = _get_local_subnet_prefix()
        ips = [f"{prefix}{i}" for i in range(1, 255)]
        with concurrent.futures.ThreadPoolExecutor(max_workers=48) as ex:
            for result in ex.map(_probe_single_sync, ips):
                if result:
                    discovered_ip = result["ip_address"]
                    _last_known_ip = discovered_ip
                    from .node_tracker import node_tracker
                    node_tracker.record_heartbeat(result["node_id"], ip_address=discovered_ip)
                    print(f"[DISCOVERY] Located ESP32-S3 at {discovered_ip}")
                    return discovered_ip
    finally:
        _discovery_lock.release()
    return None


async def discover_esp32_on_lan(timeout_s: float = 0.55) -> dict | None:
    """Scan active /24 subnet concurrently for a Waveshare ESP32-S3 board."""
    global _last_known_ip
    prefix = _get_local_subnet_prefix()
    sem = asyncio.Semaphore(64)

    async def check_ip(client: httpx.AsyncClient, ip: str) -> dict | None:
        async with sem:
            try:
                res = await client.get(f"http://{ip}:80/api/status")
                parsed = _parse_esp32_response(ip, "/api/status", res)
                if parsed:
                    return parsed
            except Exception:
                pass
            return None

    async with httpx.AsyncClient(timeout=timeout_s) as client:
        tasks = [check_ip(client, f"{prefix}{i}") for i in range(1, 255)]
        for coro in asyncio.as_completed(tasks):
            res = await coro
            if res:
                _last_known_ip = res["ip_address"]
                from .node_tracker import node_tracker
                node_tracker.record_heartbeat(res["node_id"], ip_address=res["ip_address"])
                print(f"[DISCOVERY] Auto-discovered ESP32-S3 on LAN at {res['ip_address']}")
                return res
    return None


def get_active_board_ips(target_ip: Optional[str] = None) -> list[str]:
    """Get candidate IP addresses to reach the physical ESP32, prioritizing the verified live IP."""
    global _last_known_ip
    from .node_tracker import node_tracker

    candidates = []
    # 1. First priority: live IP tracked from real telemetry heartbeat or discovery
    living = node_tracker._nodes.get("aiota-living", {})
    live_ip = living.get("ip_address")
    if live_ip and live_ip not in ("127.0.0.1", "localhost", "::1"):
        _last_known_ip = live_ip
        candidates.append(live_ip)

    # 2. Second priority: explicitly specified IP if different
    if target_ip:
        clean_target = target_ip.replace("http://", "").replace("https://", "").rstrip("/")
        if clean_target and clean_target not in candidates and clean_target not in ("127.0.0.1", "localhost", "::1"):
            candidates.append(clean_target)

    # 3. Fallback: last known working IP
    if _last_known_ip and _last_known_ip not in candidates:
        candidates.append(_last_known_ip)

    return candidates


def _post_relay_fast(ip: str, channel: int, is_on: bool) -> bool:
    """Send relay command to a single IP with thread-safe connection reuse."""
    clean_ip = ip.replace("http://", "").replace("https://", "").rstrip("/")
    url = f"http://{clean_ip}/api/relay" if ":" in clean_ip else f"http://{clean_ip}:80/api/relay"
    try:
        with _http_lock:
            res = _http_pool.post(
                url,
                json={"channel": channel, "is_on": is_on},
                timeout=2.5,
            )
        if res.status_code == 200:
            global _last_known_ip
            _last_known_ip = clean_ip
            print(f"[PHYSICAL RELAY] CH{channel} -> {'ON' if is_on else 'OFF'} confirmed by {url} [Status {res.status_code}]")
            return True
    except Exception as err:
        print(f"[PHYSICAL RELAY] Fast post failed for {url}: {err}")
    return False


def _post_relay(ip_address: str, channel: int, is_on: bool):
    candidates = get_active_board_ips(ip_address)
    for candidate in candidates:
        if _post_relay_fast(candidate, channel, is_on):
            return
    # Relocate ESP32 on LAN if DHCP IP changed and retry immediately
    discovered = discover_esp32_sync()
    if discovered and discovered not in candidates:
        _post_relay_fast(discovered, channel, is_on)


def send_http_relay(ip_address: str | None, channel: int, is_on: bool) -> bool:
    """Non-blocking daemon dispatch to physical ESP32 relay with connection reuse."""
    target = ip_address or _last_known_ip
    threading.Thread(
        target=_post_relay,
        args=(target, channel, is_on),
        daemon=True,
    ).start()
    return True


def _post_relay_all_on_ip(ip: str, is_on: bool, target_channels: list[int]) -> bool:
    global _last_known_ip
    clean_ip = ip.replace("http://", "").replace("https://", "").rstrip("/")
    url = f"http://{clean_ip}/api/relay" if ":" in clean_ip else f"http://{clean_ip}:80/api/relay"
    try:
        with _http_lock:
            res = _http_pool.post(
                url,
                json={"channel": 0, "all": True, "is_on": is_on},
                timeout=2.5,
            )
        if res.status_code == 200:
            _last_known_ip = clean_ip
            print(f"[PHYSICAL RELAY] ALL RELAYS -> {'ON' if is_on else 'OFF'} sent in 1 batch packet to {url}")
            return True
    except Exception:
        pass

    try:
        with _http_lock:
            for ch in target_channels:
                _http_pool.post(
                    url,
                    json={"channel": ch, "is_on": is_on},
                    timeout=2.5,
                )
        _last_known_ip = clean_ip
        print(f"[PHYSICAL RELAY] ALL RELAYS -> {'ON' if is_on else 'OFF'} completed sequentially over keepalive {url}")
        return True
    except Exception as err:
        print(f"[PHYSICAL RELAY] Sequential all-relays failed for {url}: {err}")
    return False


def _post_relay_all(ip_address: str, is_on: bool, channels: list[int] | None = None):
    candidates = get_active_board_ips(ip_address)
    target_channels = sorted(set(channels)) if channels else list(range(1, 7))
    for candidate in candidates:
        if _post_relay_all_on_ip(candidate, is_on, target_channels):
            return
    discovered = discover_esp32_sync()
    if discovered and discovered not in candidates:
        _post_relay_all_on_ip(discovered, is_on, target_channels)


def send_http_relay_all(ip_address: str | None, is_on: bool, channels: list[int] | None = None) -> bool:
    """Non-blocking daemon dispatch to switch all relays at once."""
    target = ip_address or _last_known_ip
    threading.Thread(
        target=_post_relay_all,
        args=(target, is_on, channels),
        daemon=True,
    ).start()
    return True


async def probe_esp32_hardware(ip_address: str) -> dict:
    """Check if ESP32-S3 relay hardware is reachable, falling back to automatic LAN discovery."""
    clean_ip = ip_address.replace("http://", "").replace("https://", "").rstrip("/")
    from ..services.node_tracker import node_tracker

    candidates = []
    if clean_ip:
        candidates.append(clean_ip)
    living_node = node_tracker._nodes.get("aiota-living")
    if living_node and living_node.get("ip_address"):
        tracked_ip = living_node["ip_address"]
        if tracked_ip not in candidates:
            candidates.append(tracked_ip)

    # 1. Direct local HTTP probe against candidate IPs
    async with httpx.AsyncClient(timeout=1.0) as client:
        for candidate in candidates:
            for path in ("/api/status", "/health"):
                url = f"http://{candidate}{path}" if ":" in candidate else f"http://{candidate}:80{path}"
                try:
                    res = await client.get(url)
                    parsed = _parse_esp32_response(candidate, "", res)
                    if parsed:
                        global _last_known_ip
                        _last_known_ip = candidate
                        node_tracker.record_heartbeat(parsed["node_id"], ip_address=candidate)
                        return parsed
                except Exception:
                    pass

    # 2. Automatic LAN subnet discovery (handles router DHCP IP changes)
    discovered = await discover_esp32_on_lan()
    if discovered:
        return discovered

    # 3. Check if physical ESP32 node (aiota-living) recently streamed telemetry
    if living_node and node_tracker.is_online("aiota-living", timeout_seconds=25):
        real_ip = living_node.get("ip_address") or _last_known_ip
        if real_ip:
            return {
                "online": True,
                "hardware": "Waveshare ESP32-S3 6CH",
                "node_id": "aiota-living",
                "ip_address": real_ip,
                "status": "ok",
                "transport": "telemetry",
            }

    return {"online": False, "error": f"Physical board at {clean_ip} is unreachable (Offline/Power/Wi-Fi issue)"}
