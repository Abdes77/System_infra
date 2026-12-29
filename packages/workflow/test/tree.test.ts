// The tree checks of a workflow body (step T08BS03, docs/design/part-08.md 2.18, 2.19, 4.2a):
// a valid body of every trigger kind and step type gives no issue; each code is shown with the
// exact `{ path, code }` list; the shape hides the tree until it passes; any value is taken
// without throwing. Valid bodies here also hold T08BS04's template and scope rules.
import { describe, expect, it } from 'vitest';
import { treeIssues } from '../src/index.ts';

const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const f = (formula = '1') => ({ formula });
const en = (text = 'Text') => ({ en: text });

const S = {
  a: id(1),
  b: id(2),
  c: id(3),
  d: id(4),
  e: id(5),
  g: id(6),
  h: id(7),
  i: id(8),
  j: id(9),
  k: id(10),
};
const UNKNOWN = id(99);
const TYPE = id(20);
const FIELD = id(21);
const ROLE = id(22);
const USER = id(23);
const CONN = id(24);

type Json = Record<string, unknown>;

/**
 * One step of each type, with nested branches: a (condition) -> then b (create) -> c (update)
 * -> d (email); else e (approval) -> approved g (wait) -> k (condition) -> then h (connector);
 * rejected i (create) -> j (notify about the record i saved).
 */
const everyStep: Json[] = [
  {
    id: S.a,
    name: { en: 'Big deal?', de: 'Großer Auftrag?' },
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
    to: [f('"sales@example.com"')],
    subject: { en: 'New {{ 1 + 1 }}' },
    body: en('Hello'),
  },
  {
    id: S.e,
    type: 'approval',
    approvers: { roles: [ROLE] },
    mode: 'all',
    title: en('Approve {record}'),
    dueHours: 48,
    escalateTo: { users: [USER] },
    approved: S.g,
    rejected: S.i,
  },
  { id: S.g, type: 'wait', hours: 2, next: S.k },
  {
    id: S.k,
    type: 'condition',
    when: f('true'),
    // biome-ignore lint/suspicious/noThenProperty: `then` is the condition branch member of the format (part-08 4.2a)
    then: S.h,
  },
  {
    id: S.h,
    type: 'callConnector',
    connectionId: CONN,
    operation: 'post_message',
    input: { channel: f('"sales"'), text: { en: 'Deal {{ "won" }}' } },
    outputs: [{ name: 'ts', pointer: '/message/ts', type: 'text' }],
    saveAs: 'posted',
  },
  {
    id: S.i,
    type: 'createRecord',
    typeId: TYPE,
    values: {},
    saveAs: 'note',
    next: S.j,
  },
  {
    id: S.j,
    type: 'notify',
    to: { users: [USER], roles: [ROLE], userFields: [f('"x"')] },
    title: en('{actor} rejected {record}'),
    body: en('Count {count}'),
    record: { var: 'note' },
  },
];

const recordTrigger = {
  kind: 'record',
  typeId: TYPE,
  on: ['created', 'updated'],
  fields: [FIELD],
  when: f('amount > 0'),
};

const base: Json = {
  name: en('Big deals'),
  description: en('Asks for approval of big deals.'),
  enabled: true,
  trigger: recordTrigger,
  runAs: { kind: 'trigger' },
  start: S.a,
  steps: everyStep,
};

const body = (over: Json = {}): Json => ({ ...base, ...over });
/** A body of the given steps, starting at `S.a`. */
const withSteps = (steps: Json[], over: Json = {}) => body({ start: S.a, steps, ...over });
const wait = (stepId: string, over: Json = {}): Json => ({
  id: stepId,
  type: 'wait',
  hours: 1,
  ...over,
});
const schedule = (over: Json) =>
  body({
    trigger: {
      kind: 'schedule',
      every: 'day',
      minute: 0,
      hour: 8,
      timeZone: 'Europe/Berlin',
      ...over,
    },
  });
const issue = (path: string, code: string) => ({ path, code });

