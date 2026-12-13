#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
if [ -f "$ROOT/data/host-device-agent/agent.pid" ]; then
  kill "$(cat "$ROOT/data/host-device-agent/agent.pid")" 2>/dev/null || true
  rm -f "$ROOT/data/host-device-agent/agent.pid"
  echo "host ADB agent stopped"
else
  echo "host ADB agent not running"
fi
