// Starting points and step starters (step T08DS02, docs/design/part-08.md 2.18, 2.28, Q8.40):
// each starting point with and without its optional inputs, each missing input, and a starter for
// every registered step type inserted into an empty and a non-empty body.
import { describe, expect, it } from 'vitest';
import {
  WORKFLOW_STARTER_KINDS,
  type WorkflowStarterInput,
  type WorkflowStarterKind,
  workflowStarterBody,
  workflowStarterStep,
  workflowTreeInsert,
} from '../../src/editor/index.ts';
import {
  type Step,
  stepTypes,
  type Trigger,
  treeIssues,
  type WorkflowBody,
  workflowBodySchema,
} from '../../src/index.ts';

const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const NAME = { en: 'New workflow', de: 'Neuer Ablauf' };
const TYPE = id(1);
const FIELD = id(2);
const FIELD2 = id(3);
const ROLE = id(4);
const CONNECTION = id(5);

const valid = (body: WorkflowBody | null): WorkflowBody => {
  expect(body).not.toBeNull();
  const b = body as WorkflowBody;
  expect(workflowBodySchema.safeParse(b).success).toBe(true);
  expect(treeIssues(b)).toEqual([]);
  expect(b.enabled).toBe(false);
  expect(b.steps).toEqual([]);
  expect(b).not.toHaveProperty('start');
  expect(b.name).toEqual(NAME);
  return b;
};

describe('workflowStarterBody', () => {
  it('lists the five starting points in order', () => {
    expect(WORKFLOW_STARTER_KINDS).toEqual([
      'recordCreated',
      'fieldChanged',
      'schedule',
      'button',
      'outsideCall',
    ]);
  });

  it('recordCreated: a record trigger on created', () => {
    const b = valid(workflowStarterBody('recordCreated', { name: NAME, typeId: TYPE }));
    expect(b.trigger).toEqual({ kind: 'record', typeId: TYPE, on: ['created'] });
    expect(b.runAs).toEqual({ kind: 'trigger' });
    const r = valid(
      workflowStarterBody('recordCreated', { name: NAME, typeId: TYPE, roleId: ROLE }),
    );
    expect(r.runAs).toEqual({ kind: 'role', roleId: ROLE });
  });

  it('fieldChanged: a record trigger on updated with the fields', () => {
    const fieldIds = [FIELD, FIELD2];
    const b = valid(workflowStarterBody('fieldChanged', { name: NAME, typeId: TYPE, fieldIds }));
    expect(b.trigger).toEqual({ kind: 'record', typeId: TYPE, on: ['updated'], fields: fieldIds });
    expect(b.runAs).toEqual({ kind: 'trigger' });
    // The caller's list is copied, not shared.
    expect((b.trigger as { fields: string[] }).fields).not.toBe(fieldIds);
    const r = valid(
      workflowStarterBody('fieldChanged', { name: NAME, typeId: TYPE, fieldIds, roleId: ROLE }),
    );
    expect(r.runAs).toEqual({ kind: 'role', roleId: ROLE });
  });

  it('schedule: every day at 08:00 in the zone; without a role it is still returned', () => {
    const b = valid(workflowStarterBody('schedule', { name: NAME, timeZone: 'Europe/Berlin' }));
    expect(b.trigger).toEqual({
      kind: 'schedule',
      every: 'day',
      hour: 8,
      minute: 0,
      timeZone: 'Europe/Berlin',
    });
    expect(b.runAs).toEqual({ kind: 'trigger' });
    const r = valid(workflowStarterBody('schedule', { name: NAME, timeZone: 'UTC', roleId: ROLE }));
    expect(r.runAs).toEqual({ kind: 'role', roleId: ROLE });
  });

  it('button: with and without a record type', () => {
    const b = valid(workflowStarterBody('button', { name: NAME }));
    expect(b.trigger).toEqual({ kind: 'button' });
    const t = valid(workflowStarterBody('button', { name: NAME, typeId: TYPE, roleId: ROLE }));
    expect(t.trigger).toEqual({ kind: 'button', typeId: TYPE });
    expect(t.runAs).toEqual({ kind: 'role', roleId: ROLE });
  });

  it('outsideCall: an incoming call with no inputs', () => {
    const b = valid(workflowStarterBody('outsideCall', { name: NAME }));
    expect(b.trigger).toEqual({ kind: 'webhook', inputs: [] });
    expect(b.runAs).toEqual({ kind: 'trigger' });
    const r = valid(workflowStarterBody('outsideCall', { name: NAME, roleId: ROLE }));
    expect(r.runAs).toEqual({ kind: 'role', roleId: ROLE });
  });

  it('gives null for a missing required input', () => {
    const missing: [WorkflowStarterKind, WorkflowStarterInput][] = [
      ['recordCreated', { name: NAME }],
      ['fieldChanged', { name: NAME, fieldIds: [FIELD] }],
      ['fieldChanged', { name: NAME, typeId: TYPE }],
      ['fieldChanged', { name: NAME, typeId: TYPE, fieldIds: [] }],
      ['schedule', { name: NAME }],
    ];
    for (const [kind, input] of missing) expect(workflowStarterBody(kind, input)).toBeNull();
  });

  it('gives null for a body that fails the shape', () => {
    const bad: [WorkflowStarterKind, WorkflowStarterInput][] = [
      ['schedule', { name: NAME, timeZone: 'Mars/Olympus_Mons' }],
      ['schedule', { name: NAME, timeZone: '+01:00' }],
      ['recordCreated', { name: NAME, typeId: 'not-an-id' }],
      ['recordCreated', { name: NAME, typeId: '0000000A-0000-4000-8000-00000000000B' }],
      ['fieldChanged', { name: NAME, typeId: TYPE, fieldIds: [FIELD, FIELD] }],
      ['button', { name: NAME, typeId: 'x' }],
      ['outsideCall', { name: NAME, roleId: 'x' }],
      ['button', { name: {} }],
      ['button', { name: { de: 'Nur Deutsch' } }],
    ];
    for (const [kind, input] of bad) expect(workflowStarterBody(kind, input)).toBeNull();
    expect(workflowStarterBody('nothing' as WorkflowStarterKind, { name: NAME })).toBeNull();
  });
});

