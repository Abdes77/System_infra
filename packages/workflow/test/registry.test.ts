// The step registry and the nine step definitions (step T08BS02, docs/design/part-08.md 4.2a and
// 10.2): the order of `stepTypes()`, the sealed registry, and for one sample step of each type
// exactly what it branches to, names, computes, writes and declares, and its feature key.
import { describe, expect, it } from 'vitest';
import {
  defineStepType,
  type ScopeEntry,
  type Step,
  stepTypes,
  type Trigger,
  workflowBodySchema,
} from '../src/index.ts';
import { triggerTypeOf } from '../src/trigger.ts';

const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const f = (formula: string) => ({ formula });
const en = (text: string) => ({ en: text });

const STEP = id(1);
const NEXT = id(2);
const OTHER = id(3);
const TYPE = id(20);
const TYPE2 = id(25);
const FIELD = id(21);
const FIELD2 = id(26);
const ROLE = id(22);
const ROLE2 = id(27);
const USER = id(23);
const USER2 = id(28);
const CONN = id(24);
const at = (member: string) => `steps.${STEP}.${member}`;

const def = (type: string) => {
  const d = stepTypes().find((t) => t.type === type);
  if (!d) throw new Error(`no step type ${type}`);
  return d;
};

const recordTrigger: Trigger = { kind: 'record', typeId: TYPE, on: ['created', 'updated'] };
const ctx = (trigger: Trigger, scope: ScopeEntry[] = []) => ({ trigger, scope });

// Every sample step of this file, checked against the shape of its own definition at the end.
const samples: Step[] = [];

describe('the registry', () => {
  it('lists the nine step types in the order of src/steps/index.ts', () => {
    expect(stepTypes().map((t) => t.type)).toEqual([
      'condition',
      'createRecord',
      'updateRecord',
      'email',
      'notify',
      'approval',
      'wait',
      'callConnector',
      'ai',
    ]);
  });

  it('has the schemas of the definitions as the members of the body step union', () => {
    const steps = (
      workflowBodySchema as unknown as {
        shape: { steps: { element: { options: unknown[] } } };
      }
    ).shape.steps.element.options;
    expect(steps).toHaveLength(9);
    steps.forEach((schema, i) => {
      expect(schema).toBe(stepTypes()[i]?.schema);
    });
  });

  it('refuses a type defined twice', () => {
    expect(() => defineStepType({ ...def('wait') })).toThrow(/already defined/);
  });

  it('refuses a type defined after sealing', () => {
    expect(() => defineStepType({ ...def('wait'), type: 'lateStep' })).toThrow(/sealed/);
    expect(stepTypes().map((t) => t.type)).not.toContain('lateStep');
  });
});

describe('condition', () => {
  const step: Step = {
    id: STEP,
    type: 'condition',
    when: f('amount > 1000'),
    // biome-ignore lint/suspicious/noThenProperty: `then` is the condition branch member of the format (part-08 4.2a)
    then: NEXT,
    else: OTHER,
  };
  const d = def('condition');
  samples.push(step);

  it('reads the step exactly', () => {
    expect(d.branches(step)).toStrictEqual([NEXT, OTHER]);
    expect(d.refs(step)).toStrictEqual([]);
    expect(d.formulas(step)).toStrictEqual([
      { path: at('when'), formula: 'amount > 1000', purpose: 'condition', expect: 'boolean' },
    ]);
    expect(d.templates(step)).toStrictEqual([]);
    expect(d.declares?.(step) ?? null).toBeNull();
    expect(d.feature).toBe('workflows.core');
  });

  it('lists only the present branches, in member order', () => {
    expect(d.branches({ id: STEP, type: 'condition', when: f('x'), else: OTHER })).toStrictEqual([
      OTHER,
    ]);
    expect(d.branches({ id: STEP, type: 'condition', when: f('x') })).toStrictEqual([]);
  });
});

