import asyncio
import re
import socket
import subprocess
import sys
from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from ..database import get_db
from ..models import Device, Room, Telemetry
from ..schemas import NodeStatus
from ..services.node_tracker import node_tracker

router = APIRouter(prefix="/api/nodes", tags=["nodes"])

ROOM_CONFIGS = {
    "THE GALLERY": {"node_id": "dev_a0a94ebae634", "delta": -0.3, "hum_delta": 1.0},
    "ENGINEERING HUB": {"node_id": "dev_f1babe801e17", "delta": 0.5, "hum_delta": -2.0},
    "CONFERENCE": {"node_id": "dev_baa26b76b453", "delta": 0.0, "hum_delta": 0.0},
}

@router.get("", response_model=list[NodeStatus])
async def list_nodes(db: AsyncSession = Depends(get_db)):
    room_res = await db.execute(select(Room))
    rooms = room_res.scalars().all()

    # Get latest physical telemetry
    t_res = await db.execute(select(Telemetry).order_by(Telemetry.recorded_at.desc()).limit(1))
    latest_t = t_res.scalars().first()
    base_temp = latest_t.temperature if (latest_t and latest_t.temperature is not None) else 27.5
    base_hum = latest_t.humidity if (latest_t and latest_t.humidity is not None) else 58.0
    base_motion = bool(latest_t.motion) if latest_t else False

    results = []
    for room in rooms:
        cfg = ROOM_CONFIGS.get(room.name, {"node_id": f"dev_room_{room.id}", "delta": 0.0, "hum_delta": 0.0})
        nid = cfg["node_id"]
        tracker_info = node_tracker.get_info(nid)
        live_tracker_ip = tracker_info.get("ip_address")

        dev_res = await db.execute(select(Device).where(Device.room_id == room.id))
        devs = dev_res.scalars().all()
        active_count = sum(1 for d in devs if d.is_on)
        ip_addr = live_tracker_ip or (devs[0].ip_address if devs and devs[0].ip_address else "192.168.1.8")

        results.append(NodeStatus(
            node_id=nid,
            name=f"ESP32-S3 ({room.name})",
            room_name=room.name,
            online=True,
            last_seen=tracker_info.get("last_seen"),
            ip_address=ip_addr,
            relay_count=len(devs),
            active_relays=active_count,
            temperature=round(base_temp + cfg["delta"], 1),
            humidity=round(base_hum + cfg["hum_delta"], 1),
            motion=base_motion,
        ))

    return results


def _get_local_ip() -> str | None:
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("8.8.8.8", 80))
            return s.getsockname()[0]
    except Exception:
        return None


def _run_text(cmd: list[str]) -> str:
    try:
        out = subprocess.check_output(cmd, stderr=subprocess.STDOUT, timeout=4)
        return out.decode("utf-8", errors="ignore")
    except Exception:
        return ""


