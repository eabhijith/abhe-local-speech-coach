#!/bin/bash
echo "Stopping Vocalize..."
pkill -f "csm_server.py" 2>/dev/null && echo "  ✅ CSM-1B stopped" || echo "  — CSM not running"
pkill -f "node server.js" 2>/dev/null && echo "  ✅ Coach server stopped" || echo "  — Coach server not running"
echo "Done."
