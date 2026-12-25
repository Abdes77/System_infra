// The strict shape of a workflow body (step T08BS01, docs/design/part-08.md 4.2a): every trigger
// kind and every step type is accepted; each rule of the shape refuses one case, with the zod
// path asserted, and each limit is accepted at the limit and refused one over.
import { describe, expect, it } from 'vitest';
import {
  treeIssues,
  WORKFLOW_LIMITS,
  type WorkflowBody,
  workflowBodySchema,
  workflowInputSchema,
} from '../src/index.ts';

const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const ids = (count: number, from = 100) => Array.from({ length: count }, (_, i) => id(from + i));
const f = (formula = '1') => ({ formula });
const en = (text = 'Text') => ({ en: text });
const languages = (count: number) => {
  const tags = [
    'en',
    ...Array.from({ length: count - 1 }, (_, i) => `x${'abcdefghijklmnopqrstuvwxyz'[i]}`),
  ];
  return Object.fromEntries(tags.map((t) => [t, 'Text']));
};
const names = (count: number) => Array.from({ length: count }, (_, i) => `n${i}`);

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
};
const TYPE = id(20);
const FIELD = id(21);
const ROLE = id(22);
const USER = id(23);
const CONN = id(24);

/** One step of each type, as a tree: condition -> (create -> update -> email) | (approval ...). */
const everyStep = [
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
    to: [f('owner.email')],
    subject: { en: 'New {{ title }}' },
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
  { id: S.g, type: 'wait', hours: 2, next: S.h },
  {
    id: S.h,
    type: 'callConnector',
    connectionId: CONN,
    operation: 'post_message',
    input: { channel: f('"sales"'), text: { en: 'Deal {{ title }}' } },
    outputs: [{ name: 'ts', pointer: '/message/ts', type: 'text' }],
    saveAs: 'posted',
    next: S.j,
  },
  {
    id: S.j,
    type: 'ai',
    instruction: { en: 'Summarise {{ title }}', de: 'Fasse {{ title }} zusammen' },
    output: { kind: 'choice', options: ['Hot', 'Cold'] },
    saveAs: 'summary',
  },
  {
    id: S.i,
    type: 'notify',
    to: { users: [USER], roles: [ROLE], userFields: [f('owner')] },
    title: en('{actor} rejected {record}'),
    body: en('Count {count}'),
    record: 'trigger',
  },
];

const base = {
  name: en('Big deals'),
  description: en('Asks for approval of big deals.'),
  enabled: true,
  trigger: {
    kind: 'record',
    typeId: TYPE,
    on: ['created', 'updated'],
    fields: [FIELD],
    when: f('amount > 0'),
  },
  runAs: { kind: 'trigger' },
  start: S.a,
  steps: everyStep,
};

type Json = Record<string, unknown>;
const body = (over: Json = {}): Json => ({ ...base, ...over });
const withTrigger = (trigger: Json) => body({ trigger });
/** A body whose only step is `step` (an `id` is added). */
const withStep = (step: Json) => body({ start: S.a, steps: [{ id: S.a, ...step }] });
const schedule = (over: Json) =>
  withTrigger({
    kind: 'schedule',
    every: 'day',
    minute: 0,
    hour: 8,
    timeZone: 'Europe/Berlin',
    ...over,
  });

const notify = (over: Json = {}) => ({ type: 'notify', to: {}, title: en(), ...over });
const approval = (over: Json = {}) => ({
  type: 'approval',
  approvers: {},
  mode: 'any',
  title: en(),
  ...over,
});
const create = (over: Json = {}) => ({ type: 'createRecord', typeId: TYPE, values: {}, ...over });
const update = (over: Json = {}) => ({
  type: 'updateRecord',
  target: { kind: 'trigger' },
  values: {},
  ...over,
});
const email = (over: Json = {}) => ({ type: 'email', to: [], subject: en(), body: en(), ...over });
const ai = (over: Json = {}) => ({
  type: 'ai',
  instruction: en('Summarise {{ title }}'),
  output: { kind: 'text' },
  saveAs: 'summary',
  ...over,
});
const call = (over: Json = {}) => ({
  type: 'callConnector',
  connectionId: CONN,
  operation: 'run',
  input: {},
  ...over,
});

