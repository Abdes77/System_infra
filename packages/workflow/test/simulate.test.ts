// `nextStep` and `simulate` (step T08BS05): hand cases for every type and outcome, the limit,
// and a property test over 1,000 generated trees: every walk ends, passes no step twice and is
// never longer than the number of steps (the design's reason for a tree, 2.18).
import { describe, expect, it } from 'vitest';
import {
  nextStep,
  type SimulatedOutcome,
  type Step,
  simulate,
  treeIssues,
  WORKFLOW_LIMITS,
  type WorkflowBody,
} from '../src/index.ts';
import { genBody, genOutcomes, STEP_TYPES } from './gen.ts';

const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const [A, B, C, D] = [id(1), id(2), id(3), id(4)] as [string, string, string, string];
const f = (formula = '1') => ({ formula });
const en = { en: 'Text' };

/** A body of the given steps (not validated: some hand cases are not trees). */
const bodyOf = (steps: Record<string, unknown>[], start?: string): WorkflowBody =>
  ({
    name: en,
    enabled: true,
    trigger: { kind: 'button' },
    runAs: { kind: 'trigger' },
    ...(start === undefined ? {} : { start }),
    steps,
  }) as WorkflowBody;

/** One step of each type with every member naming a distinct next step. */
const withMembers = (type: string, rest: Record<string, unknown>, members: string[]) => ({
  id: A,
  type,
  ...rest,
  ...Object.fromEntries(members.map((m, i) => [m, id(10 + i)])),
});
const OTHER = {
  createRecord: { typeId: id(30), values: {} },
  updateRecord: { target: { kind: 'trigger' }, values: {} },
  email: { to: [], subject: en, body: en },
  notify: { to: {}, title: en },
  wait: { hours: 1 },
  callConnector: { connectionId: id(31), operation: 'run', input: {} },
};
const ALL = ['next', 'then', 'else', 'approved', 'rejected'] as const;

describe('nextStep', () => {
  it.each(Object.entries(OTHER))('%s has the outcome next only', (type, rest) => {
    const body = bodyOf([withMembers(type, rest, ['next'])], A);
    expect(nextStep(body, A, 'next')).toBe(id(10));
    for (const o of ALL.filter((m) => m !== 'next')) expect(nextStep(body, A, o)).toBeNull();
  });

  it('gives then and else for a condition, and no next', () => {
    const step = withMembers('condition', { when: f() }, ['then', 'else']);
    // biome-ignore lint/suspicious/noThenProperty: `then` is the condition branch member of the format (part-08 4.2a)
    const body = bodyOf([{ ...step, then: B, else: C }], A);
    expect(nextStep(body, A, 'then')).toBe(B);
    expect(nextStep(body, A, 'else')).toBe(C);
    for (const o of ['next', 'approved', 'rejected'] as const) {
      expect(nextStep(body, A, o)).toBeNull();
    }
    // A condition carrying a stray `next` (not a valid body) still has no such outcome.
    expect(nextStep(bodyOf([{ ...step, next: D }], A), A, 'next')).toBeNull();
  });

  it('gives approved and rejected for an approval, and no next', () => {
    const rest = { approvers: {}, mode: 'any', title: en };
    const body = bodyOf([{ id: A, type: 'approval', ...rest, approved: B, rejected: C }], A);
    expect(nextStep(body, A, 'approved')).toBe(B);
    expect(nextStep(body, A, 'rejected')).toBe(C);
    for (const o of ['next', 'then', 'else'] as const) expect(nextStep(body, A, o)).toBeNull();
  });

  it('gives null for an absent member and for an unknown step', () => {
    const body = bodyOf(
      [
        // biome-ignore lint/suspicious/noThenProperty: `then` is the condition branch member of the format (part-08 4.2a)
        { id: A, type: 'condition', when: f(), then: B },
        { id: B, type: 'wait', hours: 1 },
      ],
      A,
    );
    expect(nextStep(body, A, 'then')).toBe(B);
    expect(nextStep(body, A, 'else')).toBeNull();
    expect(nextStep(body, B, 'next')).toBeNull();
    expect(nextStep(body, C, 'next')).toBeNull();
    expect(nextStep(bodyOf([]), A, 'next')).toBeNull();
  });

  it('uses the first step with that id', () => {
    const body = bodyOf([
      { id: A, type: 'wait', hours: 1, next: B },
      { id: A, type: 'wait', hours: 1, next: C },
    ]);
    expect(nextStep(body, A, 'next')).toBe(B);
  });
});

