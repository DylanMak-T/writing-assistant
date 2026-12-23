"""Ephemeral provider credentials scoped to a signed-in local browser session."""
import asyncio
import secrets
from dataclasses import dataclass, replace
from typing import Literal

from fastapi import APIRouter, Request
from pydantic import Field, SecretStr, field_validator

from .config import Settings
from .schemas import Problem, Schema

PROVIDERS = {
    "OpenAI": ("https://api.openai.com/v1", "gpt-4.1-mini"),
    "DeepSeek": ("https://api.deepseek.com", "deepseek-flash"),
}
LIFETIME = 3600


class Connect(Schema):
    provider: Literal["OpenAI", "DeepSeek"]
    key: SecretStr = Field(repr=False)

    @field_validator("key")
    @classmethod
    def valid_key(cls, value):
        raw = value.get_secret_value()
        if not (12 <= len(raw) <= 512 and raw.isascii() and raw.isprintable() and " " not in raw):
            raise ValueError("请检查 API Key 格式")
        return value


class Connection(Schema):
    provider: str
    model: str
    id: str


@dataclass
class Entry:
    info: Connection
    config: Settings
    timer: asyncio.TimerHandle


class Keyring:
    def __init__(self):
        self.entries: dict[str, Entry] = {}

    def clear(self, sid):
        entry = self.entries.pop(sid, None)
        if entry:
            entry.timer.cancel()

    def reset(self):
        for sid in list(self.entries):
            self.clear(sid)

    def status(self, sid):
        entry = self.entries.get(sid)
        return entry.info if entry else None

    def connect(self, sid, payload, settings):
        self.clear(sid)
        base, name = PROVIDERS[payload.provider]
        info = Connection(provider=payload.provider, model=name, id=secrets.token_hex(16))
        def active():
            current = self.status(sid)
            return current is not None and current.id == info.id

        config = replace(settings, active=active, name=name, base=base, approved=True, key=payload.key.get_secret_value(),
                         timeout=40, retries=1, only_samples=(), chapter_sample="")
        timer = asyncio.get_running_loop().call_later(LIFETIME, self.clear, sid)
        self.entries[sid] = Entry(info, config, timer)
        return info

    def resolve(self, sid, body):
        entry = self.entries.get(sid)
        if not entry or entry.info.id != body.connection_id:
            raise Problem("KEY_EXPIRED", "连接已变更或过期，请重新设置 API Key。", 403)
        if not body.approve or body.mode != "real":
            raise Problem("CONSENT_REQUIRED", "请确认本次发送范围及可能产生的费用。", 403)
        return entry.config


def router(settings):
    api = APIRouter(prefix="/model")

    @api.put("/connection")
    async def connect(request: Request, body: Connect) -> Connection:
        return request.app.state.keys.connect(request.state.sid, body, settings)

    @api.delete("/connection", status_code=204)
    async def disconnect(request: Request):
        request.app.state.keys.clear(request.state.sid)

    return api