function accepted(input: unknown) {
  const r = workflowBodySchema.safeParse(input);
  expect(r.error?.issues ?? []).toEqual([]);
}
/** The distinct paths of the issues; fails when the input is accepted. */
function refusedAt(input: unknown): string[] {
  const r = workflowBodySchema.safeParse(input);
  expect(r.success).toBe(false);
  return [...new Set((r.error?.issues ?? []).map((i) => i.path.join('.')))];
}

describe('accepted bodies', () => {
  it('accepts a body with every step type, and parses to the same value', () => {
    const r = workflowBodySchema.safeParse(base);
    expect(r.error).toBeUndefined();
    const parsed: WorkflowBody | undefined = r.data;
    expect(parsed).toEqual(base);
    expect(new Set(everyStep.map((s) => s.type))).toEqual(
      new Set([
        'condition',
        'createRecord',
        'updateRecord',
        'email',
        'notify',
        'approval',
        'wait',
        'callConnector',
        'ai',
      ]),
    );
  });

  it('accepts every trigger kind', () => {
    accepted(withTrigger({ kind: 'record', typeId: TYPE, on: ['deleted'] }));
    accepted(schedule({ every: 'hour', minute: 15, hour: undefined }));
    accepted(schedule({ every: 'day', minute: 0, hour: 0 }));
    accepted(schedule({ every: 'week', minute: 59, hour: 23, weekday: 1 }));
    accepted(
      schedule({
        every: 'month',
        hour: 6,
        monthDay: 28,
        timeZone: 'America/Argentina/Buenos_Aires',
      }),
    );
    accepted(schedule({ timeZone: 'UTC' }));
    accepted(withTrigger({ kind: 'button' }));
    accepted(withTrigger({ kind: 'button', typeId: TYPE, roles: [ROLE] }));
    accepted(withTrigger({ kind: 'webhook', inputs: [] }));
    accepted(
      withTrigger({
        kind: 'webhook',
        inputs: [
          { name: 'amount', type: 'number' },
          { name: 'on', type: 'date' },
        ],
      }),
    );
    accepted(withTrigger({ kind: 'event', topic: 'advertising.started' }));
    accepted(
      withTrigger({
        kind: 'event',
        topic: 'advertising.stopped',
        where: { level: ['tenant'], cause: ['unpaid', 'limit'] },
      }),
    );
  });

  it('accepts a draft: no start, no steps, empty recipient lists, empty formulas', () => {
    const { start: _start, description: _description, ...rest } = base;
    accepted({ ...rest, steps: [] });
    accepted(withStep(notify({ to: { users: [], roles: [], userFields: [] } })));
    accepted(withStep(approval({ approvers: {}, escalateTo: {} })));
    accepted(withStep(email({ to: [] })));
    accepted(withStep({ type: 'condition', when: f('') }));
    accepted(body({ runAs: { kind: 'role', roleId: ROLE } }));
  });

  it('accepts the other update targets and notify records', () => {
    accepted(withStep(update({ target: { kind: 'trigger' } })));
    accepted(withStep(update({ target: { kind: 'formula', typeId: TYPE, id: f('lookup') } })));
    accepted(withStep(notify({ record: { var: 'task' } })));
    accepted(withStep({ type: 'wait', until: f('due_date') }));
  });
});

