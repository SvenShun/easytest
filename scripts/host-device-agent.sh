#!/usr/bin/env bash
# Run a real-device ADB agent on the host. Needed because Docker Desktop cannot
# see USB devices. The agent registers to Dockerized ui-execution and advertises
# a callback URL reachable from the container (host.docker.internal).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
if ! command -v adb >/dev/null 2>&1; then
  echo "adb 未安装。macOS: brew install android-platform-tools" >&2
  exit 1
fi
echo "ADB devices:"
adb devices -l
if [ ! -f device-agent/target/device-agent-1.0.0.jar ]; then
  echo "building device-agent..."
  ./scripts/mvn.sh -q -pl device-agent -DskipTests package
fi
mkdir -p data/host-device-agent
if [ -f data/host-device-agent/agent.pid ]; then
  kill "$(cat data/host-device-agent/agent.pid)" 2>/dev/null || true
fi
EASYTEST_AGENT_NAME="${EASYTEST_AGENT_NAME:-host-adb-agent}" \
EASYTEST_AGENT_HOST="host.docker.internal" \
EASYTEST_AGENT_BASE_URL="http://host.docker.internal:8092" \
EASYTEST_AGENT_PUBLIC_BASE_URL="http://127.0.0.1:8092" \
EASYTEST_UIEXEC_URL="http://127.0.0.1:8081" \
EASYTEST_RUNTIME_URL="http://127.0.0.1:8095" \
EASYTEST_AGENT_MODE="adb" \
EASYTEST_AGENT_ADB="adb" \
EASYTEST_AGENT_TOKEN="${EASYTEST_AGENT_TOKEN:-change-me-agent-token}" \
EASYTEST_AGENT_DATA_DIR="$ROOT/data/host-device-agent" \
SERVER_PORT=8092 \
nohup java -jar device-agent/target/device-agent-1.0.0.jar \
  >data/host-device-agent/agent.log 2>&1 &
echo $! > data/host-device-agent/agent.pid
sleep 4
echo "host ADB agent: http://127.0.0.1:8092/"
echo "log: data/host-device-agent/agent.log"
curl -fsS http://127.0.0.1:8092/ >/dev/null 2>&1 && echo "agent root: UP" || echo "agent not ready yet; check log"
