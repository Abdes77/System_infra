// @vitest-environment node
// The counted limits of evaluation (docs/FORMULAS.md "Limits", "Steps", "Size", "Time"): 10,000
// steps, lists of 200, texts of 10,000 characters on every value produced, and the clock read
// every 256 steps. Functions this file needs for list work are test-only and named outside
// `FUNCTION_NAMES` (`LIM_*`).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkFormula } from '../src/check/index.ts';
import { evaluatePlan } from '../src/eval/index.ts';
import { defineFunction } from '../src/functions/index.ts';
import { parseFormula } from '../src/parse/index.ts';
import type { Decimal, EvalContext, FValue, Plan } from '../src/types.ts';
import { FORMULA_LIMITS } from '../src/types.ts';
import { decFromInt, toJsNumber } from '../src/values/convert.ts';
import { FUNCTION_NAMES } from './corpus-format.ts';
import { envFromJson } from './env-from-json.ts';

const count = (args: unknown[]) => toJsNumber(args[0] as Decimal);

/** `LIM_STEPS(n)`: walks `n` steps, gives `n`. */
defineFunction({
  name: 'LIM_STEPS',
  params: ['n'],
  returns: 'number',
  minArgs: 1,
  maxArgs: 1,
  typeOf: () => 'number',
  run: (args, rt) => {
    rt.step(count(args));
    return args[0] as FValue;
  },
});
/** `LIM_LIST(n)`: a list of `n` texts, one step per element produced. */
defineFunction({
  name: 'LIM_LIST',
  params: ['n'],
  returns: 'list',
  minArgs: 1,
  maxArgs: 1,
  typeOf: () => ({ list: 'text' }),
  run: (args, rt) => {
    const n = count(args);
    rt.step(n);
    return Array.from({ length: n }, (_, i) => `e${i}`);
  },
});
/** `LIM_COUNT(list)`: the length of a list, one step per element read. */
defineFunction({
  name: 'LIM_COUNT',
  params: ['list'],
  returns: 'number',
  minArgs: 1,
  maxArgs: 1,
  typeOf: () => 'number',
  run: (args, rt) => {
    const list = (args[0] ?? []) as FValue[];
    rt.step(list.length);
    return decFromInt(list.length);
  },
});
/** `LIM_TEXT(n)`: a text of `n` characters `x` (a test function that does not check itself). */
defineFunction({
  name: 'LIM_TEXT',
  params: ['n'],
  returns: 'text',
  minArgs: 1,
  maxArgs: 1,
  typeOf: () => 'text',
  run: (args) => 'x'.repeat(count(args)),
});

function planOf(src: string): Plan {
  const parsed = parseFormula(src);
  if (!parsed.ok) throw new Error(`${src}: ${JSON.stringify(parsed.issues)}`);
  const checked = checkFormula(parsed.ast, envFromJson('deal'));
  if (!checked.ok) throw new Error(`${src}: ${JSON.stringify(checked.issues)}`);
  return checked.plan;
}

const NOTES = '0190a5e2-0000-7000-8000-000000000102';
const PARTNERS = '0190a5e2-0000-7000-8000-000000000120';

function ctxOf(record: Record<string, FValue> = {}, deadlineMs?: number): EvalContext {
  return {
    field: (f) => (Object.hasOwn(record, f) ? (record[f] as FValue) : null),
    now: new Date('2026-03-15T10:30:00.000Z'),
    today: '2026-03-15',
    timeZone: 'Europe/Paris',
    userId: null,
    currencyDigits: () => 2,
    ...(deadlineMs === undefined ? {} : { deadlineMs }),
  };
}

const ev = (src: string, record: Record<string, FValue> = {}, deadlineMs?: number) =>
  evaluatePlan(planOf(src), ctxOf(record, deadlineMs));

/** `1+1+...`: `n` ones and `n - 1` plus signs, `2n - 1` nodes. */
const ones = (n: number) => Array.from({ length: n }, () => '1').join('+');

afterEach(() => {
  vi.restoreAllMocks();
});

it('uses test functions named outside FUNCTION_NAMES', () => {
  const names: readonly string[] = FUNCTION_NAMES;
  for (const n of ['LIM_STEPS', 'LIM_LIST', 'LIM_COUNT', 'LIM_TEXT']) {
    expect(names).not.toContain(n);
  }
});

describe('steps', () => {
  it('lets 10,000 steps pass and stops at 10,001 with limit_steps', () => {
    // The call and its literal are two steps.
    expect(FORMULA_LIMITS.stepsMax).toBe(10_000);
    expect(ev('LIM_STEPS(9998)', {}, 1e9).value?.toString()).toBe('9998');
    expect(ev('LIM_STEPS(9999)', {}, 1e9)).toEqual({ value: null, error: 'limit_steps' });
  });

  it('counts one step per node evaluated', () => {
    // LIM_STEPS(n) + 1 + 1 has 6 nodes (two sums, the call, three literals).
    expect(ev('LIM_STEPS(9994) + 1 + 1', {}, 1e9).error).toBeUndefined();
    expect(ev('LIM_STEPS(9995) + 1 + 1', {}, 1e9)).toEqual({ value: null, error: 'limit_steps' });
  });

  it('counts one step per list element & reads', () => {
    const list = Array.from({ length: 200 }, (_, i) => `p${i}`);
    // (partners & "") = "x": 5 nodes and 200 elements; 48 of them with 47 ORs are 9,887 steps.
    const clause = '(partners & "") = "x"';
    const many = (n: number) => Array.from({ length: n }, () => clause).join(' OR ');
    expect(ev(many(48), { [PARTNERS]: list }, 1e9)).toEqual({ value: false });
    expect(ev(many(49), { [PARTNERS]: list }, 1e9)).toEqual({ value: null, error: 'limit_steps' });
  });

  it('counts the steps a function reports for list work', () => {
    // 6 nodes; LIM_COUNT(LIM_LIST(200)) walks 200 elements produced and 200 read.
    expect(ev('LIM_COUNT(LIM_LIST(200)) + LIM_STEPS(9594)', {}, 1e9).error).toBeUndefined();
    expect(ev('LIM_COUNT(LIM_LIST(200)) + LIM_STEPS(9595)', {}, 1e9)).toEqual({
      value: null,
      error: 'limit_steps',
    });
  });

  it('refuses a step count that is no whole number (a bug in a function)', () => {
    defineFunction({
      name: 'LIM_BAD_STEP',
      params: [],
      returns: 'number',
      minArgs: 0,
      maxArgs: 0,
      typeOf: () => 'number',
      run: (_args, rt) => {
        rt.step(-1);
        return null;
      },
    });
    expect(() => ev('LIM_BAD_STEP()')).toThrow(RangeError);
  });
});

