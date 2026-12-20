// `workflowEnv` (T08CS04; docs/design/part-08.md 2.21, 2.26): the names a formula of a workflow
// may use at the trigger and at a step, the same environment `stackIssues` checks the draft with.
import type { SchemaView } from '@erp/records/model';
import type { WorkflowBody } from '@erp/workflow';
import { describe, expect, it } from 'vitest';
import { workflowEnv } from '../../src/workflows/env.ts';

const id = (n: number): string => `0190f10d-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TICKET = id(1);
const COMPANY = id(2);
const SUBJECT = id(11);
const SECRET = id(12);
const NAME = id(21);
const STEP = (n: number) => id(200 + n);

const schema: SchemaView = {
  types: [
    {
      id: TICKET,
      key: 'ticket',
      storage: 'json',
      fields: [
        { id: SUBJECT, key: 'subject', type: 'text' },
        { id: SECRET, key: 'secret', type: 'text' },
      ],
    },
    {
      id: COMPANY,
      key: 'company',
      storage: 'json',
      fields: [{ id: NAME, key: 'name', type: 'text' }],
    },
  ],
};

const body: WorkflowBody = {
  name: { en: 'Follow up' },
  enabled: true,
  trigger: { kind: 'record', typeId: TICKET, on: ['updated'] },
  runAs: { kind: 'trigger' },
  start: STEP(1),
  steps: [
    {
      id: STEP(1),
      type: 'createRecord',
      typeId: COMPANY,
      values: { [NAME]: { formula: '"Acme"' } },
      saveAs: 'firm',
      next: STEP(2),
    },
    {
      id: STEP(2),
      type: 'callConnector',
      connectionId: id(41),
      operation: 'send',
      input: {},
      outputs: [{ name: 'ref', pointer: '/id', type: 'text' }],
      saveAs: 'call',
      next: STEP(3),
    },
    { id: STEP(3), type: 'wait', hours: 1 },
  ],
};

/** The record env of a record variable, or undefined. */
const recordVar = (env: ReturnType<typeof workflowEnv>, name: string) => {
  const v = env.variable(name);
  return typeof v === 'object' && 'record' in v && typeof v.record === 'object'
    ? v.record
    : undefined;
};

describe('workflowEnv', () => {
  it("at the trigger: the trigger record's fields and the trigger's variables", () => {
    const env = workflowEnv(schema, body, 'trigger');
    expect(env.field('subject')?.id).toBe(SUBJECT);
    expect(recordVar(env, 'old')?.field('subject')?.id).toBe(SUBJECT);
    expect(env.variable('trigger_user')).toBe('user');
    expect(env.variable('firm')).toBeUndefined();
  });

  it('at a step: the variables saved by the steps above, not by the step itself', () => {
    expect(workflowEnv(schema, body, STEP(1)).variable('firm')).toBeUndefined();
    const at2 = workflowEnv(schema, body, STEP(2));
    expect(recordVar(at2, 'firm')?.field('name')?.id).toBe(NAME);
    expect(at2.variable('call')).toBeUndefined();
    const at3 = workflowEnv(schema, body, STEP(3));
    expect(recordVar(at3, 'call')?.field('status')?.type).toBe('number');
    expect(recordVar(at3, 'call')?.field('ref')?.type).toBe('text');
  });

  it('an id that names no step gives the trigger variables only', () => {
    const env = workflowEnv(schema, body, id(999));
    expect(env.variable('trigger_user')).toBe('user');
    expect(env.variable('firm')).toBeUndefined();
  });

  it('a hidden field is no name, on the record and on a record variable', () => {
    const hidden = (typeId: string, fieldId: string) => typeId === TICKET && fieldId === SECRET;
    const env = workflowEnv(schema, body, STEP(3), { hidden });
    expect(env.field('secret')).toBeUndefined();
    expect(recordVar(env, 'old')?.field('secret')).toBeUndefined();
    expect(env.field('subject')?.id).toBe(SUBJECT);
  });

  it('a schedule names no field', () => {
    const scheduled: WorkflowBody = {
      ...body,
      trigger: { kind: 'schedule', every: 'day', minute: 0, hour: 7, timeZone: 'UTC' },
      runAs: { kind: 'role', roleId: id(31) },
    };
    const env = workflowEnv(schema, scheduled, STEP(1));
    expect(env.field('subject')).toBeUndefined();
    expect(env.field('id')).toBeUndefined();
    expect(env.variable('trigger_user')).toBeUndefined();
  });
});
