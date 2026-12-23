"""Single-account access for the personal workspace. No public enrolment."""
from dataclasses import dataclass
from hashlib import sha256
import hmac
from ipaddress import ip_address
import re
import secrets
import time

from fastapi import APIRouter, Request, Response
from pydantic import Field
from sqlalchemy import Table, delete, select
from sqlalchemy.dialects.sqlite import insert

from .connections import Connection
from .schemas import Schema, Problem

COOKIE = "writing_session"
LIFETIME = 7 * 24 * 3600


def digest(value: str) -> str:
    return sha256(value.encode()).hexdigest()


@dataclass(frozen=True, repr=False)
class Access:
    owner: str
    code_digest: str
    proxy_secret: str
    secure: bool = False

    def __post_init__(self):
        if not (re.fullmatch(r"[0-9a-f]{64}", self.code_digest) and self.owner
                and re.fullmatch(r"[A-Za-z0-9_-]{32,128}", self.proxy_secret)):
            raise ValueError("工作台配置不完整。")

    def authorize(self, request: Request):
        if request.url.path == "/api/v1/health":
            return
        supplied = request.headers.get("x-proxy-secret", "")
        if not hmac.compare_digest(supplied.encode(), self.proxy_secret.encode()):
            raise Problem("ORIGIN_DENIED", "请从工作台访问。", 403)
        # Only trust the client address after authenticating the application proxy.
        try:
            source = str(ip_address(request.headers.get("x-client-ip", "")))
        except ValueError:
            source = request.client.host if request.client else "local"
        request.state.source = digest(source)
        raw = request.cookies.get(COOKIE, "")
        request.state.sid = ""
        request.state.owner = None
        if re.fullmatch(r"[0-9a-f]{64}", raw):
            sid = self.identifier(raw)
            if request.app.state.store.sessions.valid(self.owner, sid):
                request.state.owner = self.owner
                request.state.sid = sid
        if not request.state.owner and request.url.path not in (
                "/api/v1/auth/login", "/api/v1/auth/me", "/api/v1/auth/logout"):
            raise Problem("LOGIN_REQUIRED", "请先登录个人工作台。", 401)

    def identifier(self, raw):
        return hmac.new(self.code_digest.encode(), raw.encode(), sha256).hexdigest()


class SessionStore:
    def __init__(self, store, metadata, db):
        self.store = store
        self.table = Table("personal_sessions", metadata, autoload_with=db)
        self.attempts = Table("login_attempts", metadata, autoload_with=db)

    def valid(self, owner, sid):
        t = self.table
        with self.store.engine.connect() as db:
            return db.execute(select(t.c.digest).where(t.c.digest == sid, t.c.owner_id == owner,
                t.c.expires_at > int(time.time()))).first() is not None

    def login(self, access, source, code, prior):
        current = int(time.time())
        a, t = self.attempts, self.table
        with self.store.chapters.writing() as db:
            db.execute(delete(a).where(a.c.start <= current - 60))
            db.execute(delete(t).where(t.c.expires_at <= current))
            failures = db.execute(select(a.c.failures).where(a.c.source == source)).scalar() or 0
            if failures >= 6:
                raise Problem("TRY_LATER", "尝试过于频繁，请一分钟后再试。", 429)
            if not hmac.compare_digest(digest(code), access.code_digest):
                db.execute(insert(a).values(source=source, start=current, failures=1)
                           .on_conflict_do_update(index_elements=["source"],
                                                  set_={"failures": a.c.failures+1}))
                return None  # Commit the failed attempt before returning a 401.
            db.execute(delete(a).where(a.c.source == source))
            if prior:
                db.execute(delete(t).where(t.c.digest == prior, t.c.owner_id == access.owner))
            raw = secrets.token_hex(32)
            db.execute(t.insert().values(digest=access.identifier(raw), owner_id=access.owner,
                                         expires_at=current+LIFETIME))
        return raw

    def logout(self, owner, sid, everywhere):
        t = self.table
        query = delete(t).where(t.c.owner_id == owner)
        if not everywhere:
            query = query.where(t.c.digest == sid)
        with self.store.engine.begin() as db:
            db.execute(query)


class Login(Schema):
    code: str = Field(min_length=1, max_length=128, repr=False)


class Logout(Schema):
    all: bool = Field(default=False, strict=True)


class State(Schema):
    authenticated: bool


class CurrentSession(State):
    trial_report_id: str | None = None
    connection: Connection | None = None


def router(access):
    api = APIRouter(prefix="/auth")

    @api.post("/login")
    async def login(request: Request, response: Response, body: Login) -> State:
        raw = request.app.state.store.sessions.login(access, request.state.source,
                                                     body.code, request.state.sid)
        if not raw:
            raise Problem("LOGIN_FAILED", "登录码无效，请在本机重新领取。", 401)
        request.app.state.keys.clear(request.state.sid)
        response.set_cookie(COOKIE, raw, max_age=LIFETIME, httponly=True,
                            secure=access.secure, samesite="strict", path="/api/v1")
        return State(authenticated=True)

    @api.get("/me", response_model_exclude_unset=True)
    async def me(request: Request) -> CurrentSession:
        trial = request.app.state.trial
        info = request.app.state.keys.status(request.state.sid)
        return CurrentSession(**({"connection": info} if info else {}), authenticated=bool(request.state.owner),
            trial_report_id=trial.report_id if trial and request.state.owner else None)

    @api.post("/logout")
    async def logout(request: Request, response: Response, body: Logout) -> State:
        if request.state.owner:
            request.app.state.store.sessions.logout(request.state.owner, request.state.sid, body.all)
            if body.all:
                request.app.state.keys.reset()
            else:
                request.app.state.keys.clear(request.state.sid)
        response.delete_cookie(COOKIE, path="/api/v1", secure=access.secure,
                               httponly=True, samesite="strict")
        return State(authenticated=False)

    return api
