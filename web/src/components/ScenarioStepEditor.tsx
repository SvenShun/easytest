import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Button, Field, Input, Select, Textarea } from './ui';

export type ScenarioStep = Record<string, any>;

const STEP_TYPES = [
  ['http', 'HTTP'], ['sql', 'SQL'], ['groovy', 'Groovy'], ['set', 'set'], ['assert', 'assert'],
  ['wait', 'wait'], ['component', '工程组件'], ['message', '消息'], ['if', 'if'], ['loop', 'loop'], ['once', 'once'], ['while', 'while'],
];

const DEFAULTS: Record<string, ScenarioStep> = {
  http: { type: 'http', name: 'HTTP 步骤', method: 'GET', path: '/api/health', assertions: [{ type: 'STATUS_CODE', operator: 'EQ', expected: 200 }] },
  sql: { type: 'sql', name: 'SQL 步骤', datasource: 'main', query: 'SELECT 1 AS n', extract: { n: 'rows[0].n' } },
  groovy: { type: 'groovy', name: 'Groovy 步骤', script: 'vars.put("key", "value")' },
  set: { type: 'set', name: '设置变量', variables: { key: 'value' } },
  assert: { type: 'assert', name: '断言', assertions: [{ type: 'VARIABLE', path: 'key', operator: 'EQ', expected: 'value' }] },
  wait: { type: 'wait', name: '等待', ms: 500 },
  component: { type: 'component', name: '工程组件', methodPath: 'com.example#case', description: '工程代码行为说明', inputs: {} },
  message: { type: 'message', name: '消息步骤', operation: 'produce', bootstrapServers: '127.0.0.1:9092', topic: 'easytest-topic', key: 'demo', value: { hello: 'world' } },
  if: { type: 'if', name: '条件分支', condition: '${flag} == yes', steps: [] },
  loop: { type: 'loop', name: '循环', dataset: 'rows', steps: [] },
  once: { type: 'once', name: '执行一次', steps: [] },
  while: { type: 'while', name: '条件循环', condition: '${i} < 3', maxIterations: 10, steps: [] },
};

function rows(value: unknown): ScenarioStep[] {
  return Array.isArray(value) ? value.filter((item) => item && typeof item === 'object') as ScenarioStep[] : [];
}

export function JsonField({ label, value, onChange }: { label: string; value: unknown; onChange: (next: unknown) => void }) {
  const pretty = value == null ? '' : JSON.stringify(value, null, 2);
  const [text, setText] = useState(pretty);
  const [error, setError] = useState('');
  useEffect(() => { setText(pretty); setError(''); }, [pretty]);
  return (
    <Field label={label} hint={error || 'JSON 格式；留空表示不配置'}>
      <Textarea rows={Math.min(8, Math.max(2, text.split('\n').length))} value={text}
        invalid={Boolean(error)}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          if (!next.trim()) { setError(''); onChange(undefined); return; }
          try { onChange(JSON.parse(next)); setError(''); }
          catch { setError('JSON 格式错误，暂未写回 YAML'); }
        }} />
    </Field>
  );
}

function KeyValueEditor({ label, value, onChange, addLabel = '添加一行' }: {
  label: string; value: unknown; onChange: (next: Record<string, unknown> | undefined) => void; addLabel?: string;
}) {
  const object = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const entries = Object.entries(object);
  const commit = (next: Array<[string, unknown]>) => {
    if (next.length === 0) { onChange(undefined); return; }
    onChange(Object.fromEntries(next));
  };
  return (
    <div className="field">
      <label className="field-label">{label}</label>
      <div className="kv-editor">
        {entries.length === 0 ? <div className="field-hint">未配置</div> : null}
        {entries.map(([key, val], index) => (
          <div className="kv-row" key={`${key}-${index}`}>
            <Input value={key} placeholder="名称"
              onChange={(event) => {
                const next = entries.map((item) => [...item] as [string, unknown]);
                next[index][0] = event.target.value;
                commit(next);
              }} />
            <Input value={typeof val === 'string' ? val : JSON.stringify(val)} placeholder="值，支持 ${变量}"
              onChange={(event) => {
                const next = entries.map((item) => [...item] as [string, unknown]);
                const raw = event.target.value;
                next[index][1] = raw;
                commit(next);
              }} />
            <button type="button" className="icon-btn" title="删除" onClick={() => commit(entries.filter((_, i) => i !== index))}>×</button>
          </div>
        ))}
        <Button size="sm" variant="ghost" onClick={() => commit([...entries, ['', '']])}>+ {addLabel}</Button>
      </div>
    </div>
  );
}

