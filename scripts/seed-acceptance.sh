#!/usr/bin/env bash
# Seed a complete, reproducible acceptance dataset for API / Web UI / Android UI.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BASE="${EASYTEST_BASE_URL:-http://127.0.0.1:8080}"
python3 - "$BASE" <<'PY'
import json, sys, urllib.request, urllib.error, urllib.parse
base=sys.argv[1].rstrip('/')
def call(method,path,body=None,token=None):
    data=json.dumps(body).encode() if body is not None else None
    headers={'Content-Type':'application/json'} if body is not None else {}
    if token: headers['Authorization']='Bearer '+token
    try:
        with urllib.request.urlopen(urllib.request.Request(base+path,data=data,headers=headers,method=method),timeout=60) as r:
            raw=r.read(); return r.status,(json.loads(raw) if raw else None)
    except urllib.error.HTTPError as e: return e.code,json.loads(e.read() or b'null')
def find(path,keyword):
    st,data=call('GET',path+('?keyword='+urllib.parse.quote(keyword)+'&page=1&size=100' if '?' not in path else '&keyword='+urllib.parse.quote(keyword)),token=token)
    if st!=200: return None
    return next((x for x in data.get('items',[]) if x.get('name')==keyword or x.get('title')==keyword),None)
def ensure(path,keyword,body):
    item=find(path,keyword)
    if item: return item
    st,created=call('POST',path,body,token)
    if st!=200: raise RuntimeError(f'create {keyword}: {st} {created}')
    return created
st,login=call('POST','/api/v1/auth/login',{'username':'admin','password':'admin123'})
if st!=200: raise SystemExit('login failed')
token=login['token']
# environment
env=ensure('/api/v1/api-environments','IoT Docker Gateway',{
    'name':'IoT Docker Gateway','baseUrl':'http://iot-gateway:18080','headers':{},'variables':{},
    'auth':{'type':'NONE'},'enabled':True})
# requirement
req=ensure('/api/v1/requirements','IoT 智能家居验收',{
    'title':'IoT 智能家居验收','description':'API/Web/Android 验收演示需求'})
# API cases
api_cases={}
for name,body in {
    'IoT 登录接口':{'method':'POST','path':'/api/auth/login','headers':{'Content-Type':'application/json'},
        'body':'{"username":"tester","password":"secret"}',
        'assertions':[{'type':'STATUS_CODE','operator':'EQ','expected':'200'},
                      {'type':'JSON_PATH','path':'$.token','operator':'CONTAINS','expected':'token'}]},
    'IoT 设备绑定接口':{'method':'POST','path':'/api/device/bind','headers':{'Content-Type':'application/json'},
        'body':'{"homeId":"h-acceptance","deviceId":"dev-acceptance"}',
        'assertions':[{'type':'STATUS_CODE','operator':'EQ','expected':'200'},
                      {'type':'JSON_PATH','path':'$.ok','operator':'EQ','expected':'true'}]},
    'IoT 登录数据驱动':{'method':'POST','path':'/api/auth/login','headers':{'Content-Type':'application/json'},
        'body':'{"username":"${username}","password":"${password}"}',
        'dataset':[{'username':'tester','password':'secret'},{'username':'tester','password':'secret'}],
        'assertions':[{'type':'STATUS_CODE','operator':'EQ','expected':'200'},
                      {'type':'JSON_PATH','path':'$.token','operator':'CONTAINS','expected':'token'}]},
}.items():
    api_cases[name]=ensure('/api/v1/api-cases',name,{**body,'name':name,'dataset':body.get('dataset',[]),'timeoutSec':20,'enabled':True})
# scenarios
complex_yaml='''name: 【验收】复杂链路
environment:
  baseUrl: http://iot-gateway:18080
  datasources:
    iot:
      url: jdbc:mysql://mysql:3306/iot_local?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=Asia/Shanghai
      username: iot
      password: iot
variables:
  username: tester
  password: secret
datasets:
  homes:
    - {homeId: h-acc-1, deviceId: dev-acc-1}
    - {homeId: h-acc-2, deviceId: dev-acc-2}
steps:
  - name: 登录并提取 token
    type: http
    method: POST
    path: /api/auth/login
    headers: {Content-Type: application/json}
    body: {username: "${username}", password: "${password}"}
    extract: {token: "$.token", userId: "$.userId"}
    assertions:
      - {type: STATUS_CODE, operator: EQ, expected: 200}
      - {type: JSON_PATH, path: "$.token", operator: CONTAINS, expected: token}
  - name: 数据库检查
    type: sql
    datasource: iot
    query: SELECT COUNT(*) AS c FROM home
    extract: {homeCount: "rows[0].c"}
    assertions:
      - {type: SQL_ROW_COUNT, operator: GT, expected: 0}
  - name: 条件分支
    type: if
    condition: "${token} != ''"
    steps:
      - {name: token 可用, type: assert, assertions: [{type: VARIABLE, path: token, operator: CONTAINS, expected: token}]}
  - name: 数据驱动绑定
    type: loop
    dataset: homes
    itemVar: home
    steps:
      - name: 绑定-${homeId}
        type: http
        method: POST
        path: /api/device/bind
        headers: {Content-Type: application/json}
        body: {homeId: "${homeId}", deviceId: "${deviceId}"}
        assertions:
          - {type: STATUS_CODE, operator: EQ, expected: 200}
          - {type: JSON_PATH, path: "$.ok", operator: EQ, expected: true}
  - name: 最终变量断言
    type: assert
    assertions:
      - {type: VARIABLE, path: homeCount, operator: GE, expected: 1}
'''
simple_yaml='''name: 【验收】HTTP 登录
steps:
  - name: 登录
    type: http
    method: POST
    path: /api/auth/login
    headers: {Content-Type: application/json}
    body: {username: tester, password: secret}
    extract: {token: "$.token"}
    assertions:
      - {type: STATUS_CODE, operator: EQ, expected: 200}
      - {type: JSON_PATH, path: "$.token", operator: CONTAINS, expected: token}
'''
scenarios={}
for name,yaml in [('【验收】HTTP 登录',simple_yaml),('【验收】复杂链路',complex_yaml)]:
    scenarios[name]=ensure('/api/v1/api-scenarios',name,{'name':name,'description':'验收演示场景','yaml':yaml,'enabled':True})