describe('createRecord', () => {
  const step: Step = {
    id: STEP,
    type: 'createRecord',
    typeId: TYPE,
    values: { [FIELD2]: f('amount * 2'), [FIELD]: f('name') },
    saveAs: 'invoice',
    next: NEXT,
  };
  const d = def('createRecord');
  samples.push(step);

  it('reads the step exactly', () => {
    expect(d.branches(step)).toStrictEqual([NEXT]);
    expect(d.refs(step)).toStrictEqual([
      { kind: 'record_type', id: TYPE, path: at('typeId') },
      { kind: 'field', id: FIELD2, typeId: TYPE, path: at(`values.${FIELD2}`) },
      { kind: 'field', id: FIELD, typeId: TYPE, path: at(`values.${FIELD}`) },
    ]);
    expect(d.formulas(step)).toStrictEqual([
      {
        path: at(`values.${FIELD2}`),
        formula: 'amount * 2',
        purpose: 'value',
        expect: { field: FIELD2, typeId: TYPE },
      },
      {
        path: at(`values.${FIELD}`),
        formula: 'name',
        purpose: 'value',
        expect: { field: FIELD, typeId: TYPE },
      },
    ]);
    expect(d.templates(step)).toStrictEqual([]);
    expect(d.declares?.(step)).toStrictEqual({
      name: 'invoice',
      kind: 'record',
      typeId: TYPE,
      from: STEP,
    });
    expect(d.feature).toBe('workflows.core');
  });

  it('declares nothing without saveAs and has no branch without next', () => {
    const bare: Step = { id: STEP, type: 'createRecord', typeId: TYPE, values: {} };
    expect(d.declares?.(bare)).toBeNull();
    expect(d.branches(bare)).toStrictEqual([]);
  });
});

describe('updateRecord', () => {
  const d = def('updateRecord');
  const values = { [FIELD]: f('"done"') };
  const update = (target: Extract<Step, { type: 'updateRecord' }>['target']): Step => ({
    id: STEP,
    type: 'updateRecord',
    target,
    values,
    next: NEXT,
  });
  samples.push(
    update({ kind: 'trigger' }),
    update({ kind: 'var', name: 'invoice' }),
    update({ kind: 'formula', typeId: TYPE2, id: f('invoice_id') }),
  );
  const known = (typeId: string) => ({
    refs: [{ kind: 'field', id: FIELD, typeId, path: at(`values.${FIELD}`) }],
    formulas: [
      {
        path: at(`values.${FIELD}`),
        formula: '"done"',
        purpose: 'value',
        expect: { field: FIELD, typeId },
      },
    ],
  });
  const unknown = {
    refs: [{ kind: 'field', id: FIELD, path: at(`values.${FIELD}`) }],
    formulas: [{ path: at(`values.${FIELD}`), formula: '"done"', purpose: 'value' }],
  };

  it('has the fixed members', () => {
    const step = update({ kind: 'trigger' });
    expect(d.branches(step)).toStrictEqual([NEXT]);
    expect(d.templates(step)).toStrictEqual([]);
    expect(d.declares?.(step) ?? null).toBeNull();
    expect(d.feature).toBe('workflows.core');
  });

  it('trigger target: the trigger record type when the trigger has one', () => {
    const step = update({ kind: 'trigger' });
    const c = ctx(recordTrigger);
    expect(d.refs(step, c)).toStrictEqual(known(TYPE).refs);
    expect(d.formulas(step, c)).toStrictEqual(known(TYPE).formulas);
    const b = ctx({ kind: 'button', typeId: TYPE2 });
    expect(d.refs(step, b)).toStrictEqual(known(TYPE2).refs);
    const none = ctx({ kind: 'record', typeId: TYPE, on: ['deleted'] });
    expect(d.refs(step, none)).toStrictEqual(unknown.refs);
    expect(d.formulas(step, none)).toStrictEqual(unknown.formulas);
    expect(d.refs(step)).toStrictEqual(unknown.refs);
    expect(d.formulas(step)).toStrictEqual(unknown.formulas);
  });

  it('var target: the type of the record a createRecord above saved under that name', () => {
    const step = update({ kind: 'var', name: 'invoice' });
    const scope: ScopeEntry[] = [
      { name: 'old', kind: 'record', typeId: TYPE },
      { name: 'trigger_user', kind: 'user' },
      { name: 'invoice', kind: 'record', typeId: TYPE2, from: OTHER },
    ];
    expect(d.refs(step, ctx(recordTrigger, scope))).toStrictEqual(known(TYPE2).refs);
    expect(d.formulas(step, ctx(recordTrigger, scope))).toStrictEqual(known(TYPE2).formulas);
    expect(d.refs(step, ctx(recordTrigger, []))).toStrictEqual(unknown.refs);
    expect(d.formulas(step, ctx(recordTrigger, []))).toStrictEqual(unknown.formulas);
    expect(d.refs(step)).toStrictEqual(unknown.refs);
  });

  it('var target: an entry without `from` (such as `old`) is not used', () => {
    const step = update({ kind: 'var', name: 'old' });
    const scope: ScopeEntry[] = [{ name: 'old', kind: 'record', typeId: TYPE }];
    expect(d.refs(step, ctx(recordTrigger, scope))).toStrictEqual(unknown.refs);
    expect(d.formulas(step, ctx(recordTrigger, scope))).toStrictEqual(unknown.formulas);
  });

  it('var target: a connector call output is not a record', () => {
    const step = update({ kind: 'var', name: 'reply' });
    const scope: ScopeEntry[] = [
      {
        name: 'reply',
        kind: 'outputs',
        outputs: [{ name: 'status', type: 'number' }],
        from: OTHER,
      },
    ];
    expect(d.refs(step, ctx(recordTrigger, scope))).toStrictEqual(unknown.refs);
  });

  it('formula target: its own type, first the type reference and the id formula', () => {
    const step = update({ kind: 'formula', typeId: TYPE2, id: f('invoice_id') });
    const expected = known(TYPE2);
    for (const c of [undefined, ctx(recordTrigger)]) {
      expect(d.refs(step, c)).toStrictEqual([
        { kind: 'record_type', id: TYPE2, path: at('target.typeId') },
        ...expected.refs,
      ]);
      expect(d.formulas(step, c)).toStrictEqual([
        {
          path: at('target.id'),
          formula: 'invoice_id',
          purpose: 'value',
          expect: { record: TYPE2 },
        },
        ...expected.formulas,
      ]);
    }
  });
});

