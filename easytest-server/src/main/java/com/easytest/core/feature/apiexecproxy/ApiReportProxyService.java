package com.easytest.core.feature.apiexecproxy;

import com.easytest.common.security.SecurityProperties;
import com.easytest.common.web.ApiException;
import com.easytest.core.config.CoreProperties;
import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;

import java.util.Arrays;
import java.util.List;

/** Server-side proxy for API execution task reports (internal address + service token). */
@Service
public class ApiReportProxyService {

    private final CoreProperties properties;
    private final RestClient client;

    public ApiReportProxyService(CoreProperties properties, SecurityProperties security) {
        this.properties = properties;
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(1_500);
        factory.setReadTimeout(8_000);
        this.client = RestClient.builder().requestFactory(factory)
                .defaultHeader("X-Service-Token", security.getServiceToken())
                .defaultHeader("Content-Type", "application/json").build();
    }

    public JsonNode report(String taskId) {
        return get("/api/v1/api-execution/tasks/" + taskId + "/report");
    }

    public JsonNode scenarioReport(String taskId) {
        return get("/api/v1/api-execution/scenarios/" + taskId + "/report");
    }

    private JsonNode get(String path) {
        Exception last = null;
        for (String base : bases()) {
            try {
                JsonNode body = client.get()
                        .uri(base + path)
                        .retrieve().body(JsonNode.class);
                if (body != null) return body;
            } catch (Exception e) {
                last = e;
            }
        }
        throw new ApiException(HttpStatus.BAD_GATEWAY, "API_REPORT_UNAVAILABLE",
                "无法获取接口执行报告: " + (last == null ? "没有可用的 API 执行服务" : last.getMessage()));
    }

    private List<String> bases() {
        String raw = properties.getApiExecutionBaseUrls();
        if (raw == null || raw.isBlank()) return List.of();
        return Arrays.stream(raw.split(",")).map(String::trim).filter(s -> !s.isBlank())
                .map(s -> s.replaceAll("/+$", "")).toList();
    }
}
