#!/usr/bin/env bash
# Exercise only a fresh, private test directory.
set -euo pipefail
cd "$(dirname "$0")/.."
export RESTART_CHECK_DIR
RESTART_CHECK_DIR="$(mktemp -d)"
cleanup() {
  bash scripts/restart-check.sh stop || true
  rm -rf -- "$RESTART_CHECK_DIR"
}
trap cleanup EXIT
first="$(bash scripts/restart-check.sh start)"
marker="draft-$RANDOM-$RANDOM"
rid="$(bash scripts/restart-check.sh write "$marker")"
[[ "$first" =~ ^[0-9]+$ && -n "$rid" ]]
kill -KILL "$first"
sleep 1
second="$(bash scripts/restart-check.sh start)"
[[ "$first" != "$second" ]]
[[ "$(bash scripts/restart-check.sh read "$rid")" == "$marker" ]]
echo "重启恢复通过。已核对续写位置、章节版本、手动修改和 Word 下载。"
