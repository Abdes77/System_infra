// The scope at each place of a workflow body (step T08BS04, docs/design/part-08.md 2.21, 4.2a):
// each trigger kind's variables, the declarations of the steps above in order, never another
// branch's or the step's own, and `unknown_name` for a record a step cannot name.
import { describe, expect, it } from 'vitest';
import { scopeAt, treeIssues, WORKFLOW_EVENTS } from '../src/index.ts';

const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const f = (formula = '1') => ({ formula });
const en = (text = 'Text') => ({ en: text });

const S = { a: id(1), b: id(2), c: id(3), d: id(4), e: id(5), g: id(6), h: id(7), i: id(8) };
const TYPE = id(20);
const OTHER_TYPE = id(21);
const UNKNOWN = id(99);

type Json = Record<string, unknown>;

/**
 * a (condition) -> then b (create `task`) -> c (create `sub`) -> d (connector `call`) -> e (wait);
 * else g (create `other`) -> h (wait).
 */
const steps: Json[] = [
  {
    id: S.a,
    type: 'condition',
    when: f('amount > 1000'),
    // biome-ignore lint/suspicious/noThenProperty: `then` is the condition branch member of the format (part-08 4.2a)
    then: S.b,
    else: S.g,
  },
  { id: S.b, type: 'createRecord', typeId: TYPE, values: {}, saveAs: 'task', next: S.c },
  { id: S.c, type: 'createRecord', typeId: OTHER_TYPE, values: {}, saveAs: 'sub', next: S.d },
  {
    id: S.d,
    type: 'callConnector',
    connectionId: id(30),
    operation: 'post',
    input: {},
    outputs: [{ name: 'ts', pointer: '/ts', type: 'text' }],
    saveAs: 'call',
    next: S.e,
  },
  { id: S.e, type: 'wait', hours: 1 },
  { id: S.g, type: 'createRecord', typeId: TYPE, values: {}, saveAs: 'other', next: S.h },
  { id: S.h, type: 'wait', hours: 1 },
];

const recordTrigger = { kind: 'record', typeId: TYPE, on: ['created', 'updated'] };
const body = (over: Json = {}): Json => ({
  name: en('Scope'),
  enabled: true,
  trigger: recordTrigger,
  runAs: { kind: 'trigger' },
  start: S.a,
  steps,
  ...over,
});

const OLD = { name: 'old', kind: 'record', typeId: TYPE };
const USER = { name: 'trigger_user', kind: 'user' };
const TASK = { name: 'task', kind: 'record', typeId: TYPE, from: S.b };
const SUB = { name: 'sub', kind: 'record', typeId: OTHER_TYPE, from: S.c };
const CALL = {
  name: 'call',
  kind: 'outputs',
  outputs: [
    { name: 'status', type: 'number' },
    { name: 'ts', type: 'text' },
  ],
  from: S.d,
};
const OTHER = { name: 'other', kind: 'record', typeId: TYPE, from: S.g };

