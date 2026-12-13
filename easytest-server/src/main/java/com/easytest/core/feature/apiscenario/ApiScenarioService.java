package com.easytest.core.feature.apiscenario;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.easytest.common.security.CurrentUser;
import com.easytest.common.util.Ids;
import com.easytest.common.web.ApiException;
import com.easytest.common.web.PageResponse;
import com.easytest.core.feature.apienv.ApiEnvironment;
import com.easytest.core.feature.apienv.ApiEnvironmentRepository;
import com.easytest.core.feature.apienv.ApiEnvironmentResolver;
import com.easytest.core.feature.apiscenario.ApiScenarioDtos.*;
import com.easytest.core.feature.engineering.EngineeringContractValidator;
import com.easytest.core.feature.notification.NotificationService;
import com.easytest.core.feature.project.ProjectContext;
import com.easytest.core.feature.support.PageSupport;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

@Service
public class ApiScenarioService {

    private final ApiScenarioRepository scenarios;
    private final ApiScenarioRunRepository runs;
    private final ApiEnvironmentRepository environments;
    private final ApiEnvironmentResolver environmentResolver;
    private final ScenarioExecutionClient executionClient;
    private final ObjectMapper objectMapper;
    private final com.easytest.core.feature.support.SensitiveDataMasker masker;
    private final NotificationService notificationService;
    private final ScenarioGraphAnalyzer graphAnalyzer;
    private final EngineeringContractValidator contractValidator;
    private final ProjectContext projectContext;

    public ApiScenarioService(ApiScenarioRepository scenarios, ApiScenarioRunRepository runs,
                              ApiEnvironmentRepository environments, ApiEnvironmentResolver environmentResolver,
                              ScenarioExecutionClient executionClient, ObjectMapper objectMapper, com.easytest.core.feature.support.SensitiveDataMasker masker,
                              NotificationService notificationService, ScenarioGraphAnalyzer graphAnalyzer,
                              EngineeringContractValidator contractValidator, ProjectContext projectContext) {
        this.scenarios = scenarios;
        this.runs = runs;
        this.environments = environments;
        this.environmentResolver = environmentResolver;
        this.executionClient = executionClient;
        this.objectMapper = objectMapper;
        this.masker = masker;
        this.notificationService = notificationService;
        this.graphAnalyzer = graphAnalyzer;
        this.contractValidator = contractValidator;
        this.projectContext = projectContext;
    }

    public PageResponse<ScenarioView> list(String keyword, Integer page, Integer size) {
        PageRequest pageRequest = PageRequest.of(PageSupport.pageIndex(page), PageSupport.pageSize(size),
                Sort.by(Sort.Direction.DESC, "updatedAt"));
        Page<ApiScenario> result = scenarios.findAll(spec(keyword), pageRequest);
        return PageSupport.of(result, this::view);
    }

    public ScenarioView get(String id) {
        return view(require(id));
    }

    @Transactional
    public ScenarioView create(ScenarioRequest request) {
        validate(request);
        Instant now = Instant.now();
        ApiScenario scenario = new ApiScenario(Ids.newId("scenario"), request.name().trim(),
                blank(request.description()), request.yaml(), blank(request.environmentId()),
                request.enabled() == null || request.enabled(), CurrentUser.require().username(), now, now);
        scenario.setProjectId(projectContext.currentProjectId());
        return view(scenarios.save(scenario));
    }

    @Transactional
    public ScenarioView update(String id, ScenarioRequest request) {
        validate(request);
        ApiScenario scenario = require(id);
        scenario.setName(request.name().trim());
        scenario.setDescription(blank(request.description()));
        scenario.setYamlText(request.yaml());
        scenario.setEnvironmentId(blank(request.environmentId()));
        scenario.setEnabled(request.enabled() == null || request.enabled());
        scenario.setUpdatedAt(Instant.now());
        return view(scenarios.save(scenario));
    }

    @Transactional
    public void delete(String id) {
        scenarios.delete(require(id));
    }

    public JsonNode validate(String yaml) {
        validateContracts(yaml);
        return executionClient.validate(yaml);
    }

    private void validateContracts(String yaml) {
        List<String> errors = contractValidator.validate(yaml);
        if (!errors.isEmpty()) {
            throw ApiException.badRequest("契约校验失败: " + String.join("; ", errors));
        }
    }