describe('valid bodies', () => {
  it('gives no issue for every trigger kind, every step type and nested branches', () => {
    expect(new Set(everyStep.map((s) => s.type)).size).toBe(8);
    const triggers: Json[] = [
      recordTrigger,
      { kind: 'record', typeId: TYPE, on: ['deleted'] },
      { kind: 'schedule', every: 'hour', minute: 15, timeZone: 'UTC' },
      { kind: 'schedule', every: 'week', minute: 0, hour: 9, weekday: 1, timeZone: 'Asia/Tokyo' },
      { kind: 'schedule', every: 'month', minute: 30, hour: 6, monthDay: 28, timeZone: 'UTC' },
      { kind: 'button' },
      { kind: 'button', typeId: TYPE, roles: [ROLE] },
      { kind: 'webhook', inputs: [{ name: 'amount', type: 'number' }] },
    ];
    for (const trigger of triggers) expect(treeIssues(body({ trigger }))).toEqual([]);
    expect(treeIssues(body({ runAs: { kind: 'role', roleId: ROLE } }))).toEqual([]);
  });

  it('gives no issue for the trigger record as a target, or for no steps at all', () => {
    const steps = [
      { id: S.a, type: 'updateRecord', target: { kind: 'trigger' }, values: {}, next: S.b },
      { id: S.b, type: 'notify', to: {}, title: en('{record}'), record: 'trigger' },
    ];
    expect(treeIssues(withSteps(steps))).toEqual([]);
    expect(treeIssues(body({ start: undefined, steps: [] }))).toEqual([]);
  });
});

describe('the shape', () => {
  it("gives 'invalid_shape' at the member's path", () => {
    expect(treeIssues(body({ enabled: 'yes' }))).toEqual([issue('enabled', 'invalid_shape')]);
    expect(treeIssues(withSteps([wait(S.a, { until: f('today()') })]))).toEqual([
      issue(`steps.${S.a}`, 'invalid_shape'),
    ]);
  });

  it('gives one issue per unknown member', () => {
    expect(treeIssues(body({ x: 1, y: 2 }))).toEqual([
      issue('x', 'invalid_shape'),
      issue('y', 'invalid_shape'),
    ]);
    expect(treeIssues(withSteps([wait(S.a, { colour: 'red', size: 2 })]))).toEqual([
      issue(`steps.${S.a}.colour`, 'invalid_shape'),
      issue(`steps.${S.a}.size`, 'invalid_shape'),
    ]);
  });

  it('gives a step type that is not one of the eight one issue at its type', () => {
    expect(treeIssues(withSteps([{ id: S.a, type: 'loop', times: 3 }]))).toEqual([
      issue(`steps.${S.a}.type`, 'invalid_shape'),
    ]);
  });

  it('keeps the index in the path of a step without a string id', () => {
    expect(treeIssues(withSteps([{ type: 'wait', hours: 1 }]))).toEqual([
      issue('steps.0.id', 'invalid_shape'),
    ]);
    expect(treeIssues(withSteps([{ id: 7, type: 'wait', hours: 1 }]))).toEqual([
      issue('steps.0.id', 'invalid_shape'),
    ]);
  });

  it('takes null, an array and a string without throwing', () => {
    for (const value of [null, [], 'x', 0, undefined, true]) {
      expect(treeIssues(value)).toContainEqual(issue('', 'invalid_shape'));
    }
    expect(treeIssues(null)).toEqual([issue('', 'invalid_shape')]);
    expect(treeIssues([])).toEqual([issue('', 'invalid_shape')]);
    expect(treeIssues('x')).toEqual([issue('', 'invalid_shape')]);
  });

  it('takes a value that is not JSON (a throwing getter) without throwing', () => {
    const odd = {
      get name(): never {
        throw new Error('getter');
      },
    };
    expect(treeIssues(odd)).toEqual([issue('', 'invalid_shape')]);
  });

  it('hides the tree issues while the shape fails', () => {
    const tree = withSteps([wait(S.a, { next: UNKNOWN }), wait(S.a), wait(S.b)], {
      start: undefined,
    });
    expect(treeIssues(tree)).toEqual([
      issue('start', 'start_missing'),
      issue(`steps.${S.a}`, 'duplicate_step'),
      issue(`steps.${S.a}.next`, 'unknown_step'),
    ]);
    expect(treeIssues({ ...tree, enabled: 1 })).toEqual([issue('enabled', 'invalid_shape')]);
  });
});

