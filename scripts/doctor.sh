#!/usr/bin/env bash
# Pre-acceptance environment doctor: platform, SUT, devices, ports.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
echo "== Docker =="
docker info --format 'Server {{.ServerVersion}}' 2>/dev/null || echo "Docker daemon unavailable"
echo
echo "== Platform health =="
for pair in "core:8080:/actuator/health" "ui-execution:8081:/actuator/health" \
            "api-execution:8084:/actuator/health" "device-agent:8090:/agent/health" \
            "web-agent:8091:/agent/health" "ai-runtime:8095:/runtime/health" \
            "web:5173:/" "web-demo:18090:/"; do
  name="${pair%%:*}"; rest="${pair#*:}"; port="${rest%%:*}"; path="${rest#*:}"
  if curl -fsS --max-time 2 "http://127.0.0.1:$port$path" >/dev/null 2>&1; then
    echo "  UP    $name (:${port})"
  else
    echo "  DOWN  $name (:${port})"
  fi
done
echo
echo "== Host ADB agent =="
curl -fsS --max-time 2 http://127.0.0.1:8092/ 2>/dev/null | head -c 300 || echo "not running (expected if no Android device)"
echo
echo
echo "== Android devices =="
ADB="$ROOT/tools/platform-tools/adb"
if [ -x "$ADB" ]; then "$ADB" devices -l; else echo "adb not bundled"; fi
echo
echo "== iOS port =="
echo "WDA driver is interface-compatible; real-device validation is intentionally deferred."
echo
echo "== Common fixes =="
echo "  start stack         ./scripts/stack-up.sh"
echo "  seed demo           ./scripts/seed-demo.sh"
echo "  seed acceptance     ./scripts/seed-acceptance.sh"
echo "  start Android agent ./scripts/host-device-agent.sh"
echo "  UI 8081 error       ./scripts/stack-status.sh; Settings -> client service address -> restore defaults"
