// What a workflow body names and the feature keys it needs (step T08BS03, docs/design/part-08.md
// 2.29, 4.2a): the exact reference list of a body naming every kind of thing, and the feature
// units of four bodies.
import { describe, expect, it } from 'vitest';
import { WORKFLOW_EVENTS, workflowFeatureUnits, workflowRefs } from '../src/index.ts';

const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const f = (formula = '1') => ({ formula });
const en = (text = 'Text') => ({ en: text });

const S = { a: id(1), b: id(2), c: id(3), d: id(4), e: id(5), g: id(6) };
const TRIGGER_TYPE = id(20);
const NEW_TYPE = id(21);
const FOUND_TYPE = id(22);
const F = { t1: id(30), t2: id(31), n1: id(32), n2: id(33), f1: id(34), t3: id(35) };
const ROLE = { run: id(40), a: id(41), b: id(42), btn: id(43) };
const USER = { a: id(50), b: id(51) };
const CONN = id(60);

type Json = Record<string, unknown>;

const steps: Json[] = [
  {
    id: S.a,
    type: 'createRecord',
    typeId: NEW_TYPE,
    values: { [F.n1]: f('"x"') },
    saveAs: 'task',
    next: S.b,
  },
  {
    id: S.b,
    type: 'updateRecord',
    target: { kind: 'var', name: 'task' },
    values: { [F.n2]: f('"y"') },
    next: S.c,
  },
  {
    id: S.c,
    type: 'updateRecord',
    target: { kind: 'formula', typeId: FOUND_TYPE, id: f('"r1"') },
    values: { [F.f1]: f('1') },
    next: S.d,
  },
  {
    id: S.d,
    type: 'updateRecord',
    target: { kind: 'trigger' },
    values: { [F.t3]: f('2') },
    next: S.e,
  },
  {
    id: S.e,
    type: 'approval',
    approvers: { users: [USER.a], roles: [ROLE.a], userFields: [f('"u"')] },
    mode: 'any',
    title: en('Approve {record}'),
    escalateTo: { roles: [ROLE.b] },
    approved: S.g,
  },
  {
    id: S.g,
    type: 'notify',
    to: { users: [USER.b] },
    title: en('{actor} did it'),
    record: { var: 'task' },
  },
  {
    id: id(7),
    type: 'callConnector',
    connectionId: CONN,
    operation: 'run',
    input: {},
  },
];

const body = (over: Json = {}): Json => ({
  name: en('Refs'),
  enabled: true,
  trigger: {
    kind: 'record',
    typeId: TRIGGER_TYPE,
    on: ['created', 'updated'],
    fields: [F.t1, F.t2],
  },
  runAs: { kind: 'role', roleId: ROLE.run },
  start: S.a,
  steps,
  ...over,
});

describe('workflowRefs', () => {
  it('lists every reference with its path, trigger and runAs first, then the steps in order', () => {
    expect(workflowRefs(body())).toEqual([
      { kind: 'record_type', id: TRIGGER_TYPE, path: 'trigger.typeId' },
      { kind: 'field', id: F.t1, typeId: TRIGGER_TYPE, path: 'trigger.fields.0' },
      { kind: 'field', id: F.t2, typeId: TRIGGER_TYPE, path: 'trigger.fields.1' },
      { kind: 'role', id: ROLE.run, path: 'runAs.roleId' },
      { kind: 'record_type', id: NEW_TYPE, path: `steps.${S.a}.typeId` },
      { kind: 'field', id: F.n1, typeId: NEW_TYPE, path: `steps.${S.a}.values.${F.n1}` },
      // The var target: the record the createRecord above saved as `task`.
      { kind: 'field', id: F.n2, typeId: NEW_TYPE, path: `steps.${S.b}.values.${F.n2}` },
      { kind: 'record_type', id: FOUND_TYPE, path: `steps.${S.c}.target.typeId` },
      { kind: 'field', id: F.f1, typeId: FOUND_TYPE, path: `steps.${S.c}.values.${F.f1}` },
      { kind: 'field', id: F.t3, typeId: TRIGGER_TYPE, path: `steps.${S.d}.values.${F.t3}` },
      { kind: 'user', id: USER.a, path: `steps.${S.e}.approvers.users.0` },
      { kind: 'role', id: ROLE.a, path: `steps.${S.e}.approvers.roles.0` },
      { kind: 'role', id: ROLE.b, path: `steps.${S.e}.escalateTo.roles.0` },
      { kind: 'user', id: USER.b, path: `steps.${S.g}.to.users.0` },
      { kind: 'connection', id: CONN, path: `steps.${id(7)}.connectionId` },
    ]);
  });

  it('lists the record type and roles of a button trigger', () => {
    const trigger = { kind: 'button', typeId: TRIGGER_TYPE, roles: [ROLE.btn, ROLE.a] };
    const one = [steps[3] as Json];
    expect(
      workflowRefs(body({ trigger, runAs: { kind: 'trigger' }, start: S.d, steps: one })),
    ).toEqual([
      { kind: 'record_type', id: TRIGGER_TYPE, path: 'trigger.typeId' },
      { kind: 'role', id: ROLE.btn, path: 'trigger.roles.0' },
      { kind: 'role', id: ROLE.a, path: 'trigger.roles.1' },
      { kind: 'field', id: F.t3, typeId: TRIGGER_TYPE, path: `steps.${S.d}.values.${F.t3}` },
    ]);
  });

  it('lists the role of an event workflow and nothing of its trigger', () => {
    const trigger = {
      kind: 'event',
      topic: 'advertising.lead.received',
      where: { record_id: [id(90)] },
    };
    expect(workflowRefs(body({ trigger, start: undefined, steps: [] }))).toEqual([
      { kind: 'role', id: ROLE.run, path: 'runAs.roleId' },
    ]);
  });

  it('lists nothing for a schedule run as the trigger with no steps, or a body of the wrong shape', () => {
    const trigger = { kind: 'schedule', every: 'hour', minute: 0, timeZone: 'UTC' };
    expect(
      workflowRefs(body({ trigger, runAs: { kind: 'trigger' }, start: undefined, steps: [] })),
    ).toEqual([]);
    expect(workflowRefs(body({ enabled: 'yes' }))).toEqual([]);
    expect(workflowRefs(null)).toEqual([]);
  });
});

