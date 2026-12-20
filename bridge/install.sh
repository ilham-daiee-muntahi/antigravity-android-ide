#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEST_DIR="$HOME/.local/share/antigravity-ide-bridge"
BIN_DIR="$HOME/.local/bin"
LAUNCHER="$BIN_DIR/agy-ide-bridge"

mkdir -p "$DEST_DIR" "$BIN_DIR"

cp "$SRC_DIR/ws.mjs" "$DEST_DIR/"
cp "$SRC_DIR/pty_helper.py" "$DEST_DIR/"
cp "$SRC_DIR/git.mjs" "$DEST_DIR/"
cp "$SRC_DIR/agy_cli.mjs" "$DEST_DIR/"
cp "$SRC_DIR/acp.mjs" "$DEST_DIR/"
cp "$SRC_DIR/automations.mjs" "$DEST_DIR/"
cp "$SRC_DIR/search.mjs" "$DEST_DIR/"
cp "$SRC_DIR/problems.mjs" "$DEST_DIR/"
cp "$SRC_DIR/server.mjs" "$DEST_DIR/"
chmod 755 "$DEST_DIR/pty_helper.py"

cat > "$LAUNCHER" <<'EOF'
#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

STATE_DIR="$HOME/.local/share/antigravity-ide-bridge"
NODE_BIN="/data/data/com.termux/files/usr/bin/node"
SERVER="$STATE_DIR/server.mjs"
LOG_FILE="$STATE_DIR/bridge.log"
TOKEN_FILE="$STATE_DIR/bridge.token"
PID_FILE="$STATE_DIR/bridge.pid"

PORT="4490"
TOKEN=""
RESTART="0"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --port)
      PORT="$2"
      shift 2
      ;;
    --token)
      TOKEN="$2"
      shift 2
      ;;
    --restart)
      RESTART="1"
      shift
      ;;
    *)
      shift
      ;;
  esac
done

mkdir -p "$STATE_DIR"

if [[ -z "$TOKEN" && -f "$TOKEN_FILE" ]]; then
  TOKEN="$(cat "$TOKEN_FILE" 2>/dev/null || true)"
fi
if [[ -n "$TOKEN" ]]; then
  printf "%s" "$TOKEN" > "$TOKEN_FILE"
fi

is_healthy() {
  /data/data/com.termux/files/usr/bin/curl -fsS --max-time 1 "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1
}

if [[ "$RESTART" == "1" && -f "$PID_FILE" ]]; then
  OLD_PID="$(cat "$PID_FILE" 2>/dev/null || true)"
  if [[ -n "$OLD_PID" ]]; then
    kill "$OLD_PID" >/dev/null 2>&1 || true
    sleep 0.4
  fi
fi

if is_healthy && [[ "$RESTART" != "1" ]]; then
  echo "agy-ide-bridge already running on 127.0.0.1:${PORT}"
  exit 0
fi

export PATH="/data/data/com.termux/files/home/.local/bin:/data/data/com.termux/files/usr/bin:$PATH"
nohup "$NODE_BIN" "$SERVER" --port "$PORT" --token "$TOKEN" >> "$LOG_FILE" 2>&1 </dev/null &
NEW_PID=$!
echo "$NEW_PID" > "$PID_FILE"

for _ in 1 2 3 4 5 6 7 8 9 10; do
  if is_healthy; then
    echo "agy-ide-bridge started (pid=$NEW_PID, port=$PORT)"
    exit 0
  fi
  sleep 0.25
done

echo "agy-ide-bridge failed to become healthy; check $LOG_FILE" >&2
tail -n 20 "$LOG_FILE" >&2 || true
exit 1
EOF

chmod 755 "$LAUNCHER"
echo "Installed bridge to $DEST_DIR"
echo "Installed launcher to $LAUNCHER"
