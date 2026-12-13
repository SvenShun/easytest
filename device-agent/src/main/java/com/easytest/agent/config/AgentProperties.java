package com.easytest.agent.config;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.nio.file.Paths;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Configuration bound from {@code easytest.agent.*}.
 */
@ConfigurationProperties(prefix = "easytest.agent")
public class AgentProperties {

    /** Display name used for registration. */
    private String name = "device-agent-1";
    /** Host advertised to ui-execution. */
    private String host = "127.0.0.1";
    /** Public base URL of this agent (passed to ai-runtime as the device base URL). */
    private String baseUrl = "http://127.0.0.1:8090";
    /** Browser-accessible URL shown in the platform; defaults to baseUrl. */
    private String publicBaseUrl = "";
    /** ui-execution base URL. */
    private String uiExecutionUrl = "http://127.0.0.1:8081";
    /** Shared agent token for {@code X-Agent-Token}. */
    private String token = "easytest-dev-agent-token";
    /** ai-runtime base URL. */
    private String runtimeUrl = "http://127.0.0.1:8095";
    /** simulated | adb | sonic | ios | wda | auto. */
    private String mode = "simulated";
    /** Directory for task workspaces and the Skills cache. */
    private String dataDir = "./data/agent";
    /** Heartbeat interval in seconds. */
    private int heartbeatIntervalSec = 20;
    /** Internal switch used by tests to disable registration/heartbeat. */
    private boolean registrationEnabled = true;
    /** adb executable for adb/auto mode (absolute path or binary name). */
    private String adb = "adb";
    /** Hotplug refresh interval for adb/auto mode. */
    private int deviceRefreshMs = 15000;
    /** Optional app package launched after a device reset (real-device demos/tests). */
    private String appPackage = "";

    /** Sonic (UIA2) device mode settings. */
    private final Sonic sonic = new Sonic();

    /** iOS WebDriverAgent mode settings. */
    private final Ios ios = new Ios();

    /** Headless web browser mode settings. */
    private final Web web = new Web();

    public String getAdb() {
        return adb;
    }

    public void setAdb(String adb) {
        this.adb = adb;
    }

    public String getAppPackage() {
        return appPackage;
    }

    public void setAppPackage(String appPackage) {
        this.appPackage = appPackage;
    }

    public int getDeviceRefreshMs() {
        return deviceRefreshMs;
    }

    public void setDeviceRefreshMs(int deviceRefreshMs) {
        this.deviceRefreshMs = deviceRefreshMs;
    }

    public Sonic getSonic() {
        return sonic;
    }

    public Ios getIos() {
        return ios;
    }