describe('strict objects', () => {
  it.each([
    ['the body', body({ extra: 1 }), ''],
    ['the trigger', withTrigger({ kind: 'button', extra: 1 }), 'trigger'],
    ['runAs', body({ runAs: { kind: 'trigger', roleId: ROLE } }), 'runAs'],
    ['a step', withStep(email({ extra: 1 })), 'steps.0'],
    [
      'a formula',
      withStep({ type: 'condition', when: { formula: '1', lang: 'x' } }),
      'steps.0.when',
    ],
    ['recipients', withStep(notify({ to: { groups: [] } })), 'steps.0.to'],
    [
      'an update target',
      withStep(update({ target: { kind: 'trigger', name: 'x' } })),
      'steps.0.target',
    ],
    [
      'an output',
      withStep(call({ outputs: [{ name: 'a', pointer: '', type: 'text', x: 1 }] })),
      'steps.0.outputs.0',
    ],
    [
      'a webhook input',
      withTrigger({ kind: 'webhook', inputs: [{ name: 'a', type: 'text', x: 1 }] }),
      'trigger.inputs.0',
    ],
    ['an event', withTrigger({ kind: 'event', topic: 'advertising.started', runAs: 1 }), 'trigger'],
  ])('refuses an unknown member of %s', (_what, input, path) => {
    expect(refusedAt(input)).toEqual([path]);
  });

  it('refuses an unknown step type at its type', () => {
    expect(refusedAt(withStep({ type: 'loop' }))).toEqual(['steps.0.type']);
  });

  it('refuses an unknown trigger kind at its kind', () => {
    expect(refusedAt(withTrigger({ kind: 'mail' }))).toEqual(['trigger.kind']);
  });

  it('refuses an unknown topic at its topic, and an unknown input at its name, in what is written', () => {
    const refused = (trigger: Record<string, unknown>) => {
      const r = workflowInputSchema.safeParse(withTrigger({ kind: 'event', ...trigger }));
      return (r.error?.issues ?? []).map((i) => [
        ...i.path,
        ...(i.code === 'unrecognized_keys' ? i.keys : []),
      ]);
    };
    expect(refused({ topic: 'mail' })).toEqual([['trigger', 'topic']]);
    expect(refused({ topic: 'advertising.started', where: { later: ['a'] } })).toEqual([
      ['trigger', 'where', 'later'],
    ]);
    expect(refused({ topic: 'advertising.started', where: { only: ['a'] } })).toEqual([]);
  });

  it('reads a topic and an input of a later build, and nothing else that is unknown', () => {
    accepted(withTrigger({ kind: 'event', topic: 'mail', where: { later: ['a'] } }));
    accepted(withTrigger({ kind: 'event', topic: 'advertising.started', where: { later: ['a'] } }));
    for (const trigger of [
      { topic: '' },
      { topic: 1 },
      { topic: 'x'.repeat(201) },
      { topic: 'mail', where: [] },
      { topic: 'mail', where: { later: 'a' } },
      { topic: 'mail', where: { later: [] } },
      { topic: 'mail', where: { later: ['a', 'a'] } },
      { topic: 'mail', extra: 1 },
    ]) {
      expect(refusedAt(withTrigger({ kind: 'event', ...trigger })).length).toBeGreaterThan(0);
    }
    // The checks say what this build does not know, at its place and alone.
    const event = withTrigger({ kind: 'event', topic: 'mail', where: { later: ['a'] } });
    expect(treeIssues(event)).toEqual([{ path: 'trigger.topic', code: 'invalid_shape' }]);
  });

  it('refuses next on condition and approval (branches never join)', () => {
    expect(refusedAt(withStep({ type: 'condition', when: f(), next: S.b }))).toEqual(['steps.0']);
    expect(refusedAt(withStep(approval({ next: S.b })))).toEqual(['steps.0']);
    accepted(withStep(notify({ next: S.b })));
  });
});