describe('simulate', () => {
  const chain = bodyOf(
    [
      // biome-ignore lint/suspicious/noThenProperty: `then` is the condition branch member of the format (part-08 4.2a)
      { id: A, type: 'condition', when: f(), then: B, else: D },
      { id: B, type: 'approval', approvers: {}, mode: 'any', title: en, approved: C, rejected: D },
      { id: C, type: 'wait', hours: 1 },
      { id: D, type: 'wait', hours: 1 },
    ],
    A,
  );

  it('takes then, approved and next by default', () => {
    expect(simulate(chain, {})).toEqual({ path: [A, B, C], end: 'done' });
  });

  it('follows the outcomes given', () => {
    expect(simulate(chain, { [A]: 'else' })).toEqual({ path: [A, D], end: 'done' });
    expect(simulate(chain, { [B]: 'rejected' })).toEqual({ path: [A, B, D], end: 'done' });
  });

  it('ends done when the outcome is one the type does not have', () => {
    expect(simulate(chain, { [A]: 'next' })).toEqual({ path: [A], end: 'done' });
    expect(simulate(chain, { [B]: 'then' })).toEqual({ path: [A, B], end: 'done' });
  });

  it('ends failed after the step that fails, with that step in the path', () => {
    expect(simulate(chain, { [B]: 'fail' })).toEqual({ path: [A, B], end: 'failed' });
    expect(simulate(chain, { [A]: 'fail' })).toEqual({ path: [A], end: 'failed' });
  });

  it('ends done without start, with a start naming no step, and at a missing target', () => {
    expect(simulate(bodyOf([]), {})).toEqual({ path: [], end: 'done' });
    expect(simulate(bodyOf([{ id: A, type: 'wait', hours: 1 }]), {})).toEqual({
      path: [],
      end: 'done',
    });
    expect(simulate(bodyOf([{ id: A, type: 'wait', hours: 1 }], B), {})).toEqual({
      path: [],
      end: 'done',
    });
    expect(simulate(bodyOf([{ id: A, type: 'wait', hours: 1, next: B }], A), {})).toEqual({
      path: [A],
      end: 'done',
    });
  });

  it('ends limit with 200 entries when a step names itself', () => {
    const loop = bodyOf([{ id: A, type: 'wait', hours: 1, next: A }], A);
    const result = simulate(loop, {});
    expect(WORKFLOW_LIMITS.stepsPerRun).toBe(200);
    expect(result.end).toBe('limit');
    expect(result.path).toHaveLength(200);
    expect(new Set(result.path)).toEqual(new Set([A]));
  });

  it('ends limit at 200 and done for a walk of exactly 200 steps', () => {
    const ids = Array.from({ length: 201 }, (_, i) => id(1000 + i));
    const steps = (n: number) =>
      ids.slice(0, n).map((s, i) => ({
        id: s,
        type: 'wait',
        hours: 1,
        ...(i + 1 < n ? { next: ids[i + 1] } : {}),
      }));
    expect(simulate(bodyOf(steps(200), ids[0]), {})).toMatchObject({ end: 'done' });
    const over = simulate(bodyOf(steps(201), ids[0]), {});
    expect(over.end).toBe('limit');
    expect(over.path).toEqual(ids.slice(0, 200));
  });

  it('never throws for a step type that is a name of Object.prototype', () => {
    // Not a valid body (an unknown type), but the walk must still not throw: such a type has `next`.
    for (const type of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      const body = bodyOf(
        [
          { id: A, type, next: B },
          { id: B, type: 'wait', hours: 1 },
        ],
        A,
      );
      expect(nextStep(body, A, 'next')).toBe(B);
      expect(nextStep(body, A, 'then')).toBeNull();
      expect(simulate(body, {})).toEqual({ path: [A, B], end: 'done' });
    }
  });

  it('takes the outcome of an id that is a name of Object.prototype as not given', () => {
    const body = bodyOf([{ id: 'constructor', type: 'wait', hours: 1 }], 'constructor');
    expect(simulate(body, {})).toEqual({ path: ['constructor'], end: 'done' });
  });
});

