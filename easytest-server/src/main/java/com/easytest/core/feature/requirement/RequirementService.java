package com.easytest.core.feature.requirement;

import com.easytest.common.security.AuthPrincipal;
import com.easytest.common.security.CurrentUser;
import com.easytest.common.util.Ids;
import com.easytest.common.web.ApiException;
import com.easytest.common.web.PageResponse;
import com.easytest.core.feature.project.ProjectContext;
import com.easytest.core.feature.support.PageSupport;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

@Service
public class RequirementService {

    private final RequirementRepository repository;
    private final ProjectContext projectContext;

    public RequirementService(RequirementRepository repository, ProjectContext projectContext) {
        this.repository = repository;
        this.projectContext = projectContext;
    }

    public PageResponse<RequirementView> search(String keyword, Integer page, Integer size) {
        PageRequest pageRequest = PageRequest.of(PageSupport.pageIndex(page), PageSupport.pageSize(size),
                Sort.by(Sort.Direction.DESC, "createdAt"));
        Page<Requirement> result = repository.findAll(keywordSpec(keyword,
                projectContext.currentProjectId()), pageRequest);
        return PageSupport.of(result, RequirementView::of);
    }

    public RequirementView get(String id) {
        return RequirementView.of(require(id));
    }

    public Requirement require(String id) {
        Requirement requirement = repository.findById(id)
                .orElseThrow(() -> ApiException.notFound("需求不存在: " + id));
        String projectId = projectContext.currentProjectId();
        if (requirement.getProjectId() != null && !projectId.equals(requirement.getProjectId())) {
            throw ApiException.notFound("需求不存在: " + id);
        }
        return requirement;
    }

    @Transactional
    public RequirementView create(RequirementRequest request) {
        validate(request);
        AuthPrincipal principal = CurrentUser.require();
        Instant now = Instant.now();
        Requirement requirement = new Requirement(Ids.newId("req"), request.title().trim(), request.description(),
                principal.username(), now, now);
        requirement.setProjectId(projectContext.currentProjectId());
        return RequirementView.of(repository.save(requirement));
    }

    @Transactional
    public RequirementView update(String id, RequirementRequest request) {
        validate(request);
        Requirement requirement = require(id);
        requirement.setTitle(request.title().trim());
        requirement.setDescription(request.description());
        requirement.setUpdatedAt(Instant.now());
        return RequirementView.of(repository.save(requirement));
    }

    @Transactional
    public void delete(String id) {
        repository.delete(require(id));
    }

    private void validate(RequirementRequest request) {
        if (request == null || request.title() == null || request.title().isBlank()) {
            throw ApiException.badRequest("需求标题不能为空");
        }
    }

    private Specification<Requirement> keywordSpec(String keyword, String projectId) {
        return (root, query, cb) -> {
            Predicate scoped = cb.equal(root.get("projectId"), projectId);
            if (keyword == null || keyword.isBlank()) {
                return scoped;
            }
            String pattern = "%" + keyword.trim().toLowerCase() + "%";
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(cb.like(cb.lower(root.get("title")), pattern));
            predicates.add(cb.like(cb.lower(root.get("description")), pattern));
            return cb.and(scoped, cb.or(predicates.toArray(new Predicate[0])));
        };
    }
}
