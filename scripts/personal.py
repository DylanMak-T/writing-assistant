"""Local-only workspace launcher. Credentials stay in a private ignored directory."""
import argparse
import json
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import sys

from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
sys.path.insert(0, str(BACKEND))
from app.access import Access, digest
from app.config import Settings
from app.main import create_app


def prepare(directory):
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    path = directory / ".env"
    if path.is_symlink():
        raise ValueError("拒绝读取非本地配置。")
    if not path.exists():
        if (directory/"outline.db").exists():
            raise ValueError("本地数据库缺少配套配置，请从同一次备份恢复。")
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(f"OWNER_ID={secrets.token_hex(32)}\n")
            f.write(f"LOGIN_CODE={secrets.token_urlsafe(24)}\n")
            f.write(f"PROXY_SHARED_SECRET={secrets.token_hex(32)}\n")
    if os.name == "posix" and path.stat().st_mode & 0o077:
        raise ValueError("请将工作台配置权限设为仅当前用户可读。")
    cfg = dotenv_values(path, interpolate=False)
    if len(cfg.get("LOGIN_CODE") or "") < 24:
        raise ValueError("登录配置不完整。")
    return cfg


def access_for(cfg):
    return Access(cfg["OWNER_ID"], digest(cfg["LOGIN_CODE"]), cfg["PROXY_SHARED_SECRET"])


def make_app(directory, cfg):
    # Start offline. Only an authenticated session can supply a temporary key.
    return create_app(Settings(directory/"outline.db", "", "", False, ""), access=access_for(cfg))


def web_environment(cfg, api_port, web_port):
    allowed = ("PATH", "HOME", "USER", "TMPDIR", "LANG", "TERM", "SHELL", "LC_ALL", "SYSTEMROOT", "TEMP", "TMP", "USERPROFILE", "APPDATA", "LOCALAPPDATA")
    return {**{k: os.environ[k] for k in allowed if k in os.environ},
            "NEXT_TELEMETRY_DISABLED": "1", "FRONTEND_ORIGIN": f"http://127.0.0.1:{web_port}", "BACKEND_URL": f"http://127.0.0.1:{api_port}",
            "PROXY_SHARED_SECRET": cfg["PROXY_SHARED_SECRET"]}


def run():
    os.umask(0o077)
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=("api", "web", "login", "schema", "init"))
    parser.add_argument("--preview", action="store_true", help="use the separate sample workspace")
    parser.add_argument("--dev", action="store_true")
    parser.add_argument("--api-port", type=int, default=8100)
    parser.add_argument("--web-port", type=int, default=3100)
    args = parser.parse_args()
    directory = ROOT/"data"/("preview" if args.preview else "workspace")
    cfg = prepare(directory)
    access_for(cfg)
    if args.action == "api":
        import uvicorn
        uvicorn.run(make_app(directory, cfg), host="127.0.0.1", port=args.api_port,
                    access_log=False, proxy_headers=False, log_level="warning")
    elif args.action == "web":
        os.chdir(ROOT/"frontend")
        node = shutil.which("node")
        if not node:
            sys.exit("找不到 Node.js，未启动工作台。")
        os.execve(node, [node, "node_modules/next/dist/bin/next", "dev" if args.dev else "start", "--hostname",
                        "127.0.0.1", "--port", str(args.web_port)], web_environment(cfg, args.api_port, args.web_port))
    elif args.action == "login":
        import httpx
        url = f"http://127.0.0.1:{args.web_port}"
        with httpx.Client(trust_env=False, timeout=10) as client:
            res = client.get(url + "/api/v1/auth/me")
            if res.status_code != 200 or res.json().get("authenticated") is not False:
                sys.exit("工作台尚未启动，请先启动正确的本机服务。")
        import webbrowser
        if sys.platform == "darwin":
            subprocess.run(["/usr/bin/pbcopy"], input=cfg["LOGIN_CODE"].encode(), check=True)
            print("已复制本机登录码。登录后请清空剪贴板。")
        else:
            print(f"请在 {directory / '.env'} 里复制 LOGIN_CODE 等号右边的内容，在本机登录。")
        webbrowser.open(url + "/login")
    elif args.action == "schema":
        dest = ROOT / "docs/openapi.json"
        dest.parent.mkdir(parents=True, exist_ok=True)
        spec = make_app(directory, cfg).openapi()
        dest.write_text(json.dumps(spec, ensure_ascii=False, indent=2)+"\n")
        print(f"{len(spec['paths'])} 条路径，共 {sum(len(item) for item in spec['paths'].values())} 项操作。")


if __name__ == "__main__":
    run()