describe("'invalid_schedule'", () => {
  it('reports each schedule member and refinement at its path', () => {
    expect(treeIssues(schedule({ minute: 60 }))).toEqual([
      issue('trigger.minute', 'invalid_schedule'),
    ]);
    expect(treeIssues(schedule({ hour: 24 }))).toEqual([issue('trigger.hour', 'invalid_schedule')]);
    expect(treeIssues(schedule({ hour: undefined }))).toEqual([
      issue('trigger.hour', 'invalid_schedule'),
    ]);
    expect(treeIssues(schedule({ every: 'hour' }))).toEqual([
      issue('trigger.hour', 'invalid_schedule'),
    ]);
    expect(treeIssues(schedule({ weekday: 3 }))).toEqual([
      issue('trigger.weekday', 'invalid_schedule'),
    ]);
    expect(treeIssues(schedule({ every: 'week' }))).toEqual([
      issue('trigger.weekday', 'invalid_schedule'),
    ]);
    expect(treeIssues(schedule({ every: 'month', monthDay: 29 }))).toEqual([
      issue('trigger.monthDay', 'invalid_schedule'),
    ]);
    expect(treeIssues(schedule({ timeZone: 'Mars/Olympus_Mons' }))).toEqual([
      issue('trigger.timeZone', 'invalid_schedule'),
    ]);
    expect(treeIssues(schedule({ timeZone: '+01:00' }))).toEqual([
      issue('trigger.timeZone', 'invalid_schedule'),
    ]);
  });

  it("leaves other schedule members 'invalid_shape'", () => {
    expect(treeIssues(schedule({ every: 'year' }))).toEqual([
      issue('trigger.every', 'invalid_shape'),
    ]);
  });
});

describe("'too_many_steps' and 'too_large'", () => {
  it("gives 'too_many_steps' at steps for 101 steps", () => {
    const steps = Array.from({ length: 101 }, (_, i) =>
      wait(id(1000 + i), i < 100 ? { next: id(1001 + i) } : {}),
    );
    expect(treeIssues(withSteps(steps, { start: id(1000) }))).toEqual([
      issue('steps', 'too_many_steps'),
    ]);
    expect(treeIssues(withSteps(steps.slice(0, 100), { start: id(1000) }))).toEqual([
      issue(`steps.${id(1099)}.next`, 'unknown_step'),
    ]);
  });

  it("gives 'too_large' for zod's limits and the limit refinements", () => {
    expect(treeIssues(body({ name: en('x'.repeat(201)) }))).toEqual([
      issue('name.en', 'too_large'),
    ]);
    const many = Object.fromEntries(
      ['en', ...Array.from({ length: 20 }, (_, i) => `x${'abcdefghijklmnopqrstu'[i]}`)].map((t) => [
        t,
        'Text',
      ]),
    );
    expect(treeIssues(body({ name: many }))).toEqual([issue('name', 'too_large')]);
    expect(
      treeIssues(withSteps([{ id: S.a, type: 'condition', when: f('x'.repeat(4001)) }])),
    ).toEqual([issue(`steps.${S.a}.when.formula`, 'too_large')]);
    const email = {
      id: S.a,
      type: 'email',
      to: Array.from({ length: 21 }, () => f('"a@b.c"')),
      subject: en(),
      body: en(),
    };
    expect(treeIssues(withSteps([email]))).toEqual([issue(`steps.${S.a}.to`, 'too_large')]);
    expect(treeIssues(withSteps([wait(S.a, { hours: 8761 })]))).toEqual([
      issue(`steps.${S.a}.hours`, 'too_large'),
    ]);
  });

  it("gives the recipients total 'too_large' at the recipients' path", () => {
    const step = {
      id: S.a,
      type: 'notify',
      to: { users: Array.from({ length: 101 }, () => USER), roles: [], userFields: [] },
      title: en(),
    };
    expect(treeIssues(withSteps([step]))).toEqual([]);
    const over = { ...step, to: { users: step.to.users, roles: Array(100).fill(ROLE) } };
    expect(treeIssues(withSteps([over]))).toEqual([issue(`steps.${S.a}.to`, 'too_large')]);
  });
});