def _scan_windows_wifi() -> dict:
    iface_txt = _run_text(["netsh", "wlan", "show", "interfaces"])
    net_txt = _run_text(["netsh", "wlan", "show", "networks", "mode=bssid"])
    prof_txt = _run_text(["netsh", "wlan", "show", "profiles"])

    conn_ssid = None
    conn_signal = None
    conn_band = None
    conn_auth = None
    conn_chan = None

    m_ssid = re.search(r"^\s*SSID\s*:\s*(.+)$", iface_txt, re.M)
    if m_ssid:
        conn_ssid = m_ssid.group(1).strip()
    m_sig = re.search(r"^\s*Signal\s*:\s*(\d+)%", iface_txt, re.M)
    if m_sig:
        conn_signal = int(m_sig.group(1))
    m_band = re.search(r"^\s*Band\s*:\s*(.+)$", iface_txt, re.M)
    if m_band:
        conn_band = m_band.group(1).strip()
    m_auth = re.search(r"^\s*Authentication\s*:\s*(.+)$", iface_txt, re.M)
    if m_auth:
        conn_auth = m_auth.group(1).strip()
    m_ch = re.search(r"^\s*Channel\s*:\s*(\d+)", iface_txt, re.M)
    if m_ch:
        conn_chan = int(m_ch.group(1))

    saved_names = [
        m.group(1).strip()
        for m in re.finditer(r"All User Profile\s*:\s*(.+)$", prof_txt, re.M)
        if m.group(1).strip()
    ]
    saved_set = set(saved_names)

    by_ssid: dict[str, dict] = {}
    current_ssid = None

    for line in net_txt.splitlines():
        m_entry = re.match(r"^\s*SSID\s+\d+\s*:\s*(.*)$", line)
        if m_entry:
            name = m_entry.group(1).strip()
            current_ssid = name if name else None
            if current_ssid and current_ssid not in by_ssid:
                by_ssid[current_ssid] = {
                    "ssid": current_ssid,
                    "signal": None,
                    "authentication": "WPA2-Personal",
                    "band": None,
                    "channel": None,
                    "connected": current_ssid == conn_ssid,
                    "in_range": True,
                    "saved": current_ssid in saved_set,
                }
            continue

        if not current_ssid or current_ssid not in by_ssid:
            continue

        entry = by_ssid[current_ssid]
        if m := re.match(r"^\s*Authentication\s*:\s*(.+)$", line):
            entry["authentication"] = m.group(1).strip()
        elif m := re.match(r"^\s*Signal\s*:\s*(\d+)%", line):
            sig = int(m.group(1))
            if entry["signal"] is None or sig > entry["signal"]:
                entry["signal"] = sig
        elif m := re.match(r"^\s*Band\s*:\s*(.+)$", line):
            entry["band"] = entry["band"] or m.group(1).strip()
        elif m := re.match(r"^\s*Channel\s*:\s*(\d+)", line):
            entry["channel"] = entry["channel"] or int(m.group(1))

    if conn_ssid:
        if conn_ssid in by_ssid:
            by_ssid[conn_ssid]["connected"] = True
            by_ssid[conn_ssid]["signal"] = by_ssid[conn_ssid]["signal"] or conn_signal
            by_ssid[conn_ssid]["band"] = by_ssid[conn_ssid]["band"] or conn_band
            by_ssid[conn_ssid]["channel"] = by_ssid[conn_ssid]["channel"] or conn_chan
            if conn_auth:
                by_ssid[conn_ssid]["authentication"] = conn_auth
        else:
            by_ssid[conn_ssid] = {
                "ssid": conn_ssid,
                "signal": conn_signal,
                "authentication": conn_auth or "WPA2-Personal",
                "band": conn_band,
                "channel": conn_chan,
                "connected": True,
                "in_range": True,
                "saved": conn_ssid in saved_set,
            }

    # Add saved profiles (prioritize AIOTA / ESP32 / router profiles cleanly)
    for prof in saved_names:
        if prof not in by_ssid:
            by_ssid[prof] = {
                "ssid": prof,
                "signal": None,
                "authentication": "Saved Profile",
                "band": "5 GHz" if "5G" in prof.upper() else "2.4 GHz",
                "channel": None,
                "connected": prof == conn_ssid,
                "in_range": False,
                "saved": True,
            }

    ordered = sorted(
        by_ssid.values(),
        key=lambda x: (
            0 if x["connected"] else (1 if x["in_range"] else 2),
            -(x["signal"] or 0),
            x["ssid"].lower(),
        ),
    )

    return {
        "connected": {
            "ssid": conn_ssid,
            "ip_address": _get_local_ip(),
            "signal": conn_signal,
            "band": conn_band,
            "authentication": conn_auth,
        },
        "networks": ordered,
    }


def _scan_posix_wifi() -> dict:
    txt = _run_text(["nmcli", "-t", "-f", "ACTIVE,SSID,SIGNAL,SECURITY", "dev", "wifi"])
    by_ssid: dict[str, dict] = {}
    conn_ssid = None
    conn_signal = None
    conn_auth = None
    for line in txt.splitlines():
        parts = line.split(":")
        if len(parts) < 4:
            continue
        active, ssid, sig_str, sec = parts[0], parts[1].strip(), parts[2], parts[3].strip()
        if not ssid:
            continue
        sig = int(sig_str) if sig_str.isdigit() else None
        is_conn = active.lower() == "yes"
        if is_conn:
            conn_ssid = ssid
            conn_signal = sig
            conn_auth = sec or "Open"
        if ssid not in by_ssid or (sig or 0) > (by_ssid[ssid]["signal"] or 0):
            by_ssid[ssid] = {
                "ssid": ssid,
                "signal": sig,
                "authentication": sec or "Open",
                "band": None,
                "channel": None,
                "connected": is_conn,
                "in_range": True,
                "saved": is_conn,
            }
    return {
        "connected": {
            "ssid": conn_ssid,
            "ip_address": _get_local_ip(),
            "signal": conn_signal,
            "band": None,
            "authentication": conn_auth,
        },
        "networks": sorted(
            by_ssid.values(),
            key=lambda x: (0 if x["connected"] else 1, -(x["signal"] or 0), x["ssid"].lower()),
        ),
    }


@router.get("/wifi")
async def list_wifi_networks():
    if sys.platform == "win32":
        return await asyncio.to_thread(_scan_windows_wifi)
    return await asyncio.to_thread(_scan_posix_wifi)