const STEP_INPUT = {
  id: id(10),
  typeId: TYPE,
  connectionId: CONNECTION,
  operation: 'send_message',
  title: { en: 'Please check {record}' },
  subject: { en: 'Hello' },
  body: { en: 'Hello {{ title }}' },
  instruction: { en: 'Summarise {{ title }}' },
  saveAs: 'summary',
};

const recordTrigger: Trigger = { kind: 'record', typeId: TYPE, on: ['created'] };
const scheduleTrigger: Trigger = {
  kind: 'schedule',
  every: 'day',
  hour: 8,
  minute: 0,
  timeZone: 'UTC',
};

describe('workflowStarterStep', () => {
  it('gives the fresh step of each type', () => {
    const s = (type: Step['type'], trigger: Trigger = recordTrigger) =>
      workflowStarterStep(type, STEP_INPUT, trigger);
    const base = { id: STEP_INPUT.id };
    expect(s('condition')).toEqual({ ...base, type: 'condition', when: { formula: '' } });
    expect(s('createRecord')).toEqual({ ...base, type: 'createRecord', typeId: TYPE, values: {} });
    expect(s('updateRecord')).toEqual({
      ...base,
      type: 'updateRecord',
      target: { kind: 'trigger' },
      values: {},
    });
    expect(s('updateRecord', scheduleTrigger)).toEqual({
      ...base,
      type: 'updateRecord',
      target: { kind: 'formula', typeId: TYPE, id: { formula: '' } },
      values: {},
    });
    expect(s('email')).toEqual({
      ...base,
      type: 'email',
      to: [],
      sendToUnconfirmed: false,
      subject: STEP_INPUT.subject,
      body: STEP_INPUT.body,
    });
    expect(
      workflowStarterStep('notify', { id: STEP_INPUT.id, title: STEP_INPUT.title }, recordTrigger),
    ).toEqual({ ...base, type: 'notify', to: {}, title: STEP_INPUT.title });
    expect(s('approval')).toEqual({
      ...base,
      type: 'approval',
      approvers: {},
      mode: 'any',
      title: STEP_INPUT.title,
    });
    expect(s('wait')).toEqual({ ...base, type: 'wait', hours: 24 });
    expect(s('callConnector')).toEqual({
      ...base,
      type: 'callConnector',
      connectionId: CONNECTION,
      operation: 'send_message',
      input: {},
    });
    expect(s('ai')).toEqual({
      ...base,
      type: 'ai',
      instruction: { en: 'Summarise {{ title }}' },
      output: { kind: 'text' },
      saveAs: 'summary',
    });
  });

  it('gives an ai step its own copy of the instruction, and null without instruction or saveAs', () => {
    const made = workflowStarterStep('ai', STEP_INPUT, recordTrigger) as Extract<
      Step,
      { type: 'ai' }
    >;
    expect(made.instruction).toEqual(STEP_INPUT.instruction);
    expect(made.instruction).not.toBe(STEP_INPUT.instruction);
    const only = { id: id(10) };
    expect(workflowStarterStep('ai', only, recordTrigger)).toBeNull();
    expect(
      workflowStarterStep('ai', { ...only, instruction: STEP_INPUT.instruction }, recordTrigger),
    ).toBeNull();
    expect(workflowStarterStep('ai', { ...only, saveAs: 'summary' }, recordTrigger)).toBeNull();
    expect(
      workflowStarterStep('ai', { ...STEP_INPUT, saveAs: 'Bad Name' }, recordTrigger),
    ).toBeNull();
  });

  it('gives null for a missing required input or a step that fails its schema', () => {
    const only = { id: id(10) };
    for (const type of [
      'createRecord',
      'email',
      'notify',
      'approval',
      'callConnector',
      'ai',
    ] as const) {
      expect(workflowStarterStep(type, only, recordTrigger)).toBeNull();
    }
    expect(workflowStarterStep('updateRecord', only, scheduleTrigger)).toBeNull();
    // A record trigger on `deleted` alone has no trigger record: a record type is needed.
    const deleted: Trigger = { kind: 'record', typeId: TYPE, on: ['deleted'] };
    expect(workflowStarterStep('updateRecord', only, deleted)).toBeNull();
    expect(
      workflowStarterStep('email', { ...only, subject: { en: 'S' } }, recordTrigger),
    ).toBeNull();
    expect(
      workflowStarterStep('callConnector', { ...only, connectionId: CONNECTION }, recordTrigger),
    ).toBeNull();
    expect(workflowStarterStep('wait', { id: 'bad' }, recordTrigger)).toBeNull();
    expect(
      workflowStarterStep('createRecord', { ...only, typeId: 'bad' }, recordTrigger),
    ).toBeNull();
    expect(
      workflowStarterStep('callConnector', { ...STEP_INPUT, operation: 'Bad-Op' }, recordTrigger),
    ).toBeNull();
    expect(workflowStarterStep('notify', { ...only, title: {} }, recordTrigger)).toBeNull();
    expect(workflowStarterStep('nothing' as Step['type'], STEP_INPUT, recordTrigger)).toBeNull();
  });

  it('has a starter for every registered type, inserted into an empty and a non-empty body', () => {
    const triggers: [string, Trigger][] = [
      ['record', recordTrigger],
      ['schedule', scheduleTrigger],
    ];
    for (const [, trigger] of triggers) {
      const empty: WorkflowBody = {
        name: NAME,
        enabled: false,
        trigger,
        runAs: { kind: 'role', roleId: ROLE },
        steps: [],
      };
      const wait = workflowStarterStep('wait', { id: id(30) }, trigger) as Step;
      const first = workflowTreeInsert(empty, { owner: null, member: 'start', index: 0 }, wait);
      expect(first.ok).toBe(true);
      const nonEmpty = (first as { body: WorkflowBody }).body;
      expect(treeIssues(nonEmpty)).toEqual([]);

      for (const def of stepTypes()) {
        const type = def.type as Step['type'];
        const step = workflowStarterStep(type, STEP_INPUT, trigger);
        expect(step, type).not.toBeNull();
        expect(def.schema.safeParse(step).success, type).toBe(true);
        for (const [body, index] of [
          [empty, 0],
          [nonEmpty, 0],
          [nonEmpty, 1],
        ] as const) {
          const result = workflowTreeInsert(
            body,
            { owner: null, member: 'start', index },
            step as Step,
          );
          expect(result.ok, `${type} at ${index}`).toBe(true);
          if (result.ok) {
            expect(treeIssues(result.body), type).toEqual([]);
            expect(result.body.steps).toHaveLength(body.steps.length + 1);
          }
        }
      }
    }
  });
});
