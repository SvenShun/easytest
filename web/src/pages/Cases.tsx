import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { apiCasesApi, apiScenariosApi, casesApi, requirementsApi, scriptsApi } from '../api';
import type {
  CaseDetail,
  CaseInput,
  CaseStep,
  ExecutionMode,
  ExecutorType,
  SelectorType,
  StepType,
  Requirement,
  AutomationLink,
  AutomationTargetType,
  ReviewAction,
  ReviewStatus,
  ScriptInfo,
} from '../api/types';
import { canManageCases, canReview, useAuth } from '../auth';
import {
  EXECUTOR_META,
  FAILURE_CATEGORY_META,
  REVIEW_ACTION_META,
  REVIEW_STATUS_META,
  SCRIPT_TYPE_LABEL,
  SOURCE_META,
  metaOf,
} from '../constants';
import { useDebouncedValue } from '../hooks';
import { buildPath, navigate, useHashRoute } from '../router';
import { cx, formatDateTime, safeErrorMessage, truncate } from '../utils';
import { Icon } from '../components/icons';
import {
  Button,
  Callout,
  Card,
  CardHead,
  EmptyState,
  ErrorPanel,
  Field,
  IconButton,
  Input,
  LoadingPanel,
  PageHeading,
  Pagination,
  Pill,
  Select,
  SkeletonRows,
  StatusPill,
  Textarea,
} from '../components/ui';
import { ConfirmDialog, Drawer, Modal, PromptDialog } from '../components/Modal';
import { toastError, toastSuccess, toastWarning } from '../components/Toast';

const PAGE_SIZE = 10;
const STATUS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: '全部状态' },
  { value: 'DRAFT', label: '草稿' },
  { value: 'PENDING', label: '待评审' },
  { value: 'APPROVED', label: '已通过' },
  { value: 'REJECTED', label: '已驳回' },
];

interface CaseFormState {
  title: string;
  given: string;
  when: string;
  then: string;
  requirementId: string;
  scriptId: string;
}

const EMPTY_FORM: CaseFormState = {
  title: '',
  given: '',
  when: '',
  then: '',
  requirementId: '',
  scriptId: '',
};

const UI_STEP_TYPES: Array<{ value: StepType; label: string }> = [
  { value: 'LAUNCH', label: '启动应用/页面' },
  { value: 'CLICK', label: '点击' },
  { value: 'INPUT', label: '输入' },
  { value: 'TAP', label: '坐标点击' },
  { value: 'SWIPE', label: '滑动' },
  { value: 'SCROLL', label: '滚动' },
  { value: 'WAIT', label: '等待' },
  { value: 'WAIT_FOR', label: '等待文本' },
  { value: 'ASSERT_TEXT', label: '断言包含文本' },
  { value: 'ASSERT_NOT_TEXT', label: '断言不包含文本' },
  { value: 'ASSERT_EXISTS', label: '断言元素存在' },
  { value: 'BACK', label: '返回' },
  { value: 'HOME', label: '回到桌面' },
  { value: 'SCREENSHOT', label: '截图' },
];

const SELECTOR_TYPES: Array<{ value: SelectorType; label: string }> = [
  { value: 'TEXT', label: '文本 TEXT' },
  { value: 'ID', label: 'ID' },
  { value: 'COORD', label: '坐标 x,y' },
];

function availableExecutorsFor(item: CaseDetail): ExecutorType[] {
  if (item.capability?.availableExecutors?.length) return item.capability.availableExecutors;
  return item.script ? ['SCRIPT', 'AI_RUNTIME'] : ['AI_RUNTIME'];
}

function defaultExecutorFor(item: CaseDetail): ExecutorType {
  return item.capability?.defaultExecutor || (item.script ? 'SCRIPT' : 'AI_RUNTIME');
}

function capabilityText(item: CaseDetail, hasAutomationLinks = false): string {
  if (hasAutomationLinks) return '通过关联的接口/场景/UI 自动化用例执行（文本用例本身不直接执行）';
  if (item.executionMode === 'STEPS') return '按用例步骤确定性执行（真机/模拟器）';
  const available = availableExecutorsFor(item);
  if (available.includes('SCRIPT') && available.includes('AI_RUNTIME')) {
    return `传统脚本 + AI Runtime（默认${defaultExecutorFor(item) === 'SCRIPT' ? '传统脚本' : 'AI Runtime'}）`;
  }
  if (available.includes('SCRIPT')) return '仅传统脚本';
  return '仅 AI Runtime（未关联脚本）';
}

function failureInfo(item: CaseDetail): { summary?: string; reason?: string; reportUrl?: string } | null {
  const analysis = item.failureAnalysis;
  let summary: string | undefined;
  let reason: string | undefined;
  let reportUrl: string | undefined = item.failureReportUrl || undefined;

  if (typeof analysis === 'string' && analysis.trim()) {
    const text = analysis.trim();
    if (text.startsWith('{')) {
      try {
        const parsed = JSON.parse(text) as Record<string, unknown>;
        summary = typeof parsed.summary === 'string' ? parsed.summary : text;
        reason = typeof parsed.reasonCategory === 'string' ? parsed.reasonCategory : undefined;
        reportUrl = typeof parsed.reportUrl === 'string' ? parsed.reportUrl : reportUrl;
      } catch {
        summary = text;
      }
    } else {
      summary = text;
    }
  } else if (analysis && typeof analysis === 'object') {
    summary = typeof analysis.summary === 'string' ? analysis.summary : undefined;
    reason = typeof analysis.reasonCategory === 'string' ? analysis.reasonCategory : undefined;
    reportUrl = typeof analysis.reportUrl === 'string' ? analysis.reportUrl : reportUrl;
  }

  if (!summary && !reason && !reportUrl) return null;
  return { summary, reason, reportUrl };
}

function requirementLabel(item: CaseDetail, requirements: Requirement[]): string {
  if (item.requirementTitle) return item.requirementTitle;
  if (!item.requirementId) return '—';
  return requirements.find((requirement) => requirement.id === item.requirementId)?.title || item.requirementId;
}