describe('ids are lower-case UUIDs', () => {
  const bad = id(9).toUpperCase().replace('0000', 'ABCD');
  it.each([
    ['step id', body({ steps: [{ ...everyStep[3], id: bad }] }), 'steps.0.id'],
    ['start', body({ start: bad }), 'start'],
    ['next', withStep(email({ next: bad })), 'steps.0.next'],
    // biome-ignore lint/suspicious/noThenProperty: `then` is the condition branch member of the format (part-08 4.2a)
    ['then', withStep({ type: 'condition', when: f(), then: bad }), 'steps.0.then'],
    ['else', withStep({ type: 'condition', when: f(), else: 'x' }), 'steps.0.else'],
    ['approved', withStep(approval({ approved: bad })), 'steps.0.approved'],
    ['rejected', withStep(approval({ rejected: bad })), 'steps.0.rejected'],
    [
      'trigger typeId',
      withTrigger({ kind: 'record', typeId: bad, on: ['created'] }),
      'trigger.typeId',
    ],
    ['button typeId', withTrigger({ kind: 'button', typeId: bad }), 'trigger.typeId'],
    ['createRecord typeId', withStep(create({ typeId: bad })), 'steps.0.typeId'],
    [
      'update target typeId',
      withStep(update({ target: { kind: 'formula', typeId: bad, id: f() } })),
      'steps.0.target.typeId',
    ],
    [
      'fields[]',
      withTrigger({ kind: 'record', typeId: TYPE, on: ['updated'], fields: [FIELD, bad] }),
      'trigger.fields.1',
    ],
    ['roles[] of a button', withTrigger({ kind: 'button', roles: [bad] }), 'trigger.roles.0'],
    ['roles[] of recipients', withStep(notify({ to: { roles: [bad] } })), 'steps.0.to.roles.0'],
    ['roleId', body({ runAs: { kind: 'role', roleId: bad } }), 'runAs.roleId'],
    [
      'users[]',
      withStep(approval({ approvers: { users: [USER, bad] } })),
      'steps.0.approvers.users.1',
    ],
    ['connectionId', withStep(call({ connectionId: bad })), 'steps.0.connectionId'],
    ['a key of values', withStep(create({ values: { [bad]: f() } })), `steps.0.values.${bad}`],
  ])('refuses a bad %s', (_what, input, path) => {
    expect(refusedAt(input)).toEqual([path]);
  });
});

describe('names', () => {
  it.each([
    ['createRecord saveAs', withStep(create({ saveAs: 'Task' })), 'steps.0.saveAs'],
    ['callConnector saveAs', withStep(call({ saveAs: '1x' })), 'steps.0.saveAs'],
    [
      'webhook input name',
      withTrigger({ kind: 'webhook', inputs: [{ name: 'my-input', type: 'text' }] }),
      'trigger.inputs.0.name',
    ],
    [
      'output name',
      withStep(call({ outputs: [{ name: 'Ts', pointer: '/ts', type: 'text' }] })),
      'steps.0.outputs.0.name',
    ],
    ['input key', withStep(call({ input: { 'bad key': f() } })), 'steps.0.input.bad key'],
    ['operation', withStep(call({ operation: 'post.message' })), 'steps.0.operation'],
    [
      'target var name',
      withStep(update({ target: { kind: 'var', name: '_x' } })),
      'steps.0.target.name',
    ],
    [
      'notify record var',
      withStep(notify({ record: { var: 'a'.repeat(41) } })),
      'steps.0.record.var',
    ],
  ])('refuses a bad %s', (_what, input, path) => {
    expect(refusedAt(input)).toEqual([path]);
  });

  it('accepts a name of 40 characters', () => {
    accepted(withStep(create({ saveAs: `a${'b_1'.repeat(13)}` })));
  });
});