describe('email', () => {
  const step: Step = {
    id: STEP,
    type: 'email',
    to: [f('owner.email'), f('"a@example.com"')],
    subject: en('Deal {{ name }}'),
    body: { en: 'Hello', de: 'Hallo' },
    next: NEXT,
  };
  const d = def('email');
  samples.push(step);

  it('reads the step exactly', () => {
    expect(d.branches(step)).toStrictEqual([NEXT]);
    expect(d.refs(step)).toStrictEqual([]);
    expect(d.formulas(step)).toStrictEqual([
      { path: at('to.0'), formula: 'owner.email', purpose: 'value', expect: 'text' },
      { path: at('to.1'), formula: '"a@example.com"', purpose: 'value', expect: 'text' },
    ]);
    expect(d.templates(step)).toStrictEqual([
      { path: at('subject'), text: en('Deal {{ name }}'), kind: 'template' },
      { path: at('body'), text: { en: 'Hello', de: 'Hallo' }, kind: 'template' },
    ]);
    expect(d.declares?.(step) ?? null).toBeNull();
    expect(d.feature).toBe('workflows.core');
  });
});

describe('notify', () => {
  const step: Step = {
    id: STEP,
    type: 'notify',
    to: { users: [USER, USER2], roles: [ROLE], userFields: [f('owner'), f('trigger_user')] },
    title: en('New deal {record}'),
    body: en('By {actor}'),
    record: 'trigger',
    next: NEXT,
  };
  const d = def('notify');
  samples.push(step);

  it('reads the step exactly', () => {
    expect(d.branches(step)).toStrictEqual([NEXT]);
    expect(d.refs(step)).toStrictEqual([
      { kind: 'user', id: USER, path: at('to.users.0') },
      { kind: 'user', id: USER2, path: at('to.users.1') },
      { kind: 'role', id: ROLE, path: at('to.roles.0') },
    ]);
    expect(d.formulas(step)).toStrictEqual([
      { path: at('to.userFields.0'), formula: 'owner', purpose: 'value', expect: 'user' },
      { path: at('to.userFields.1'), formula: 'trigger_user', purpose: 'value', expect: 'user' },
    ]);
    expect(d.templates(step)).toStrictEqual([
      { path: at('title'), text: en('New deal {record}'), kind: 'author' },
      { path: at('body'), text: en('By {actor}'), kind: 'author' },
    ]);
    expect(d.declares?.(step) ?? null).toBeNull();
    expect(d.feature).toBe('workflows.core');
  });

  it('leaves out an absent body and empty recipients', () => {
    const bare: Step = { id: STEP, type: 'notify', to: {}, title: en('Hi') };
    expect(d.templates(bare)).toStrictEqual([
      { path: at('title'), text: en('Hi'), kind: 'author' },
    ]);
    expect(d.refs(bare)).toStrictEqual([]);
    expect(d.formulas(bare)).toStrictEqual([]);
    expect(d.branches(bare)).toStrictEqual([]);
  });
});

