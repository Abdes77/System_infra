// `workflowIssues` (step T08BS04, docs/design/part-08.md 2.20, 4.2a): a recording checker proves
// the exact call list (order, path, purpose, expect, scope) on a body with every step type under
// every trigger kind; a placeholder's issue comes back shifted into the whole text; a body that
// fails the shape never reaches the checker.
import { describe, expect, it } from 'vitest';
import {
  type FormulaChecker,
  type ScopeEntry,
  treeIssues,
  type WorkflowIssue,
  workflowIssues,
} from '../src/index.ts';

const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const f = (formula: string) => ({ formula });
const en = (text = 'Text') => ({ en: text });

const S = {
  a: id(1),
  b: id(2),
  c: id(3),
  d: id(4),
  e: id(5),
  g: id(6),
  h: id(7),
  k: id(8),
  i: id(9),
  j: id(10),
};
const TYPE = id(20);
const NOTE_TYPE = id(21);
const FIELD = id(22);
const CONN = id(24);

type Json = Record<string, unknown>;

/**
 * a (condition) -> then b (create `task`) -> c (update `task`) -> d (email);
 * else e (approval) -> approved g (wait) -> h (connector `posted`) -> k (notify);
 * rejected i (create `note`) -> j (update by formula).
 */
const steps: Json[] = [
  {
    id: S.a,
    type: 'condition',
    when: f('amount > 1000'),
    // biome-ignore lint/suspicious/noThenProperty: `then` is the condition branch member of the format (part-08 4.2a)
    then: S.b,
    else: S.e,
  },
  {
    id: S.b,
    type: 'createRecord',
    typeId: TYPE,
    values: { [FIELD]: f('title') },
    saveAs: 'task',
    next: S.c,
  },
  {
    id: S.c,
    type: 'updateRecord',
    target: { kind: 'var', name: 'task' },
    values: { [FIELD]: f('"x"') },
    next: S.d,
  },
  {
    id: S.d,
    type: 'email',
    to: [f('"sales@example.com"'), f('task.owner')],
    subject: { en: 'New {{ title }}', de: 'Neu {{ title }} {{1}}' },
    body: { en: 'Hello', fr: 'Bad {{' },
  },
  {
    id: S.e,
    type: 'approval',
    approvers: { userFields: [f('owner')] },
    escalateTo: { userFields: [f('manager')] },
    mode: 'any',
    title: en('Approve {record}'),
    approved: S.g,
    rejected: S.i,
  },
  { id: S.g, type: 'wait', until: f('due_date'), next: S.h },
  {
    id: S.h,
    type: 'callConnector',
    connectionId: CONN,
    operation: 'post_message',
    input: { channel: f('"sales"'), text: { en: 'Deal {{ title }}' } },
    outputs: [{ name: 'ts', pointer: '/ts', type: 'text' }],
    saveAs: 'posted',
    next: S.k,
  },
  { id: S.k, type: 'notify', to: { userFields: [f('posted.ts')] }, title: en('{count} posted') },
  { id: S.i, type: 'createRecord', typeId: NOTE_TYPE, values: {}, saveAs: 'note', next: S.j },
  {
    id: S.j,
    type: 'updateRecord',
    target: { kind: 'formula', typeId: TYPE, id: f('note.deal') },
    values: { [FIELD]: f('1') },
  },
];

const body = (trigger: Json): Json => ({
  name: en('Every step'),
  enabled: true,
  trigger,
  runAs: { kind: 'trigger' },
  start: S.a,
  steps,
});

type Call = Parameters<FormulaChecker>[0];
const recording = (answer: (call: Call) => WorkflowIssue[] = () => []) => {
  const calls: Call[] = [];
  const checker: FormulaChecker = (call) => {
    calls.push(call);
    return answer(call);
  };
  return { calls, checker };
};