    public Web getWeb() {
        return web;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getHost() {
        return host;
    }

    public void setHost(String host) {
        this.host = host;
    }

    public String getBaseUrl() {
        return baseUrl;
    }

    public String getPublicBaseUrl() {
        return publicBaseUrl == null || publicBaseUrl.isBlank() ? baseUrl : publicBaseUrl;
    }

    public void setPublicBaseUrl(String publicBaseUrl) {
        this.publicBaseUrl = publicBaseUrl;
    }

    public void setBaseUrl(String baseUrl) {
        this.baseUrl = baseUrl;
    }

    public String getUiExecutionUrl() {
        return uiExecutionUrl;
    }

    public void setUiExecutionUrl(String uiExecutionUrl) {
        this.uiExecutionUrl = uiExecutionUrl;
    }

    public String getToken() {
        return token;
    }

    public void setToken(String token) {
        this.token = token;
    }

    public String getRuntimeUrl() {
        return runtimeUrl;
    }

    public void setRuntimeUrl(String runtimeUrl) {
        this.runtimeUrl = runtimeUrl;
    }

    public String getMode() {
        return mode;
    }

    public void setMode(String mode) {
        this.mode = mode;
    }

    public String getDataDir() {
        return dataDir;
    }

    public void setDataDir(String dataDir) {
        this.dataDir = dataDir;
    }

    public int getHeartbeatIntervalSec() {
        return heartbeatIntervalSec;
    }

    public void setHeartbeatIntervalSec(int heartbeatIntervalSec) {
        this.heartbeatIntervalSec = heartbeatIntervalSec;
    }

    public boolean isRegistrationEnabled() {
        return registrationEnabled;
    }

    public void setRegistrationEnabled(boolean registrationEnabled) {
        this.registrationEnabled = registrationEnabled;
    }

    /** Normalized absolute data directory. */
    public Path dataPath() {
        return Paths.get(dataDir).toAbsolutePath().normalize();
    }

    /** Base URL without a trailing slash. */
    public String baseUrlNoTrailingSlash() {
        return stripTrailingSlash(baseUrl);
    }

    public String runtimeUrlNoTrailingSlash() {
        return stripTrailingSlash(runtimeUrl);
    }

    public String uiExecutionUrlNoTrailingSlash() {
        return stripTrailingSlash(uiExecutionUrl);
    }

    private static String stripTrailingSlash(String value) {
        if (value == null || value.isBlank()) {
            return "";
        }
        String trimmed = value.trim();
        while (trimmed.endsWith("/")) {
            trimmed = trimmed.substring(0, trimmed.length() - 1);
        }
        return trimmed;
    }

    /**
     * Devices exposed through Sonic's UIA2 driver. {@code uiaUrl} points at the
     * UIA2/WDA server that Sonic-Agent normally starts on the device host.
     */
    public static class Sonic {
        private String adb = "adb";
        private List<SonicDevice> devices = new ArrayList<>();

        public String getAdb() {
            return adb;
        }

        public void setAdb(String adb) {
            this.adb = adb;
        }

        public List<SonicDevice> getDevices() {
            return devices;
        }

        public void setDevices(List<SonicDevice> devices) {
            this.devices = devices == null ? new ArrayList<>() : devices;
        }
    }

    public static class SonicDevice {
        private String serial;
        private String name;
        private String model;
        private String uiaUrl;
        private List<String> tags = new ArrayList<>(List.of("android", "sonic"));

        public String getSerial() {
            return serial;
        }

        public void setSerial(String serial) {
            this.serial = serial;
        }

        public String getName() {
            return name;
        }

        public void setName(String name) {
            this.name = name;
        }

        public String getModel() {
            return model;
        }

        public void setModel(String model) {
            this.model = model;
        }

        public String getUiaUrl() {
            return uiaUrl;
        }

        public void setUiaUrl(String uiaUrl) {
            this.uiaUrl = uiaUrl;
        }

        public List<String> getTags() {
            return tags;
        }

        public void setTags(List<String> tags) {
            this.tags = tags == null ? new ArrayList<>() : tags;
        }
    }

    /** iOS WDA devices exposed to ui-execution as platform=ios. */
    public static class Web {
        private String url = "";
        private String serial = "web-1";
        private String name = "Headless Web";
        private java.util.List<String> tags = new ArrayList<>(List.of("web", "headless"));

        public String getUrl() { return url; }
        public void setUrl(String url) { this.url = url; }
        public String getSerial() { return serial; }
        public void setSerial(String serial) { this.serial = serial; }
        public String getName() { return name; }
        public void setName(String name) { this.name = name; }
        public java.util.List<String> getTags() { return tags; }
        public void setTags(java.util.List<String> tags) {
            this.tags = tags == null ? new ArrayList<>() : tags;
        }
    }

    public static class Ios {
        private List<IosDevice> devices = new ArrayList<>();

        public List<IosDevice> getDevices() {
            return devices;
        }

        public void setDevices(List<IosDevice> devices) {
            this.devices = devices == null ? new ArrayList<>() : devices;
        }
    }

    public static class IosDevice {
        private String serial;
        private String name;
        private String model = "iPhone";
        private String wdaUrl;
        private List<String> tags = new ArrayList<>(List.of("ios", "wda"));

        public String getSerial() { return serial; }
        public void setSerial(String serial) { this.serial = serial; }
        public String getName() { return name; }
        public void setName(String name) { this.name = name; }
        public String getModel() { return model; }
        public void setModel(String model) { this.model = model; }
        public String getWdaUrl() { return wdaUrl; }
        public void setWdaUrl(String wdaUrl) { this.wdaUrl = wdaUrl; }
        public List<String> getTags() { return tags; }
        public void setTags(List<String> tags) { this.tags = tags == null ? new ArrayList<>() : tags; }
    }
}