describe('approval', () => {
  const step: Step = {
    id: STEP,
    type: 'approval',
    approvers: { users: [USER], roles: [ROLE], userFields: [f('manager')] },
    mode: 'any',
    title: en('Approve {record}'),
    dueHours: 48,
    escalateTo: { users: [USER2], roles: [ROLE2], userFields: [f('manager.manager')] },
    approved: NEXT,
    rejected: OTHER,
  };
  const d = def('approval');
  samples.push(step);

  it('reads the step exactly', () => {
    expect(d.branches(step)).toStrictEqual([NEXT, OTHER]);
    expect(d.refs(step)).toStrictEqual([
      { kind: 'user', id: USER, path: at('approvers.users.0') },
      { kind: 'role', id: ROLE, path: at('approvers.roles.0') },
      { kind: 'user', id: USER2, path: at('escalateTo.users.0') },
      { kind: 'role', id: ROLE2, path: at('escalateTo.roles.0') },
    ]);
    expect(d.formulas(step)).toStrictEqual([
      { path: at('approvers.userFields.0'), formula: 'manager', purpose: 'value', expect: 'user' },
      {
        path: at('escalateTo.userFields.0'),
        formula: 'manager.manager',
        purpose: 'value',
        expect: 'user',
      },
    ]);
    expect(d.templates(step)).toStrictEqual([
      { path: at('title'), text: en('Approve {record}'), kind: 'author' },
    ]);
    expect(d.declares?.(step) ?? null).toBeNull();
    expect(d.feature).toBe('workflows.approvals');
  });

  it('lists only the present branches, in member order', () => {
    const only: Step = {
      id: STEP,
      type: 'approval',
      approvers: {},
      mode: 'all',
      title: en('Approve'),
      rejected: OTHER,
    };
    expect(d.branches(only)).toStrictEqual([OTHER]);
    expect(d.refs(only)).toStrictEqual([]);
    expect(d.formulas(only)).toStrictEqual([]);
  });
});

describe('wait', () => {
  const d = def('wait');
  samples.push({ id: STEP, type: 'wait', until: f('due_date'), next: NEXT });

  it('reads the step exactly', () => {
    const step: Step = { id: STEP, type: 'wait', until: f('due_date'), next: NEXT };
    expect(d.branches(step)).toStrictEqual([NEXT]);
    expect(d.refs(step)).toStrictEqual([]);
    expect(d.formulas(step)).toStrictEqual([
      { path: at('until'), formula: 'due_date', purpose: 'value', expect: 'date_or_datetime' },
    ]);
    expect(d.templates(step)).toStrictEqual([]);
    expect(d.declares?.(step) ?? null).toBeNull();
    expect(d.feature).toBe('workflows.core');
  });

  it('has no formula when it waits a number of hours', () => {
    expect(d.formulas({ id: STEP, type: 'wait', hours: 2 })).toStrictEqual([]);
  });
});

