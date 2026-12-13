package com.easytest.core.feature.casemgmt;

import java.time.Instant;
import java.util.List;

/** Full case detail matching contract §1.5, extended with declarative step execution. */
public record CaseView(String id, String title, String given, String when, String then, String requirementId,
                       ReviewStatus reviewStatus, CaseSource source, String modelId, CaseScriptView script,
                       String scriptRef, String failureAnalysis, String failureReportUrl, CapabilityView capability,
                       boolean hasScript, ExecutionMode executionMode, List<CaseStepView> steps,
                       List<CaseReviewView> reviews, int automationLinkCount,
                       String createdBy, Instant createdAt, Instant updatedAt) {
}
