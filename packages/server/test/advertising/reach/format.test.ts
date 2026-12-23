// The trigger kind `event` in the format (TADVS03, Q41.2001): every case of `event-workflows.json`
// gives exactly its issues, from the tree check and from the check with formulas alike.
import { treeIssues, workflowIssues } from '@erp/workflow';
import { describe, expect, it } from 'vitest';
import { EVENT_INPUTS, EVENT_WORKFLOW_CASES, type EventWorkflowCase } from './cases.ts';

const STEP = '00000000-0000-4000-8000-000000000001';

/** A body that is right but for the trigger of the case. */
const bodyOf = (c: EventWorkflowCase) => ({
  name: { en: 'Case' },
  enabled: true,
  trigger: c.trigger,
  runAs: c.runAs,
  start: STEP,
  steps: [{ id: STEP, type: 'wait', hours: 1 }],
});

describe('event-workflows.json', () => {
  it.each(EVENT_WORKFLOW_CASES.map((c) => [c.id, c] as const))('%s', (_id, c) => {
    expect(treeIssues(bodyOf(c))).toEqual(c.issues);
    expect(workflowIssues(bodyOf(c), () => [])).toEqual(c.issues);
  });

  it('has a right case for every topic, and wrong ones', () => {
    const right = EVENT_WORKFLOW_CASES.filter((c) => c.issues.length === 0);
    expect(new Set(right.map((c) => c.trigger.topic))).toEqual(new Set(Object.keys(EVENT_INPUTS)));
    expect(EVENT_WORKFLOW_CASES.length - right.length).toBeGreaterThan(30);
  });
});
