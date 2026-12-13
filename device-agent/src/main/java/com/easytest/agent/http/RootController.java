package com.easytest.agent.http;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import com.easytest.agent.config.AgentProperties;
import com.easytest.agent.driver.DeviceManager;

/** Human-friendly entry point; `/agent/health` remains the detailed probe. */
@RestController
public class RootController {

    private final AgentProperties properties;
    private final DeviceManager deviceManager;

    public RootController(AgentProperties properties, DeviceManager deviceManager) {
        this.properties = properties;
        this.deviceManager = deviceManager;
    }

    @GetMapping({"/", "/health"})
    public Map<String, Object> root() {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("service", "easytest-device-agent");
        body.put("name", properties.getName());
        body.put("status", "UP");
        body.put("mode", deviceManager.mode());
        body.put("devices", deviceManager.descriptors());
        body.put("time", Instant.now());
        body.put("health", "/agent/health");
        return body;
    }
}
