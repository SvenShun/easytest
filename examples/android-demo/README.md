# EasyTest Demo App

最小 Android 登录界面，供真机/模拟器 UI 自动化验收：

- 用户名输入框（hint「用户名」）
- 密码输入框（hint「密码」）
- 「登录」按钮
- `tester` / `secret` →「登录成功」

构建（需要 Android SDK 的 `android.jar` 与 build-tools）：

```bash
ANDROID_JAR=/path/to/android.jar BUILD_TOOLS=/path/to/build-tools ./scripts/build-demo-apk.sh
```

当前工作区已下载 `tools/android-sdk`，可直接：

```bash
./scripts/build-demo-apk.sh
```

APK 是构建产物，不提交仓库。

> Xiaomi/MIUI 通过 ADB 安装时若提示 `INSTALL_FAILED_USER_RESTRICTED`，
> 需在开发者选项里开启「USB 安装 / 通过 USB 安装」，并在手机上确认。
> 该限制属于 MIUI 安全策略，不是平台缺陷。

安装：

```bash
./scripts/build-demo-apk.sh
adb install -r examples/android-demo/easytest-demo.apk
```

真机 device-agent：

```bash
EASYTEST_AGENT_MODE=adb \
EASYTEST_AGENT_ADB=/path/to/adb \
EASYTEST_AGENT_APP_PACKAGE=com.easytest.demo \
./scripts/mvn.sh -q -pl device-agent spring-boot:run
```
