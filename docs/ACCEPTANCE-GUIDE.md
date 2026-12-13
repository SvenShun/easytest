# EasyTest 人工验收手册

前置：已完成 [INSTALL-AND-RUN.md](INSTALL-AND-RUN.md) 和 [DEMO-AND-SUT.md](DEMO-AND-SUT.md)。

## 0. 准备验收数据

```bash
./scripts/seed-demo.sh
./scripts/seed-acceptance.sh
```

验收物料：

| 类型 | 名称 | 执行器/设备 |
|---|---|---|
| API 用例 | IoT 登录接口 | API |
| API 用例 | IoT 设备绑定接口 | API |
| API 用例 | IoT 登录数据驱动 | API，2 行数据 |
| API 场景 | 【验收】HTTP 登录 | SCENARIO |
| API 场景 | 【验收】复杂链路 | SCENARIO，HTTP+SQL+if+loop |
| UI 用例 | 【验收】Web 登录 | STEP，web-1 |
| UI 用例 | 【验收】Android 设置 | STEP，Android 真机 |
| 计划 | 【验收】API 冒烟 | 2 条接口用例 |
| 计划 | 【验收】API 数据驱动 | 2 个迭代 |
| 计划 | 【验收】API 场景 | 1 个复杂场景 |
| 计划 | 【验收】Web UI | 1 条 Web STEP |
| 计划 | 【验收】Android UI | 1 条真机 STEP |

## 1. 平台基础验收

登录 `http://127.0.0.1:5173`，使用 `admin/admin123`。

逐页检查：

1. 总览：设备在线数、最近任务、失败分类正常加载
2. 设备池：`web-1` 在线；Android 设备连接后在线
3. 执行节点：UI Agent 显示外部访问地址与健康状态
4. 项目：默认项目可切换，数据不串项目
5. 用例管理：步骤编辑器可打开、可保存
6. 测试报告：可打开运行报告
7. 系统设置：服务地址可恢复默认

判定：无红色错误面板、无持续加载失败、浏览器控制台无红色错误。

## 2. API 自动化验收

### 2.1 API 冒烟

测试计划 → 【验收】API 冒烟 → 触发计划。

预期：

```text
状态：已完成
IoT 登录接口：成功，2/2 assertions
IoT 设备绑定接口：成功，2/2 assertions
```

打开运行报告 → API 报告，确认请求/响应/断言可见，且密码/token 已脱敏。

### 2.2 数据驱动

触发 【验收】API 数据驱动。

预期：

```text
IoT 登录数据驱动 [1/2] 成功
IoT 登录数据驱动 [2/2] 成功
```

### 2.3 复杂 API 场景

测试计划 → 【验收】API 场景 → 触发；或 API 场景 → 【验收】复杂链路 → 运行。

预期：

```text
SUCCESS 8/8 steps passed
```

覆盖 HTTP 登录、变量提取、MySQL 查询、SQL 断言、if 分支、loop/dataset、最终断言。

## 3. Web UI 自动化验收

1. 设备池确认 `web-1` 状态为空闲。
2. 测试计划 → 【验收】Web UI → 触发。
3. 触发弹窗中目标设备选择 `web-1`（或矩阵设备勾选 web-1）。
4. 确认触发。

预期：

```text
【验收】Web 登录：SUCCESS 4/4 steps passed
```

详情应包含：

```text
LAUNCH
INPUT username
CLICK 登录
ASSERT_TEXT 登录成功
```

## 4. Android UI 自动化验收

1. 手机开启 USB 调试，连接电脑，执行：
   ```bash
   tools/platform-tools/adb devices -l
   ./scripts/host-device-agent.sh
   ```
2. 设备池出现 Mi 10（或你的机型），状态为空闲。
3. 测试计划 → 【验收】Android UI → 触发。
4. 目标设备选择真机。

预期：

```text
【验收】Android 设置：SUCCESS 5/5 steps passed
```

步骤：启动设置 → 断言「设置」→ 点击「WLAN」→ 断言「WLAN」→ 返回。

如果 Demo APK 已成功安装，也可新建 Demo App 用例：

```text
LAUNCH com.easytest.demo
INPUT 用户名 tester
INPUT 密码 secret
CLICK 登录
ASSERT_TEXT 登录成功
```

## 5. 失败与诊断验收

- 运行不存在的接口或错误断言，确认报告给出失败原因、请求/响应、断言明细。
- 停止 web-agent，等待 90 秒，确认 `web-1` 变为 OFFLINE，Agent 变为 OFFLINE。
- 重新启动 web-agent，确认恢复 ONLINE。
- 浏览器打开 `http://127.0.0.1:8090/`、`http://127.0.0.1:8091/`，确认 Agent 根页面返回状态。

## 6. 自动冒烟

```bash
./scripts/acceptance-smoke.sh
```

在无 Android 真机时，Android 项会显示 `NO_ANDROID_DEVICE`；其余必须通过。

## 7. 验收判定

必须全部满足：

- API 冒烟、数据驱动、复杂场景通过
- Web UI 4/4 通过
- 有真机时 Android App UI 5/5 通过
- 报告可见、失败可诊断、敏感字段脱敏
- 项目隔离与 Agent 状态正确
- `./scripts/check.sh` 通过

## 8. 常见问题

| 问题 | 处理 |
|---|---|
| 页面提示无法连接 8081 | `curl :8081/actuator/health`；等启动完成；设置里恢复默认服务地址 |
| 触发计划提示没有可用设备 | 设备池确认在线；触发时显式选择设备 ID |
| Web 用例失败 | 确认 `http://127.0.0.1:18090` 可访问；确认 web-agent 在线 |
| Android 不出现 | `adb devices -l`；运行 host-device-agent；检查 `data/host-device-agent/agent.log` |
| Demo APK 安装被拒 | MIUI 开发者选项开启「USB 安装」 |
| 报告链接不可点 | 使用运行报告中的「API 报告 / 查看报告」，不要直接访问内部 Agent 地址 |
