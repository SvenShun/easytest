#!/usr/bin/env bash
# Repeatable platform acceptance smoke: API + Web UI + optional real Android UI.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CORE="${EASYTEST_BASE_URL:-http://127.0.0.1:8080}"
UIEXEC="${EASYTEST_UIEXEC_URL:-http://127.0.0.1:8081}"
"$ROOT/scripts/seed-demo.sh" >/dev/null
python3 - "$CORE" "$UIEXEC" <<'PY'
import json, sys, time, urllib.request, urllib.error
core, uiexec = sys.argv[1].rstrip('/'), sys.argv[2].rstrip('/')
def call(method, url, body=None, token=None):
    data = json.dumps(body).encode() if body is not None else None
    headers = {'Content-Type': 'application/json'} if body is not None else {}
    if token: headers['Authorization'] = 'Bearer ' + token
    try:
        with urllib.request.urlopen(urllib.request.Request(url, data=data, headers=headers, method=method), timeout=60) as r:
            raw = r.read(); return r.status, json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b'null')
status, login = call('POST', core + '/api/v1/auth/login', {'username': 'admin', 'password': 'admin123'})
if status != 200: raise SystemExit('login failed: %s' % login)
token = login['token']
plans = call('GET', core + '/api/v1/plans?page=1&size=100', token=token)[1]['items']
by_name = {p['name']: p for p in plans}
devices = call('GET', uiexec + '/api/v1/ui-execution/devices', token=token)[1]['items']
android = [d for d in devices if d.get('platform') == 'android' and d.get('status') != 'OFFLINE']
web = next((d for d in devices if d.get('platform') == 'web' and d.get('status') != 'OFFLINE'), None)

def run_plan(name, target=None):
    plan = by_name.get(name)
    if not plan: return None
    body = {'timeoutSec': 120, 'stepTimeoutSec': 45}
    if target: body['targetDeviceId'] = target['deviceId']
    st, run = call('POST', core + '/api/v1/plans/' + plan['id'] + '/trigger', body, token)
    if st != 200: return ('TRIGGER_FAILED', str(run))
    for _ in range(120):
        st, detail = call('GET', core + '/api/v1/plan-runs/' + run['runId'], token=token)
        status = detail.get('run', {}).get('status')
        if status in ('COMPLETED', 'FAILED', 'TIMEOUT', 'CANCELLED'):
            return status, detail
        time.sleep(1)
    return 'TIMEOUT', None

results = []
api = run_plan('Demo API Smoke')
results.append(('API Smoke', api[0] if api else 'MISSING'))
if api and api[1]:
    item = next((i for i in api[1]['items'] if i.get('taskId')), None)
    if item:
        st, _ = call('GET', core + '/api/v1/api-execution-proxy/tasks/' + item['taskId'] + '/report', token=token)
        results.append(('API Report', 'PASS' if st == 200 else 'HTTP %s' % st))
web_result = run_plan('Demo Web Smoke', web) if web else None
results.append(('Web UI Smoke', web_result[0] if web_result else 'NO_WEB_DEVICE'))
if android:
    app = run_plan('Acceptance App UI Smoke', android[0])
    results.append(('Android UI Smoke', app[0] if app else 'PLAN_MISSING'))
else:
    results.append(('Android UI Smoke', 'NO_ANDROID_DEVICE'))
bad = [name for name, result in results if result not in ('COMPLETED', 'PASS', 'PLAN_MISSING', 'NO_ANDROID_DEVICE')]
for name, result in results:
    print('%-20s %s' % (name, result))
if bad: raise SystemExit('acceptance failures: ' + ', '.join(bad))
print('acceptance smoke passed')
PY