const ASSERTION_TYPES = ['STATUS_CODE', 'JSON_PATH', 'BODY_CONTAINS', 'HEADER_CONTAINS', 'RESPONSE_TIME_MS', 'XML_PATH', 'JSON_SCHEMA', 'SQL_ROW_COUNT', 'SQL_VALUE', 'VARIABLE'];
const ASSERTION_OPERATORS = ['EQ', 'NE', 'GT', 'GE', 'LT', 'LE', 'CONTAINS', 'NOT_CONTAINS', 'VALID', 'INVALID'];

function AssertionEditor({ label = '断言 assertions', value, onChange }: {
  label?: string; value: unknown; onChange: (next: Array<Record<string, unknown>> | undefined) => void;
}) {
  const rows = Array.isArray(value) ? value.filter((item) => item && typeof item === 'object') as Array<Record<string, unknown>> : [];
  const commit = (next: Array<Record<string, unknown>>) => onChange(next.length ? next : undefined);
  const patch = (index: number, key: string, nextValue: unknown) => {
    const next = rows.map((row) => ({ ...row }));
    next[index][key] = nextValue;
    commit(next);
  };
  return (
    <div className="field">
      <label className="field-label">{label}</label>
      <div className="assertion-editor">
        {rows.length === 0 ? <div className="field-hint">未配置断言；建议至少添加 STATUS_CODE 断言</div> : null}
        {rows.map((row, index) => (
          <div className="assertion-row" key={index}>
            <Select value={String(row.type || 'STATUS_CODE')} onChange={(event) => patch(index, 'type', event.target.value)}>
              {ASSERTION_TYPES.map((item) => <option key={item} value={item}>{item}</option>)}
            </Select>
            <Input value={String(row.path || '')} placeholder="JSONPath / header / 变量名（按类型）"
              onChange={(event) => patch(index, 'path', event.target.value)} />
            <Select value={String(row.operator || 'EQ')} onChange={(event) => patch(index, 'operator', event.target.value)}>
              {ASSERTION_OPERATORS.map((item) => <option key={item} value={item}>{item}</option>)}
            </Select>
            <Input value={String(row.expected ?? '')} placeholder="期望值"
              onChange={(event) => patch(index, 'expected', event.target.value)} />
            <button type="button" className="icon-btn" title="删除断言" onClick={() => commit(rows.filter((_, i) => i !== index))}>×</button>
          </div>
        ))}
        <Button size="sm" variant="ghost" onClick={() => commit([...rows, { type: 'STATUS_CODE', operator: 'EQ', expected: '200' }])}>+ 添加断言</Button>
      </div>
    </div>
  );
}

