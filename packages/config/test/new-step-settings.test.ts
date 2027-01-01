// The setting a new `email` step is given (`withNewStepSettings`): off, whoever writes the step; a step
// made before the setting keeps being without it.
import { type WorkflowBody, workflowBodySchema } from '@erp/workflow';
import { describe, expect, it } from 'vitest';
import { withNewStepSettings } from '../src/new-step-ops.ts';

const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const email = (n: number, over: object = {}) => ({
  id: id(n),
  type: 'email',
  to: [{ formula: 'email' }],
  subject: { en: 'S' },
  body: { en: 'B' },
  ...over,
});
const bodyOf = (...steps: object[]) =>
  ({
    name: { en: 'W' },
    enabled: true,
    trigger: { kind: 'button' },
    runAs: { kind: 'trigger' },
    start: id(1),
    steps,
  }) as unknown as WorkflowBody;
const settings = (body: WorkflowBody) =>
  body.steps.map((s) => (s.type === 'email' ? s.sendToUnconfirmed : 'other'));

describe('withNewStepSettings', () => {
  it('is off on every step of a new workflow that does not say it, and changes no other', () => {
    const body = bodyOf(
      email(1),
      email(2, { sendToUnconfirmed: true }),
      email(3, { sendToUnconfirmed: false }),
      { id: id(4), type: 'wait', hours: 1 },
    );
    const before = structuredClone(body);
    const out = withNewStepSettings(body);
    expect(settings(out)).toEqual([false, true, false, 'other']);
    expect(body).toEqual(before);
    expect(workflowBodySchema.safeParse(out).success).toBe(true);
  });

  it('leaves a step from before the setting as it is, and a new one beside it is off', () => {
    const old = bodyOf(email(1));
    expect(withNewStepSettings(bodyOf(email(1, { subject: { en: 'New' } })), old).steps).toEqual([
      email(1, { subject: { en: 'New' } }),
    ]);
    expect(settings(withNewStepSettings(bodyOf(email(1), email(2)), old))).toEqual([
      undefined,
      false,
    ]);
  });

  it('a step that had the setting is off again when it is left out', () => {
    for (const was of [true, false]) {
      const old = bodyOf(email(1, { sendToUnconfirmed: was }));
      expect(settings(withNewStepSettings(bodyOf(email(1)), old))).toEqual([false]);
    }
    // Another type under the same id is no step from before.
    const other = bodyOf({ id: id(1), type: 'wait', hours: 1 });
    expect(settings(withNewStepSettings(bodyOf(email(1)), other))).toEqual([false]);
  });

  it('answers a body of any other shape as it is', () => {
    for (const odd of [null, undefined, 1, 'x', [], {}, { steps: 1 }, { steps: [null, 1, 'x'] }]) {
      expect(withNewStepSettings(odd)).toBe(odd);
    }
  });
});
