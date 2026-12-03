import asyncio
import html
import os
import re
import socket
import subprocess
import sys
import tempfile
import time
from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from ..database import get_db
from ..models import Device, Room, Telemetry
from ..schemas import NodeStatus
from ..services.node_tracker import node_tracker

router = APIRouter(prefix="/api/nodes", tags=["nodes"])

ROOM_CONFIGS = {
    "VISITOR LOUNGE": {"node_id": "dev_a0a94ebae634", "delta": -0.3, "hum_delta": 1.0},
    "EMPLOYEE CABIN": {"node_id": "dev_f1babe801e17", "delta": 0.5, "hum_delta": -2.0},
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


def _trigger_wlan_scan() -> None:
    """Wake Windows WLAN auto-config to scan all nearby Wi-Fi APs."""
    try:
        import ctypes
        import ctypes.wintypes as wt

        wlan = ctypes.windll.wlanapi
        handle = wt.HANDLE()
        neg_ver = wt.DWORD()
        if wlan.WlanOpenHandle(2, None, ctypes.byref(neg_ver), ctypes.byref(handle)) != 0:
            return
        try:
            class _GUID(ctypes.Structure):
                _fields_ = [("Data1", wt.DWORD), ("Data2", wt.WORD), ("Data3", wt.WORD), ("Data4", ctypes.c_ubyte * 8)]

            class _INFO(ctypes.Structure):
                _fields_ = [("InterfaceGuid", _GUID), ("strInterfaceDescription", wt.WCHAR * 256), ("isState", wt.INT)]

            class _LIST(ctypes.Structure):
                _fields_ = [("dwNumberOfItems", wt.DWORD), ("dwIndex", wt.DWORD), ("InterfaceInfo", _INFO * 1)]

            plist = ctypes.POINTER(_LIST)()
            if wlan.WlanEnumInterfaces(handle, None, ctypes.byref(plist)) == 0:
                try:
                    if plist.contents.dwNumberOfItems > 0:
                        wlan.WlanScan(handle, ctypes.byref(plist.contents.InterfaceInfo[0].InterfaceGuid), None, None, None)
                        time.sleep(1.3)
                finally:
                    wlan.WlanFreeMemory(plist)
        finally:
            wlan.WlanCloseHandle(handle, None)
    except Exception:
        pass


def _saved_profile_map(prof_txt: str) -> dict[str, str]:
    """Map trimmed SSID key -> exact Windows profile name (preserves trailing spaces like 'Abhishek ')."""
    out: dict[str, str] = {}
    for line in prof_txt.splitlines():
        if "All User Profile" in line and ":" in line:
            raw = line.split(":", 1)[1].rstrip("\r\n")
            if raw.startswith(" "):
                raw = raw[1:]
            key = raw.strip()
            if key:
                out[key] = raw
    return out


def _scan_windows_wifi(trigger_scan: bool = True) -> dict:
    if trigger_scan:
        _trigger_wlan_scan()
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

    saved_map = _saved_profile_map(prof_txt)
    saved_set = set(saved_map.keys())

    by_ssid: dict[str, dict] = {}
    current_ssid = None

    for line in net_txt.splitlines():
        m_entry = re.match(r"^\s*SSID\s+\d+\s*:\s*(.*)$", line)
        if m_entry:
            name = m_entry.group(1).strip()
            # Show only real nearby Wi-Fi networks (skip hidden empty or Wi-Fi Direct virtual APs)
            current_ssid = name if (name and not name.startswith("DIRECT-")) else None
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

    ordered = sorted(
        by_ssid.values(),
        key=lambda x: (
            0 if x["connected"] else 1,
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


class WifiConnectRequest(BaseModel):
    ssid: str


def _connect_windows_wifi(ssid: str) -> dict:
    target = ssid.strip()
    if not target:
        return {"ok": False, "connected": False, "ssid": "", "ip_address": _get_local_ip(), "message": "Missing SSID."}

    scan = _scan_windows_wifi(trigger_scan=False)
    current_ssid = scan["connected"].get("ssid")
    if current_ssid == target:
        return {
            "ok": True,
            "connected": True,
            "ssid": target,
            "ip_address": scan["connected"].get("ip_address"),
            "message": f"Already connected to {target}",
        }

    prof_txt = _run_text(["netsh", "wlan", "show", "profiles"])
    saved_map = _saved_profile_map(prof_txt)
    raw_profile = saved_map.get(target)
    matched = next((n for n in scan["networks"] if n["ssid"] == target), None)
    is_open = bool(matched and "open" in (matched.get("authentication") or "").lower())

    if not raw_profile and not is_open:
        return {
            "ok": False,
            "connected": False,
            "ssid": target,
            "ip_address": scan["connected"].get("ip_address"),
            "message": f"'{target}' is secured and not saved in Windows Wi-Fi yet. Connect once in Windows Wi-Fi for auto-connect.",
        }

    if not raw_profile and is_open:
        esc = html.escape(target)
        hex_name = target.encode("utf-8").hex()
        xml = (
            '<?xml version="1.0"?>'
            '<WLANProfile xmlns="http://www.microsoft.com/networking/WLAN/profile/v1">'
            f"<name>{esc}</name>"
            "<SSIDConfig><SSID>"
            f"<hex>{hex_name}</hex><name>{esc}</name>"
            "</SSID></SSIDConfig>"
            "<connectionType>ESS</connectionType>"
            "<connectionMode>auto</connectionMode>"
            "<MSM><security><authEncryption>"
            "<authentication>open</authentication><encryption>none</encryption><useOneX>false</useOneX>"
            "</authEncryption></security></MSM>"
            "</WLANProfile>"
        )
        tmp_path = None
        try:
            with tempfile.NamedTemporaryFile("w", suffix=".xml", delete=False, encoding="utf-8") as f:
                f.write(xml)
                tmp_path = f.name
            subprocess.run(["netsh", "wlan", "add", "profile", f"filename={tmp_path}"], check=False, timeout=5)
        finally:
            if tmp_path and os.path.exists(tmp_path):
                os.unlink(tmp_path)
        raw_profile = target

    res = subprocess.run(
        ["netsh", "wlan", "connect", f"name={raw_profile}"],
        capture_output=True,
        text=True,
        timeout=6,
    )

    after = scan
    now_conn = False
    for _ in range(6):
        time.sleep(0.5)
        after = _scan_windows_wifi(trigger_scan=False)
        if after["connected"].get("ssid") == target:
            now_conn = True
            break

    return {
        "ok": res.returncode == 0 or now_conn,
        "connected": now_conn,
        "ssid": target,
        "ip_address": after["connected"].get("ip_address"),
        "message": f"Connected automatically to {target}" if now_conn else (res.stdout.strip() or res.stderr.strip() or f"Connecting to {target}..."),
    }


def _connect_posix_wifi(ssid: str) -> dict:
    target = ssid.strip()
    res = subprocess.run(["nmcli", "dev", "wifi", "connect", target], capture_output=True, text=True, timeout=10)
    ok = res.returncode == 0
    return {
        "ok": ok,
        "connected": ok,
        "ssid": target,
        "ip_address": _get_local_ip(),
        "message": f"Connected automatically to {target}" if ok else (res.stderr.strip() or res.stdout.strip() or "Auto-connect requires saved Wi-Fi profile"),
    }


@router.get("/wifi")
async def list_wifi_networks():
    if sys.platform == "win32":
        return await asyncio.to_thread(_scan_windows_wifi)
    return await asyncio.to_thread(_scan_posix_wifi)


@router.post("/wifi/connect")
async def connect_wifi_network(payload: WifiConnectRequest):
    if sys.platform == "win32":
        return await asyncio.to_thread(_connect_windows_wifi, payload.ssid)
    return await asyncio.to_thread(_connect_posix_wifi, payload.ssid)