describe('workflowFeatureUnits', () => {
  it('names the core, the trigger and the step type keys of four bodies, unique and sorted', () => {
    expect(workflowFeatureUnits(body())).toEqual([
      'workflows.approvals',
      'workflows.connectors',
      'workflows.core',
    ]);
    const wait = { id: S.a, type: 'wait', hours: 1 };
    expect(
      workflowFeatureUnits(
        body({
          trigger: { kind: 'schedule', every: 'hour', minute: 5, timeZone: 'UTC' },
          steps: [wait],
        }),
      ),
    ).toEqual(['workflows.core', 'workflows.schedule']);
    expect(
      workflowFeatureUnits(
        body({
          trigger: { kind: 'webhook', inputs: [] },
          steps: [steps[6], { ...(steps[6] as Json), id: S.b }],
        }),
      ),
    ).toEqual(['workflows.connectors', 'workflows.core', 'workflows.incoming']);
    expect(workflowFeatureUnits(body({ trigger: { kind: 'button' }, steps: [] }))).toEqual([
      'workflows.core',
    ]);
    const ai = {
      id: S.a,
      type: 'ai',
      instruction: en('Rate {{ 1 }}'),
      output: { kind: 'number' },
      saveAs: 'rating',
    };
    expect(workflowFeatureUnits(body({ trigger: { kind: 'button' }, steps: [ai] }))).toEqual([
      'workflows.ai',
      'workflows.core',
    ]);
  });

  it("adds an event's own key by its topic; an unknown topic adds nothing", () => {
    const units = (trigger: unknown) => workflowFeatureUnits(body({ trigger, steps: [] } as Json));
    for (const { topic, feature } of WORKFLOW_EVENTS) {
      expect(units({ kind: 'event', topic }), topic).toEqual([feature, 'workflows.core'].sort());
    }
    // Read from a wrong shape too: a wrong `where` hides no key.
    expect(units({ kind: 'event', topic: 'advertising.started', where: 5 })).toEqual([
      'advertising.workflows',
      'workflows.core',
    ]);
    for (const topic of [
      'advertising.exploded',
      'constructor',
      '__proto__',
      '',
      null,
      undefined,
      7,
      {},
      ['advertising.started'],
    ]) {
      expect(units({ kind: 'event', topic }), String(topic)).toEqual(['workflows.core']);
    }
    // The topic counts with the kind `event` only.
    expect(units({ kind: 'button', topic: 'advertising.started' })).toEqual(['workflows.core']);
  });

  it('reads what it can from a body of the wrong shape, and never throws', () => {
    expect(
      workflowFeatureUnits({
        trigger: { kind: 'schedule', minute: 99 },
        steps: [{ type: 'approval' }, null, 'x', { type: 'loop' }],
      }),
    ).toEqual(['workflows.approvals', 'workflows.core', 'workflows.schedule']);
    for (const value of [null, [], 'x', 0, { trigger: null, steps: {} }]) {
      expect(workflowFeatureUnits(value)).toEqual(['workflows.core']);
    }
    const odd = {
      trigger: { kind: 'webhook' },
      get steps(): never {
        throw new Error('getter');
      },
    };
    expect(workflowFeatureUnits(odd)).toEqual(['workflows.core', 'workflows.incoming']);
  });
});