describe('localized texts', () => {
  it('refuses a bad language tag at the key', () => {
    expect(refusedAt(body({ name: { en: 'x', EN: 'y' } }))).toEqual(['name.EN']);
    expect(refusedAt(body({ name: { en: 'x', 'de-': 'y' } }))).toEqual(['name.de-']);
    accepted(body({ name: { en: 'x', 'pt-BR': 'y', fil: 'z' } }));
  });

  it('requires en', () => {
    expect(refusedAt(body({ name: { de: 'Name' } }))).toEqual(['name']);
  });

  it('refuses an empty text', () => {
    expect(refusedAt(body({ name: { en: '' } }))).toEqual(['name.en']);
  });

  it('holds at most 20 languages', () => {
    accepted(body({ name: languages(20) }));
    expect(refusedAt(body({ name: languages(21) }))).toEqual(['name']);
  });

  it.each([
    ['name', 200, (t: string) => body({ name: en(t) }), 'name.en'],
    ['description', 1000, (t: string) => body({ description: en(t) }), 'description.en'],
    ['step name', 200, (t: string) => withStep(email({ name: en(t) })), 'steps.0.name.en'],
    [
      'email subject',
      10_000,
      (t: string) => withStep(email({ subject: en(t) })),
      'steps.0.subject.en',
    ],
    [
      'email body',
      10_000,
      (t: string) => withStep(email({ body: { en: 'x', de: t } })),
      'steps.0.body.de',
    ],
    ['notify title', 10_000, (t: string) => withStep(notify({ title: en(t) })), 'steps.0.title.en'],
    ['notify body', 10_000, (t: string) => withStep(notify({ body: en(t) })), 'steps.0.body.en'],
    [
      'approval title',
      10_000,
      (t: string) => withStep(approval({ title: en(t) })),
      'steps.0.title.en',
    ],
    [
      'connector input template',
      10_000,
      (t: string) => withStep(call({ input: { text: en(t) } })),
      'steps.0.input.text.en',
    ],
  ])('a %s text holds at most %i characters', (_what, max, make, path) => {
    accepted(make('a'.repeat(max)));
    accepted(make('é'.repeat(max)));
    expect(refusedAt(make('a'.repeat(max + 1)))).toEqual([path]);
  });
});

describe('formulas', () => {
  it('holds at most 4,000 characters; empty passes', () => {
    expect(WORKFLOW_LIMITS.formulaChars).toBe(4000);
    accepted(withStep({ type: 'condition', when: f('a'.repeat(4000)) }));
    accepted(withStep({ type: 'condition', when: f('') }));
    expect(refusedAt(withStep({ type: 'condition', when: f('a'.repeat(4001)) }))).toEqual([
      'steps.0.when.formula',
    ]);
    expect(
      refusedAt(
        withTrigger({ kind: 'record', typeId: TYPE, on: ['created'], when: f('a'.repeat(4001)) }),
      ),
    ).toEqual(['trigger.when.formula']);
  });

  it('refuses a formula that is not an object with a text', () => {
    expect(refusedAt(withStep({ type: 'condition', when: '1' }))).toEqual(['steps.0.when']);
    expect(refusedAt(withStep(email({ to: [f(), { formula: 3 }] })))).toEqual([
      'steps.0.to.1.formula',
    ]);
  });

  it('takes a formula or a template as connector input, nothing else', () => {
    accepted(withStep(call({ input: { a: f(), b: en('{{ x }}') } })));
    expect(refusedAt(withStep(call({ input: { a: 3 } })))).toEqual(['steps.0.input.a']);
    expect(refusedAt(withStep(call({ input: { a: { de: 'nur Deutsch' } } })))).toEqual([
      'steps.0.input.a',
    ]);
  });
});

