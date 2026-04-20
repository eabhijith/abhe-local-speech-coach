#!/bin/bash
# ─────────────────────────────────────────────
# Vocalize — Speech Coach Launcher
# Starts: CSM-1B (port 17494) + Node server (port 3000)
# Usage: bash start_coach.sh
# ─────────────────────────────────────────────

BASE="$HOME/Documents/GitHub-public"
CSM_DIR="$BASE/csm"
COACH_DIR="$BASE/abhe-local-speech-coach"
CSM_LOG="$CSM_DIR/csm_server.log"
COACH_LOG="$COACH_DIR/server.log"

echo ""
echo "╔══════════════════════════════════╗"
echo "║      Vocalize Speech Coach       ║"
echo "╚══════════════════════════════════╝"
echo ""

# ── Kill any existing processes on our ports ──
pkill -f "csm_server.py" 2>/dev/null
pkill -f "node server.js" 2>/dev/null
sleep 1

# ── 1. Start CSM-1B TTS server ──
echo "▶ Starting CSM-1B voice model (port 17494)..."
echo "  First run downloads ~2GB — subsequent runs load from cache."
cd "$CSM_DIR" || { echo "✗ CSM directory not found: $CSM_DIR"; exit 1; }
NO_TORCH_COMPILE=1 .venv/bin/python3.12 csm_server.py > "$CSM_LOG" 2>&1 &
CSM_PID=$!
echo "  PID: $CSM_PID  Log: $CSM_LOG"

# ── 2. Wait for CSM to be ready ──
echo "  Waiting for CSM to load (this takes 20-60s)..."
for i in $(seq 1 60); do
    sleep 2
    STATUS=$(curl -s http://127.0.0.1:17494/health 2>/dev/null)
    if echo "$STATUS" | grep -q '"model_loaded":true'; then
        echo "  ✅ CSM-1B ready!"
        break
    fi
    if ! kill -0 $CSM_PID 2>/dev/null; then
        echo "  ✗ CSM crashed. Check log: $CSM_LOG"
        tail -10 "$CSM_LOG"
        echo ""
        echo "  Continuing without CSM (will fall back to macOS say)..."
        CSM_PID=""
        break
    fi
    printf "."
done
echo ""

# ── 3. Start Node coach server ──
echo "▶ Starting coach server (port 3000)..."
cd "$COACH_DIR" || { echo "✗ Coach directory not found: $COACH_DIR"; exit 1; }
node server.js > "$COACH_LOG" 2>&1 &
COACH_PID=$!
echo "  PID: $COACH_PID  Log: $COACH_LOG"

# ── 4. Wait for Node to be ready ──
for i in $(seq 1 10); do
    sleep 1
    if curl -s http://127.0.0.1:3000/ > /dev/null 2>&1; then
        break
    fi
done

echo ""
echo "╔══════════════════════════════════╗"
echo "║  ✅ Vocalize is ready!           ║"
echo "║                                  ║"
echo "║  Open: http://localhost:3000     ║"
echo "║                                  ║"
echo "║  Press Ctrl+C to stop            ║"
echo "╚══════════════════════════════════╝"
echo ""

# ── Status summary ──
CSM_STATUS=$(curl -s http://127.0.0.1:17494/health 2>/dev/null)
if echo "$CSM_STATUS" | grep -q '"model_loaded":true'; then
    echo "  🎙  Voice: CSM-1B (human-quality)"
else
    echo "  🎙  Voice: macOS say (CSM not loaded)"
fi
echo "  🤖  AI:    Gemini 2.5 Flash via zllm"
echo "  🇺🇸  Mode:  American English + German"
echo ""

# ── Cleanup on exit ──
cleanup() {
    echo ""
    echo "Stopping all services..."
    [ -n "$CSM_PID" ] && kill $CSM_PID 2>/dev/null
    [ -n "$COACH_PID" ] && kill $COACH_PID 2>/dev/null
    echo "Done. Goodbye!"
    exit 0
}
trap cleanup SIGINT SIGTERM

wait $COACH_PID
