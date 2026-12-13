package com.easytest.core.feature.apiexecproxy;

import com.easytest.common.security.RequireRole;
import com.easytest.common.security.Role;
import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/api-execution-proxy")
@RequireRole({Role.ADMIN, Role.TESTER, Role.BUSINESS, Role.OPS})
public class ApiReportProxyController {

    private final ApiReportProxyService service;

    public ApiReportProxyController(ApiReportProxyService service) {
        this.service = service;
    }

    @GetMapping("/tasks/{taskId}/report")
    public JsonNode report(@PathVariable String taskId) {
        return service.report(taskId);
    }

    @GetMapping("/scenarios/{taskId}/report")
    public JsonNode scenarioReport(@PathVariable String taskId) {
        return service.scenarioReport(taskId);
    }
}
