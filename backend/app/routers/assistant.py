import re
from datetime import datetime
from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import select, desc
from sqlalchemy.ext.asyncio import AsyncSession

from ..database import get_db
from ..models import Room, Device, Telemetry, Scene, Activity
from ..services.events import hub
from ..services.mqtt import publish_relay
from ..services.http_transport import send_http_relay
from ..services.automation_engine import execute_scene

router = APIRouter(prefix="/api/assistant", tags=["assistant"])

WATTAGE_MAP = {"light": 15, "fan": 65, "ac": 1400, "socket": 120}

KIND_SYNONYMS: dict[str, tuple[str, ...]] = {
    "light": ("light", "lights", "lamp", "lamps", "bulb", "bulbs", "tubelight", "lighting"),
    "fan": ("fan", "fans", "ceiling fan", "blower"),
    "ac": ("ac", "a/c", "air conditioner", "aircon", "cooler", "cooling"),
    "socket": ("socket", "sockets", "plug", "plugs", "outlet", "outlets"),
}


class AssistantCommandRequest(BaseModel):
    text: str
    current_room_id: int | None = None


class AssistantCommandResponse(BaseModel):
    reply: str
    intent: str
    executed: list[str] = []
    navigate_tab: str | None = None
    select_room_id: int | None = None
    suggestions: list[str] = []


def _strip_wake_words(raw: str) -> str:
    text = raw.strip()
    patterns = [
        r"^(hey|ok|okay|hi)\s+(google|assistant|aiota)\b[,:\s]*",
        r"^(please|can you|could you|would you|kindly)\b[,:\s]*",
    ]
    changed = True
    while changed:
        changed = False
        for pat in patterns:
            new_text = re.sub(pat, "", text, flags=re.IGNORECASE).strip()
            if new_text != text:
                text = new_text
                changed = True
    return text


def _detect_action(clause: str) -> bool | str | None:
    low = clause.lower()
    if re.search(r"\b(turn|switch|power|shut)\s+off\b|\b(disable|stop|kill)\b|\boff\b", low):
        if re.search(r"\b(turn|switch|power)\s+on\b", low):
            return True
        return False
    if re.search(r"\b(turn|switch|power|put)\s+on\b|\b(enable|start|energize)\b|\bon\b", low):
        return True
    if re.search(r"\b(toggle|flip)\b", low):
        return "toggle"
    return None


def _detect_room(clause: str, rooms: list[Room]) -> Room | None:
    low = clause.lower()
    for r in sorted(rooms, key=lambda x: len(x.name), reverse=True):
        rname = r.name.lower()
        if rname in low:
            return r
        # Match significant tokens (e.g. "conference", "development", "hall")
        tokens = [t for t in re.split(r"\s+", rname) if len(t) >= 3 and t not in ("room", "area")]
        if tokens and all(re.search(rf"\b{re.escape(t)}", low) for t in tokens):
            return r
    if re.search(r"\bconference\b", low):
        for r in rooms:
            if "conference" in r.name.lower():
                return r
    if re.search(r"\bdev(elopment)?\b", low):
        for r in rooms:
            if "dev" in r.name.lower():
                return r
    if re.search(r"\bhall\b", low):
        for r in rooms:
            if "hall" in r.name.lower():
                return r
    return None


def _detect_kind(clause: str) -> str | None:
    low = clause.lower()
    for kind, words in KIND_SYNONYMS.items():
        for w in words:
            if re.search(rf"\b{re.escape(w)}\b", low):
                return kind
    return None


async def _dispatch_devices(
    devices_to_change: list[Device],
    target_state: bool | str,
    all_devices: list[Device],
    db: AsyncSession,
    room_lookup: dict[int, str],
) -> list[str]:
    if not devices_to_change:
        return []

    executed: list[str] = []
    seen_ids: set[int] = set()
    dispatched_transport: set[tuple[str, str | None, int]] = set()

    for dev in devices_to_change:
        if dev.id in seen_ids:
            continue
        desired = (not dev.is_on) if target_state == "toggle" else bool(target_state)
        norm_name = dev.name.strip().lower()

        peers = [
            p for p in all_devices
            if p.node_id == dev.node_id
            and p.room_id == dev.room_id
            and (p.channel == dev.channel or p.name.strip().lower() == norm_name)
        ] or [dev]

        for p in peers:
            if p.id in seen_ids:
                continue
            seen_ids.add(p.id)
            p.is_on = desired
            await hub.publish({"type": "relay", "device_id": p.id, "is_on": desired})
            tkey = (p.node_id, p.ip_address, p.channel)
            if tkey not in dispatched_transport:
                dispatched_transport.add(tkey)
                send_http_relay(p.ip_address, p.channel, desired)
                publish_relay(p.node_id, p.channel, desired)

        rname = room_lookup.get(dev.room_id or -1, "Office")
        executed.append(f"{rname} · {dev.name} {'ON' if desired else 'OFF'}")

    return executed


