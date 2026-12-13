#!/usr/bin/env bash
# Seed the Docker demo: sync engineering methods and create IoT API scenarios.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BASE="${EASYTEST_BASE_URL:-http://127.0.0.1:8080}"
python3 - "$BASE" <<'PY'
import json, sys, urllib.request, urllib.error, urllib.parse
base = sys.argv[1].rstrip('/')
def call(method, path, body=None, token=None):
    data = json.dumps(body).encode() if body is not None else None
    headers = {'Content-Type': 'application/json'} if body is not None else {}
    if token: headers['Authorization'] = 'Bearer ' + token
    try:
        with urllib.request.urlopen(urllib.request.Request(base + path, data=data, headers=headers, method=method), timeout=30) as r:
            raw = r.read(); return r.status, json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b'null')
status, login = call('POST', '/api/v1/auth/login', {'username': 'tester', 'password': 'test123'})
if status != 200: raise SystemExit('login failed: ' + str(login))
token = login['token']
status, sync = call('POST', '/api/v1/engineering-methods/sync', {}, token)
print('engineering sync', status, sync)
scenarios = {
    'IoT Docker single login': ('com.easytest.iot.flow.IotFlows#loginContract', {'username': 'tester', 'password': 'secret'}),
    'IoT Docker mysql seed': ('com.easytest.iot.flow.IotFlows#mysqlSeed', {'homeId': 'h-docker', 'ownerId': 'u-local'}),
    'IoT Docker e2e': ('com.easytest.iot.flow.IotFlows#bindAndControl', {'username': 'tester', 'password': 'secret', 'homeId': 'h-docker', 'deviceId': 'dev-docker'}),
}
for name, (path, inputs) in scenarios.items():
    status, existing = call('GET', '/api/v1/api-scenarios?keyword=' + urllib.parse.quote(name), token=token)
    if status == 200 and existing.get('items'):
        print('scenario exists', name); continue
    step = {'name': name, 'type': 'component', 'methodPath': path, 'inputs': inputs}
    yaml = 'name: ' + name + '\nsteps:\n  - name: ' + name + '\n    type: component\n    methodPath: ' + path + '\n    inputs:\n'
    for key, value in inputs.items():
        yaml += '      ' + key + ': ' + str(value) + '\n'
    status, created = call('POST', '/api/v1/api-scenarios', {'name': name, 'yaml': yaml, 'enabled': True}, token)
    print('scenario', name, status)

def find(path, keyword):
    status, data = call('GET', path + '?keyword=' + urllib.parse.quote(keyword) + '&page=1&size=100', token=token)
    if status != 200: return None
    return next((x for x in data.get('items', []) if x.get('name') == keyword or x.get('title') == keyword), None)

# API environment/cases/plan
env = find('/api/v1/api-environments', 'IoT Docker Gateway')
if env is None:
    status, env = call('POST', '/api/v1/api-environments', {
        'name': 'IoT Docker Gateway', 'baseUrl': 'http://iot-gateway:18080',
        'headers': {}, 'variables': {}, 'auth': {'type': 'NONE'}, 'enabled': True}, token)
    print('environment', status)
api_cases = []
for name, method, path, body, assertions in [
    ('IoT 登录接口', 'POST', '/api/auth/login',
     '{"username":"tester","password":"secret"}',
     [{'type': 'STATUS_CODE', 'operator': 'EQ', 'expected': '200'},
      {'type': 'JSON_PATH', 'path': '$.token', 'operator': 'CONTAINS', 'expected': 'token'}]),
    ('IoT 设备绑定接口', 'POST', '/api/device/bind',
     '{"homeId":"h-docker","deviceId":"dev-docker"}',
     [{'type': 'STATUS_CODE', 'operator': 'EQ', 'expected': '200'},
      {'type': 'JSON_PATH', 'path': '$.ok', 'operator': 'EQ', 'expected': 'true'}]),
]:
    item = find('/api/v1/api-cases', name)
    if item is None:
        status, item = call('POST', '/api/v1/api-cases', {
            'name': name, 'method': method, 'path': path,
            'headers': {'Content-Type': 'application/json'}, 'body': body,
            'assertions': assertions, 'dataset': [], 'timeoutSec': 20, 'enabled': True}, token)
        print('api case', name, status)
    api_cases.append(item['id'])
api_plan = find('/api/v1/plans', 'Demo API Smoke')
if api_plan is None and env:
    status, api_plan = call('POST', '/api/v1/plans', {
        'name': 'Demo API Smoke', 'description': 'IoT gateway API smoke',
        'environmentId': env['id']}, token)
    if status == 200:
        call('POST', '/api/v1/plans/' + api_plan['id'] + '/cases', {'apiCaseIds': api_cases}, token)
    print('api plan', status)

# UI requirement/case/plan
requirement = find('/api/v1/requirements', 'IoT 智能家居验收')
if requirement is None:
    status, requirement = call('POST', '/api/v1/requirements', {
        'title': 'IoT 智能家居验收', 'description': 'Docker demo 的接口与 Web UI 验收'}, token)
    print('requirement', status)
ui_case = find('/api/v1/cases', 'Docker Web 登录冒烟')
if ui_case is None:
    steps = [
        {'seq': 1, 'stepType': 'LAUNCH', 'value': 'http://web-demo/', 'timeoutMs': 15000},
        {'seq': 2, 'stepType': 'INPUT', 'selectorType': 'ID', 'selector': 'username', 'value': 'tester', 'timeoutMs': 10000},
        {'seq': 3, 'stepType': 'CLICK', 'selectorType': 'TEXT', 'selector': '登录', 'timeoutMs': 10000},
        {'seq': 4, 'stepType': 'ASSERT_TEXT', 'selectorType': 'TEXT', 'selector': '登录成功', 'assertValue': '登录成功', 'timeoutMs': 10000},
    ]
    status, ui_case = call('POST', '/api/v1/cases', {
        'title': 'Docker Web 登录冒烟', 'given': '打开 Web Demo', 'when': '输入用户名并登录',
        'then': '显示登录成功', 'requirementId': requirement['id'] if requirement else None,
        'executionMode': 'STEPS', 'steps': steps, 'source': 'MANUAL'}, token)
    print('web case', status)
    if status == 200:
        call('POST', '/api/v1/cases/' + ui_case['id'] + '/review', {'action': 'SUBMIT'}, token)
        call('POST', '/api/v1/cases/' + ui_case['id'] + '/review', {'action': 'APPROVE'}, token)
web_plan = find('/api/v1/plans', 'Demo Web Smoke')
if web_plan is None and ui_case:
    status, web_plan = call('POST', '/api/v1/plans', {
        'name': 'Demo Web Smoke', 'description': 'Web UI 登录冒烟'}, token)
    if status == 200:
        call('POST', '/api/v1/plans/' + web_plan['id'] + '/cases', {'caseIds': [ui_case['id']]}, token)
    print('web plan', status)
print('seed complete: api plan=%s web plan=%s' % (
    api_plan['id'] if api_plan else '-', web_plan['id'] if web_plan else '-'))
PY