const TASK: ScopeEntry = { name: 'task', kind: 'record', typeId: TYPE, from: S.b };
const POSTED: ScopeEntry = {
  name: 'posted',
  kind: 'outputs',
  outputs: [
    { name: 'status', type: 'number' },
    { name: 'ts', type: 'text' },
  ],
  from: S.h,
};
const NOTE: ScopeEntry = { name: 'note', kind: 'record', typeId: NOTE_TYPE, from: S.i };

/** The calls for the steps, given the trigger's variables `t`. */
const stepCalls = (t: ScopeEntry[]): Call[] => {
  const field = { field: FIELD, typeId: TYPE };
  return [
    {
      path: `steps.${S.a}.when`,
      formula: 'amount > 1000',
      purpose: 'condition',
      expect: 'boolean',
      scope: t,
    },
    {
      path: `steps.${S.b}.values.${FIELD}`,
      formula: 'title',
      purpose: 'value',
      expect: field,
      scope: t,
    },
    {
      path: `steps.${S.c}.values.${FIELD}`,
      formula: '"x"',
      purpose: 'value',
      expect: field,
      scope: [...t, TASK],
    },
    {
      path: `steps.${S.d}.to.0`,
      formula: '"sales@example.com"',
      purpose: 'value',
      expect: 'text',
      scope: [...t, TASK],
    },
    {
      path: `steps.${S.d}.to.1`,
      formula: 'task.owner',
      purpose: 'value',
      expect: 'text',
      scope: [...t, TASK],
    },
    { path: `steps.${S.d}.subject.de`, formula: 'title', purpose: 'value', scope: [...t, TASK] },
    { path: `steps.${S.d}.subject.de`, formula: '1', purpose: 'value', scope: [...t, TASK] },
    { path: `steps.${S.d}.subject.en`, formula: 'title', purpose: 'value', scope: [...t, TASK] },
    {
      path: `steps.${S.e}.approvers.userFields.0`,
      formula: 'owner',
      purpose: 'value',
      expect: 'user',
      scope: t,
    },
    {
      path: `steps.${S.e}.escalateTo.userFields.0`,
      formula: 'manager',
      purpose: 'value',
      expect: 'user',
      scope: t,
    },
    {
      path: `steps.${S.g}.until`,
      formula: 'due_date',
      purpose: 'value',
      expect: 'date_or_datetime',
      scope: t,
    },
    { path: `steps.${S.h}.input.channel`, formula: '"sales"', purpose: 'value', scope: t },
    { path: `steps.${S.h}.input.text.en`, formula: 'title', purpose: 'value', scope: t },
    {
      path: `steps.${S.k}.to.userFields.0`,
      formula: 'posted.ts',
      purpose: 'value',
      expect: 'user',
      scope: [...t, POSTED],
    },
    {
      path: `steps.${S.j}.target.id`,
      formula: 'note.deal',
      purpose: 'value',
      expect: { record: TYPE },
      scope: [...t, NOTE],
    },
    {
      path: `steps.${S.j}.values.${FIELD}`,
      formula: '1',
      purpose: 'value',
      expect: field,
      scope: [...t, NOTE],
    },
  ];
};

const USER: ScopeEntry = { name: 'trigger_user', kind: 'user' };
const OLD: ScopeEntry = { name: 'old', kind: 'record', typeId: TYPE };
const BAD_FR = { path: `steps.${S.d}.body.fr`, code: 'invalid_template', from: 4, to: 6 };

