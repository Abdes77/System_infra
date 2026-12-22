// The promise of the step tree's edit model (step T08DS01, Q8.42): 20 chains of 50 seeded random
// edits, each applied to the previous result. Every edit that succeeds on a body for which
// `treeIssues` is `[]` gives a body for which `treeIssues` is `[]`; no edit changes its input; a
// removal takes exactly the steps its preview named. `treeIssues` is the oracle.
import { describe, expect, it } from 'vitest';
import {
  type WorkflowTreeLane,
  type WorkflowTreePosition,
  workflowTreeInsert,
  workflowTreeLanes,
  workflowTreeMove,
  workflowTreeRemoval,
  workflowTreeRemove,
} from '../../src/editor/index.ts';
import {
  canonicalJson,
  type Step,
  stepTypes,
  treeIssues,
  type WorkflowBody,
} from '../../src/index.ts';
import { genBody, mulberry32 } from '../gen.ts';

const CHAINS = 20;
const EDITS = 50;
const MAX_STEPS = 40;
const LINKS = ['next', 'then', 'else', 'approved', 'rejected'];

/** The first seeds whose bodies have at most `MAX_STEPS` steps. */
const SEEDS: number[] = [];
for (let seed = 1; SEEDS.length < CHAINS; seed++) {
  if (genBody(seed).steps.length <= MAX_STEPS) SEEDS.push(seed);
}

/** New steps: the steps of bodies of other seeds, their links stripped. */
const POOL: Step[] = Array.from({ length: 30 }, (_, n) => genBody(100_000 + n)).flatMap((body) =>
  body.steps.map((step) => {
    const own: Record<string, unknown> = { ...step };
    for (const m of LINKS) delete own[m];
    return own as unknown as Step;
  }),
);

/** Every lane of a drawn tree. */
const lanesOf = (lane: WorkflowTreeLane): WorkflowTreeLane[] => [
  lane,
  ...lane.cards.flatMap((card) => card.lanes.flatMap(lanesOf)),
];

const succeeded = { insert: 0, move: 0, remove: 0 };
const insertedTypes = new Set<string>();

function runChain(seed: number): void {
  const r = mulberry32(Math.imul(seed, 0x2545f491) ^ 0x7ee);
  const int = (to: number) => Math.floor(r() * (to + 1));
  const pick = <T>(list: readonly T[]): T => list[int(list.length - 1)] as T;
  let body: WorkflowBody = genBody(seed);
  expect(treeIssues(body)).toEqual([]);

  for (let n = 0; n < EDITS; n++) {
    const before = canonicalJson(body);
    const ids = body.steps.map((s) => s.id);
    const someId = () => (ids.length === 0 || r() < 0.03 ? 'no-such-step' : pick(ids));
    const roll = r();
    let next: WorkflowBody | undefined;

    if (roll < 0.45) {
      const lane = pick(lanesOf(workflowTreeLanes(body)));
      const index = r() < 0.03 ? lane.cards.length + 1 : int(lane.cards.length);
      const at: WorkflowTreePosition = { owner: lane.owner, member: lane.member, index };
      const step = pick(POOL);
      const result = workflowTreeInsert(body, at, step);
      if (result.ok) {
        expect(result.removed).toEqual([]);
        expect(result.body.steps.length).toBe(body.steps.length + 1);
        succeeded.insert += 1;
        insertedTypes.add(step.type);
        next = result.body;
      }
    } else if (roll < 0.8) {
      const result = workflowTreeMove(body, someId(), r() < 0.5 ? 'up' : 'down');
      if (result.ok) {
        expect(result.body.steps.map((s) => s.id)).toEqual(ids);
        succeeded.move += 1;
        next = result.body;
      }
    } else {
      const stepId = someId();
      const preview = workflowTreeRemoval(body, stepId);
      expect(canonicalJson(body)).toBe(before);
      const result = workflowTreeRemove(body, stepId);
      if (result.ok) {
        expect(preview.ok).toBe(true);
        expect(result.removed).toHaveLength(preview.ok ? preview.removed.length : -1);
        expect(result.removed).toEqual(preview.ok ? preview.removed : []);
        expect(result.body.steps.length).toBe(body.steps.length - result.removed.length);
        succeeded.remove += 1;
        next = result.body;
      } else {
        expect(preview).toStrictEqual(result);
      }
    }

    expect(canonicalJson(body)).toBe(before);
    if (next !== undefined) {
      expect(treeIssues(next)).toEqual([]);
      body = next;
    }
  }
}

describe('1,000 random edits keep treeIssues empty', () => {
  it.each(SEEDS.map((seed, chain) => [chain + 1, seed]))(
    'chain %i (genBody seed %i)',
    (_, seed) => {
      runChain(seed);
    },
  );

  // Tests of a file run in order: the counts cover every chain above.
  it('succeeds at each edit at least 100 times and inserts every step type', () => {
    console.info(`T08DS01 random edits succeeded: ${JSON.stringify(succeeded)}`);
    expect(succeeded.insert).toBeGreaterThanOrEqual(100);
    expect(succeeded.move).toBeGreaterThanOrEqual(100);
    expect(succeeded.remove).toBeGreaterThanOrEqual(100);
    expect([...insertedTypes].sort()).toEqual(
      stepTypes()
        .map((d) => d.type)
        .sort(),
    );
  });
});