# UI cases
web_steps=[
 {'seq':1,'stepType':'LAUNCH','value':'http://web-demo/','timeoutMs':15000},
 {'seq':2,'stepType':'INPUT','selectorType':'ID','selector':'username','value':'tester','timeoutMs':10000},
 {'seq':3,'stepType':'CLICK','selectorType':'TEXT','selector':'登录','timeoutMs':10000},
 {'seq':4,'stepType':'ASSERT_TEXT','selectorType':'TEXT','selector':'登录成功','assertValue':'登录成功','timeoutMs':10000},
]
app_steps=[
 {'seq':1,'stepType':'LAUNCH','value':'com.android.settings','timeoutMs':15000},
 {'seq':2,'stepType':'ASSERT_TEXT','selectorType':'TEXT','selector':'设置','assertValue':'设置','timeoutMs':10000},
 {'seq':3,'stepType':'CLICK','selectorType':'TEXT','selector':'WLAN','timeoutMs':10000},
 {'seq':4,'stepType':'ASSERT_TEXT','selectorType':'TEXT','selector':'WLAN','assertValue':'WLAN','timeoutMs':10000},
 {'seq':5,'stepType':'BACK','timeoutMs':5000},
]
def ensure_ui_case(title,given,when,then,steps):
    item=find('/api/v1/cases',title)
    if item: return item
    st,created=call('POST','/api/v1/cases',{'title':title,'given':given,'when':when,'then':then,
        'requirementId':req['id'],'executionMode':'STEPS','steps':steps,'source':'MANUAL'},token)
    if st!=200: raise RuntimeError(created)
    call('POST',f"/api/v1/cases/{created['id']}/review",{'action':'SUBMIT'},token)
    call('POST',f"/api/v1/cases/{created['id']}/review",{'action':'APPROVE'},token)
    return created
web_case=ensure_ui_case('【验收】Web 登录','Web Demo 可访问','输入 tester 并点击登录','显示登录成功',web_steps)
app_case=ensure_ui_case('【验收】Android 设置','Android 真机已连接','打开设置并进入 WLAN 页','显示 WLAN',app_steps)
def ensure_plan(name,environment_id=None):
    plan=find('/api/v1/plans',name)
    if plan: return plan
    st,created=call('POST','/api/v1/plans',{'name':name,'description':'验收演示计划','environmentId':environment_id},token)
    if st!=200: raise RuntimeError(created)
    return created
def mount(plan,ui=None,api=None,scenario=None):
    st,detail=call('GET',f"/api/v1/plans/{plan['id']}",token=token)
    existing={x.get('caseId') for x in (detail.get('cases') or [])}
    body={'caseIds':[],'apiCaseIds':[],'scenarioIds':[]}
    for cid in (ui or []):
        if cid and cid not in existing: body['caseIds'].append(cid)
    for cid in (api or []):
        if cid and cid not in existing: body['apiCaseIds'].append(cid)
    for cid in (scenario or []):
        if cid and cid not in existing: body['scenarioIds'].append(cid)
    if any(body.values()): call('POST',f"/api/v1/plans/{plan['id']}/cases",body,token)
plans={}
plans['api']=ensure_plan('【验收】API 冒烟',env['id']); mount(plans['api'],api=[api_cases['IoT 登录接口']['id'],api_cases['IoT 设备绑定接口']['id']])
plans['data']=ensure_plan('【验收】API 数据驱动',env['id']); mount(plans['data'],api=[api_cases['IoT 登录数据驱动']['id']])
plans['scenario']=ensure_plan('【验收】API 场景'); mount(plans['scenario'],scenario=[scenarios['【验收】复杂链路']['id']])
plans['web']=ensure_plan('【验收】Web UI'); mount(plans['web'],ui=[web_case['id']])
plans['app']=ensure_plan('【验收】Android UI'); mount(plans['app'],ui=[app_case['id']])
print('Acceptance dataset ready')
for key,value in plans.items(): print(f'  {key}: {value["name"]} -> {value["id"]}')
PY
