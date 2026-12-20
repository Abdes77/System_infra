// @vitest-environment node
// The clock seam of the deadline (docs/FORMULAS.md "Time"; TFX2S03): `EvalContext.clock` is the
// time source the meter reads every `checkEvery` steps. A clock past the deadline stops the
// evaluation with `limit_time`, one before it gives the value, whatever the machine's speed.
// Without `clock` the meter reads `performance.now()` (production, `speed.test.ts`).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkFormula } from '../src/check/index.ts';
import { evaluatePlan } from '../src/eval/index.ts';
import { parseFormula } from '../src/parse/index.ts';
import type { EvalContext, Plan } from '../src/types.ts';
import { FORMULA_LIMITS } from '../src/types.ts';
import { type Example, loadCorpus } from './corpus-format.ts';
import { contextOf, runExample } from './corpus-run.ts';
import { envFromJson } from './env-from-json.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

/** `1+1+...`: `n` ones and `n - 1` plus signs, `2n - 1` nodes, one step each. */
const ones = (n: number) => Array.from({ length: n }, () => '1').join('+');

function planOf(example: Pick<Example, 'formula' | 'env' | 'options'>): Plan {
  const parsed = parseFormula(example.formula);
  if (!parsed.ok) throw new Error(`does not parse: ${example.formula}`);
  const checked = checkFormula(parsed.ast, envFromJson(example.env), {
    ...example.options,
    textLength: example.formula.length,
  });
  if (!checked.ok) throw new Error(`does not check: ${JSON.stringify(checked.issues)}`);
  return checked.plan;
}

/** A clock that reads `first` at the start of the evaluation and `then` at every check. */
function clockOf(first: number, then: number): { clock: () => number; reads: () => number } {
  let n = 0;
  return {
    clock: () => (n++ === 0 ? first : then),
    reads: () => n,
  };
}

const corpus = loadCorpus();
const byName = (name: string): Example => {
  const e = corpus.find((x) => x.name === name);
  if (e === undefined) throw new Error(`the corpus has no example named ${name}`);
  return e;
};
/** The examples of about 10,000 steps that ran past 50 ms of real time on a busy machine. */
const LONG = [
  'limits: steps below 10000 with list reads',
  'steps: function calls reading a list stay below 10000 steps',
];
const SIMPLE: Example = {
  name: 'clock: 399 steps',
  formula: ones(200),
  env: corpus[0]?.env ?? '',
  record: null,
  expected: { type: 'number', value: { number: '200' } },
};

describe('the clock of the deadline', () => {
  it('stops with limit_time when the clock is past the deadline at a check', () => {
    const plan = planOf(SIMPLE);
    const base = contextOf(SIMPLE, plan);
    const deadline = FORMULA_LIMITS.deadlineServerMs;
    const past = clockOf(0, deadline);
    expect(evaluatePlan(plan, { ...base, deadlineMs: deadline, clock: past.clock })).toEqual({
      value: null,
      error: 'limit_time',
    });
    // Read once at the start and once at step 256.
    expect(past.reads()).toBe(2);
    // The default deadline is the server deadline.
    const { deadlineMs: _omit, ...noDeadline } = base;
    const pastDefault = clockOf(0, deadline);
    expect(evaluatePlan(plan, { ...noDeadline, clock: pastDefault.clock })).toEqual({
      value: null,
      error: 'limit_time',
    });
    // A browser deadline is reached sooner.
    const browser = FORMULA_LIMITS.deadlineBrowserMs;
    const pastBrowser = clockOf(0, browser);
    expect(evaluatePlan(plan, { ...base, deadlineMs: browser, clock: pastBrowser.clock })).toEqual({
      value: null,
      error: 'limit_time',
    });
  });

  it('gives the value when the clock is before the deadline at every check', () => {
    const plan = planOf(SIMPLE);
    const base = contextOf(SIMPLE, plan);
    const deadline = FORMULA_LIMITS.deadlineServerMs;
    const before = clockOf(0, deadline - 1);
    const r = evaluatePlan(plan, { ...base, deadlineMs: deadline, clock: before.clock });
    expect(r.error).toBeUndefined();
    expect(r.value?.toString()).toBe('200');
    expect(before.reads()).toBe(2);
  });

  it('with deadline 0 finishes 255 steps and stops at the check of step 256', () => {
    expect(FORMULA_LIMITS.checkEvery).toBe(256);
    const frozen = () => 0;
    const short = { ...SIMPLE, formula: ones(128) };
    const p255 = planOf(short);
    const r = evaluatePlan(p255, { ...contextOf(short, p255), deadlineMs: 0, clock: frozen });
    expect(r.error).toBeUndefined();
    expect(r.value?.toString()).toBe('128');
    const long = { ...SIMPLE, formula: `-${ones(128)}` };
    const p256 = planOf(long);
    expect(evaluatePlan(p256, { ...contextOf(long, p256), deadlineMs: 0, clock: frozen })).toEqual({
      value: null,
      error: 'limit_time',
    });
  });

  it('decides the long corpus examples by the clock, not by the machine', () => {
    for (const name of LONG) {
      const example = byName(name);
      expect(example.ctx?.deadlineMs).toBeUndefined();
      const plan = planOf(example);
      const base = contextOf(example, plan);
      const deadline = FORMULA_LIMITS.deadlineServerMs;
      // Past the deadline at the first check: limit_time, at every run.
      for (let i = 0; i < 3; i++) {
        expect(evaluatePlan(plan, { ...base, clock: clockOf(0, deadline).clock })).toEqual({
          value: null,
          error: 'limit_time',
        });
      }
      // Before it at every check: the corpus' value, at every run and from the JSON copy.
      const copy = JSON.parse(JSON.stringify(plan)) as Plan;
      const a = evaluatePlan(plan, { ...base, clock: clockOf(0, deadline - 1).clock });
      const b = evaluatePlan(copy, { ...contextOf(example, copy), clock: () => 0 });
      expect(a.error).toBeUndefined();
      expect(b).toEqual(a);
      expect(runExample(example)).toEqual({ pass: true, detail: '' });
    }
  });

  it('reads the real clock when the context names none', () => {
    const plan = planOf(SIMPLE);
    const base: EvalContext = contextOf(SIMPLE, plan);
    expect(base.clock).toBeUndefined();
    const now = vi.spyOn(performance, 'now');
    expect(evaluatePlan(plan, base).error).toBeUndefined();
    expect(now).toHaveBeenCalledTimes(2);
    now.mockClear();
    // A clock that is not a function is ignored: the real clock is read.
    const odd = { ...base, clock: 5 } as unknown as EvalContext;
    expect(evaluatePlan(plan, odd).error).toBeUndefined();
    expect(now).toHaveBeenCalledTimes(2);
  });

  it('keeps plans data: a clock lives in the context only', () => {
    const plan = planOf(SIMPLE);
    expect(JSON.parse(JSON.stringify(plan))).toEqual(plan);
  });
});
