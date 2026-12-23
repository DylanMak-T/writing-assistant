from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlsplit
import os
import re

from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[1]


@dataclass(frozen=True)
class Settings:
    db: Path
    name: str
    base: str
    approved: bool
    key: str = field(repr=False)
    timeout: float = 30
    max_tokens: int = 2400
    temperature: float = 0.2
    retries: int = 1
    only_samples: tuple[str, ...] = ()
    chapter_sample: str = ""
    json_output: bool = False
    active: Callable[[], bool] | None = field(default=None, repr=False)

    @property
    def enabled(self) -> bool:
        return self.approved and bool(self.key)

    @classmethod
    def load(cls):
        defaults = dotenv_values(ROOT / ".env.example", interpolate=False)
        local = dotenv_values(ROOT / ".env", interpolate=False)
        cfg = {k: (os.environ.get(k, local.get(k, v)) or "").strip() for k, v in defaults.items()}
        # Enabling a service is an explicit local action. A browser cannot choose a URL.
        try:
            url = urlsplit(cfg["MODEL_BASE_URL"])
        except ValueError:
            url = urlsplit("")
        approved = (cfg["MODEL_APPROVED"].lower() == "true" and bool(re.fullmatch(r"[\w./:-]{1,100}", cfg["MODEL_NAME"]))
                    and url.scheme == "https" and bool(url.hostname) and not url.username
                    and not url.password and not url.query and not url.fragment
                    and not cfg["MODEL_BASE_URL"].endswith("/")
                    and not (url.hostname.rstrip(".") == "invalid"
                             or url.hostname.rstrip(".").endswith(".invalid")))
        return cls(
            db=Path(os.environ.get("OUTLINE_DATA_DIR", str(ROOT.parent / "data"))) / "outline.db",
            name=cfg["MODEL_NAME"], base=cfg["MODEL_BASE_URL"],
            approved=approved, key=cfg["MODEL_API_KEY"],
            timeout=min(60, max(1, float(cfg["MODEL_TIMEOUT"]))),
            max_tokens=min(2400, max(1, int(cfg["MODEL_MAX_TOKENS"]))),
            temperature=min(1, max(0, float(cfg["MODEL_TEMPERATURE"]))),
            retries=min(1, max(0, int(cfg["MODEL_RETRIES"]))),
        )