describe('limits', () => {
  const emailStep = (n: number) => ({ ...email(), id: id(1000 + n) });
  it('holds at most 100 steps', () => {
    accepted(body({ steps: Array.from({ length: 100 }, (_, n) => emailStep(n)) }));
    expect(refusedAt(body({ steps: Array.from({ length: 101 }, (_, n) => emailStep(n)) }))).toEqual(
      ['steps'],
    );
  });

  it('holds at most 100 unique trigger fields', () => {
    const rec = (fields: string[]) =>
      withTrigger({ kind: 'record', typeId: TYPE, on: ['updated'], fields });
    accepted(rec(ids(100)));
    expect(refusedAt(rec(ids(101)))).toEqual(['trigger.fields']);
    expect(refusedAt(rec([FIELD, FIELD]))).toEqual(['trigger.fields']);
  });

  it('holds at most 200 values', () => {
    const values = (n: number) => Object.fromEntries(ids(n).map((k) => [k, f()]));
    accepted(withStep(create({ values: values(200) })));
    expect(refusedAt(withStep(create({ values: values(201) })))).toEqual(['steps.0.values']);
    expect(refusedAt(withStep(update({ values: values(201) })))).toEqual(['steps.0.values']);
  });

  it('holds at most 50 connector input keys', () => {
    const input = (n: number) => Object.fromEntries(names(n).map((k) => [k, f()]));
    accepted(withStep(call({ input: input(50) })));
    expect(refusedAt(withStep(call({ input: input(51) })))).toEqual(['steps.0.input']);
  });

  it('holds at most 20 email addresses', () => {
    accepted(withStep(email({ to: Array.from({ length: 20 }, () => f()) })));
    expect(refusedAt(withStep(email({ to: Array.from({ length: 21 }, () => f()) })))).toEqual([
      'steps.0.to',
    ]);
  });

  it('holds at most 200 recipients over users, roles and userFields, reported at the recipients', () => {
    const r = (users: number, roles: number, fields: number) => ({
      users: ids(users, 200),
      roles: ids(roles, 500),
      userFields: Array.from({ length: fields }, () => f('owner')),
    });
    accepted(withStep(approval({ approvers: r(100, 50, 50) })));
    expect(refusedAt(withStep(approval({ approvers: r(100, 50, 51) })))).toEqual([
      'steps.0.approvers',
    ]);
    expect(refusedAt(withStep(approval({ escalateTo: r(201, 0, 0) })))).toEqual([
      'steps.0.escalateTo',
    ]);
    expect(refusedAt(withStep(notify({ to: r(0, 201, 0) })))).toEqual(['steps.0.to']);
  });

  it('holds at most 20 webhook inputs with unique names', () => {
    const hook = (list: string[]) =>
      withTrigger({ kind: 'webhook', inputs: list.map((name) => ({ name, type: 'text' })) });
    accepted(hook(names(20)));
    expect(refusedAt(hook(names(21)))).toEqual(['trigger.inputs']);
    expect(refusedAt(hook(['a', 'a']))).toEqual(['trigger.inputs']);
  });

  it('holds at most 20 outputs with unique names', () => {
    const outs = (list: string[]) =>
      withStep(
        call({ outputs: list.map((name) => ({ name, pointer: `/${name}`, type: 'number' })) }),
      );
    accepted(outs(names(20)));
    expect(refusedAt(outs(names(21)))).toEqual(['steps.0.outputs']);
    expect(refusedAt(outs(['a', 'a']))).toEqual(['steps.0.outputs']);
  });

  it('takes a JSON pointer of at most 200 characters as output pointer', () => {
    const out = (pointer: string) =>
      withStep(call({ outputs: [{ name: 'x', pointer, type: 'text' }] }));
    accepted(out(''));
    accepted(out('/a~0b/c~1d/0/'));
    accepted(out(`/${'a'.repeat(199)}`));
    expect(refusedAt(out(`/${'a'.repeat(200)}`))).toEqual(['steps.0.outputs.0.pointer']);
    expect(refusedAt(out('a/b'))).toEqual(['steps.0.outputs.0.pointer']);
    expect(refusedAt(out('/a~2'))).toEqual(['steps.0.outputs.0.pointer']);
  });

  it('waits an integer of 1 to 8,760 hours', () => {
    const wait = (hours: number) => withStep({ type: 'wait', hours });
    accepted(wait(1));
    accepted(wait(8760));
    for (const h of [0, 8761, 1.5]) expect(refusedAt(wait(h))).toEqual(['steps.0.hours']);
  });

  it('waits exactly one of hours and until, reported at the step', () => {
    expect(refusedAt(withStep({ type: 'wait' }))).toEqual(['steps.0']);
    expect(refusedAt(withStep({ type: 'wait', hours: 1, until: f() }))).toEqual(['steps.0']);
  });

  it('takes dueHours as an integer of 1 to 2,160', () => {
    const due = (dueHours: number) => withStep(approval({ dueHours }));
    accepted(due(1));
    accepted(due(2160));
    for (const h of [0, 2161, 2.5]) expect(refusedAt(due(h))).toEqual(['steps.0.dueHours']);
  });
});

