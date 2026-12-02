import random
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from ..database import get_db
from ..models import FamilyMember, Activity
from ..schemas import FamilyMemberCreate, FamilyMemberOut, FamilyMemberUpdate

router = APIRouter(prefix="/api/users", tags=["users"])


def utcnow():
    return datetime.now(timezone.utc)


def _ensure_aware(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


async def _seed_default_admin(db: AsyncSession):
    res = await db.execute(select(FamilyMember))
    if not res.scalars().first():
        admin = FamilyMember(name="Home Owner", role="admin", pin="1234", is_active=True, expires_at=None)
        db.add(admin)
        await db.commit()


@router.get("", response_model=list[FamilyMemberOut])
async def list_members(db: AsyncSession = Depends(get_db)):
    await _seed_default_admin(db)
    res = await db.execute(select(FamilyMember).order_by(FamilyMember.id))
    members = res.scalars().all()
    now = utcnow()
    changed = False
    for m in members:
        exp = _ensure_aware(m.expires_at)
        if exp and exp <= now and m.is_active:
            m.is_active = False
            changed = True
    if changed:
        await db.commit()
    return members


@router.post("", response_model=FamilyMemberOut, status_code=201)
async def create_member(payload: FamilyMemberCreate, db: AsyncSession = Depends(get_db)):
    role = payload.role.lower() if payload.role.lower() in ("admin", "guest") else "guest"
    pin = (payload.pin or "").strip() or f"{random.randint(1000, 9999)}"
    expires_at = None
    if role == "guest" and payload.duration_hours and payload.duration_hours > 0:
        expires_at = utcnow() + timedelta(hours=payload.duration_hours)

    member = FamilyMember(
        name=payload.name.strip(),
        role=role,
        pin=pin,
        is_active=True,
        expires_at=expires_at,
    )
    db.add(member)
    desc = f"Temporary guest ({payload.duration_hours}h)" if expires_at else role.upper()
    db.add(Activity(message=f"Added family member {member.name} ({desc})", category="system"))
    await db.commit()
    await db.refresh(member)
    return member


@router.patch("/{member_id}", response_model=FamilyMemberOut)
async def update_member(member_id: int, payload: FamilyMemberUpdate, db: AsyncSession = Depends(get_db)):
    member = await db.get(FamilyMember, member_id)
    if not member:
        raise HTTPException(404, "Member not found")
    if payload.name is not None:
        member.name = payload.name.strip()
    if payload.role is not None and payload.role.lower() in ("admin", "guest"):
        member.role = payload.role.lower()
        if member.role == "admin":
            member.expires_at = None
    if payload.is_active is not None:
        member.is_active = payload.is_active
    if payload.duration_hours is not None:
        if payload.duration_hours <= 0:
            member.expires_at = None
        else:
            member.expires_at = utcnow() + timedelta(hours=payload.duration_hours)
            member.is_active = True

    await db.commit()
    await db.refresh(member)
    return member


@router.delete("/{member_id}", status_code=204)
async def delete_member(member_id: int, db: AsyncSession = Depends(get_db)):
    member = await db.get(FamilyMember, member_id)
    if not member:
        raise HTTPException(404, "Member not found")
    if member.role == "admin":
        res = await db.execute(select(FamilyMember).where(FamilyMember.role == "admin"))
        admins = res.scalars().all()
        if len(admins) <= 1:
            raise HTTPException(400, "Cannot remove the only admin user")
    await db.delete(member)
    await db.commit()
