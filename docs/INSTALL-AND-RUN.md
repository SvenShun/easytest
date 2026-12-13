# EasyTest 安装与运行手册

面向“拿到仓库的人”，从零启动并完成自检。

## 1. 环境要求

- Docker Desktop 4.x（或 Docker Engine + Compose v2）
- 首次构建能访问 `public.ecr.aws` 基础镜像和 Maven 依赖
- 端口：8080 / 8081 / 8084 / 8090 / 8091 / 8095 / 5173 / 3306 / 6379 / 9000 / 9092 / 1883 / 18080 / 18090
- 真机验收额外需要：Android platform-tools（仓库已带 `tools/platform-tools/adb` 时可直接用）

## 2. 一键启动

```bash
git clone git@github.com:SvenShun/easytest.git
cd easytest
./scripts/stack-up.sh
```

脚本会：

1. 构建 Demo 工程 JAR
2. 启动 MySQL / Redis / MinIO / Kafka
3. 启动 core / api-execution / ui-execution / ai-runtime
4. 启动 device-agent / web-agent / Web Demo / 本地 IoT
5. 等待 core、ui-execution、api-execution、web 全部健康
6. 执行 Demo 种子

启动完成后：

```text
Web 控制台     http://127.0.0.1:5173
Core API      http://127.0.0.1:8080
UI 执行       http://127.0.0.1:8081
API 执行      http://127.0.0.1:8084
IoT gateway   http://127.0.0.1:18080
Web Demo      http://127.0.0.1:18090
```

账号：

```text
admin / admin123
tester / test123
business / biz123
ops / ops123
```

## 3. 状态、停止、重置

```bash
./scripts/doctor.sh           # 一键环境诊断
./scripts/stack-status.sh     # 查看服务/端口
./scripts/stack-down.sh       # 停止（保留数据卷）
docker compose -f deploy/docker-compose.yml down -v   # 连数据一起重置
./scripts/stack-up.sh         # 重新启动
```

## 4. 服务地址与 8081 报错

控制台网页会直接访问：

- core：`http://127.0.0.1:8080`
- ui-execution：`http://127.0.0.1:8081`

如果页面提示“无法连接服务 http://127.0.0.1:8081”：

1. 确认服务：
   ```bash
   curl -s http://127.0.0.1:8081/actuator/health
   docker ps | grep ui-execution
   ```
2. 如果是刚启动，等 30~90 秒，`stack-up.sh` 会等到健康后再执行种子。
3. 浏览器打开 `设置 → 客户端服务地址`，恢复默认或确认 UI Execution 为当前主机可访问地址。
4. 如果通过局域网 IP 访问控制台，不要把地址写成 `127.0.0.1`；
   应改成 `http://<你的主机IP>:8081`，或点击“恢复默认”。
5. 查看日志：
   ```bash
   docker logs --tail 200 deploy-ui-execution-1
   ```

## 5. 验收前准备

```bash
./scripts/seed-demo.sh          # 基础 Demo：API / Web / IoT 场景
./scripts/seed-acceptance.sh    # 完整验收物料：API/数据驱动/场景/Web/Android 计划
./scripts/acceptance-smoke.sh   # 自动冒烟
```

详细验收步骤见：

- [ACCEPTANCE-GUIDE.md](ACCEPTANCE-GUIDE.md)
- [DEMO-AND-SUT.md](DEMO-AND-SUT.md)
- [PROJECTS.md](PROJECTS.md)