describe('size', () => {
  it('stops a produced list of 201 with limit_size, not one of 200', () => {
    expect(FORMULA_LIMITS.listMax).toBe(200);
    expect(ev('LIM_COUNT(LIM_LIST(200))').value?.toString()).toBe('200');
    expect(ev('LIM_COUNT(LIM_LIST(201))')).toEqual({ value: null, error: 'limit_size' });
    expect(ev('LIM_LIST(201) & ""')).toEqual({ value: null, error: 'limit_size' });
  });

  it('stops an intermediate text of 10,001 characters with limit_size', () => {
    expect(FORMULA_LIMITS.textResultMax).toBe(10_000);
    expect(ev('LIM_TEXT(5000) & LIM_TEXT(5000) = ""')).toEqual({ value: false });
    expect(ev('LIM_TEXT(5001) & LIM_TEXT(5000) = ""')).toEqual({
      value: null,
      error: 'limit_size',
    });
    expect(ev('LIM_TEXT(10000) = ""')).toEqual({ value: false });
    expect(ev('LIM_TEXT(10001) = ""')).toEqual({ value: null, error: 'limit_size' });
  });

  it('counts characters, not UTF-16 units', () => {
    const emoji = '\u{1F600}'.repeat(5000);
    expect(ev('notes & notes = ""', { [NOTES]: emoji })).toEqual({ value: false });
    expect(ev('notes & notes & "a" = ""', { [NOTES]: emoji })).toEqual({
      value: null,
      error: 'limit_size',
    });
  });

  it('does not count reading a long field as producing it, but checks the result', () => {
    const long = 'b'.repeat(10_001);
    expect(ev('notes = notes', { [NOTES]: long })).toEqual({ value: true });
    expect(ev('notes', { [NOTES]: long })).toEqual({ value: null, error: 'limit_size' });
    const list = Array.from({ length: 201 }, (_, i) => `p${i}`);
    expect(ev('partners', { [PARTNERS]: list })).toEqual({ value: null, error: 'limit_size' });
  });
});

describe('time', () => {
  it('with deadlineMs 0 finishes 255 steps and stops at the clock check of step 256', () => {
    expect(FORMULA_LIMITS.checkEvery).toBe(256);
    // 128 ones: 255 nodes.
    expect(ev(ones(128), {}, 0).value?.toString()).toBe('128');
    // A unary minus more: 256 nodes.
    expect(ev(`-${ones(128)}`, {}, 0)).toEqual({ value: null, error: 'limit_time' });
    // Steps a function reports: 2 nodes and 253 steps finish; 254 reach step 256.
    expect(ev('LIM_STEPS(253)', {}, 0).error).toBeUndefined();
    expect(ev('LIM_STEPS(254)', {}, 0)).toEqual({ value: null, error: 'limit_time' });
  });

  it('reads the clock once at the start and then every 256 steps, not before', () => {
    const now = vi.spyOn(performance, 'now');
    expect(ev(ones(128), {}, 0).error).toBeUndefined();
    expect(now).toHaveBeenCalledTimes(1);
    now.mockClear();
    // 9,887 steps one by one: checks at 256, 512, ..., 9,728 (38 checks).
    const list = Array.from({ length: 200 }, (_, i) => `p${i}`);
    const src = Array.from({ length: 48 }, () => '(partners & "") = "x"').join(' OR ');
    expect(ev(src, { [PARTNERS]: list }, 1e9)).toEqual({ value: false });
    expect(now).toHaveBeenCalledTimes(1 + 38);
    now.mockClear();
    // Steps a function reports at once read the clock once when they pass a multiple of 256.
    expect(ev('LIM_STEPS(9998)', {}, 1e9).error).toBeUndefined();
    expect(now).toHaveBeenCalledTimes(2);
  });

  it('stops at the first clock check past the deadline', () => {
    let t = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => {
      t += 10;
      return t;
    });
    // The start reads 10; the check past 256 reads 20 (10 ms elapsed), past 512 reads 30 (20 ms).
    expect(ev('LIM_STEPS(300) + LIM_STEPS(100)', {}, 15).error).toBeUndefined();
    t = 0;
    expect(ev('LIM_STEPS(300) + LIM_STEPS(300)', {}, 15)).toEqual({
      value: null,
      error: 'limit_time',
    });
  });

  it('uses the server deadline of 50 ms by default', () => {
    let t = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => {
      const r = t;
      t += 49;
      return r;
    });
    expect(ev('LIM_STEPS(300)').error).toBeUndefined();
    t = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => {
      const r = t;
      t += 50;
      return r;
    });
    expect(ev('LIM_STEPS(300)')).toEqual({ value: null, error: 'limit_time' });
  });
});