describe("'invalid_name'", () => {
  it('reports every name of the name list that fails its pattern', () => {
    const steps = [
      { id: S.a, type: 'createRecord', typeId: TYPE, values: {}, saveAs: 'Task', next: S.b },
      { id: S.b, type: 'updateRecord', target: { kind: 'var', name: '1x' }, values: {}, next: S.c },
      { id: S.c, type: 'notify', to: {}, title: en(), record: { var: 'my-task' }, next: S.d },
      {
        id: S.d,
        type: 'callConnector',
        connectionId: CONN,
        operation: 'Post',
        input: { 'bad channel': f('1'), ok: f('2') },
        outputs: [{ name: 'x'.repeat(41), pointer: '/a', type: 'text' }],
      },
    ];
    const trigger = { kind: 'webhook', inputs: [{ name: 'Amount', type: 'number' }] };
    expect(treeIssues(withSteps(steps, { trigger }))).toEqual([
      issue(`steps.${S.a}.saveAs`, 'invalid_name'),
      issue(`steps.${S.b}.target.name`, 'invalid_name'),
      issue(`steps.${S.c}.record.var`, 'invalid_name'),
      issue(`steps.${S.d}.input.bad channel`, 'invalid_name'),
      issue(`steps.${S.d}.operation`, 'invalid_name'),
      issue(`steps.${S.d}.outputs.0.name`, 'invalid_name'),
      issue('trigger.inputs.0.name', 'invalid_name'),
    ]);
  });

  it("leaves a missing name or one that is not a text 'invalid_shape'", () => {
    const inputs = [{ type: 'text' }, { name: 5, type: 'text' }];
    expect(treeIssues(body({ trigger: { kind: 'webhook', inputs } }))).toEqual([
      issue('trigger.inputs.0.name', 'invalid_shape'),
      issue('trigger.inputs.1.name', 'invalid_shape'),
    ]);
    const output = { id: S.a, type: 'callConnector', connectionId: CONN, operation: 'run' };
    const outputs = [{ pointer: '/a', type: 'text' }];
    expect(treeIssues(withSteps([{ ...output, input: {}, outputs }]))).toEqual([
      issue(`steps.${S.a}.outputs.0.name`, 'invalid_shape'),
    ]);
  });

  it('reports the reserved names of a saveAs', () => {
    const steps = ['old', 'input', 'trigger_user', 'id'].map((saveAs, i) => ({
      id: id(1 + i),
      type: 'createRecord',
      typeId: TYPE,
      values: {},
      saveAs,
      ...(i < 3 ? { next: id(2 + i) } : {}),
    }));
    expect(treeIssues(withSteps(steps))).toEqual([
      issue(`steps.${S.a}.saveAs`, 'invalid_name'),
      issue(`steps.${S.b}.saveAs`, 'invalid_name'),
      issue(`steps.${S.c}.saveAs`, 'invalid_name'),
      issue(`steps.${S.d}.saveAs`, 'invalid_name'),
    ]);
  });
});

describe("'name_taken'", () => {
  it('reports a saveAs of an earlier step in any branch, and an output named status', () => {
    const steps = [
      {
        id: S.a,
        type: 'condition',
        when: f('true'),
        // biome-ignore lint/suspicious/noThenProperty: `then` is the condition branch member of the format (part-08 4.2a)
        then: S.b,
        else: S.c,
      },
      { id: S.b, type: 'createRecord', typeId: TYPE, values: {}, saveAs: 'task' },
      {
        id: S.c,
        type: 'callConnector',
        connectionId: CONN,
        operation: 'run',
        input: {},
        outputs: [
          { name: 'id', pointer: '/id', type: 'text' },
          { name: 'status', pointer: '/status', type: 'number' },
        ],
        saveAs: 'task',
      },
    ];
    expect(treeIssues(withSteps(steps))).toEqual([
      issue(`steps.${S.c}.outputs.1.name`, 'name_taken'),
      issue(`steps.${S.c}.saveAs`, 'name_taken'),
    ]);
  });
});