describe('triggers', () => {
  it('takes record events, at least one, without repeats', () => {
    const rec = (on: string[]) => withTrigger({ kind: 'record', typeId: TYPE, on });
    accepted(rec(['created', 'updated', 'deleted']));
    expect(refusedAt(rec([]))).toEqual(['trigger.on']);
    expect(refusedAt(rec(['created', 'created']))).toEqual(['trigger.on']);
    expect(refusedAt(rec(['changed']))).toEqual(['trigger.on.0']);
  });

  it('takes an integer minute of 0 to 59', () => {
    for (const minute of [-1, 60, 1.5])
      expect(refusedAt(schedule({ minute }))).toEqual(['trigger.minute']);
  });

  it('takes an hour of 0 to 23, required for day, week and month, absent for hour', () => {
    expect(refusedAt(schedule({ hour: 24 }))).toEqual(['trigger.hour']);
    expect(refusedAt(schedule({ hour: undefined }))).toEqual(['trigger.hour']);
    expect(refusedAt(schedule({ every: 'month', monthDay: 1, hour: undefined }))).toEqual([
      'trigger.hour',
    ]);
    expect(refusedAt(schedule({ every: 'hour', hour: 3 }))).toEqual(['trigger.hour']);
  });

  it('takes a weekday of 1 to 7 with week only', () => {
    expect(refusedAt(schedule({ every: 'week', weekday: 8 }))).toEqual(['trigger.weekday']);
    expect(refusedAt(schedule({ every: 'week', weekday: 0 }))).toEqual(['trigger.weekday']);
    expect(refusedAt(schedule({ every: 'week' }))).toEqual(['trigger.weekday']);
    expect(refusedAt(schedule({ every: 'day', weekday: 1 }))).toEqual(['trigger.weekday']);
    accepted(schedule({ every: 'week', weekday: 7 }));
  });

  it('takes a monthDay of 1 to 28 with month only', () => {
    expect(refusedAt(schedule({ every: 'month', monthDay: 29 }))).toEqual(['trigger.monthDay']);
    expect(refusedAt(schedule({ every: 'month', monthDay: 0 }))).toEqual(['trigger.monthDay']);
    expect(refusedAt(schedule({ every: 'month' }))).toEqual(['trigger.monthDay']);
    expect(refusedAt(schedule({ every: 'week', weekday: 2, monthDay: 1 }))).toEqual([
      'trigger.monthDay',
    ]);
    accepted(schedule({ every: 'month', monthDay: 1 }));
  });

  it('takes a time-zone name known to Intl, never an offset', () => {
    accepted(schedule({ timeZone: 'Etc/GMT+1' }));
    for (const timeZone of [
      '+01:00',
      'UTC+01:00',
      'GMT+1',
      'Mars/Olympus_Mons',
      'Europe/Berlin/Mitte/X',
      '',
      `A${'a'.repeat(64)}`,
    ]) {
      expect(refusedAt(schedule({ timeZone }))).toEqual(['trigger.timeZone']);
    }
  });

  it('takes at most 20 unique button roles', () => {
    accepted(withTrigger({ kind: 'button', roles: ids(20) }));
    expect(refusedAt(withTrigger({ kind: 'button', roles: ids(21) }))).toEqual(['trigger.roles']);
    expect(refusedAt(withTrigger({ kind: 'button', roles: [ROLE, ROLE] }))).toEqual([
      'trigger.roles',
    ]);
  });
});