@router.post("/command", response_model=AssistantCommandResponse)
async def handle_assistant_command(
    payload: AssistantCommandRequest,
    db: AsyncSession = Depends(get_db),
):
    raw_text = (payload.text or "").strip()
    if not raw_text:
        return AssistantCommandResponse(
            reply="I didn't catch that. Try saying 'Turn on Conference Room lights' or 'What's the temperature?'",
            intent="chat",
            suggestions=["Turn on lights", "What's the temperature?", "Which devices are on?"],
        )

    cleaned = _strip_wake_words(raw_text)
    low_full = cleaned.lower()

    rooms = (await db.execute(select(Room).order_by(Room.id))).scalars().all()
    all_devices = (await db.execute(select(Device).order_by(Device.room_id, Device.channel))).scalars().all()
    scenes = (await db.execute(select(Scene).order_by(Scene.id))).scalars().all()
    latest_tel = (
        await db.execute(select(Telemetry).order_by(desc(Telemetry.id)).limit(1))
    ).scalars().first()
    room_lookup = {r.id: r.name for r in rooms}

    # 1. Status & Sensor Queries (like Google Assistant)
    if re.search(r"\b(temp|temperature|how hot|how warm|how cold|humidity|climate|aqi|air quality)\b", low_full):
        temp = round(latest_tel.temperature, 1) if (latest_tel and latest_tel.temperature is not None) else 24.8
        hum = round(latest_tel.humidity) if (latest_tel and latest_tel.humidity is not None) else 52
        aqi = round(latest_tel.air_quality) if (latest_tel and latest_tel.air_quality is not None) else 32
        return AssistantCommandResponse(
            reply=f"Right now it's {temp}°C with {hum}% humidity and an air quality index of {aqi} AQI.",
            intent="query",
            suggestions=["Turn on the AC", "Turn on the fan", "Which devices are on?"],
        )

    if re.search(r"\b(power|energy|watt|watts|kwh|electricity|consumption|analytics)\b", low_full) and not _detect_action(low_full):
        on_devs = [d for d in all_devices if d.is_on]
        watts = sum(WATTAGE_MAP.get(d.kind, 30) for d in on_devs) + 12
        return AssistantCommandResponse(
            reply=f"Total live draw is around {watts} Watts across {len(on_devs)} active appliances.",
            intent="query",
            navigate_tab="analytics",
            suggestions=["Turn off everything", "Open home tab", "Activate All Relays OFF"],
        )

    if re.search(r"\b(motion|occupied|anyone|somebody|pir|someone)\b", low_full):
        occupied = bool(latest_tel.motion) if latest_tel else False
        return AssistantCommandResponse(
            reply="Motion is currently detected — the workspace appears occupied." if occupied else "The PIR sensor shows no motion right now. Everything is clear.",
            intent="query",
            suggestions=["Turn on lights", "Turn off everything"],
        )

    if re.search(r"\b(which|what|list|show|check).*\b(on|running|active|status)\b", low_full):
        on_devs = [d for d in all_devices if d.is_on]
        if not on_devs:
            return AssistantCommandResponse(
                reply="All appliances are currently turned off.",
                intent="query",
                suggestions=["Turn on Hall lights", "Activate All Relays ON"],
            )
        names = ", ".join(
            f"{d.name} ({room_lookup.get(d.room_id or -1, 'Office')})" for d in on_devs[:6]
        )
        extra = f" and {len(on_devs) - 6} more" if len(on_devs) > 6 else ""
        return AssistantCommandResponse(
            reply=f"{len(on_devs)} appliances are active: {names}{extra}.",
            intent="query",
            suggestions=["Turn off everything", "What's the power consumption?"],
        )

    if re.search(r"\bwhat time\b|\bcurrent time\b", low_full):
        now_str = datetime.now().strftime("%I:%M %p")
        return AssistantCommandResponse(
            reply=f"It's currently {now_str}.",
            intent="chat",
            suggestions=["What's the temperature?", "Turn on Conference Room lights"],
        )

    if re.search(r"\b(what can you do|help|commands|capabilities)\b", low_full):
        return AssistantCommandResponse(
            reply="You can ask me to turn lights, fans, or ACs on or off by room, run scenes, switch tabs, or check live temperature, motion, and power usage.",
            intent="chat",
            suggestions=["Turn on Conference Room lights", "Switch off Hall AC", "What's the temperature?"],
        )

    if re.fullmatch(r"(hi|hello|hey|good morning|good afternoon|good evening|thanks|thank you)[!.\s]*", low_full):
        return AssistantCommandResponse(
            reply="Hey! I'm your AIOTA Assistant. How can I help around the office today?",
            intent="chat",
            suggestions=["Turn on Hall lights", "What's the temperature?", "Which devices are on?"],
        )

    # 2. Navigation Commands
    if re.search(r"\b(open|go to|show)\b", low_full):
        if re.search(r"\b(analytics|energy|power|meter|cost)\b", low_full):
            return AssistantCommandResponse(
                reply="Opening the dedicated Analytics page.",
                intent="navigate",
                navigate_tab="analytics",
                suggestions=["What's the power consumption?", "Go home"],
            )
        if re.search(r"\b(automate|automation|rules|scenes)\b", low_full):
            return AssistantCommandResponse(
                reply="Opening Automation and Scenes.",
                intent="navigate",
                navigate_tab="automation",
                suggestions=["Activate All Relays ON", "Go home"],
            )
        if re.search(r"\bsetting|settings|network|wifi\b", low_full):
            return AssistantCommandResponse(
                reply="Opening System Settings.",
                intent="navigate",
                navigate_tab="settings",
                suggestions=["Go home"],
            )
        if re.search(r"\bhome\b|\bdashboard\b", low_full):
            return AssistantCommandResponse(
                reply="Going back to Home.",
                intent="navigate",
                navigate_tab="home",
                suggestions=["Turn on lights", "What's the temperature?"],
            )
        nav_room = _detect_room(low_full, rooms)
        if nav_room and _detect_action(low_full) is None:
            return AssistantCommandResponse(
                reply=f"Switching view to {nav_room.name}.",
                intent="navigate",
                navigate_tab="home",
                select_room_id=nav_room.id,
                suggestions=[f"Turn on {nav_room.name} lights", f"Turn off {nav_room.name}"],
            )

    # 3. Scene Activation
    for scene in scenes:
        sname = scene.name.lower()
        if sname in low_full or (
            re.search(r"\b(activate|run|apply|start|scene|mode)\b", low_full)
            and any(w in low_full for w in sname.split() if len(w) > 2)
        ):
            await execute_scene(db, scene.id)
            return AssistantCommandResponse(
                reply=f"Got it. Activated the {scene.name} scene.",
                intent="scene",
                executed=[f"Scene: {scene.name}"],
                suggestions=["Which devices are on?", "Turn off everything"],
            )

    # 4. Compound Device & Room Control Clauses
    clauses = [c.strip() for c in re.split(r"\s*(?:,?\s+and\s+|,?\s+then\s+|;)\s*", cleaned, flags=re.IGNORECASE) if c.strip()]
    last_action = _detect_action(cleaned)
    all_executed: list[str] = []
    chosen_room_id: int | None = None

    for clause in clauses:
        action = _detect_action(clause)
        if action is None:
            action = last_action
        else:
            last_action = action

        if action is None:
            continue

        room = _detect_room(clause, rooms)
        kind = _detect_kind(clause)
        is_global_scope = bool(re.search(r"\b(everything|everywhere|whole office|entire office|all rooms|all relays|all devices)\b", clause.lower()))

        # Match specific channel ("ch 1", "channel 2", "relay 3")
        ch_match = re.search(r"\b(?:ch|channel|relay)\s*(\d+)\b", clause.lower())
        matched: list[Device] = []

        if ch_match:
            ch_num = int(ch_match.group(1))
            matched = [d for d in all_devices if d.channel == ch_num and (room is None or d.room_id == room.id)]

        if not matched:
            # Direct device name match
            cl_low = clause.lower()
            for d in all_devices:
                if room and d.room_id != room.id:
                    continue
                d_tokens = [t for t in re.split(r"\s+", d.name.lower()) if len(t) >= 3]
                if d.name.lower() in cl_low or (len(d_tokens) >= 2 and all(t in cl_low for t in d_tokens)):
                    matched.append(d)

        if not matched:
            scoped_devices = all_devices
            if room is not None:
                scoped_devices = [d for d in all_devices if d.room_id == room.id]
                chosen_room_id = room.id
            elif not is_global_scope and payload.current_room_id is not None and not re.search(r"\ball\b", clause.lower()):
                scoped_devices = [d for d in all_devices if d.room_id == payload.current_room_id]

            if kind:
                matched = [d for d in scoped_devices if d.kind == kind]
            elif room is not None or is_global_scope:
                matched = list(scoped_devices)

        if matched:
            res = await _dispatch_devices(matched, action, all_devices, db, room_lookup)
            all_executed.extend(res)

    if all_executed:
        db.add(Activity(message=f"Assistant: {'; '.join(all_executed[:4])}", category="assistant"))
        await db.commit()
        summary = ", ".join(all_executed[:4])
        if len(all_executed) > 4:
            summary += f", and {len(all_executed) - 4} more"
        return AssistantCommandResponse(
            reply=f"Done. {summary}.",
            intent="device_control",
            executed=all_executed,
            select_room_id=chosen_room_id,
            suggestions=["Which devices are on?", "What's the temperature?"],
        )

    return AssistantCommandResponse(
        reply=f"I heard \"{raw_text}\", but I couldn't match a room, device, or scene. Try 'Turn on Hall lights' or 'Switch off Conference Room AC'.",
        intent="chat",
        suggestions=["Turn on Conference Room lights", "Switch off Hall AC", "What's the temperature?"],
    )
