// The workflow issue places, apart from the screen (T08DS04): every path form lands at the
// workflow, the trigger or its step, and the draft issues go to their own live workflow.
import type { LiveObject, WorkflowBody } from '@erp/config';
import type { WorkflowIssue } from '@erp/workflow';
import { describe, expect, it } from 'vitest';
import type { DraftIssue } from '../../src/source.ts';
import { workflowDraftIssuesById, workflowIssuePlaces } from '../../src/workflow-editor/issues.ts';

const S1 = '0190f300-0000-7000-8000-0000000000a1';
const S2 = '0190f300-0000-7000-8000-0000000000a2';
const A = '0190f300-0000-7000-8000-0000000000c1';
const B = '0190f300-0000-7000-8000-0000000000c2';
const TYPE = '0190f300-0000-7000-8000-00000000000a';

const issue = (path: string, code = 'invalid_shape'): WorkflowIssue => ({ path, code });

describe('workflowIssuePlaces', () => {
  it('puts each path form where the rule says, in input order', () => {
    const at = {
      stepWhen: issue(`steps.${S1}.when`, 'invalid_formula'),
      step: issue(`steps.${S2}`, 'unreachable'),
      stepAgain: issue(`steps.${S1}.next`, 'missing_ref'),
      stepBare: issue(`steps.${S1}`, 'duplicate_id'),
      triggerWhen: issue('trigger.when', 'invalid_formula'),
      trigger: issue('trigger', 'invalid_shape'),
      start: issue('start', 'missing_ref'),
      runAs: issue('runAs.roleId', 'missing_ref'),
      runAsBare: issue('runAs'),
      name: issue('name.en', 'invalid_name'),
      description: issue('description.fr'),
      enabled: issue('enabled'),
      steps: issue('steps', 'too_many_steps'),
      indexed: issue('steps.3.type'),
      indexBare: issue('steps.0'),
      whole: issue(''),
    };
    const places = workflowIssuePlaces(Object.values(at));
    expect(places.trigger).toEqual([at.triggerWhen, at.trigger]);
    expect([...places.steps.keys()]).toEqual([S1, S2]);
    expect(places.steps.get(S1)).toEqual([at.stepWhen, at.stepAgain, at.stepBare]);
    expect(places.steps.get(S2)).toEqual([at.step]);
    expect(places.workflow).toEqual([
      at.start,
      at.runAs,
      at.runAsBare,
      at.name,
      at.description,
      at.enabled,
      at.steps,
      at.indexed,
      at.indexBare,
      at.whole,
    ]);
  });

  it('a path that only starts like a place is the workflow’s; no issue gives empty places', () => {
    const lookalikes = [issue('triggers.x'), issue('stepsX.a'), issue('steps.')];
    const places = workflowIssuePlaces(lookalikes);
    expect(places.workflow).toEqual(lookalikes);
    expect(places.trigger).toEqual([]);
    expect(places.steps.size).toBe(0);
    expect(workflowIssuePlaces([])).toEqual({ workflow: [], trigger: [], steps: new Map() });
  });

  it('keeps every member of an issue (message, from, to) as it is', () => {
    const full: WorkflowIssue = {
      path: `steps.${S1}.values.x`,
      code: 'invalid_formula',
      from: 1,
      to: 4,
      message: 'm',
    };
    expect(workflowIssuePlaces([full]).steps.get(S1)?.[0]).toBe(full);
  });
});

function body(): WorkflowBody {
  return {
    name: { en: 'A' },
    enabled: true,
    trigger: { kind: 'record', typeId: TYPE, on: ['created'] },
    runAs: { kind: 'trigger' },
    start: S1,
    steps: [{ id: S1, type: 'wait', hours: 1 }],
  };
}
const workflow = (id: string, key: string): LiveObject =>
  ({ id, kind: 'workflow', key, rev: 1, body: body() }) as LiveObject;
const recordType = {
  id: TYPE,
  kind: 'record_type',
  key: 'x_t',
  rev: 1,
  body: { name: { en: 't' }, pluralName: { en: 'ts' }, storage: 'json' },
} as LiveObject;

describe('workflowDraftIssuesById', () => {
  it('keeps only the live workflows’ own issues, in input order', () => {
    const GONE = '0190f300-0000-7000-8000-0000000000c9';
    const issues: DraftIssue[] = [
      { path: `objects.${B}`, code: 'invalid_shape', message: 'x' },
      { path: `objects.${A}`, code: 'missing_ref' },
      { path: `objects.${TYPE}`, code: 'invalid_name' }, // a record type: left out
      { path: `objects.${GONE}`, code: 'missing_ref' }, // not live: left out
      { path: `objects.${A}.body.name`, code: 'invalid_name' },
      { path: `objects.${A.slice(0, -1)}`, code: 'missing_ref' }, // a prefix of A's id
      { path: `objects.${A}x`, code: 'missing_ref' }, // starts with A's id only
      { path: 'objects', code: 'too_many_active' },
      { path: '', code: 'invalid_shape' },
    ];
    const byId = workflowDraftIssuesById(issues, [
      recordType,
      workflow(A, 'x_a'),
      workflow(B, 'x_b'),
    ]);
    expect([...byId.keys()]).toEqual([B, A]);
    expect(byId.get(A)).toEqual([issues[1], issues[4]]);
    expect(byId.get(B)).toEqual([issues[0]]);
    expect(byId.has(TYPE)).toBe(false);
    expect(byId.has(GONE)).toBe(false);
  });

  it('a live workflow without an issue has no entry', () => {
    expect(workflowDraftIssuesById([], [workflow(A, 'x_a')]).size).toBe(0);
  });
});
