#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/../backend"
: "${RESTART_CHECK_DIR:?请运行 bash scripts/check-recovery.sh}"
dir="$RESTART_CHECK_DIR"
export OUTLINE_DATA_DIR="$dir"
export MODEL_API_KEY="" MODEL_APPROVED=false NO_PROXY="127.0.0.1,localhost"
py="$PWD/.venv/bin/python"
base="http://127.0.0.1:18761/api/v1"
case "${1:-}" in
  start)
    "$py" -c 'import socket; s=socket.socket(); s.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1); s.bind(("127.0.0.1",18761))' || { echo '重启检查端口 18761 被占用' >&2; exit 1; }
    nohup "$py" ../scripts/restart_chapters.py serve </dev/null > "$dir/server.log" 2>&1 &
    pid=$!
    echo "$pid" > "$dir/pid"
    for ((i=0; i<150; i++)); do
      kill -0 "$pid" 2>/dev/null || exit 1
      if curl --noproxy '*' -sf --max-time 1 "$base/health" >/dev/null; then echo "$pid"; exit 0; fi
      sleep 0.12
    done
    kill "$pid" 2>/dev/null || true
    echo '服务未能及时就绪' >&2; exit 1
    ;;
  write|read)
    "$py" ../scripts/restart_chapters.py "$1" "$2"
    ;;
  stop)
    if [ -f "$dir/pid" ]; then
      pid="$(cat "$dir/pid")"
      if [[ "$pid" =~ ^[0-9]+$ ]] && ps -p "$pid" -o command= | grep -q 'restart_chapters.py serve'; then
        kill "$pid" 2>/dev/null || true
      fi
    fi
    ;;
  *) exit 2 ;;
esac