function SchemaInputs({ schema, values, onChange }: {
  schema: string; values: unknown; onChange: (next: Record<string, unknown>) => void;
}) {
  const parsed = useMemo(() => {
    try {
      const value = JSON.parse(schema);
      return value && typeof value === 'object' ? value as Record<string, unknown> : null;
    } catch {
      return null;
    }
  }, [schema]);
  const properties = parsed && parsed.properties && typeof parsed.properties === 'object'
    ? parsed.properties as Record<string, Record<string, unknown>> : null;
  const required = new Set(Array.isArray(parsed?.required) ? (parsed!.required as string[]) : []);
  if (!properties || Object.keys(properties).length === 0) {
    return <JsonField label="输入变量 inputs" value={values} onChange={(next) => onChange((next || {}) as Record<string, unknown>)} />;
  }
  const current = values && typeof values === 'object' ? values as Record<string, unknown> : {};
  const update = (name: string, value: unknown) => {
    const next = { ...current };
    if (value === '' || value === undefined) delete next[name]; else next[name] = value;
    onChange(next);
  };
  return (
    <div className="schema-form">
      <div className="schema-form-title">参数表单 <span className="text-muted">（由工程方法 inputSchema 生成）</span></div>
      {Object.entries(properties).map(([name, property]) => {
        const type = String(property.type || 'string');
        const description = property.description ? String(property.description) : '';
        const hint = `${required.has(name) ? '必填' : '可选'}${description ? ' · ' + description : ''}`;
        const enumValues = Array.isArray(property.enum) ? property.enum.map(String) : [];
        let control: ReactNode;
        if (type === 'boolean') {
          control = <Select value={current[name] === undefined ? '' : String(current[name])} onChange={(e) => update(name, e.target.value === '' ? '' : e.target.value === 'true')}>
            <option value="">未设置</option><option value="true">true</option><option value="false">false</option>
          </Select>;
        } else if (enumValues.length > 0) {
          control = <Select value={current[name] === undefined ? '' : String(current[name])} onChange={(e) => update(name, e.target.value)}>
            <option value="">未设置</option>{enumValues.map((value) => <option key={value} value={value}>{value}</option>)}
          </Select>;
        } else if (type === 'number' || type === 'integer') {
          control = <Input type="number" value={current[name] === undefined ? '' : String(current[name])}
            onChange={(e) => update(name, e.target.value === '' ? '' : Number(e.target.value))} />;
        } else if (type === 'object' || type === 'array') {
          control = <JsonField label="" value={current[name]} onChange={(value) => update(name, value)} />;
          return <div key={name} className="schema-field schema-field-json"><label className="field-label">{name}</label>{control}<div className="field-hint">{hint}</div></div>;
        } else {
          control = <Input value={current[name] === undefined ? '' : String(current[name])}
            onChange={(e) => update(name, e.target.value)} placeholder="${变量名} 或固定值" />;
        }
        return <Field key={name} label={name} hint={hint}>{control}</Field>;
      })}
    </div>
  );
}