    public RunView run(String scenarioId, RunRequest request) {
        String envId = request != null && request.environmentId() != null && !request.environmentId().isBlank()
                ? request.environmentId().trim() : null;
        Map<String, Object> variables = request == null || request.variables() == null
                ? Map.of() : request.variables();
        int timeout = request == null || request.timeoutSec() == null || request.timeoutSec() <= 0
                ? 120 : Math.min(request.timeoutSec(), 3600);
        RunHandle handle = start(scenarioId, envId, variables, timeout, CurrentUser.require().username(),
                null, null, null);
        return getRun(handle.runId());
    }

    /** Starts a scenario for a plan item; the scenario task reports back with planRunId/caseId. */
    /** Starts a scenario from a scheduler/automation without a plan item. */
    public RunHandle startScheduled(String scenarioId, String actor) {
        return start(scenarioId, null, Map.of(), 120, actor, null, null, null);
    }

    public RunHandle startForPlan(String scenarioId, String planId, String planRunId, int timeout, String actor) {
        return start(scenarioId, null, Map.of(),
                Math.max(1, Math.min(timeout, 3600)), actor, planId, planRunId, scenarioId);
    }

    private RunHandle start(String scenarioId, String envOverride, Map<String, Object> variables, int timeout,
                            String actor, String planId, String planRunId, String caseId) {
        ApiScenario scenario = require(scenarioId);
        if (!scenario.isEnabled()) {
            throw ApiException.conflict("场景已禁用，不能运行");
        }
        JsonNode validation = executionClient.validate(scenario.getYamlText());
        if (validation != null && validation.has("valid") && !validation.get("valid").asBoolean()) {
            throw ApiException.badRequest(validation.path("message").asText("YAML 校验失败"));
        }
        String envId = envOverride == null || envOverride.isBlank() ? scenario.getEnvironmentId() : envOverride;
        Instant now = Instant.now();
        ApiScenarioRun run = new ApiScenarioRun(Ids.newId("scenario-run"), scenario.getId(), scenario.getName(),
                blank(envId), json(variables), actor, now);
        run.setSourcePath(scenario.getSourcePath());
        run.setSourceCommit(scenario.getSourceCommit());
        run = runs.save(run);
        try {
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("scenarioId", scenario.getId());
            payload.put("runId", run.getId());
            payload.put("name", scenario.getName());
            payload.put("yaml", scenario.getYamlText());
            payload.put("environment", environment(envId));
            payload.put("variables", variables);
            payload.put("timeoutSec", timeout);
            payload.put("requiredCapabilities", requiredCapabilities(scenario.getYamlText()));
            payload.put("createdBy", actor);
            if (planId != null) payload.put("planId", planId);
            if (planRunId != null) payload.put("planRunId", planRunId);
            if (caseId != null) payload.put("caseId", caseId);
            JsonNode created = executionClient.create(payload);
            run.setTaskId(text(created, "taskId"));
            run.setStatus(textOrDefault(created, "status", "PENDING"));
            runs.save(run);
            return new RunHandle(run.getId(), run.getTaskId(), run.getStatus(), scenario.getName());
        } catch (RuntimeException e) {
            run.setStatus("FAILED");
            run.setFailureReason("EXECUTION_UNAVAILABLE");
            run.setSummary(e.getMessage());
            run.setFinishedAt(Instant.now());
            runs.save(run);
            throw e;
        }
    }

    public RunView getRun(String runId) {
        ApiScenarioRun run = requireRun(runId);
        if (run.getTaskId() != null && !terminal(run.getStatus())) {
            try {
                JsonNode detail = executionClient.detail(run.getTaskId());
                if (detail != null) {
                    String status = textOrDefault(detail, "status", run.getStatus());
                    run.setStatus(status);
                    run.setStepsJson(detail.has("steps") && !detail.get("steps").isNull()
                            ? detail.get("steps").toString() : null);
                    run.setReportJson(detail.has("report") && !detail.get("report").isNull()
                            ? detail.get("report").toString() : null);
                    run.setSummary(text(detail, "summary"));
                    run.setFailureReason(text(detail, "failureReason"));
                    if (detail.has("durationMs") && !detail.get("durationMs").isNull()) {
                        run.setDurationMs(detail.get("durationMs").asLong());
                    }
                    if (terminal(status)) {
                        run.setFinishedAt(Instant.now());
                    }
                    runs.save(run);
                    if (terminal(status) && !run.isNotificationSent()) {
                        notificationService.onScenarioFinished(run);
                        run.setNotificationSent(true);
                        runs.save(run);
                    }
                }
            } catch (RuntimeException ignored) {
                // Keep the last known state; the report page can retry.
            }
        }
        return runView(run);
    }