describe('workflowIssues', () => {
  it('sends every formula and placeholder to the checker in order, under every trigger kind', () => {
    const inputs = [{ name: 'amount', type: 'number' as const }];
    const cases: { trigger: Json; when: boolean; t: ScopeEntry[] }[] = [
      {
        trigger: {
          kind: 'record',
          typeId: TYPE,
          on: ['created', 'updated'],
          when: f('amount > 0'),
        },
        when: true,
        t: [OLD, USER],
      },
      { trigger: { kind: 'record', typeId: TYPE, on: ['created'] }, when: false, t: [USER] },
      { trigger: { kind: 'record', typeId: TYPE, on: ['deleted'] }, when: false, t: [USER] },
      {
        trigger: {
          kind: 'schedule',
          every: 'week',
          minute: 0,
          hour: 9,
          weekday: 1,
          timeZone: 'UTC',
        },
        when: false,
        t: [],
      },
      { trigger: { kind: 'button', typeId: TYPE }, when: false, t: [USER] },
      {
        trigger: { kind: 'webhook', inputs },
        when: false,
        t: [{ name: 'input', kind: 'inputs', inputs }],
      },
    ];
    for (const { trigger, when, t } of cases) {
      const { calls, checker } = recording();
      // The French body does not parse: its tree issue is there and it reaches no checker.
      expect(workflowIssues(body(trigger), checker)).toEqual([BAD_FR]);
      const triggerCall: Call = {
        path: 'trigger.when',
        formula: 'amount > 0',
        purpose: 'condition',
        expect: 'boolean',
        scope: t,
      };
      expect(calls).toEqual([...(when ? [triggerCall] : []), ...stepCalls(t)]);
      // A placeholder call has no `expect` member at all.
      expect(calls.filter((c) => c.path.includes('.subject.')).every((c) => !('expect' in c))).toBe(
        true,
      );
    }
  });

  it("shifts a placeholder's issue into the whole text and sorts all issues", () => {
    const { checker } = recording((call) => {
      if (call.formula === 'title') {
        return [{ path: call.path, code: 'unknown_name', from: 0, to: 5 }];
      }
      if (call.formula === '1') return [{ path: call.path, code: 'type_mismatch' }];
      if (call.formula === 'manager') {
        return [{ path: call.path, code: 'unknown_name', from: 0, to: 7, message: 'm' }];
      }
      return [];
    });
    const issues = workflowIssues(body({ kind: 'record', typeId: TYPE, on: ['created'] }), checker);
    expect(issues).toEqual([
      { path: `steps.${S.b}.values.${FIELD}`, code: 'unknown_name', from: 0, to: 5 },
      { path: `steps.${S.d}.body.fr`, code: 'invalid_template', from: 4, to: 6 },
      { path: `steps.${S.d}.subject.de`, code: 'type_mismatch' },
      { path: `steps.${S.d}.subject.de`, code: 'unknown_name', from: 7, to: 12 },
      { path: `steps.${S.d}.subject.en`, code: 'unknown_name', from: 7, to: 12 },
      {
        path: `steps.${S.e}.escalateTo.userFields.0`,
        code: 'unknown_name',
        from: 0,
        to: 7,
        message: 'm',
      },
      { path: `steps.${S.h}.input.text.en`, code: 'unknown_name', from: 8, to: 13 },
      { path: `steps.${S.j}.values.${FIELD}`, code: 'type_mismatch' },
    ]);
  });

  it('never calls the checker when the shape fails, and returns the shape issues', () => {
    for (const bad of [{ ...body({ kind: 'button' }), enabled: 'yes' }, null, 'text', []]) {
      const { calls, checker } = recording();
      expect(workflowIssues(bad, checker)).toEqual(treeIssues(bad));
      expect(calls).toEqual([]);
    }
    const { calls, checker } = recording();
    expect(workflowIssues({ ...body({ kind: 'button' }), enabled: 'yes' }, checker)).toEqual([
      { path: 'enabled', code: 'invalid_shape' },
    ]);
    expect(calls).toEqual([]);
  });

  it('keeps the tree issues next to the checker issues', () => {
    const { calls, checker } = recording();
    const scheduled = body({ kind: 'schedule', every: 'hour', minute: 0, timeZone: 'UTC' });
    const withTarget = {
      ...scheduled,
      steps: [...steps.slice(0, 9), { ...steps[9], target: { kind: 'trigger' } }],
    };
    expect(workflowIssues(withTarget, checker)).toEqual([
      BAD_FR,
      { path: `steps.${S.j}.target`, code: 'unknown_name' },
    ]);
    // The step still reaches the checker, its values without a known type.
    expect(calls.at(-1)).toEqual({
      path: `steps.${S.j}.values.${FIELD}`,
      formula: '1',
      purpose: 'value',
      scope: [NOTE],
    });
  });
});
