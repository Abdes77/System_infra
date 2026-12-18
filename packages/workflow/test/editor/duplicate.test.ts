// Duplicate (step T08DS02, docs/design/part-08.md 4.2a, Q8.40): for 200 generated bodies the copy
// is a tree with fresh step ids that walks the same path, and mapping the ids back gives the
// original apart from `enabled` and `name`. Plus the refusals of the id function.
import { describe, expect, it } from 'vitest';
import { workflowDuplicateBody } from '../../src/editor/index.ts';
import {
  canonicalJson,
  type SimulatedOutcome,
  type Step,
  simulate,
  treeIssues,
  type WorkflowBody,
} from '../../src/index.ts';
import { genBody, genOutcomes } from '../gen.ts';

/** Ids that `genBody` never makes: its third group starts with `4`, these with `0`. */
function counter(): () => string {
  let n = 0;
  return () => {
    n += 1;
    return `00000000-0000-0000-0000-${n.toString(16).padStart(12, '0')}`;
  };
}

const LINKS = ['next', 'then', 'else', 'approved', 'rejected'] as const;

/** The body with every step id (the step's own, `start`, each link) passed through `map`. */
function mapIds(body: WorkflowBody, map: Map<string, string>): WorkflowBody {
  const m = (id: string) => map.get(id) ?? id;
  const steps = body.steps.map((step) => {
    const out: Record<string, unknown> = { ...step, id: m(step.id) };
    for (const link of LINKS) if (typeof out[link] === 'string') out[link] = m(out[link] as string);
    return out as unknown as Step;
  });
  return { ...body, ...(body.start === undefined ? {} : { start: m(body.start) }), steps };
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

describe('workflowDuplicateBody', () => {
  it('copies 200 generated bodies with fresh ids, the same tree and the same walks', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const original = deepFreeze(genBody(seed));
      const before = canonicalJson(original);
      const copy = workflowDuplicateBody(original, counter());
      expect(canonicalJson(original), `seed ${seed}`).toBe(before);
      expect(treeIssues(copy), `seed ${seed}`).toEqual([]);
      expect(copy.enabled).toBe(false);
      expect(copy.name).toEqual(original.name);

      const oldIds = new Set(original.steps.map((s) => s.id));
      expect(
        copy.steps.some((s) => oldIds.has(s.id)),
        `seed ${seed}`,
      ).toBe(false);

      const forward = new Map(original.steps.map((s, i) => [s.id, (copy.steps[i] as Step).id]));
      const back = new Map([...forward].map(([a, b]) => [b, a]));

      const outcomes = genOutcomes(seed, original);
      const mapped: Record<string, SimulatedOutcome> = {};
      for (const [k, v] of Object.entries(outcomes)) mapped[forward.get(k) as string] = v;
      const walk = simulate(original, outcomes);
      const copyWalk = simulate(copy, mapped);
      expect(copyWalk.end).toBe(walk.end);
      expect(copyWalk.path).toEqual(walk.path.map((id) => forward.get(id)));

      expect(canonicalJson(mapIds(copy, back)), `seed ${seed}`).toBe(
        canonicalJson({ ...original, enabled: false }),
      );
    }
  });

  it('calls the id function once per step in array order and keeps the other ids', () => {
    const body = genBody(7);
    const calls: string[] = [];
    const next = counter();
    const copy = workflowDuplicateBody(body, () => {
      const id = next();
      calls.push(id);
      return id;
    });
    expect(calls).toEqual(copy.steps.map((s) => s.id));
    expect(copy.trigger).toEqual(body.trigger);
    expect(copy.runAs).toEqual(body.runAs);
    expect(copy.trigger).not.toBe(body.trigger);
  });

  it('keeps every saveAs and takes the name when given', () => {
    const seed = [...Array(200).keys()].find((s) =>
      genBody(s + 1).steps.some((st) => 'saveAs' in st && st.saveAs !== undefined),
    ) as number;
    const body = genBody(seed + 1);
    const name = { en: 'Copy of the workflow', de: 'Kopie' };
    const copy = workflowDuplicateBody(body, counter(), name);
    expect(copy.name).toEqual(name);
    expect(copy.name).not.toBe(name);
    const saved = (b: WorkflowBody) => b.steps.map((s) => ('saveAs' in s ? s.saveAs : undefined));
    expect(saved(copy)).toEqual(saved(body));
    expect(saved(copy).some((s) => s !== undefined)).toBe(true);
  });

  it('copies an empty body without calling the id function', () => {
    const body: WorkflowBody = {
      name: { en: 'Empty' },
      enabled: true,
      trigger: { kind: 'button' },
      runAs: { kind: 'trigger' },
      steps: [],
    };
    const copy = workflowDuplicateBody(body, () => {
      throw new Error('not called');
    });
    expect(copy).toEqual({ ...body, enabled: false });
  });

  it('throws a RangeError for an id that is not a lower-case UUID or is repeated', () => {
    const body = genBody(3);
    expect(body.steps.length).toBeGreaterThan(1);
    const bad = [
      'x',
      '',
      '00000000-0000-4000-8000-00000000000A',
      '00000000000040008000000000000001',
    ];
    for (const id of bad) {
      expect(() => workflowDuplicateBody(body, () => id)).toThrow(RangeError);
    }
    expect(() => workflowDuplicateBody(body, () => 42 as unknown as string)).toThrow(RangeError);
    expect(() => workflowDuplicateBody(body, () => '00000000-0000-0000-0000-000000000001')).toThrow(
      RangeError,
    );
  });
});