    public record RunHandle(String runId, String taskId, String status, String scenarioName) {
    }

    /** Keeps standalone/job scenario runs in sync and emits completion notifications without a UI poll. */
    @Scheduled(fixedDelay = 5_000)
    public void pollRunningRuns() {
        for (ApiScenarioRun run : runs.findByStatusIn(List.of("PENDING", "RUNNING", "DISPATCHED"))) {
            try {
                getRun(run.getId());
            } catch (RuntimeException ignored) {
                // api-execution may be temporarily unavailable; retry next tick.
            }
        }
    }

    public BatchRunView batchRun(BatchRunRequest request) {
        if (request == null || request.scenarioIds() == null || request.scenarioIds().isEmpty()) {
            throw ApiException.badRequest("请选择至少一个 API 场景");
        }
        List<RunView> results = new ArrayList<>();
        int failed = 0;
        for (String id : request.scenarioIds().stream().filter(java.util.Objects::nonNull).distinct().toList()) {
            try {
                results.add(run(id, new RunRequest(request.environmentId(), Map.of(),
                        request.timeoutSec() == null ? 120 : request.timeoutSec())));
            } catch (RuntimeException e) {
                failed++;
                results.add(new RunView(Ids.newId("scenario-run"), id, null, null, "FAILED",
                        request.environmentId(), e.getMessage(), "EXECUTION_UNAVAILABLE", null, null, null,
                        Map.of(), null, null, CurrentUser.require().username(), Instant.now(), Instant.now()));
            }
        }
        return new BatchRunView(results, results.size() - failed, failed);
    }

    public ExportView export(String id) {
        ApiScenario scenario = require(id);
        return new ExportView(scenario.getName(), scenario.getDescription(), scenario.getYamlText(),
                scenario.getEnvironmentId());
    }

    public ScenarioView importScenario(ImportRequest request) {
        if (request == null) {
            throw ApiException.badRequest("导入内容不能为空");
        }
        return create(new ScenarioRequest(request.name(), request.description(), request.yaml(),
                request.environmentId(), request.enabled()));
    }

    private List<String> requiredCapabilities(String yaml) {
        java.util.LinkedHashSet<String> capabilities = new java.util.LinkedHashSet<>();
        java.util.regex.Matcher matcher = java.util.regex.Pattern.compile("(?m)^\\s*type\\s*:\s*([A-Za-z]+)")
                .matcher(yaml == null ? "" : yaml);
        while (matcher.find()) {
            String type = matcher.group(1).toUpperCase(Locale.ROOT);
            switch (type) {
                case "HTTP" -> capabilities.add("HTTP");
                case "SQL" -> capabilities.add("SQL");
                case "GROOVY" -> capabilities.add("GROOVY");
                case "COMPONENT" -> capabilities.add("COMPONENT");
                default -> { }
            }
        }
        if (capabilities.isEmpty()) capabilities.add("HTTP");
        return new ArrayList<>(capabilities);
    }

    public ScenarioGraph analyze(String yaml) {
        return graphAnalyzer.analyze(yaml);
    }

    public ScenarioGraph graph(String scenarioId) {
        return graphAnalyzer.analyze(require(scenarioId).getYamlText());
    }

    public PageResponse<RunView> runs(String scenarioId, Integer page, Integer size) {
        require(scenarioId);
        PageRequest pageRequest = PageRequest.of(PageSupport.pageIndex(page), PageSupport.pageSize(size),
                Sort.by(Sort.Direction.DESC, "createdAt"));
        Page<ApiScenarioRun> result = runs.findByScenarioId(scenarioId, pageRequest);
        return PageSupport.of(result, this::runView);
    }

    private Map<String, Object> environment(String environmentId) {
        Map<String, Object> result = new LinkedHashMap<>();
        if (environmentId == null || environmentId.isBlank()) {
            return Map.of();
        }
        ApiEnvironment environment = environments.findById(environmentId).orElse(null);
        if (environment == null) {
            throw ApiException.notFound("API 环境不存在: " + environmentId);
        }
        ApiEnvironmentResolver.ResolvedEnvironment resolved = environmentResolver.resolve(environment);
        result.put("baseUrl", resolved.baseUrl());
        result.put("headers", resolved.headers());
        result.put("variables", resolved.variables());
        return result;
    }

