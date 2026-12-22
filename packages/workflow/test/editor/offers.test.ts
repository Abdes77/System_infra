// Offers (step T08DS02, docs/design/part-08.md 2.29, Q8.40, Q8.44): which step types "Add step"
// and which starting points "New workflow" offer for the tenant's feature keys.
import { describe, expect, it } from 'vitest';
import { workflowStarterKindsOffered, workflowStepTypesOffered } from '../../src/editor/index.ts';

const CORE_STEPS = ['condition', 'createRecord', 'updateRecord', 'email', 'notify', 'wait'];
const CORE_STARTERS = ['recordCreated', 'fieldChanged', 'button'];

const offered = (keys: string[]) => ({
  steps: workflowStepTypesOffered(keys),
  starters: workflowStarterKindsOffered(keys),
});

describe('offers', () => {
  it('no key: nothing', () => {
    expect(offered([])).toEqual({ steps: [], starters: [] });
  });

  it('workflows.core alone: the core step types and starting points', () => {
    expect(offered(['workflows.core'])).toEqual({ steps: CORE_STEPS, starters: CORE_STARTERS });
  });

  it('each further key adds its step type or starting point', () => {
    expect(offered(['workflows.core', 'workflows.schedule'])).toEqual({
      steps: CORE_STEPS,
      starters: ['recordCreated', 'fieldChanged', 'schedule', 'button'],
    });
    expect(offered(['workflows.core', 'workflows.incoming'])).toEqual({
      steps: CORE_STEPS,
      starters: [...CORE_STARTERS, 'outsideCall'],
    });
    expect(offered(['workflows.core', 'workflows.approvals'])).toEqual({
      steps: ['condition', 'createRecord', 'updateRecord', 'email', 'notify', 'approval', 'wait'],
      starters: CORE_STARTERS,
    });
    expect(offered(['workflows.core', 'workflows.connectors'])).toEqual({
      steps: [...CORE_STEPS, 'callConnector'],
      starters: CORE_STARTERS,
    });
    expect(offered(['workflows.core', 'workflows.ai'])).toEqual({
      steps: [...CORE_STEPS, 'ai'],
      starters: CORE_STARTERS,
    });
    expect(offered(['workflows.ai'])).toEqual({ steps: [], starters: [] });
  });

  it('every key: everything, in the registry and starter order', () => {
    const all = [
      'workflows.connectors',
      'workflows.approvals',
      'workflows.incoming',
      'workflows.schedule',
      'workflows.core',
      'records.core',
    ];
    expect(offered(all)).toEqual({
      steps: [
        'condition',
        'createRecord',
        'updateRecord',
        'email',
        'notify',
        'approval',
        'wait',
        'callConnector',
      ],
      starters: ['recordCreated', 'fieldChanged', 'schedule', 'button', 'outsideCall'],
    });
  });

  it('without workflows.core, nothing even when the other keys are on', () => {
    const others = [
      'workflows.schedule',
      'workflows.incoming',
      'workflows.approvals',
      'workflows.connectors',
    ];
    expect(offered(others)).toEqual({ steps: [], starters: [] });
  });

  it('takes any iterable of keys', () => {
    const keys = new Set(['workflows.core', 'workflows.schedule']);
    expect(workflowStarterKindsOffered(keys)).toContain('schedule');
    expect(workflowStepTypesOffered(keys.values())).toEqual(CORE_STEPS);
  });
});
