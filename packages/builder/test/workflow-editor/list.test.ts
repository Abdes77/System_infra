// The workflow list rows, apart from the screen (T08DS03).
import type { LiveObject, WorkflowBody } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { workflowListRows, workflowObjectsOf } from '../../src/workflow-editor/list.ts';

// Fixtures.
const TYPE = '0190f300-0000-7000-8000-00000000000a';
const FIELD = '0190f300-0000-7000-8000-00000000000c';
const ROLE = '0190f300-0000-7000-8000-00000000000d';
const S1 = '0190f300-0000-7000-8000-0000000000a1';

/** A workflow of one step with this trigger. */
function bodyWith(trigger: WorkflowBody['trigger'], name: string, enabled = true): WorkflowBody {
  return {
    name: { en: name },
    enabled,
    trigger,
    runAs: { kind: 'trigger' },
    start: S1,
    steps: [{ id: S1, type: 'wait', hours: 1 }],
  };
}

function workflow(id: string, key: string, body: WorkflowBody): LiveObject {
  return { id, kind: 'workflow', key, rev: 1, body } as LiveObject;
}

const A = '0190f300-0000-7000-8000-0000000000c1';
const B = '0190f300-0000-7000-8000-0000000000c2';
const C = '0190f300-0000-7000-8000-0000000000c3';
const D = '0190f300-0000-7000-8000-0000000000c4';
const E = '0190f300-0000-7000-8000-0000000000c5';
const AB = `${A.slice(0, -1)}`; // a prefix of A's id: its issues are not A's

const objects: LiveObject[] = [
  workflow(
    D,
    'x_d',
    bodyWith(
      {
        kind: 'webhook',
        inputs: [
          { name: 'email', type: 'text' },
          { name: 'n', type: 'number' },
        ],
      },
      'D',
    ),
  ),
  workflow(
    B,
    'x_b',
    bodyWith(
      { kind: 'schedule', every: 'week', minute: 5, hour: 9, weekday: 1, timeZone: 'Europe/Paris' },
      'B',
    ),
  ),
  workflow(
    A,
    'x_a',
    bodyWith({ kind: 'record', typeId: TYPE, on: ['created', 'updated'], fields: [FIELD] }, 'A'),
  ),
  workflow(C, 'x_c', bodyWith({ kind: 'button', typeId: TYPE, roles: [ROLE] }, 'C')),
  {
    id: '0190f300-0000-7000-8000-0000000000e1',
    kind: 'role',
    key: 'x_a',
    rev: 1,
    body: { name: { en: 'R' }, grants: {}, rules: {} },
  } as LiveObject,
];

describe('workflowListRows', () => {
  it('lists only workflows, by key then id', () => {
    expect(workflowObjectsOf(objects).map((o) => o.key)).toEqual(['x_a', 'x_b', 'x_c', 'x_d']);
  });

  it('carries the trigger facts of each kind', () => {
    const rows = workflowListRows(objects, []);
    expect(rows.map((r) => r.trigger)).toEqual([
      { kind: 'record', typeId: TYPE, on: ['created', 'updated'], fieldIds: [FIELD] },
      { kind: 'schedule', every: 'week', minute: 5, hour: 9, weekday: 1, timeZone: 'Europe/Paris' },
      { kind: 'button', typeId: TYPE, roleIds: [ROLE] },
      { kind: 'webhook', inputNames: ['email', 'n'] },
    ]);
    expect(rows[0]).toMatchObject({
      id: A,
      key: 'x_a',
      name: { en: 'A' },
      enabled: true,
      stepCount: 1,
    });
    const bare = workflowListRows(
      [
        workflow(A, 'x_a', bodyWith({ kind: 'record', typeId: TYPE, on: ['deleted'] }, 'A')),
        workflow(C, 'x_c', { ...bodyWith({ kind: 'button' }, 'C', false), steps: [] }),
      ],
      [],
    );
    expect(bare.map((r) => r.trigger)).toEqual([
      { kind: 'record', typeId: TYPE, on: ['deleted'], fieldIds: [] },
      { kind: 'button', roleIds: [] },
    ]);
    expect(bare[1]).toMatchObject({ enabled: false, stepCount: 0 });
  });

  it('carries the topic of an event and the names of its inputs', () => {
    const event = bodyWith(
      { kind: 'event', topic: 'advertising.change.applied', where: { kind: ['budget'] } },
      'E',
    );
    // A topic this build does not know shows without inputs.
    const newer = bodyWith({ kind: 'event', topic: 'advertising.exploded' }, 'D');
    expect(
      workflowListRows([workflow(D, 'x_d', newer), workflow(E, 'x_e', event)], []).map(
        (r) => r.trigger,
      ),
    ).toEqual([
      { kind: 'event', topic: 'advertising.exploded', inputNames: [] },
      {
        kind: 'event',
        topic: 'advertising.change.applied',
        inputNames: ['account_id', 'change_id', 'kind'],
      },
    ]);
  });

  it('counts only the issues at the workflow own path', () => {
    const rows = workflowListRows(objects, [
      { path: `objects.${A}`, code: 'start_missing' },
      { path: `objects.${A}.body.steps`, code: 'invalid_workflow' },
      { path: `objects.${A}`, code: 'invalid_formula' },
      { path: `objects.${A}`, code: 'invalid_formula' },
      { path: `objects.${AB}`, code: 'missing_ref' },
      { path: `objects.${B}x`, code: 'missing_ref' },
      { path: `pages.${A}`, code: 'missing_ref' },
      { path: `objects.${B}`, code: 'run_as_required' },
    ]);
    expect(rows[0]).toMatchObject({
      issueCount: 4,
      issueCodes: ['start_missing', 'invalid_workflow', 'invalid_formula'],
    });
    expect(rows[1]).toMatchObject({ issueCount: 1, issueCodes: ['run_as_required'] });
    expect(rows[2]).toMatchObject({ issueCount: 0, issueCodes: [] });
  });
});