export function CasesPage() {
  const { user } = useAuth();
  const route = useHashRoute();
  const manage = canManageCases(user);
  const reviewer = canReview(user);

  const [items, setItems] = useState<CaseDetail[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [keywordInput, setKeywordInput] = useState('');
  const [keyword, setKeyword] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [requirements, setRequirements] = useState<Requirement[]>([]);
  const [scripts, setScripts] = useState<ScriptInfo[]>([]);
  const [metaReady, setMetaReady] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [stepDetail, setStepDetail] = useState<CaseDetail | null>(null);
  const [stepMode, setStepMode] = useState<ExecutionMode>('AI');
  const [stepRows, setStepRows] = useState<CaseStep[]>([]);
  const [stepSaving, setStepSaving] = useState(false);
  const [stepError, setStepError] = useState('');
  const [editing, setEditing] = useState<CaseDetail | null>(null);
  const [form, setForm] = useState<CaseFormState>(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState<Partial<CaseFormState>>({});
  const [formSaving, setFormSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CaseDetail | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [automationLinks, setAutomationLinks] = useState<AutomationLink[]>([]);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkType, setLinkType] = useState<AutomationTargetType>('API_CASE');
  const [linkOptions, setLinkOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [linkTarget, setLinkTarget] = useState('');
  const [linkLoading, setLinkLoading] = useState(false);
  const [linkSaving, setLinkSaving] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [linkCaseId, setLinkCaseId] = useState('');

  const [rejectTarget, setRejectTarget] = useState<CaseDetail | null>(null);
  const [rejectLoading, setRejectLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CaseDetail | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [reviewBusy, setReviewBusy] = useState<string | null>(null);

  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [highlightNotice, setHighlightNotice] = useState('');
  const highlightHandled = useRef<string | null>(null);

  const debouncedKeyword = useDebouncedValue(keywordInput, 380);
  const highlightParam = route.query.get('highlight');

  useEffect(() => {
    setKeyword(debouncedKeyword.trim());
    setPage(1);
  }, [debouncedKeyword]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await casesApi.list({
        reviewStatus: status || undefined,
        keyword: keyword || undefined,
        page,
        size: PAGE_SIZE,
      });
      setItems(result.items);
      setTotal(result.total);
    } catch (err) {
      setError(safeErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [status, keyword, page]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    void Promise.allSettled([requirementsApi.list(), scriptsApi.list()]).then(([reqRes, scriptRes]) => {
      if (cancelled) return;
      if (reqRes.status === 'fulfilled') setRequirements(reqRes.value.items);
      if (scriptRes.status === 'fulfilled') setScripts(scriptRes.value.items);
      setMetaReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const openDetail = useCallback(async (id: string) => {
    setDetailId(id);
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailError('');
    try {
      const data = await casesApi.get(id);
      setDetail(data);
      void casesApi.automationLinks(id).then(setAutomationLinks).catch(() => setAutomationLinks([]));
    } catch (err) {
      setDetail(null);
      setDetailError(safeErrorMessage(err));
    } finally {
      setDetailLoading(false);
    }
  }, []);

  /* 从 AI 分析页跳转：定位并高亮用例 */
  useEffect(() => {
    if (!highlightParam) {
      setHighlightId(null);
      setHighlightNotice('');
      highlightHandled.current = null;
      return;
    }
    setHighlightId(highlightParam);
    const existing = items.find((item) => item.id === highlightParam);
    if (existing) {
      setHighlightNotice('');
      window.setTimeout(() => {
        document.getElementById(`case-row-${highlightParam}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }, 80);
      return;
    }
    if (highlightHandled.current !== highlightParam && !loading && items.length >= 0) {
      highlightHandled.current = highlightParam;
      void casesApi
        .get(highlightParam)
        .then((data) => {
          setHighlightNotice(`已定位用例「${data.title}」，它不在当前筛选结果中。`);
          setDetail(data);
          setDetailId(data.id);
          setDetailOpen(true);
          setDetailError('');
        })
        .catch(() => {
          setHighlightNotice('未能定位目标用例，可能已被删除或当前账号无权限查看。');
        });
    }
  }, [highlightParam, items, loading]);

  const loadLinkOptions = async (type: AutomationTargetType) => {
    setLinkLoading(true);
    setLinkError('');
    setLinkTarget('');
    try {
      if (type === 'API_CASE') {
        const data = await apiCasesApi.list('', 1, 200);
        setLinkOptions(data.items.map((item) => ({ id: item.id, name: `${item.name} · ${item.method} ${item.path}` })));
      } else if (type === 'API_SCENARIO') {
        const data = await apiScenariosApi.list('', 1, 200);
        setLinkOptions(data.items.map((item) => ({ id: item.id, name: item.name })));
      } else {
        const data = await casesApi.list({ reviewStatus: 'APPROVED', page: 1, size: 200 });
        setLinkOptions(data.items.map((item) => ({ id: item.id, name: item.title })));
      }
    } catch (err) {
      setLinkError(safeErrorMessage(err));
      setLinkOptions([]);
    } finally {
      setLinkLoading(false);
    }
  };

  const openLink = (caseId?: string) => {
    const targetCaseId = caseId || detail?.id;
    if (!targetCaseId) return;
    setLinkCaseId(targetCaseId);
    setLinkOpen(true);
    setLinkType('API_CASE');
    setLinkTarget('');
    setLinkError('');
    void loadLinkOptions('API_CASE');
  };

  const addLink = async () => {
    const caseId = linkCaseId || detail?.id;
    if (!caseId || !linkTarget) {
      setLinkError('请选择要关联的自动化用例');
      return;
    }
    setLinkSaving(true);
    setLinkError('');
    try {
      await casesApi.addAutomationLink(caseId, { targetType: linkType, targetId: linkTarget });
      if (!detail || detail.id === caseId) setAutomationLinks(await casesApi.automationLinks(caseId));
      toastSuccess('自动化用例已关联');
      setLinkOpen(false);
    } catch (err) {
      setLinkError(safeErrorMessage(err));
    } finally {
      setLinkSaving(false);
    }
  };

  const removeLink = async (link: AutomationLink) => {
    const caseId = linkCaseId || detail?.id;
    if (!caseId) return;
    try {
      await casesApi.removeAutomationLink(caseId, link.id);
      setAutomationLinks((prev) => prev.filter((item) => item.id !== link.id));
      toastSuccess('关联已移除');
    } catch (err) {
      toastError(safeErrorMessage(err));
    }
  };

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormErrors({});
    setFormError('');
    setFormOpen(true);
  };

  const openEdit = (item: CaseDetail) => {
    setEditing(item);
    setForm({
      title: item.title || '',
      given: item.given || '',
      when: item.when || '',
      then: item.then || '',
      requirementId: item.requirementId || '',
      scriptId: item.scriptId || item.script?.id || '',
    });
    setFormErrors({});
    setFormError('');
    setFormOpen(true);
  };

  const validateForm = (): boolean => {
    const errors: Partial<CaseFormState> = {};
    if (!form.title.trim()) errors.title = '请输入用例标题';
    if (!form.given.trim()) errors.given = '请填写 Given（前置条件）';
    if (!form.when.trim()) errors.when = '请填写 When（操作步骤）';
    if (!form.then.trim()) errors.then = '请填写 Then（预期结果）';
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const openStepEditor = (item: CaseDetail) => {
    setStepDetail(item);
    setStepMode(item.executionMode || 'AI');
    setStepRows((item.steps || []).map((step) => ({ ...step })));
    setStepError('');
  };

  const addStep = () => {
    setStepRows((prev) => [...prev, {
      stepType: 'CLICK', selectorType: 'TEXT', selector: '', value: '',
      assertValue: '', timeoutMs: 10000, enabled: true,
    }]);
  };

  const updateStep = (index: number, patch: Partial<CaseStep>) => {
    setStepRows((prev) => prev.map((step, i) => (i === index ? { ...step, ...patch } : step)));
  };

  const removeStep = (index: number) => {
    setStepRows((prev) => prev.filter((_, i) => i !== index));
  };

  const moveStep = (index: number, delta: number) => {
    setStepRows((prev) => {
      const next = [...prev];
      const target = index + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const saveSteps = async () => {
    if (!stepDetail) return;
    if (stepMode === 'STEPS' && stepRows.length === 0) {
      setStepError('步骤模式至少需要一条步骤');
      return;
    }
    setStepSaving(true);
    setStepError('');
    try {
      await casesApi.update(stepDetail.id, {
        title: stepDetail.title,
        given: stepDetail.given,
        when: stepDetail.when,
        then: stepDetail.then,
        requirementId: stepDetail.requirementId || null,
        scriptId: stepDetail.scriptId || stepDetail.script?.id || null,
        source: stepDetail.source,
        executionMode: stepMode,
        steps: stepRows.map((step, index) => ({ ...step, seq: index + 1 })),
      });
      toastSuccess('执行步骤已保存');
      setStepDetail(null);
      await load();
      await openDetail(stepDetail.id);
    } catch (err) {
      setStepError(safeErrorMessage(err));
    } finally {
      setStepSaving(false);
    }
  };

  const saveCase = async (openSteps = false) => {
    if (!validateForm()) return;
    setFormSaving(true);
    setFormError('');
    const payload: CaseInput = {
      title: form.title.trim(),
      given: form.given.trim(),
      when: form.when.trim(),
      then: form.then.trim(),
      requirementId: form.requirementId || null,
      scriptId: form.scriptId || null,
      executionMode: editing?.executionMode || 'AI',
      steps: editing?.steps || [],
    };
    try {
      let created: CaseDetail | null = null;
      if (editing) {
        await casesApi.update(editing.id, payload);
        toastSuccess('用例已更新');
      } else {
        created = await casesApi.create({ ...payload, source: 'MANUAL' });
        toastSuccess(openSteps ? '用例已创建，请配置执行步骤' : '用例已创建，请提交评审');
      }
      setFormOpen(false);
      await load();
      if (openSteps && created) openStepEditor(created);
    } catch (err) {
      setFormError(safeErrorMessage(err));
    } finally {
      setFormSaving(false);
    }
  };

  const submitForm = (event: FormEvent) => {
    event.preventDefault();
    void saveCase();
  };

  const runReview = async (item: CaseDetail, action: ReviewAction, comment?: string) => {
    setReviewBusy(`${item.id}:${action}`);
    try {
      await casesApi.review(item.id, action, comment);
      const labels: Record<ReviewAction, string> = {
        SUBMIT: '已提交评审',
        APPROVE: '评审已通过',
        REJECT: '已驳回该用例',
      };
      toastSuccess(labels[action]);
      setRejectTarget(null);
      await load();
      if (detailOpen && detailId === item.id) {
        try {
          setDetail(await casesApi.get(item.id));
        } catch {
          // 详情刷新失败不阻断列表操作
        }
      }
    } catch (err) {
      toastError(safeErrorMessage(err), '评审操作失败');
    } finally {
      setReviewBusy(null);
    }
  };

  const confirmReject = async (comment: string) => {
    if (!rejectTarget) return;
    if (!comment.trim()) {
      toastWarning('请填写驳回原因');
      return;
    }
    setRejectLoading(true);
    await runReview(rejectTarget, 'REJECT', comment.trim());
    setRejectLoading(false);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleteLoading(true);
    try {
      await casesApi.remove(deleteTarget.id);
      toastSuccess('用例已删除');
      setDeleteTarget(null);
      if (detailOpen && detailId === deleteTarget.id) setDetailOpen(false);
      await load();
    } catch (err) {
      toastError(safeErrorMessage(err), '删除失败');
    } finally {
      setDeleteLoading(false);
    }
  };

  const detailFailure = detail ? failureInfo(detail) : null;
  const activeRequirements = useMemo(
    () => requirements.slice().sort((a, b) => a.title.localeCompare(b.title, 'zh-CN')),
    [requirements],
  );

  const metaLoading = !metaReady;

  return (
    <div className="page-stack">
      <PageHeading
        title="用例管理"
        description="维护 BDD 用例、评审流转与执行能力；AI 生成的草稿必须人工评审通过后才能执行。"
        actions={
          manage ? (
            <Button variant="primary" icon="plus" onClick={openCreate}>
              新建用例
            </Button>
          ) : (
            <Pill tone="gray">只读访问</Pill>
          )
        }
      />

      {!manage ? (
        <Callout tone="info" title="只读模式">
          业务角色可以查看用例与评审结果，但不能新建、编辑或评审用例。
        </Callout>
      ) : null}

      {highlightNotice ? (
        <Callout tone="info" title="用例定位">
          {highlightNotice}
          <div className="callout-inline-action">
            <Button
              size="sm"
              variant="ghost"
              icon="close"
              onClick={() => {
                setHighlightNotice('');
                setHighlightId(null);
                navigate('/cases');
              }}
            >
              清除高亮
            </Button>
          </div>
        </Callout>
      ) : null}

      <Card>
        <div className="filter-bar">
          <div className="filter-fields">
            <div className="filter-item">
              <span className="filter-label">评审状态</span>
              <Select
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value);
                  setPage(1);
                }}
              >
                {STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="filter-item filter-grow">
              <span className="filter-label">关键字</span>
              <Input
                icon="search"
                placeholder="搜索标题、Given / When / Then"
                value={keywordInput}
                onChange={(event) => setKeywordInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    setKeyword(keywordInput.trim());
                    setPage(1);
                  }
                }}
              />
            </div>
          </div>
          <div className="filter-actions">
            <Button
              size="sm"
              variant="ghost"
              icon="refresh"
              onClick={() => {
                setKeyword(keywordInput.trim());
                setPage(1);
                void load();
              }}
            >
              刷新
            </Button>
          </div>
        </div>

        <div className="card-body no-pad">
          <div className="table-wrap">
            <table className="table table-cases">
              <thead>
                <tr>
                  <th>标题</th>
                  <th>评审状态</th>
                  <th>来源</th>
                  <th>关联脚本</th>
                  <th>可用执行器</th>
                  <th>关联需求</th>
                  <th>更新时间</th>
                  <th className="th-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <SkeletonRows rows={6} cols={8} />
                ) : error ? (
                  <tr>
                    <td colSpan={8}>
                      <ErrorPanel message={error} onRetry={() => void load()} />
                    </td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={8}>
                      <EmptyState
                        icon="cases"
                        title={keyword || status ? '没有匹配的用例' : '还没有用例'}
                        description={
                          keyword || status
                            ? '尝试调整筛选条件，或清空关键字后重新搜索'
                            : '点击右上角「新建用例」，或先到 AI 分析页生成 BDD 草稿'
                        }
                        action={
                          manage ? (
                            <Button size="sm" variant="primary" icon="plus" onClick={openCreate}>
                              新建用例
                            </Button>
                          ) : undefined
                        }
                      />
                    </td>
                  </tr>
                ) : (
                  items.map((item) => {
                    const available = availableExecutorsFor(item);
                    const isHighlight = highlightId === item.id;
                    return (
                      <tr
                        key={item.id}
                        id={`case-row-${item.id}`}
                        className={cx('row-clickable', isHighlight && 'is-highlight')}
                        onClick={() => void openDetail(item.id)}
                      >
                        <td>
                          <div className="cell-title">{item.title}</div>
                          <div className="cell-sub mono">{item.id}</div>
                        </td>
                        <td>
                          <StatusPill meta={metaOf(REVIEW_STATUS_META, item.reviewStatus)} />
                        </td>
                        <td>
                          <StatusPill meta={metaOf(SOURCE_META, item.source)} dot={false} />
                        </td>
                        <td>
                          {item.script ? (
                            <div>
                              <div className="cell-title sm">{truncate(item.script.name, 28)}</div>
                              <div className="cell-sub">
                                {SCRIPT_TYPE_LABEL[item.script.scriptType] || item.script.scriptType}
                              </div>
                            </div>
                          ) : item.automationLinkCount ? (
                            <Pill tone="blue">自动化关联 {item.automationLinkCount}</Pill>
                          ) : (
                            <span className="text-muted">无</span>
                          )}
                        </td>
                        <td>
                          <div className="pill-row">
                            {available.map((executor) => (
                              <StatusPill key={executor} meta={metaOf(EXECUTOR_META, executor)} dot={false} />
                            ))}
                          </div>
                        </td>
                        <td className="td-requirement">{requirementLabel(item, requirements)}</td>
                        <td className="text-muted">{formatDateTime(item.updatedAt || item.createdAt)}</td>
                        <td className="td-right td-actions" onClick={(event) => event.stopPropagation()}>
                          <div className="row-actions">
                            <IconButton icon="eye" label="查看详情" onClick={() => void openDetail(item.id)} />
                            {manage ? (
                              <IconButton icon="edit" label="编辑用例" onClick={() => openEdit(item)} />
                            ) : null}
                            {reviewer && (item.reviewStatus === 'DRAFT' || item.reviewStatus === 'REJECTED') ? (
                              <Button
                                size="sm"
                                variant="secondary"
                                loading={reviewBusy === `${item.id}:SUBMIT`}
                                disabled={Boolean(reviewBusy) && reviewBusy !== `${item.id}:SUBMIT`}
                                onClick={() => void runReview(item, 'SUBMIT')}
                              >
                                提交评审
                              </Button>
                            ) : null}
                            {reviewer && item.reviewStatus === 'PENDING' ? (
                              <>
                                <Button
                                  size="sm"
                                  variant="success"
                                  loading={reviewBusy === `${item.id}:APPROVE`}
                                  disabled={Boolean(reviewBusy) && reviewBusy !== `${item.id}:APPROVE`}
                                  onClick={() => void runReview(item, 'APPROVE')}
                                >
                                  通过
                                </Button>
                                <Button
                                  size="sm"
                                  variant="danger"
                                  disabled={Boolean(reviewBusy)}
                                  onClick={() => setRejectTarget(item)}
                                >
                                  驳回
                                </Button>
                              </>
                            ) : null}
                            {manage ? (
                              <IconButton
                                icon="trash"
                                label="删除用例"
                                tone="danger"
                                onClick={() => setDeleteTarget(item)}
                              />
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <div className="table-foot">
            <Pagination
              page={page}
              size={PAGE_SIZE}
              total={total}
              disabled={loading}
              onChange={(next) => setPage(next)}
            />
          </div>
        </div>
      </Card>

      {/* 新建 / 编辑用例 */}
      <Modal
        open={formOpen}
        title={editing ? '编辑用例' : '新建用例'}
        description="用例采用 Given / When / Then 结构；可关联一个脚本工程，也可仅由 AI Runtime 执行。"
        onClose={() => {
          if (!formSaving) setFormOpen(false);
        }}
        size="lg"
        closeOnOverlay={!formSaving}
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)} disabled={formSaving}>
              取消
            </Button>
            {!editing ? (
              <Button variant="secondary" loading={formSaving} onClick={() => void saveCase(true)}>
                创建并配置步骤
              </Button>
            ) : null}
            <Button variant="primary" loading={formSaving} onClick={() => void saveCase()}>
              {editing ? '保存修改' : '创建用例'}
            </Button>
          </>
        }
      >
        <form className="form-stack" onSubmit={submitForm}>
          {formError ? <Callout tone="error" title="保存失败">{formError}</Callout> : null}
          <Field label="用例标题" htmlFor="case-title" required error={formErrors.title}>
            <Input
              id="case-title"
              placeholder="例如：用户使用正确凭据登录"
              value={form.title}
              invalid={Boolean(formErrors.title)}
              onChange={(event) => {
                setForm((prev) => ({ ...prev, title: event.target.value }));
                setFormErrors((prev) => ({ ...prev, title: undefined }));
              }}
            />
          </Field>

          <div className="form-grid-2">
            <Field label="关联需求" htmlFor="case-requirement" hint="可不关联；关联后便于追溯">
              <Select
                id="case-requirement"
                value={form.requirementId}
                disabled={metaLoading}
                onChange={(event) => setForm((prev) => ({ ...prev, requirementId: event.target.value }))}
              >
                <option value="">不关联需求</option>
                {activeRequirements.map((requirement) => (
                  <option key={requirement.id} value={requirement.id}>
                    {requirement.title}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="关联脚本"
              htmlFor="case-script"
              hint={
                scripts.length === 0 && metaReady
                  ? '暂无可选脚本；不关联脚本时可关联接口/场景/UI 自动化用例'
                  : '可留空，不关联脚本时只能使用 AI Runtime'
              }
            >
              <Select
                id="case-script"
                value={form.scriptId}
                disabled={metaLoading}
                onChange={(event) => setForm((prev) => ({ ...prev, scriptId: event.target.value }))}
              >
                <option value="">无脚本（仅 AI Runtime）</option>
                {scripts.map((script) => (
                  <option key={script.id} value={script.id}>
                    {script.name} · {SCRIPT_TYPE_LABEL[script.scriptType] || script.scriptType}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {editing ? (
            <div className="capability-row">
              <span className="capability-label">自动化关联</span>
              <Button size="sm" variant="secondary" icon="plus" onClick={() => openLink(editing.id)}>关联接口/场景/UI 用例</Button>
              <span className="capability-text">文本用例通过关联的自动化资产执行；与脚本关联可同时存在。</span>
            </div>
          ) : null}

          <div className="bdd-form-grid">
            <Field label="Given 前置条件" htmlFor="case-given" required error={formErrors.given}>
              <Textarea
                id="case-given"
                rows={4}
                placeholder="例如：已打开 App 且处于未登录状态"
                value={form.given}
                invalid={Boolean(formErrors.given)}
                onChange={(event) => {
                  setForm((prev) => ({ ...prev, given: event.target.value }));
                  setFormErrors((prev) => ({ ...prev, given: undefined }));
                }}
              />
            </Field>
            <Field label="When 操作步骤" htmlFor="case-when" required error={formErrors.when}>
              <Textarea
                id="case-when"
                rows={4}
                placeholder="例如：输入用户名 tester 和密码 secret 并点击登录"
                value={form.when}
                invalid={Boolean(formErrors.when)}
                onChange={(event) => {
                  setForm((prev) => ({ ...prev, when: event.target.value }));
                  setFormErrors((prev) => ({ ...prev, when: undefined }));
                }}
              />
            </Field>
            <Field label="Then 预期结果" htmlFor="case-then" required error={formErrors.then}>
              <Textarea
                id="case-then"
                rows={4}
                placeholder="例如：进入首页并显示「登录成功」"
                value={form.then}
                invalid={Boolean(formErrors.then)}
                onChange={(event) => {
                  setForm((prev) => ({ ...prev, then: event.target.value }));
                  setFormErrors((prev) => ({ ...prev, then: undefined }));
                }}
              />
            </Field>
          </div>
          <button type="submit" hidden />
        </form>
      </Modal>

      {/* 用例详情 */}

      <Modal
        open={Boolean(stepDetail)}
        title="编辑执行步骤"
        description="步骤化执行按顺序确定性运行；AI Runtime 模式则由模型决策。保存后用例需要提交评审。"
        size="lg"
        onClose={() => { if (!stepSaving) setStepDetail(null); }}
        closeOnOverlay={!stepSaving}
        footer={<>
          <Button variant="secondary" disabled={stepSaving} onClick={() => setStepDetail(null)}>取消</Button>
          <Button variant="primary" loading={stepSaving} onClick={() => void saveSteps()}>保存步骤</Button>
        </>}
      >
        <div className="form-stack">
          {stepError ? <Callout tone="error" title="保存失败">{stepError}</Callout> : null}
          <div className="form-grid-2">
            <Field label="执行模式" htmlFor="case-step-mode" required>
              <Select id="case-step-mode" value={stepMode}
                onChange={(event) => setStepMode(event.target.value as ExecutionMode)}>
                <option value="AI">AI Runtime（模型决策）</option>
                <option value="STEPS">步骤化执行（确定性步骤）</option>
              </Select>
            </Field>
            <Field label="步骤数量" htmlFor="case-step-count">
              <Input id="case-step-count" readOnly value={`${stepRows.length} 条`} />
            </Field>
          </div>
          {stepMode === 'AI' ? (
            <Callout tone="info">AI Runtime 模式不需要步骤；切换到「步骤化执行」后添加 CLI/LAUNCH/ASSERT 等步骤。</Callout>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>#</th><th>类型</th><th>选择器</th><th>值</th><th>期望</th><th>超时(ms)</th><th>操作</th></tr></thead>
                <tbody>
                  {stepRows.map((step, index) => (
                    <tr key={`${step.id || 'new'}-${index}`}>
                      <td>{index + 1}</td>
                      <td>
                        <Select value={step.stepType}
                          onChange={(event) => updateStep(index, { stepType: event.target.value as StepType })}>
                          {UI_STEP_TYPES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                        </Select>
                      </td>
                      <td>
                        <Select value={step.selectorType || 'TEXT'}
                          onChange={(event) => updateStep(index, { selectorType: event.target.value as SelectorType })}>
                          {SELECTOR_TYPES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                        </Select>
                      </td>
                      <td><Input value={step.selector || ''} placeholder={step.stepType === 'LAUNCH' ? '包名/URL 填在值列' : '文本 / id / x,y'}
                        onChange={(event) => updateStep(index, { selector: event.target.value })} /></td>
                      <td><Input value={step.value || ''} placeholder={step.stepType === 'LAUNCH' ? 'com.android.settings' : '输入值/URL'}
                        onChange={(event) => updateStep(index, { value: event.target.value })} /></td>
                      <td><Input value={step.assertValue || ''} placeholder="断言期望值"
                        onChange={(event) => updateStep(index, { assertValue: event.target.value })} /></td>
                      <td><Input value={String(step.timeoutMs ?? 10000)} type="number"
                        onChange={(event) => updateStep(index, { timeoutMs: Number(event.target.value) || 10000 })} /></td>
                      <td>
                        <div className="row-actions">
                          <button type="button" className="icon-btn" disabled={index === 0} onClick={() => moveStep(index, -1)} title="上移">↑</button>
                          <button type="button" className="icon-btn" disabled={index === stepRows.length - 1} onClick={() => moveStep(index, 1)} title="下移">↓</button>
                          <button type="button" className="icon-btn" onClick={() => removeStep(index)} title="删除">×</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {stepMode === 'STEPS' ? (
            <Button size="sm" variant="secondary" icon="plus" onClick={addStep}>添加步骤</Button>
          ) : null}
        </div>
      </Modal>

      <Modal open={linkOpen} title="关联自动化用例" size="lg"
        onClose={() => { if (!linkSaving) setLinkOpen(false); }} closeOnOverlay={!linkSaving}
        footer={<><Button variant="secondary" onClick={() => setLinkOpen(false)} disabled={linkSaving}>取消</Button>
          <Button variant="primary" loading={linkSaving} onClick={() => void addLink()}>确认关联</Button></>}>
        <div className="form-stack">
          {linkError ? <Callout tone="error" title="关联失败">{linkError}</Callout> : null}
          <Field label="自动化类型" htmlFor="link-type">
            <Select id="link-type" value={linkType} onChange={(event) => {
              const next = event.target.value as AutomationTargetType;
              setLinkType(next);
              void loadLinkOptions(next);
            }}>
              <option value="API_CASE">接口用例 / 单步组件</option>
              <option value="API_SCENARIO">API 场景</option>
              <option value="UI_CASE">UI 自动化用例</option>
            </Select>
          </Field>
          <Field label="选择自动化用例" htmlFor="link-target" hint={linkLoading ? '加载中…' : '仅显示当前类型下可用的用例'}>
            <Select id="link-target" value={linkTarget} onChange={(event) => setLinkTarget(event.target.value)} disabled={linkLoading}>
              <option value="">请选择</option>
              {linkOptions.filter((option) => !automationLinks.some((link) => link.targetType === linkType && link.targetId === option.id))
                .map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
            </Select>
          </Field>
        </div>
      </Modal>

      <Drawer
        open={detailOpen}
        title={
          <span className="drawer-title-row">
            {detail?.title || '用例详情'}
            {detail ? <StatusPill meta={metaOf(REVIEW_STATUS_META, detail.reviewStatus)} /> : null}
          </span>
        }
        description={detail ? `用例 ID：${detail.id}` : undefined}
        onClose={() => setDetailOpen(false)}
        width={760}
        footer={
          detail ? (
            <>
              <Button variant="secondary" onClick={() => setDetailOpen(false)}>
                关闭
              </Button>
              {reviewer && (detail.reviewStatus === 'DRAFT' || detail.reviewStatus === 'REJECTED') ? (
                <Button
                  variant="primary"
                  icon="check"
                  loading={reviewBusy === `${detail.id}:SUBMIT`}
                  onClick={() => void runReview(detail, 'SUBMIT')}
                >
                  提交评审
                </Button>
              ) : null}
              {reviewer && detail.reviewStatus === 'PENDING' ? (
                <>
                  <Button
                    variant="danger"
                    icon="close"
                    onClick={() => setRejectTarget(detail)}
                    disabled={Boolean(reviewBusy)}
                  >
                    驳回
                  </Button>
                  <Button
                    variant="success"
                    icon="check"
                    loading={reviewBusy === `${detail.id}:APPROVE`}
                    onClick={() => void runReview(detail, 'APPROVE')}
                  >
                    通过
                  </Button>
                </>
              ) : null}
              {manage ? (
                <Button
                  variant="secondary"
                  icon="edit"
                  onClick={() => {
                    setDetailOpen(false);
                    openEdit(detail);
                  }}
                >
                  编辑
                </Button>
              ) : null}
            </>
          ) : null
        }
      >
        {detailLoading ? (
          <LoadingPanel text="正在加载用例详情…" />
        ) : detailError ? (
          <ErrorPanel
            message={detailError}
            onRetry={() => {
              if (detailId) void openDetail(detailId);
            }}
          />
        ) : detail ? (
          <div className="drawer-stack">
            <div className="detail-badges">
              <StatusPill meta={metaOf(SOURCE_META, detail.source)} dot={false} />
              {detail.modelId ? <Pill tone="purple">模型：{detail.modelId}</Pill> : null}
              <Pill tone="gray">关联需求：{requirementLabel(detail, requirements)}</Pill>
            </div>

            <section>
              <h4 className="detail-section-title">BDD 场景</h4>
              <div className="bdd-grid">
                <div className="bdd-col bdd-given">
                  <span className="bdd-tag">Given</span>
                  <p>{detail.given || '—'}</p>
                </div>
                <div className="bdd-col bdd-when">
                  <span className="bdd-tag">When</span>
                  <p>{detail.when || '—'}</p>
                </div>
                <div className="bdd-col bdd-then">
                  <span className="bdd-tag">Then</span>
                  <p>{detail.then || '—'}</p>
                </div>
              </div>
            </section>

            <section>
              <h4 className="detail-section-title">执行步骤</h4>
              <div className="capability-row">
                <span className="capability-label">执行模式</span>
                <Pill tone={detail.executionMode === 'STEPS' ? 'blue' : 'purple'}>
                  {detail.executionMode === 'STEPS' ? '步骤化执行' : 'AI Runtime'}
                </Pill>
                <span className="capability-text">
                  {detail.executionMode === 'STEPS'
                    ? `${detail.steps?.length || 0} 条确定性步骤`
                    : '按 BDD 由 AI Runtime 决策执行'}
                </span>
                {manage ? (
                  <Button size="sm" variant="secondary" onClick={() => openStepEditor(detail)}>编辑步骤</Button>
                ) : null}
              </div>
              {detail.executionMode === 'STEPS' && detail.steps?.length ? (
                <ol className="step-list">
                  {detail.steps.map((step) => (
                    <li key={step.id || step.seq}>
                      <span className="step-seq">{step.seq}</span>
                      <Pill tone="blue">{step.stepType}</Pill>
                      <span className="mono">{step.selectorType || ''} {step.selector || ''}</span>
                      {step.value ? <span className="text-muted">= {step.value}</span> : null}
                      {step.assertValue ? <span className="text-muted">期望 {step.assertValue}</span> : null}
                    </li>
                  ))}
                </ol>
              ) : null}
            </section>

            <section>
              <h4 className="detail-section-title">执行能力</h4>
              {detail.executionMode === 'STEPS' ? (
                <div className="script-card">
                  <span className="script-icon"><Icon name="terminal" size={18} /></span>
                  <div className="script-main">
                    <div className="script-name">步骤化执行</div>
                    <div className="script-meta">共 {detail.steps?.length || 0} 条确定性步骤，按顺序在真机/浏览器执行。</div>
                    <div className="script-meta">步骤可在上方「执行步骤」中继续编辑。</div>
                  </div>
                  <Pill tone="blue">步骤化执行</Pill>
                </div>
              ) : !detail.script && automationLinks.length > 0 ? (
                <div className="script-card">
                  <span className="script-icon"><Icon name="link" size={18} /></span>
                  <div className="script-main">
                    <div className="script-name">已关联自动化用例</div>
                    <div className="script-meta">
                      已关联 {automationLinks.length} 个：{automationLinks.map((link) => link.targetName).join('、')}
                    </div>
                    <div className="script-meta">该文本用例通过关联的接口/场景/UI 自动化资产执行，不依赖脚本工程。</div>
                  </div>
                  <Pill tone="blue">自动化关联</Pill>
                </div>
              ) : detail.script ? (
                <div className="script-card">
                  <span className="script-icon">
                    <Icon name="code" size={18} />
                  </span>
                  <div className="script-main">
                    <div className="script-name">{detail.script.name}</div>
                    <div className="script-meta">
                      类型：{SCRIPT_TYPE_LABEL[detail.script.scriptType] || detail.script.scriptType}
                      {detail.script.entryCommand ? ` · 入口命令：${detail.script.entryCommand}` : ''}
                      {detail.script.contractId ? ` · 契约：${detail.script.contractId}` : ''}
                    </div>
                    {detail.script.description ? <div className="script-meta">{detail.script.description}</div> : null}
                    {detail.script.inputs?.length || detail.script.outputs?.length ? (
                      <div className="script-meta">
                        {detail.script.inputs?.length ? `输入：${detail.script.inputs.join(', ')}` : ''}
                        {detail.script.outputs?.length ? ` · 输出：${detail.script.outputs.join(', ')}` : ''}
                      </div>
                    ) : null}
                  </div>
                  <Pill tone="blue">传统脚本</Pill>
                </div>
              ) : (
                <div className="script-card is-empty">
                  <span className="script-icon">
                    <Icon name="ai" size={18} />
                  </span>
                  <div className="script-main">
                    <div className="script-name">未关联脚本工程或自动化用例</div>
                    <div className="script-meta">该用例只能由 AI Runtime 执行，或先在「自动化关联」中关联接口/场景/UI 用例</div>
                  </div>
                  <Pill tone="purple">仅 AI Runtime</Pill>
                </div>
              )}
              <div className="capability-row">
                <span className="capability-label">可用执行器</span>
                <div className="pill-row">
                  {availableExecutorsFor(detail).map((executor) => (
                    <StatusPill key={executor} meta={metaOf(EXECUTOR_META, executor)} dot={false} />
                  ))}
                </div>
                <span className="capability-text">{capabilityText(detail, automationLinks.length > 0)}</span>
              </div>
              <div className="capability-row">
                <span className="capability-label">默认执行器</span>
                <StatusPill meta={metaOf(EXECUTOR_META, defaultExecutorFor(detail))} dot={false} />
                <span className="capability-text">
                  计划触发时若未覆盖执行器，按路由规则自动选择。
                </span>
              </div>
            </section>

            <section>
              <h4 className="detail-section-title">自动化用例关联</h4>
              <div className="capability-row">
                <span className="capability-label">关联</span>
                <Button size="sm" variant="secondary" icon="plus" onClick={() => openLink()}>关联接口/场景/UI 用例</Button>
                <span className="capability-text">轻量标记，不做断言级映射；显示最近执行状态。</span>
              </div>
              {automationLinks.length ? (
                <div className="table-wrap">
                  <table className="table">
                    <thead><tr><th>类型</th><th>自动化用例</th><th>最近状态</th><th /></tr></thead>
                    <tbody>{automationLinks.map((link) => (
                      <tr key={link.id}>
                        <td><Pill tone={link.targetType === 'API_SCENARIO' ? 'purple' : link.targetType === 'UI_CASE' ? 'blue' : 'slate'}>
                          {link.targetType === 'API_CASE' ? '接口用例' : link.targetType === 'API_SCENARIO' ? 'API 场景' : 'UI 用例'}
                        </Pill></td>
                        <td>{link.targetName}<div className="cell-sub mono">{link.targetId}</div></td>
                        <td><Pill tone={link.latestStatus === 'SUCCESS' ? 'green' : link.latestStatus === 'FAILED' ? 'red' : 'gray'}>
                          {link.latestStatus || '未执行'}
                        </Pill>{!link.targetEnabled ? <span className="cell-sub">已停用</span> : null}</td>
                        <td className="td-right"><Button size="sm" variant="ghost" onClick={() => void removeLink(link)}>移除</Button></td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              ) : <div className="field-hint">还没有关联自动化用例。</div>}
            </section>

            <section>
              <h4 className="detail-section-title">评审记录</h4>
              {detail.reviews && detail.reviews.length > 0 ? (
                <ol className="timeline">
                  {detail.reviews.map((review) => {
                    const actionMeta = metaOf(REVIEW_ACTION_META, review.action);
                    return (
                      <li key={review.id} className="timeline-item">
                        <span className={cx('timeline-dot', `tone-bg-${actionMeta.tone}`)} />
                        <div className="timeline-content">
                          <div className="timeline-head">
                            <StatusPill meta={actionMeta} dot={false} />
                            <span className="timeline-actor">{review.actor || '—'}</span>
                            <span className="timeline-time">{formatDateTime(review.createdAt)}</span>
                          </div>
                          {review.comment ? <p className="timeline-comment">{review.comment}</p> : null}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <EmptyState compact icon="audit" title="暂无评审记录" description="提交评审后，审批动作与意见会记录在这里" />
              )}
            </section>

            {detailFailure ? (
              <section>
                <h4 className="detail-section-title">失败分析</h4>
                <div className="failure-analysis-card">
                  <div className="failure-analysis-head">
                    <span className="failure-analysis-icon">
                      <Icon name="warning" size={17} />
                    </span>
                    <div className="failure-analysis-title">
                      {detailFailure.reason
                        ? metaOf(FAILURE_CATEGORY_META, detailFailure.reason).label
                        : '最近一次失败'}
                    </div>
                    {detailFailure.reason ? (
                      <StatusPill meta={metaOf(FAILURE_CATEGORY_META, detailFailure.reason)} dot={false} />
                    ) : null}
                  </div>
                  <p className="failure-analysis-summary">
                    {detailFailure.summary || '平台已记录失败任务，但未提供摘要。'}
                  </p>
                  <div className="failure-analysis-actions">
                    {detailFailure.reportUrl ? (
                      <a className="btn btn-secondary btn-sm" href={detailFailure.reportUrl} target="_blank" rel="noreferrer">
                        <Icon name="external" size={14} />
                        打开失败报告
                      </a>
                    ) : null}
                    <span className="failure-analysis-note">
                      <Icon name="info" size={13} />
                      由平台自动写入，不覆盖人工备注
                    </span>
                  </div>
                </div>
              </section>
            ) : null}

            <section>
              <h4 className="detail-section-title">元信息</h4>
              <div className="detail-meta-grid">
                <div>
                  <span>创建人</span>
                  <strong>{detail.createdBy || '—'}</strong>
                </div>
                <div>
                  <span>创建时间</span>
                  <strong>{formatDateTime(detail.createdAt)}</strong>
                </div>
                <div>
                  <span>更新时间</span>
                  <strong>{formatDateTime(detail.updatedAt)}</strong>
                </div>
                <div>
                  <span>来源</span>
                  <strong>{metaOf(SOURCE_META, detail.source).label}</strong>
                </div>
              </div>
            </section>
          </div>
        ) : null}
      </Drawer>

      <PromptDialog
        open={Boolean(rejectTarget)}
        title="驳回用例"
        message={
          rejectTarget ? (
            <span>
              即将驳回「<strong>{rejectTarget.title}</strong>」。驳回后用例可修改并重新提交评审。
            </span>
          ) : null
        }
        label="驳回原因"
        placeholder="请说明不通过的原因，便于修改后重新提交"
        confirmText="确认驳回"
        tone="danger"
        loading={rejectLoading}
        onClose={() => setRejectTarget(null)}
        onConfirm={(value) => void confirmReject(value)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除用例"
        message={
          deleteTarget ? (
            <span>
              确认删除用例「<strong>{deleteTarget.title}</strong>」？该操作不可撤销；若已被未完成计划引用，后端会拒绝删除。
            </span>
          ) : null
        }
        confirmText="删除"
        tone="danger"
        loading={deleteLoading}
        onConfirm={() => void confirmDelete()}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}

export function openCaseFromAi(caseId: string) {
  navigate(buildPath('/cases', { highlight: caseId }));
}
