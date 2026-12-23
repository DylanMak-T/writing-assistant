"""Run the offline API and web server together, with one local data directory."""
from pathlib import Path
import argparse
import os
import socket
import subprocess
import sys
import time

from personal import prepare

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dev", action="store_true", help="run Next.js with hot reloading")
    args = parser.parse_args()
    os.umask(0o077)
    if not (ROOT / "frontend/node_modules/next/dist/bin/next").is_file():
        sys.exit("请先运行 npm --prefix frontend ci")
    if not args.dev and not (ROOT / "frontend/.next/BUILD_ID").is_file():
        sys.exit("请先运行 npm --prefix frontend run build，或使用 --dev")
    for port in (3100, 8100):
        with socket.socket() as sock:
            try:
                sock.bind(("127.0.0.1", port))
            except OSError:
                sys.exit(f"本机端口 {port} 被占用，未启动工作台。")
    directory = ROOT / "data/workspace"
    prepare(directory)
    print("请打开 http://127.0.0.1:3100/login ，在 data/workspace/.env 中复制 LOGIN_CODE 等号右侧的登录码。", flush=True)
    cmd = [sys.executable, str(Path(__file__).with_name("personal.py"))]
    children = []
    try:
        children.append(subprocess.Popen(cmd + ["api"]))
        children.append(subprocess.Popen(cmd + ["web"] + (["--dev"] if args.dev else [])))
        while all(p.poll() is None for p in children):
            time.sleep(.5)
        sys.exit("服务已退出，请检查上方提示。")
    except KeyboardInterrupt:
        pass
    finally:
        for proc in children:
            if proc.poll() is None:
                proc.terminate()
        for proc in children:
            try:
                proc.wait(timeout=8)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()


if __name__ == "__main__":
    main()