    private void validate(ScenarioRequest request) {
        if (request != null && request.yaml() != null) {
            validateContracts(request.yaml());
        }
        if (request == null || request.name() == null || request.name().isBlank()) {
            throw ApiException.badRequest("场景名称不能为空");
        }
        if (request.yaml() == null || request.yaml().isBlank()) {
            throw ApiException.badRequest("场景 YAML 不能为空");
        }
        if (!request.yaml().contains("steps:")) {
            throw ApiException.badRequest("场景 YAML 必须包含 steps 数组");
        }
    }

    private ApiScenario require(String id) {
        ApiScenario scenario = scenarios.findById(id).orElseThrow(() -> ApiException.notFound("场景不存在: " + id));
        if (scenario.getProjectId() != null
                && !projectContext.currentProjectId().equals(scenario.getProjectId())) {
            throw ApiException.notFound("场景不存在: " + id);
        }
        return scenario;
    }

    private ApiScenarioRun requireRun(String id) {
        return runs.findById(id).orElseThrow(() -> ApiException.notFound("场景运行不存在: " + id));
    }

    private ScenarioView view(ApiScenario scenario) {
        return new ScenarioView(scenario.getId(), scenario.getName(), scenario.getDescription(),
                scenario.getYamlText(), scenario.getEnvironmentId(), scenario.isEnabled(),
                scenario.getSourcePath(), scenario.getSourceCommit(),
                scenario.getCreatedBy(), scenario.getCreatedAt(), scenario.getUpdatedAt());
    }

    private RunView runView(ApiScenarioRun run) {
        return new RunView(run.getId(), run.getScenarioId(), run.getScenarioName(), run.getTaskId(),
                run.getStatus(), run.getEnvironmentId(), run.getSummary(), run.getFailureReason(),
                run.getDurationMs(), masker.mask(readJson(run.getStepsJson())), masker.mask(readJson(run.getReportJson())),
                maskedMap(run.getVariablesJson()), run.getSourcePath(), run.getSourceCommit(),
                run.getCreatedBy(), run.getCreatedAt(), run.getFinishedAt());
    }

    private java.util.Map<String, Object> maskedMap(String json) {
        JsonNode node = readJson(json);
        if (node == null) return java.util.Map.of();
        try {
            return objectMapper.convertValue(masker.mask(node), new com.fasterxml.jackson.core.type.TypeReference<java.util.Map<String, Object>>() { });
        } catch (Exception e) {
            return java.util.Map.of();
        }
    }

    private Specification<ApiScenario> spec(String keyword) {
        return (root, query, cb) -> {
            if (keyword == null || keyword.isBlank()) {
                return cb.conjunction();
            }
            String pattern = "%" + keyword.trim().toLowerCase(Locale.ROOT) + "%";
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(cb.like(cb.lower(root.get("name")), pattern));
            predicates.add(cb.like(cb.lower(root.get("description")), pattern));
            return cb.or(predicates.toArray(new Predicate[0]));
        };
    }

    private boolean terminal(String status) {
        return "SUCCESS".equals(status) || "FAILED".equals(status) || "TIMEOUT".equals(status)
                || "CANCELLED".equals(status);
    }

    private String text(JsonNode node, String field) {
        if (node == null || !node.has(field) || node.get(field).isNull()) {
            return null;
        }
        return node.get(field).asText();
    }

    private String textOrDefault(JsonNode node, String field, String fallback) {
        String value = text(node, field);
        return value == null ? fallback : value;
    }

    private JsonNode readJson(String json) {
        if (json == null || json.isBlank()) {
            return null;
        }
        try {
            return objectMapper.readTree(json);
        } catch (Exception e) {
            return null;
        }
    }

    private Map<String, Object> readMap(String json) {
        if (json == null || json.isBlank()) {
            return Map.of();
        }
        try {
            return objectMapper.readValue(json, new TypeReference<LinkedHashMap<String, Object>>() { });
        } catch (Exception e) {
            return Map.of();
        }
    }

    private String json(Object value) {
        try {
            return objectMapper.writeValueAsString(value == null ? Map.of() : value);
        } catch (Exception e) {
            return "{}";
        }
    }

    private static String blank(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