// 1,000 seeds as ten tests of 100, so no single test runs long.
const SEEDS_PER_TEST = 100;
const seedsOf = (block: number) =>
  Array.from({ length: SEEDS_PER_TEST }, (_, i) => block * SEEDS_PER_TEST + i + 1);

/** The properties of one walk of `body`. */
function expectWalk(body: WorkflowBody, outcomes: Record<string, SimulatedOutcome>, label: string) {
  const { path, end } = simulate(body, outcomes);
  expect(['done', 'failed'], label).toContain(end);
  expect(path[0], label).toBe(body.start);
  expect(new Set(path).size, label).toBe(path.length);
  expect(path.length, label).toBeLessThanOrEqual(body.steps.length);
  const byId = new Map<string, Step>(body.steps.map((s) => [s.id, s]));
  const outcomeOf = (stepId: string): SimulatedOutcome => {
    const step = byId.get(stepId) as Step;
    return (
      outcomes[stepId] ??
      (step.type === 'condition' ? 'then' : step.type === 'approval' ? 'approved' : 'next')
    );
  };
  for (const [i, stepId] of path.entries()) {
    if (i === 0) continue;
    const before = path[i - 1] as string;
    expect(stepId, label).toBe(nextStep(body, before, outcomeOf(before) as 'next'));
  }
  const last = path.at(-1) as string;
  if (end === 'failed') expect(outcomeOf(last), label).toBe('fail');
  else
    expect(
      outcomeOf(last) === 'fail' ? null : nextStep(body, last, outcomeOf(last) as 'next'),
      label,
    ).toBeNull();
}

describe('generated trees', () => {
  it.each(Array.from({ length: 10 }, (_, block) => block))(
    'seeds block %i: valid bodies, and every walk ends once per step',
    (block) => {
      for (const seed of seedsOf(block)) {
        const body = genBody(seed);
        expect(treeIssues(body), `seed ${seed}`).toEqual([]);
        expectWalk(body, genOutcomes(seed, body), `seed ${seed} drawn`);
        expectWalk(body, {}, `seed ${seed} default`);
      }
    },
  );

  it('is deterministic per seed', () => {
    expect(genBody(7)).toEqual(genBody(7));
    expect(JSON.stringify(genBody(7))).not.toBe(JSON.stringify(genBody(8)));
    const body = genBody(7);
    expect(genOutcomes(7, body)).toEqual(genOutcomes(7, body));
  });

  it('reaches 100 steps and holds every step type and trigger kind', () => {
    const types = new Set<string>();
    const triggers = new Set<string>();
    const deleted = new Set<string>();
    let largest = 0;
    let hundred = 0;
    let failed = 0;
    let ran = 0;
    for (let seed = 1; seed <= 1000; seed++) {
      const body = genBody(seed);
      largest = Math.max(largest, body.steps.length);
      if (body.steps.length === 100) hundred += 1;
      for (const s of body.steps) types.add(s.type);
      triggers.add(body.trigger.kind);
      if (body.trigger.kind === 'record') deleted.add(body.trigger.on.join('+'));
      const { end } = simulate(body, genOutcomes(seed, body));
      ran += 1;
      if (end === 'failed') failed += 1;
    }
    expect(largest).toBe(100);
    expect(hundred).toBeGreaterThan(50);
    expect(hundred).toBeLessThan(200);
    expect(types).toEqual(new Set(STEP_TYPES));
    expect(triggers).toEqual(new Set(['record', 'schedule', 'button', 'webhook', 'event']));
    expect(deleted.has('deleted')).toBe(true);
    expect(failed).toBeGreaterThan(0);
    expect(failed).toBeLessThan(ran);
  });
});
