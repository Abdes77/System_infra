// "Run a workflow": the choices a button has and the action it runs (T08DS03).
import type { LiveObject, WorkflowBody } from '@erp/config';
import { type ActionEnv, runAction } from '@erp/runtime';
import { describe, expect, it, vi } from 'vitest';
import { workflowButtonChoices, workflowRunAction } from '../../src/workflow-editor/button.ts';

// Fixtures.
const TYPE = '0190f300-0000-7000-8000-00000000000a';
const OTHER_TYPE = '0190f300-0000-7000-8000-00000000000b';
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

const objects: LiveObject[] = [
  workflow(A, 'x_a', bodyWith({ kind: 'button' }, 'Any', false)),
  workflow(B, 'x_b', bodyWith({ kind: 'button', typeId: TYPE }, 'Typed')),
  workflow(C, 'x_c', bodyWith({ kind: 'button', typeId: OTHER_TYPE }, 'Other')),
  workflow(D, 'x_d', bodyWith({ kind: 'record', typeId: TYPE, on: ['created'] }, 'Record')),
];

function fakeEnv(): ActionEnv & { runWorkflow: ReturnType<typeof vi.fn> } {
  return {
    scope: () => ({}),
    openPage: vi.fn(),
    openDrawer: vi.fn(),
    openModal: vi.fn(),
    setVariable: vi.fn(),
    changes: {} as ActionEnv['changes'],
    currentVersion: vi.fn(async () => 1),
    runWorkflow: vi.fn(async () => {}),
  } as unknown as ActionEnv & { runWorkflow: ReturnType<typeof vi.fn> };
}

describe('workflowButtonChoices', () => {
  it('keeps the button workflows of the block type or of none', () => {
    expect(workflowButtonChoices(objects, TYPE)).toEqual([
      { id: A, key: 'x_a', name: { en: 'Any' }, enabled: false, takesRecord: false },
      { id: B, key: 'x_b', name: { en: 'Typed' }, enabled: true, typeId: TYPE, takesRecord: true },
    ]);
    expect(workflowButtonChoices(objects, undefined).map((c) => c.id)).toEqual([A]);
    expect(workflowButtonChoices(objects, OTHER_TYPE).map((c) => c.id)).toEqual([A, C]);
  });
});

describe('workflowRunAction', () => {
  const [anyChoice, typedChoice] = workflowButtonChoices(objects, TYPE);
  const recordId = { field: 'id' };

  it('runs the workflow with the resolved record id', async () => {
    if (!typedChoice) throw new Error('no choice');
    const action = workflowRunAction(typedChoice, recordId);
    expect(action).toEqual({ do: 'runWorkflow', workflowId: B, recordId });
    const env = fakeEnv();
    await runAction(action, { id: 'rec-1' }, env);
    expect(env.runWorkflow).toHaveBeenCalledWith(B, 'rec-1');
  });

  it('leaves the record out for a workflow without a type', async () => {
    if (!anyChoice) throw new Error('no choice');
    const action = workflowRunAction(anyChoice, recordId);
    expect(action).toEqual({ do: 'runWorkflow', workflowId: A });
    expect('recordId' in action).toBe(false);
    const env = fakeEnv();
    await runAction(action, { id: 'rec-1' }, env);
    expect(env.runWorkflow).toHaveBeenCalledWith(A, null);
  });
});