function StepFields({ step, update, engineeringMethods = [] }: { step: ScenarioStep; update: (patch: ScenarioStep) => void; engineeringMethods?: Array<{ methodPath: string; name: string; description?: string | null; layer?: string; protocols?: string[]; inputSchema?: string | null; outputSchema?: string | null }> }) {
  const type = String(step.type || '').toLowerCase();
  switch (type) {
    case 'http':
      return (
        <div className="step-fields">
          <div className="form-grid-2">
            <Field label="方法"><Select value={step.method || 'GET'} onChange={(e) => update({ method: e.target.value })}>
              {['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].map((method) => <option key={method}>{method}</option>)}
            </Select></Field>
            <Field label="路径 / URL"><Input value={step.path || step.url || ''} onChange={(e) => update({ path: e.target.value, url: undefined })} /></Field>
          </div>
          <div className="form-grid-2">
            <KeyValueEditor label="Headers" value={step.headers} onChange={(headers) => update({ headers })} />
            <KeyValueEditor label="Query" value={step.query} onChange={(query) => update({ query })} />
          </div>
          <JsonField label="请求体 Body（JSON 或字符串）" value={step.body} onChange={(body) => update({ body })} />
          <div className="form-grid-2">
            <KeyValueEditor label="提取变量 extract" value={step.extract} onChange={(extract) => update({ extract })} />
            <Field label="超时（秒）"><Input type="number" value={step.timeoutSec || ''} onChange={(e) => update({ timeoutSec: e.target.value ? Number(e.target.value) : undefined })} /></Field>
          </div>
          <AssertionEditor value={step.assertions} onChange={(assertions) => update({ assertions })} />
        </div>
      );
    case 'sql':
      return (
        <div className="step-fields">
          <div className="form-grid-2">
            <Field label="数据源"><Input value={step.datasource || ''} onChange={(e) => update({ datasource: e.target.value })} /></Field>
            <Field label="参数 params"><Input value={Array.isArray(step.params) ? JSON.stringify(step.params) : step.params || ''} onChange={(e) => {
              try { update({ params: e.target.value ? JSON.parse(e.target.value) : undefined }); } catch { update({ params: e.target.value }); }
            }} /></Field>
          </div>
          <Field label="SQL"><Textarea rows={5} value={step.query || ''} onChange={(e) => update({ query: e.target.value })} /></Field>
          <div className="form-grid-2">
            <KeyValueEditor label="提取变量 extract" value={step.extract} onChange={(extract) => update({ extract })} />
            <div />
          </div>
          <AssertionEditor value={step.assertions} onChange={(assertions) => update({ assertions })} />
        </div>
      );
    case 'groovy':
      return <Field label="Groovy 脚本"><Textarea rows={8} className="yaml-editor" value={step.script || ''} onChange={(e) => update({ script: e.target.value })} /></Field>;
    case 'set':
      return <JsonField label="变量 variables" value={step.variables} onChange={(variables) => update({ variables })} />;
    case 'assert':
      return <AssertionEditor value={step.assertions} onChange={(assertions) => update({ assertions })} />;
    case 'wait':
      return <Field label="等待毫秒"><Input type="number" value={step.ms ?? 500} onChange={(e) => update({ ms: Number(e.target.value) })} /></Field>;
    case 'message':
    case 'kafka':
      return (
        <div className="step-fields">
          <div className="form-grid-2">
            <Field label="操作"><Select value={step.operation || 'produce'} onChange={(e) => update({ operation: e.target.value })}>
              <option value="produce">生产消息</option><option value="consume">消费消息</option>
            </Select></Field>
            <Field label="Bootstrap Servers"><Input value={step.bootstrapServers || ''} onChange={(e) => update({ bootstrapServers: e.target.value })} /></Field>
            <Field label="Topic"><Input value={step.topic || ''} onChange={(e) => update({ topic: e.target.value })} /></Field>
            <Field label="Key"><Input value={step.key || ''} onChange={(e) => update({ key: e.target.value })} /></Field>
          </div>
          <Field label="消息体 / value"><Textarea rows={5} value={typeof step.value === 'string' ? step.value : JSON.stringify(step.value || {}, null, 2)}
            onChange={(e) => { try { update({ value: JSON.parse(e.target.value) }); } catch { update({ value: e.target.value }); } }} /></Field>
          <div className="form-grid-2">
            <Field label="消费组 groupId"><Input value={step.groupId || ''} onChange={(e) => update({ groupId: e.target.value || undefined })} /></Field>
            <Field label="超时 ms"><Input type="number" value={step.timeoutMs || 10000} onChange={(e) => update({ timeoutMs: Number(e.target.value) })} /></Field>
          </div>
          <KeyValueEditor label="提取变量 extract" value={step.extract} onChange={(extract) => update({ extract })} />
        </div>
      );
    case 'component':
      return (
        <div className="step-fields">
          <Field label="工程方法 path" hint="测试工程中 @EasyContract 标注的方法，例如 com.example.LoginCases#login">
            <Input list="engineering-method-options" value={step.methodPath || ''} onChange={(e) => update({ methodPath: e.target.value })} />
            <datalist id="engineering-method-options">
              {engineeringMethods.map((item) => <option key={item.methodPath} value={item.methodPath}>{item.layer ? `[${item.layer}] ` : ''}{item.name}{item.protocols?.length ? ` · ${item.protocols.join('/')}` : ''}{item.description ? ` · ${item.description}` : ''}</option>)}
            </datalist>
          </Field>
          <Field label="行为说明" hint="平台展示用；复杂用例由工程代码实现">
            <Input value={step.description || ''} onChange={(e) => update({ description: e.target.value })} />
          </Field>
          {(() => {
            const method = engineeringMethods.find((item) => item.methodPath === step.methodPath);
            return method?.inputSchema
              ? <SchemaInputs schema={method.inputSchema} values={step.inputs} onChange={(inputs) => update({ inputs })} />
              : <JsonField label="输入变量 inputs" value={step.inputs} onChange={(inputs) => update({ inputs })} />;
          })()}
          {(() => {
            const method = engineeringMethods.find((item) => item.methodPath === step.methodPath);
            return method?.outputSchema
              ? <Field label="期望输出 outputs" hint={String(method.outputSchema)}>
                  <JsonField label="" value={step.outputs} onChange={(outputs) => update({ outputs })} />
                </Field>
              : <JsonField label="期望输出 outputs" value={step.outputs} onChange={(outputs) => update({ outputs })} />;
          })()}
          <Field label="超时（毫秒）"><Input type="number" value={step.timeoutMs || ''} onChange={(e) => update({ timeoutMs: e.target.value ? Number(e.target.value) : undefined })} /></Field>
        </div>
      );
    case 'if':
      return (
        <div className="step-fields">
          <Field label="条件 condition" hint="支持 ${var} == value，或 left/operator/right"><Input value={step.condition || ''} onChange={(e) => update({ condition: e.target.value })} /></Field>
        </div>
      );
    case 'loop':
      return (
        <div className="step-fields">
          <div className="form-grid-2">
            <Field label="dataset"><Input value={step.dataset || ''} onChange={(e) => update({ dataset: e.target.value || undefined })} /></Field>
            <Field label="times"><Input type="number" value={step.times || ''} onChange={(e) => update({ times: e.target.value ? Number(e.target.value) : undefined })} /></Field>
            <Field label="indexVar"><Input value={step.indexVar || ''} onChange={(e) => update({ indexVar: e.target.value || undefined })} /></Field>
            <Field label="itemVar"><Input value={step.itemVar || ''} onChange={(e) => update({ itemVar: e.target.value || undefined })} /></Field>
          </div>
          <JsonField label="items（与 dataset/times 三选一）" value={step.items} onChange={(items) => update({ items })} />
        </div>
      );
    case 'while':
      return (
        <div className="form-grid-2">
          <Field label="条件 condition"><Input value={step.condition || ''} onChange={(e) => update({ condition: e.target.value })} /></Field>
          <Field label="最大次数"><Input type="number" value={step.maxIterations ?? 20} onChange={(e) => update({ maxIterations: Number(e.target.value) })} /></Field>
        </div>
      );
    case 'once':
      return <div className="field-hint">once 控制器只执行一次其子步骤。</div>;
    default:
      return <JsonField label="步骤参数" value={Object.fromEntries(Object.entries(step).filter(([key]) => !['type', 'name'].includes(key)))} onChange={(fields) => update(fields as ScenarioStep)} />;
  }
}

function StepCard({ step, index, total, depth, onChange, onRemove, onMove, onDuplicate, engineeringMethods }: {
  step: ScenarioStep; index: number; total: number; depth: number;
  onChange: (next: ScenarioStep) => void; onRemove: () => void; onMove: (offset: number) => void;
  onDuplicate: () => void;
  engineeringMethods?: Array<{ methodPath: string; name: string; description?: string | null; layer?: string; protocols?: string[]; inputSchema?: string | null; outputSchema?: string | null }>;
}) {
  const type = String(step.type || 'http').toLowerCase();
  const [collapsed, setCollapsed] = useState(false);
  const summary = type === 'http' ? `${String(step.method || 'GET')} ${String(step.path || step.url || '')}`
    : type === 'sql' ? String(step.query || '').replace(/\s+/g, ' ').slice(0, 80)
    : type === 'component' ? String(step.methodPath || '')
    : type === 'message' || type === 'kafka' ? `${String(step.operation || 'produce')} ${String(step.topic || '')}`
    : type === 'wait' ? `${String(step.ms || 500)}ms`
    : type === 'loop' ? `dataset=${String(step.dataset || step.times || step.items || '')}`
    : type === 'if' || type === 'while' ? String(step.condition || '') : '';
  const update = (patch: ScenarioStep) => {
    const next: ScenarioStep = { ...step, ...patch };
    Object.keys(next).forEach((key) => { if (next[key] === undefined) delete next[key]; });
    onChange(next);
  };
  const childKey = type === 'if' ? ['steps', 'elseSteps'] : ['steps'];
  return (
    <div className={`structured-step ${depth > 0 ? 'is-child' : ''}`}>
      <div className="structured-step-head">
        <span className="structured-step-index">{index + 1}</span>
        <Select value={type} onChange={(event) => {
          const nextType = event.target.value;
          onChange({ ...DEFAULTS[nextType], name: step.name || DEFAULTS[nextType].name });
        }}>
          {STEP_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </Select>
        <Input value={step.name || ''} placeholder="步骤名称" onChange={(event) => update({ name: event.target.value })} />
        <div className="row-actions">
          <Button size="sm" variant="ghost" onClick={() => setCollapsed((value) => !value)}>{collapsed ? '展开' : '收起'}</Button>
          <Button size="sm" variant="ghost" disabled={index === 0} onClick={() => onMove(-1)}>上移</Button>
          <Button size="sm" variant="ghost" disabled={index === total - 1} onClick={() => onMove(1)}>下移</Button>
          <Button size="sm" variant="ghost" onClick={onDuplicate}>复制</Button>
          <Button size="sm" variant="ghost" onClick={onRemove}>删除</Button>
        </div>
      </div>
      {summary ? <div className="structured-step-summary">{summary}</div> : null}
      {collapsed ? null : <StepFields step={step} update={update} engineeringMethods={engineeringMethods} />}
      {collapsed ? null : childKey.map((key) => rows(step[key]).length || type === 'if' || type === 'loop' || type === 'once' || type === 'while' ? (
        <div className="structured-children" key={key}>
          <div className="structured-children-title">{key === 'elseSteps' ? 'else 分支' : '子步骤'}</div>
          <StepList steps={rows(step[key])} depth={depth + 1} engineeringMethods={engineeringMethods}
            onChange={(children) => update({ [key]: children })}
            allowHooks={false} />
        </div>
      ) : null)}
      {collapsed || depth !== 0 ? null : (
        <div className="structured-hooks">
          {(['before', 'after'] as const).map((key) => (
            <details key={key}>
              <summary>{key === 'before' ? '前置处理器' : '后置处理器'}（{rows(step[key]).length}）</summary>
              <StepList steps={rows(step[key])} depth={depth + 1} engineeringMethods={engineeringMethods}
                onChange={(hooks) => update({ [key]: hooks.length ? hooks : undefined })} allowHooks={false} />
            </details>
          ))}
        </div>
      )}
    </div>
  );
}

function StepList({ steps, depth, onChange, allowHooks = true, engineeringMethods = [] }: {
  steps: ScenarioStep[]; depth: number; onChange: (next: ScenarioStep[]) => void; allowHooks?: boolean;
  engineeringMethods?: Array<{ methodPath: string; name: string; description?: string | null; layer?: string; protocols?: string[]; inputSchema?: string | null; outputSchema?: string | null }>;
}) {
  const [newType, setNewType] = useState('http');
  const update = (index: number, next: ScenarioStep) => onChange(steps.map((item, i) => i === index ? next : item));
  const remove = (index: number) => onChange(steps.filter((_, i) => i !== index));
  const move = (index: number, offset: number) => {
    const target = index + offset;
    if (target < 0 || target >= steps.length) return;
    const next = [...steps];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };
  return (
    <div className="structured-step-list">
      {steps.map((step, index) => (
        <StepCard key={`${depth}-${index}`} step={step} index={index} total={steps.length} depth={depth}
          engineeringMethods={engineeringMethods}
          onChange={(next) => update(index, next)} onRemove={() => remove(index)} onMove={(offset) => move(index, offset)}
          onDuplicate={() => onChange([...steps.slice(0, index + 1), { ...step }, ...steps.slice(index + 1)])} />
      ))}
      <div className="row-actions">
        <Select value={newType} onChange={(event) => setNewType(event.target.value)}>
          {STEP_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </Select>
        <Button size="sm" variant="secondary" onClick={() => onChange([...steps, { ...DEFAULTS[newType] }])}>+ 添加步骤</Button>
      </div>
      {allowHooks && steps.length === 0 ? <div className="field-hint">还没有步骤，选择类型后点击“添加步骤”。</div> : null}
    </div>
  );
}

export function ScenarioStepEditor({ steps, onChange, engineeringMethods = [] }: {
  steps: ScenarioStep[]; onChange: (steps: ScenarioStep[]) => void;
  engineeringMethods?: Array<{ methodPath: string; name: string; description?: string | null; layer?: string; protocols?: string[]; inputSchema?: string | null; outputSchema?: string | null }>;
}) {
  return <StepList steps={steps} depth={0} onChange={onChange} engineeringMethods={engineeringMethods} />;
}