describe("the trigger's variables", () => {
  const at = (trigger: Json) => scopeAt(body({ trigger }) as never, S.a);

  it('gives `old` only to a record trigger that fires on `updated`, `trigger_user` to record triggers', () => {
    expect(at(recordTrigger)).toEqual([OLD, USER]);
    expect(at({ kind: 'record', typeId: TYPE, on: ['updated'] })).toEqual([OLD, USER]);
    expect(at({ kind: 'record', typeId: TYPE, on: ['created'] })).toEqual([USER]);
    expect(at({ kind: 'record', typeId: TYPE, on: ['deleted'] })).toEqual([USER]);
  });

  it('gives `trigger_user` to a button, `input` to an incoming call and nothing to a schedule', () => {
    expect(at({ kind: 'button' })).toEqual([USER]);
    expect(at({ kind: 'button', typeId: TYPE, roles: [id(40)] })).toEqual([USER]);
    const inputs = [
      { name: 'amount', type: 'number' },
      { name: 'email', type: 'text' },
    ];
    expect(at({ kind: 'webhook', inputs })).toEqual([{ name: 'input', kind: 'inputs', inputs }]);
    expect(at({ kind: 'webhook', inputs: [] })).toEqual([
      { name: 'input', kind: 'inputs', inputs: [] },
    ]);
    expect(at({ kind: 'schedule', every: 'hour', minute: 5, timeZone: 'UTC' })).toEqual([]);
  });

  it('gives `input` with the names of the topic, all text, to an event, and no user', () => {
    for (const { topic, inputs } of WORKFLOW_EVENTS) {
      expect(at({ kind: 'event', topic }), topic).toEqual([
        {
          name: 'input',
          kind: 'inputs',
          inputs: inputs.map(({ name }) => ({ name, type: 'text' })),
        },
      ]);
    }
    // `where` narrows what starts a run, not what a formula may name.
    const where = { cause: ['unpaid'] };
    expect(at({ kind: 'event', topic: 'advertising.stopped', where })).toEqual(
      at({ kind: 'event', topic: 'advertising.stopped' }),
    );
    // A topic of a later build has no input this build can name,.
    const none = [{ name: 'input', kind: 'inputs', inputs: [] }];
    expect(at({ kind: 'event', topic: 'advertising.exploded' })).toEqual(none);
    // A name of `where` this build does not know takes nothing away from the ones it knows.
    expect(at({ kind: 'event', topic: 'advertising.stopped', where: { later: ['x'] } })).toEqual(
      at({ kind: 'event', topic: 'advertising.stopped' }),
    );
    // What is no body for reading either: nothing is in scope.
    expect(at({ kind: 'event', topic: '' })).toEqual([]);
  });

  it('keeps the records saved above a step in scope for a topic of a later build', () => {
    const later = body({ trigger: { kind: 'event', topic: 'advertising.exploded' } }) as never;
    expect(scopeAt(later, S.d).slice(1)).toEqual([TASK, SUB]);
  });
});

describe('the declarations of the steps above', () => {
  const b = body() as never;

  it('lists the steps above in order, top down, and never the step itself', () => {
    expect(scopeAt(b, S.a)).toEqual([OLD, USER]);
    expect(scopeAt(b, S.b)).toEqual([OLD, USER]);
    expect(scopeAt(b, S.c)).toEqual([OLD, USER, TASK]);
    expect(scopeAt(b, S.d)).toEqual([OLD, USER, TASK, SUB]);
    expect(scopeAt(b, S.e)).toEqual([OLD, USER, TASK, SUB, CALL]);
  });

  it('never shows an `else` step a `then` declaration, nor the other way round', () => {
    expect(scopeAt(b, S.g)).toEqual([OLD, USER]);
    expect(scopeAt(b, S.h)).toEqual([OLD, USER, OTHER]);
  });

  it('takes the first member naming a step as its parent', () => {
    // c is named by a's `else` first and by b's `next` second: b's `task` is not above c.
    const twice = body({
      steps: [
        {
          id: S.a,
          type: 'condition',
          when: f(),
          // biome-ignore lint/suspicious/noThenProperty: `then` is the condition branch member of the format (part-08 4.2a)
          then: S.b,
          else: S.c,
        },
        { id: S.b, type: 'createRecord', typeId: TYPE, values: {}, saveAs: 'task', next: S.c },
        { id: S.c, type: 'wait', hours: 1 },
      ],
    }) as never;
    expect(scopeAt(twice, S.c)).toEqual([OLD, USER]);
  });

  it("gives an unknown or unreachable step the trigger's variables, a bad shape nothing", () => {
    expect(scopeAt(b, UNKNOWN)).toEqual([OLD, USER]);
    const off = body({
      steps: [
        ...steps,
        { id: S.i, type: 'createRecord', typeId: TYPE, values: {}, saveAs: 'lost', next: UNKNOWN },
      ],
    });
    expect(scopeAt(off as never, S.i)).toEqual([OLD, USER]);
    // A cycle off the tree: neither step leads up to `start`.
    const cycle = body({
      steps: [
        ...steps,
        { id: S.i, type: 'createRecord', typeId: TYPE, values: {}, saveAs: 'x1', next: id(9) },
        { id: id(9), type: 'createRecord', typeId: TYPE, values: {}, saveAs: 'x2', next: S.i },
      ],
    });
    expect(scopeAt(cycle as never, S.i)).toEqual([OLD, USER]);
    expect(scopeAt(cycle as never, id(9))).toEqual([OLD, USER]);
    // No `start`: every step is off the tree.
    expect(scopeAt(body({ start: undefined }) as never, S.c)).toEqual([OLD, USER]);
    expect(scopeAt(body({ enabled: 'yes' }) as never, S.c)).toEqual([]);
    expect(scopeAt(null as never, S.c)).toEqual([]);
  });
});