describe('the ai step (design part 13, 2.33)', () => {
  const choice = (options: unknown) => ai({ output: { kind: 'choice', options } });
  const options = (n: number) => Array.from({ length: n }, (_, i) => `option ${i}`);
  const text = (maxChars?: unknown) =>
    ai({ output: maxChars === undefined ? { kind: 'text' } : { kind: 'text', maxChars } });
  const at0 = (member: string) => `steps.0.${member}`;

  it('accepts each output kind and a next', () => {
    accepted(withStep(ai()));
    accepted(withStep(ai({ output: { kind: 'number' } })));
    accepted(withStep(choice(['Hot'])));
    accepted(withStep(ai({ next: S.b })));
  });

  it('takes 1 to 20 options and refuses 0 and 21', () => {
    accepted(withStep(choice(options(1))));
    accepted(withStep(choice(options(20))));
    expect(refusedAt(withStep(choice([])))).toEqual([at0('output.options')]);
    expect(refusedAt(withStep(choice(options(21))))).toEqual([at0('output.options')]);
  });

  it('takes an option of 1 to 80 characters and refuses 0 and 81', () => {
    accepted(withStep(choice(['x'])));
    accepted(withStep(choice(['x'.repeat(80)])));
    accepted(withStep(choice(['é'.repeat(80)])));
    expect(refusedAt(withStep(choice([''])))).toEqual([at0('output.options.0')]);
    expect(refusedAt(withStep(choice(['x'.repeat(81)])))).toEqual([at0('output.options.0')]);
  });

  it('refuses two equal options', () => {
    expect(refusedAt(withStep(choice(['Hot', 'Cold', 'Hot'])))).toEqual([at0('output.options')]);
  });

  it('takes maxChars 1 to 4000 or none, and refuses 0, 4001 and 2.5', () => {
    accepted(withStep(text()));
    accepted(withStep(text(1)));
    accepted(withStep(text(4000)));
    expect(refusedAt(withStep(text(0)))).toEqual([at0('output.maxChars')]);
    expect(refusedAt(withStep(text(4001)))).toEqual([at0('output.maxChars')]);
    expect(refusedAt(withStep(text(2.5)))).toEqual([at0('output.maxChars')]);
    expect(refusedAt(withStep(text('10')))).toEqual([at0('output.maxChars')]);
  });

  it('keeps maxChars as written: nothing is added to a stored body', () => {
    const input = withStep(text());
    const r = workflowBodySchema.safeParse(input);
    expect(r.data).toEqual(input);
  });

  it('refuses an unknown member, a number with options and an unknown kind', () => {
    expect(refusedAt(withStep(ai({ tools: [] })))).toEqual(['steps.0']);
    expect(refusedAt(withStep(ai({ output: { kind: 'number', options: ['a'] } })))).toEqual([
      at0('output'),
    ]);
    expect(refusedAt(withStep(ai({ output: { kind: 'text', options: ['a'] } })))).toEqual([
      at0('output'),
    ]);
    expect(refusedAt(withStep(ai({ output: { kind: 'date' } })))).toEqual([at0('output.kind')]);
    expect(refusedAt(withStep(ai({ output: undefined })))).toEqual([at0('output')]);
  });

  it('requires saveAs, a variable name', () => {
    expect(refusedAt(withStep(ai({ saveAs: undefined })))).toEqual([at0('saveAs')]);
    expect(refusedAt(withStep(ai({ saveAs: 'Bad Name' })))).toEqual([at0('saveAs')]);
    expect(refusedAt(withStep(ai({ saveAs: '1x' })))).toEqual([at0('saveAs')]);
  });

  it('requires an instruction with an English text of at most 10,000 characters', () => {
    expect(refusedAt(withStep(ai({ instruction: undefined })))).toEqual([at0('instruction')]);
    expect(refusedAt(withStep(ai({ instruction: { de: 'Nur' } })))).toEqual([at0('instruction')]);
    expect(refusedAt(withStep(ai({ instruction: en('x'.repeat(10_001)) })))).toEqual([
      at0('instruction.en'),
    ]);
  });
});
