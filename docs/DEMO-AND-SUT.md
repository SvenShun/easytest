# 被测应用部署与运行

验收默认使用三个被测应用：IoT 服务端、Web Demo、Android Demo。

## 1. IoT 本地系统（API 被测应用）

Docker 全栈已自动启动：

| 服务 | 端口 | 说明 |
|---|---:|---|
| iot-gateway | 18080 | HTTP 入口 |
| iot-service | 18081 | Dubbo provider / MQTT / Kafka |
| Dubbo | 20880 | RPC |
| MQTT | 1883 | embedded Moquette |
| MySQL | 3306 / `iot_local` | 家居、设备、命令表 |
| Kafka | 9092 / `iot-device-events` | 设备事件 |

接口：

```text
POST /api/auth/login   {"username":"tester","password":"secret"}
POST /api/device/bind {"homeId":"h-1","deviceId":"dev-1"}
GET  /api/device/{id}
```

快速自检：

```bash
curl -s -X POST http://127.0.0.1:18080/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"tester","password":"secret"}'
```

宿主机不使用 Docker 时，也可：

```bash
cd examples/iot-local-system
./start-local.sh
```

## 2. Web Demo（Web UI 被测应用）

Docker 中：

```text
http://127.0.0.1:18090
```

本地静态启动：

```bash
python3 examples/web-demo/serve.py
# http://127.0.0.1:18090
```

页面元素：

- `#username` 输入框
- 「登录」按钮
- 登录后 `#result` 显示「登录成功」

## 3. Android Demo（App UI 被测应用）

构建 APK：

```bash
./scripts/build-demo-apk.sh
# examples/android-demo/easytest-demo.apk
```

安装：

```bash
tools/platform-tools/adb install -r examples/android-demo/easytest-demo.apk
```

MIUI/Xiaomi 首次 ADB 安装提示 `INSTALL_FAILED_USER_RESTRICTED` 时：

1. 开发者选项 → 打开「USB 安装 / 通过 USB 安装」
2. 手机上确认安装授权
3. 重新执行 adb install

真机 Agent：

```bash
./scripts/host-device-agent.sh
# 浏览器访问 http://127.0.0.1:8092/ 检查设备
```

## 4. 验收前检查

```bash
curl -s http://127.0.0.1:8080/actuator/health
curl -s http://127.0.0.1:8081/actuator/health
curl -s http://127.0.0.1:8084/actuator/health
curl -s http://127.0.0.1:18090/
tools/platform-tools/adb devices -l
```