describe("'unknown_name'", () => {
  const issue = (path: string) => ({ path, code: 'unknown_name' });
  /** Steps a -> b (create `task`) -> c (update target) -> d (notify about record). */
  const named = (target: Json, record: unknown, trigger: Json = recordTrigger) =>
    treeIssues(
      body({
        trigger,
        steps: [
          { id: S.a, type: 'createRecord', typeId: TYPE, values: {}, saveAs: 'task', next: S.b },
          {
            id: S.b,
            type: 'callConnector',
            connectionId: id(30),
            operation: 'post',
            input: {},
            saveAs: 'call',
            next: S.c,
          },
          { id: S.c, type: 'updateRecord', target, values: {}, next: S.d },
          { id: S.d, type: 'notify', to: {}, title: en(), record },
        ],
      }),
    );

  it('passes a record saved above and the trigger record', () => {
    expect(named({ kind: 'var', name: 'task' }, { var: 'task' })).toEqual([]);
    expect(named({ kind: 'trigger' }, 'trigger')).toEqual([]);
    expect(named({ kind: 'trigger' }, 'trigger', { kind: 'button', typeId: TYPE })).toEqual([]);
  });

  it('refuses a var from another branch at the two paths', () => {
    const issues = treeIssues(
      body({
        steps: [
          ...steps.slice(0, 5),
          {
            id: S.g,
            type: 'updateRecord',
            target: { kind: 'var', name: 'task' },
            values: {},
            next: S.h,
          },
          { id: S.h, type: 'notify', to: {}, title: en(), record: { var: 'sub' } },
        ],
      }),
    );
    expect(issues).toEqual([issue(`steps.${S.g}.target`), issue(`steps.${S.h}.record`)]);
  });

  it('refuses `old`, an unknown name and a connector call at the two paths', () => {
    for (const name of ['old', 'nothing', 'call']) {
      expect(named({ kind: 'var', name }, { var: name })).toEqual([
        issue(`steps.${S.c}.target`),
        issue(`steps.${S.d}.record`),
      ]);
    }
  });

  it('refuses `trigger` without a trigger record type at the two paths', () => {
    const triggers: Json[] = [
      { kind: 'schedule', every: 'day', minute: 0, hour: 8, timeZone: 'UTC' },
      { kind: 'record', typeId: TYPE, on: ['deleted'] },
      { kind: 'button' },
      { kind: 'webhook', inputs: [] },
      { kind: 'event', topic: 'advertising.lead.received' },
    ];
    for (const trigger of triggers) {
      expect(named({ kind: 'trigger' }, 'trigger', trigger)).toEqual([
        issue(`steps.${S.c}.target`),
        issue(`steps.${S.d}.record`),
      ]);
    }
  });

  it('checks the record named by a formula target nowhere', () => {
    const target = { kind: 'formula', typeId: TYPE, id: f('task.id') };
    expect(
      named(target, undefined, { kind: 'schedule', every: 'hour', minute: 0, timeZone: 'UTC' }),
    ).toEqual([]);
  });
});