describe('callConnector', () => {
  const step: Step = {
    id: STEP,
    type: 'callConnector',
    connectionId: CONN,
    operation: 'send_message',
    input: {
      text: en('Deal {{ name }} won'),
      channel: f('"sales"'),
      amount: f('amount'),
      note: { en: 'Hi', de: 'Hallo' },
    },
    outputs: [
      { name: 'message_id', pointer: '/id', type: 'text' },
      { name: 'ok', pointer: '/ok', type: 'boolean' },
    ],
    saveAs: 'reply',
    next: NEXT,
  };
  const d = def('callConnector');
  samples.push(step);

  it('reads the step exactly', () => {
    expect(d.branches(step)).toStrictEqual([NEXT]);
    expect(d.refs(step)).toStrictEqual([
      { kind: 'connection', id: CONN, path: at('connectionId') },
    ]);
    expect(d.formulas(step)).toStrictEqual([
      { path: at('input.channel'), formula: '"sales"', purpose: 'value' },
      { path: at('input.amount'), formula: 'amount', purpose: 'value' },
    ]);
    expect(d.templates(step)).toStrictEqual([
      { path: at('input.text'), text: en('Deal {{ name }} won'), kind: 'template' },
      { path: at('input.note'), text: { en: 'Hi', de: 'Hallo' }, kind: 'template' },
    ]);
    expect(d.declares?.(step)).toStrictEqual({
      name: 'reply',
      kind: 'outputs',
      outputs: [
        { name: 'status', type: 'number' },
        { name: 'message_id', type: 'text' },
        { name: 'ok', type: 'boolean' },
      ],
      from: STEP,
    });
    expect(d.feature).toBe('workflows.connectors');
  });

  it('declares the status alone without outputs, and nothing without saveAs', () => {
    const bare = { ...step, outputs: undefined } as Step;
    expect(d.declares?.(bare)).toStrictEqual({
      name: 'reply',
      kind: 'outputs',
      outputs: [{ name: 'status', type: 'number' }],
      from: STEP,
    });
    const unsaved: Step = {
      id: STEP,
      type: 'callConnector',
      connectionId: CONN,
      operation: 'ping',
      input: {},
    };
    expect(d.declares?.(unsaved)).toBeNull();
    expect(d.formulas(unsaved)).toStrictEqual([]);
    expect(d.templates(unsaved)).toStrictEqual([]);
  });
});

describe('ai', () => {
  const step: Step = {
    id: STEP,
    type: 'ai',
    instruction: en('Classify {{ name }}'),
    output: { kind: 'choice', options: ['Hot', 'Cold'] },
    saveAs: 'category',
    next: NEXT,
  };
  const d = def('ai');
  samples.push(step);

  it('reads the step exactly', () => {
    expect(d.branches(step)).toStrictEqual([NEXT]);
    expect(d.refs(step)).toStrictEqual([]);
    expect(d.formulas(step)).toStrictEqual([]);
    expect(d.templates(step)).toStrictEqual([
      { path: at('instruction'), text: en('Classify {{ name }}'), kind: 'template' },
    ]);
    expect(d.declares?.(step)).toStrictEqual({
      name: 'category',
      kind: 'outputs',
      outputs: [{ name: 'answer', type: 'text' }],
      from: STEP,
    });
    expect(d.feature).toBe('workflows.ai');
  });

  it('declares a number for the number kind and a text for the text kind', () => {
    const number = { ...step, output: { kind: 'number' } } as Step;
    const text = { ...step, output: { kind: 'text', maxChars: 10 } } as Step;
    expect(d.declares?.(number)?.outputs).toStrictEqual([{ name: 'answer', type: 'number' }]);
    expect(d.declares?.(text)?.outputs).toStrictEqual([{ name: 'answer', type: 'text' }]);
  });
});

describe('every sample step', () => {
  it('passes the shape of its own definition', () => {
    const all: Step[] = [
      ...samples,
      { id: STEP, type: 'condition', when: f('x') },
      { id: STEP, type: 'wait', hours: 1 },
    ];
    expect(new Set(all.map((s) => s.type)).size).toBe(9);
    for (const s of all) expect(def(s.type).schema.safeParse(s).success, s.type).toBe(true);
  });
});

describe('triggerTypeOf', () => {
  it('reads the trigger record type of every trigger kind', () => {
    expect(triggerTypeOf({ kind: 'record', typeId: TYPE, on: ['created'] })).toBe(TYPE);
    expect(triggerTypeOf({ kind: 'record', typeId: TYPE, on: ['updated'] })).toBe(TYPE);
    expect(triggerTypeOf({ kind: 'record', typeId: TYPE, on: ['created', 'deleted'] })).toBe(TYPE);
    expect(triggerTypeOf({ kind: 'record', typeId: TYPE, on: ['deleted'] })).toBeUndefined();
    expect(
      triggerTypeOf({ kind: 'schedule', every: 'hour', minute: 0, timeZone: 'Europe/Berlin' }),
    ).toBeUndefined();
    expect(triggerTypeOf({ kind: 'button', typeId: TYPE })).toBe(TYPE);
    expect(triggerTypeOf({ kind: 'button', roles: [ROLE] })).toBeUndefined();
    expect(triggerTypeOf({ kind: 'webhook', inputs: [] })).toBeUndefined();
    expect(triggerTypeOf({ kind: 'event', topic: 'advertising.lead.received' })).toBeUndefined();
  });
});