describe('the tree', () => {
  it("gives 'duplicate_step' for every step whose id occurs earlier", () => {
    const steps = [wait(S.a, { next: S.b }), wait(S.b), wait(S.b, { hours: 3 })];
    expect(treeIssues(withSteps(steps))).toEqual([issue(`steps.${S.b}`, 'duplicate_step')]);
  });

  it("gives 'unknown_step' at start or at the member naming no step", () => {
    expect(treeIssues(withSteps([wait(S.a, { next: UNKNOWN })]))).toEqual([
      issue(`steps.${S.a}.next`, 'unknown_step'),
    ]);
    const approval = {
      id: S.a,
      type: 'approval',
      approvers: {},
      mode: 'any',
      title: en(),
      approved: S.b,
      rejected: UNKNOWN,
    };
    expect(treeIssues(withSteps([approval, wait(S.b)]))).toEqual([
      issue(`steps.${S.a}.rejected`, 'unknown_step'),
    ]);
    expect(treeIssues(withSteps([wait(S.a)], { start: UNKNOWN }))).toEqual([
      issue('start', 'unknown_step'),
      issue(`steps.${S.a}`, 'unreachable_step'),
    ]);
  });

  it("gives 'step_reached_twice' at every member naming a step after its parent", () => {
    const condition = {
      id: S.a,
      type: 'condition',
      when: f('true'),
      // biome-ignore lint/suspicious/noThenProperty: `then` is the condition branch member of the format (part-08 4.2a)
      then: S.b,
      else: S.b,
    };
    expect(treeIssues(withSteps([condition, wait(S.b)]))).toEqual([
      issue(`steps.${S.a}.else`, 'step_reached_twice'),
    ]);
    // The start is the parent of `a`; `b` going back to it is a second way in.
    expect(treeIssues(withSteps([wait(S.a, { next: S.b }), wait(S.b, { next: S.a })]))).toEqual([
      issue(`steps.${S.b}.next`, 'step_reached_twice'),
    ]);
  });

  it("gives a step naming itself 'step_reached_twice'", () => {
    expect(treeIssues(withSteps([wait(S.a, { next: S.a })]))).toEqual([
      issue(`steps.${S.a}.next`, 'step_reached_twice'),
    ]);
    expect(treeIssues(withSteps([wait(S.a), wait(S.b, { next: S.b })]))).toEqual([
      issue(`steps.${S.b}`, 'unreachable_step'),
      issue(`steps.${S.b}.next`, 'step_reached_twice'),
    ]);
  });

  it("gives 'unreachable_step' for each step not reached from start", () => {
    expect(treeIssues(withSteps([wait(S.a), wait(S.b)]))).toEqual([
      issue(`steps.${S.b}`, 'unreachable_step'),
    ]);
  });

  it("gives a two-step cycle off the tree 'unreachable_step' for both", () => {
    const steps = [wait(S.a), wait(S.b, { next: S.c }), wait(S.c, { next: S.b })];
    expect(treeIssues(withSteps(steps))).toEqual([
      issue(`steps.${S.b}`, 'unreachable_step'),
      issue(`steps.${S.c}`, 'unreachable_step'),
    ]);
  });

  it("gives 'start_missing' when steps exist without start, and no unreachable step", () => {
    expect(treeIssues(withSteps([wait(S.a), wait(S.b)], { start: undefined }))).toEqual([
      issue('start', 'start_missing'),
    ]);
  });
});

describe("'deleted_alone'", () => {
  it('reports deleted with another event at trigger.on', () => {
    const trigger = { kind: 'record', typeId: TYPE, on: ['created', 'deleted'] };
    expect(treeIssues(body({ trigger }))).toEqual([issue('trigger.on', 'deleted_alone')]);
  });
});

describe('the order', () => {
  it('sorts by path, then code', () => {
    const steps = [
      wait(S.c, { next: UNKNOWN }),
      { id: S.b, type: 'createRecord', typeId: TYPE, values: {}, saveAs: 'old', next: S.b },
      wait(S.a, { next: S.c }),
    ];
    const trigger = { kind: 'record', typeId: TYPE, on: ['deleted', 'updated'] };
    expect(treeIssues(withSteps(steps, { trigger }))).toEqual([
      issue(`steps.${S.b}`, 'unreachable_step'),
      issue(`steps.${S.b}.next`, 'step_reached_twice'),
      issue(`steps.${S.b}.saveAs`, 'invalid_name'),
      issue(`steps.${S.c}.next`, 'unknown_step'),
      issue('trigger.on', 'deleted_alone'),
    ]);
  });

  it('sorts shape issues the same way, whatever order zod reports them in', () => {
    expect(treeIssues({ ...body({ enabled: 'no' }), b: 1, a: 2 })).toEqual([
      issue('a', 'invalid_shape'),
      issue('b', 'invalid_shape'),
      issue('enabled', 'invalid_shape'),
    ]);
  });
});
