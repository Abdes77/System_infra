// @vitest-environment node
// The counted limits of evaluation (docs/FORMULAS.md "Limits", "Steps", "Size", "Time"): 10,000
// steps, lists of 200, texts of 10,000 characters on every value produced, and the clock read
// every 256 steps. Functions this file needs for list work are test-only and named outside
// `FUNCTION_NAMES` (`LIM_*`). Then the hostile formulas, envs, contexts and plans of
// `fixtures/hostile.json` (design 2.17, section 5 T07D cases 7 and 8; T07BS16): each ends with its
// code or value, nothing runs as code, and no prototype or global gains a member.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkFormula } from '../src/check/index.ts';
import { evaluatePlan } from '../src/eval/index.ts';
import { defineFunction } from '../src/functions/index.ts';
import { parseFormula } from '../src/parse/index.ts';
import type {
  Decimal,
  EvalContext,
  FieldInfo,
  FType,
  FValue,
  Node,
  Plan,
  TypeEnv,
} from '../src/types.ts';
import { FORMULA_LIMITS } from '../src/types.ts';
import { decFromInt, toJsNumber } from '../src/values/convert.ts';
import { dec, plain } from '../src/values/decimal.ts';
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
  for (const n of ['LIM_STEPS', 'LIM_LIST', 'LIM_COUNT', 'LIM_TEXT', 'LIM_SPY']) {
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

// ---- Hostile formulas, envs, contexts and plans (fixtures/hostile.json) ---------------------

type ValueJson = string | boolean | null | { number: string } | { repeat: [string, number] };
type FieldJson = {
  id: string;
  type: FType;
  target?: string;
  options?: { id: string; labels: string[] }[];
  filterOps?: string[];
};
type EnvJson = {
  fields?: Record<string, FieldJson>;
  vars?: Record<string, FType | { record: string }>;
  reverse?: Record<string, { typeId: string; fieldId: string; env: string }>;
};
type Expected = { issue: string } | { error: string } | { value: ValueJson };
type HostileCase = {
  name: string;
  formula?: string;
  parts?: [string, number][];
  length?: number;
  env?: string;
  record?: string;
  vars?: string;
  expect: Expected;
};
type HostilePlan = { name: string; v?: number; ast: unknown };
type HostileJson = {
  envs: Record<string, EnvJson>;
  records: Record<string, Record<string, ValueJson>>;
  vars: Record<string, Record<string, ValueJson | { record: string }>>;
  cases: HostileCase[];
  plans: HostilePlan[];
};

// Read with JSON.parse: a `"__proto__"` key of the file is an own member, as in any JSON input.
const HOSTILE = JSON.parse(
  readFileSync(new URL('./fixtures/hostile.json', import.meta.url), 'utf8'),
) as HostileJson;

/** The own members of `o` as a `Map`: no lookup below reaches a prototype. */
const entries = <T>(o: Record<string, T> | undefined): Map<string, T> =>
  new Map(o === undefined ? [] : Object.entries(o));

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function fixtureValue(spec: ValueJson): FValue | null {
  if (!isObj(spec)) return spec as FValue | null;
  if (Object.hasOwn(spec, 'number')) return dec((spec as { number: string }).number);
  const [text, times] = (spec as { repeat: [string, number] }).repeat;
  return text.repeat(times);
}

/** A result as the fixture writes it: numbers as plain decimal text. */
function shown(v: FValue | null): unknown {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
  if (Array.isArray(v)) return v.map(shown);
  if (Object.hasOwn(v, 'currency') || Object.hasOwn(v, 'ms')) return v;
  return { number: plain(v as Decimal) };
}

const hostileEnvs = new Map<string, TypeEnv>();

/** `deal` of envs.json, or an env of the fixture; every lookup goes through a `Map`. */
function envOf(name: string): TypeEnv {
  if (name === 'deal') return envFromJson('deal');
  const cached = hostileEnvs.get(name);
  if (cached !== undefined) return cached;
  const json = entries(HOSTILE.envs).get(name);
  if (json === undefined) throw new Error(`hostile.json has no env ${name}`);
  const fields = entries(json.fields);
  const vars = entries(json.vars);
  const reverse = entries(json.reverse);
  const env: TypeEnv = {
    field(key) {
      const f = fields.get(key);
      if (f === undefined) return undefined;
      const info: FieldInfo = { id: f.id, type: f.type };
      if (f.target !== undefined) info.target = envOf(f.target);
      if (f.options !== undefined) info.options = f.options.map((o) => ({ ...o }));
      if (f.filterOps !== undefined) info.filterOps = [...f.filterOps];
      return info;
    },
    variable(key) {
      if (fields.has(key)) return undefined;
      const v = vars.get(key);
      if (v === undefined) return undefined;
      return isObj(v) && Object.hasOwn(v, 'record')
        ? { record: envOf((v as { record: string }).record) }
        : (v as FType);
    },
    reverse(key) {
      if (fields.has(key) || vars.has(key)) return undefined;
      const r = reverse.get(key);
      return r === undefined
        ? undefined
        : { typeId: r.typeId, fieldId: r.fieldId, env: envOf(r.env) };
    },
  };
  hostileEnvs.set(name, env);
  return env;
}

/** The values of a fixture record by field id, in a `Map`. */
function recordOf(name: string | undefined): Map<string, FValue | null> {
  if (name === undefined) return new Map();
  const json = entries(HOSTILE.records).get(name);
  if (json === undefined) throw new Error(`hostile.json has no record ${name}`);
  return new Map([...entries(json)].map(([id, v]) => [id, fixtureValue(v)]));
}

/** `ctx.vars` built with `Object.fromEntries`, so a `__proto__` name is an own member. A record
 * variable is a function of the field id over a fixture record. */
function varsOf(name: string): NonNullable<EvalContext['vars']> {
  const json = entries(HOSTILE.vars).get(name);
  if (json === undefined) throw new Error(`hostile.json has no vars ${name}`);
  return Object.fromEntries(
    [...entries(json)].map(([key, v]) => {
      if (isObj(v) && Object.hasOwn(v, 'record')) {
        const rec = recordOf((v as { record: string }).record);
        return [key, (fieldId: string) => rec.get(fieldId) ?? null];
      }
      return [key, fixtureValue(v as ValueJson)];
    }),
  );
}

/** Rollups answer 7 for any key they are asked for. */
const ROLLUP = dec('7');

function hostileCtx(c: HostileCase): EvalContext {
  const rec = recordOf(c.record);
  const ctx: EvalContext = {
    field: (id) => rec.get(id) ?? null,
    via: (_path, id) => rec.get(id) ?? null,
    rollup: (key) => (typeof key === 'string' ? ROLLUP : null),
    now: new Date('2026-03-15T10:30:00.000Z'),
    today: '2026-03-15',
    timeZone: 'Europe/Paris',
    userId: null,
    currencyDigits: () => 2,
    // Every limit is reached by counting, never by the clock.
    deadlineMs: 1e9,
  };
  if (c.vars !== undefined) ctx.vars = varsOf(c.vars);
  return ctx;
}

function formulaOf(c: HostileCase): string {
  if (c.formula !== undefined) return c.formula;
  return (c.parts ?? []).map(([text, times]) => text.repeat(times)).join('');
}

/** Parse, check, evaluate: the first code met, or the value. Never throws. */
function outcomeOf(c: HostileCase): Expected {
  const src = formulaOf(c);
  const parsed = parseFormula(src);
  if (!parsed.ok) {
    expect(parsed.issues).toHaveLength(1);
    return { issue: (parsed.issues[0] as { code: string }).code };
  }
  const checked = checkFormula(parsed.ast, envOf(c.env ?? 'deal'), { textLength: src.length });
  if (!checked.ok) {
    expect(checked.issues).toHaveLength(1);
    return { issue: (checked.issues[0] as { code: string }).code };
  }
  const r = evaluatePlan(checked.plan, hostileCtx(c));
  if (r.error !== undefined) return { error: r.error };
  return { value: shown(r.value) as ValueJson };
}

/** The members that code run from data would add to: prototypes and the global object. */
function hostMembers(): Record<string, string[]> {
  const names = (o: object) => Reflect.ownKeys(o).map(String).sort();
  return {
    object: names(Object.prototype),
    function: names(Function.prototype),
    array: names(Array.prototype),
    string: names(String.prototype),
    global: names(globalThis),
  };
}

let spyCalls = 0;
/** `LIM_SPY()`: counts its calls, gives a text. */
defineFunction({
  name: 'LIM_SPY',
  params: [],
  returns: 'text',
  minArgs: 0,
  maxArgs: 0,
  typeOf: () => 'text',
  run: () => {
    spyCalls++;
    return 'spied';
  },
});

describe('hostile formulas (fixtures/hostile.json)', () => {
  it('ends each with its code or value, counted, and adds no member to a prototype or global', () => {
    const before = hostMembers();
    const tally = new Map<string, number>();
    let passed = 0;
    for (const c of HOSTILE.cases) {
      if (c.length !== undefined) expect(formulaOf(c).length, c.name).toBe(c.length);
      const got = outcomeOf(c);
      expect(got, c.name).toEqual(c.expect);
      const [kind, code] = Object.entries(got)[0] as [string, unknown];
      const label = kind === 'value' ? 'value' : `${kind}:${String(code)}`;
      tally.set(label, (tally.get(label) ?? 0) + 1);
      passed++;
    }
    expect(passed).toBe(HOSTILE.cases.length);
    expect(passed).toBeGreaterThanOrEqual(120);
    for (const label of [
      'issue:too_deep',
      'issue:too_long',
      'issue:too_complex',
      'issue:syntax',
      'issue:unknown_name',
      'issue:unknown_function',
      'issue:unknown_option',
      'issue:relation_too_deep',
      'error:limit_size',
      'error:overflow',
      'error:bad_number',
      'error:bad_date',
      'value',
    ]) {
      expect(tally.get(label) ?? 0, label).toBeGreaterThan(0);
    }
    expect(hostMembers()).toEqual(before);
    expect(Object.hasOwn(globalThis, 'hacked')).toBe(false);
  });

  it('parses 4,000 characters of nesting without an exception and stops at level 33', () => {
    for (const src of [`${'('.repeat(1999)}11${')'.repeat(1999)}`, `${'-'.repeat(3999)}1`]) {
      expect(src).toHaveLength(4000);
      const parsed = parseFormula(src);
      expect(parsed.ok).toBe(false);
      // The issue covers the token that opens level 33.
      expect(parsed.ok ? undefined : parsed.issues).toEqual([
        { code: 'too_deep', from: 32, to: 33 },
      ]);
    }
  });

  it('reads ctx.vars by own members only', () => {
    const plan = (src: string) => {
      const parsed = parseFormula(src);
      if (!parsed.ok) throw new Error(src);
      const checked = checkFormula(parsed.ast, envOf('plain'));
      if (!checked.ok) throw new Error(src);
      return checked.plan;
    };
    const base = hostileCtx({ name: 'vars', expect: { value: null } });
    // Inherited members are no variables: a prototype carrying them is not read.
    const inherited = Object.create({ constructor: 'inherited', __proto__: null }) as Record<
      string,
      FValue
    >;
    expect(evaluatePlan(plan('constructor'), { ...base, vars: inherited })).toEqual({
      value: null,
    });
    expect(evaluatePlan(plan('constructor'), { ...base, vars: {} })).toEqual({ value: null });
    // An own `__proto__` member, as JSON.parse or Object.fromEntries writes it, is read.
    const parsed = JSON.parse('{"__proto__": "x", "constructor": "y"}') as Record<string, FValue>;
    expect(Object.hasOwn(parsed, '__proto__')).toBe(true);
    expect(evaluatePlan(plan('constructor & "!"'), { ...base, vars: parsed })).toEqual({
      value: 'y!',
    });
    const own = Object.fromEntries([['__proto__', dec('2')]]) as Record<string, FValue>;
    expect(Object.getPrototypeOf(own)).toBe(Object.prototype);
    expect(evaluatePlan(plan('__proto__ * 21'), { ...base, vars: own })).toEqual({
      value: dec('42'),
    });
  });
});

describe('hostile plans (fixtures/hostile.json)', () => {
  const planOfAst = (ast: unknown, v = 1): Plan =>
    ({
      v,
      ast,
      type: 'text',
      deps: [],
      needs: [],
      volatile: false,
      cross: false,
      nodes: 1,
    }) as unknown as Plan;

  /** A context that counts every read; an edited plan must reach none of them. */
  function spiedCtx() {
    const reads = { field: 0, via: 0, rollup: 0, vars: 0 };
    const ctx: EvalContext = {
      field: () => {
        reads.field++;
        return 'f';
      },
      via: () => {
        reads.via++;
        return null;
      },
      rollup: () => {
        reads.rollup++;
        return null;
      },
      now: new Date('2026-03-15T10:30:00.000Z'),
      today: '2026-03-15',
      timeZone: 'Europe/Paris',
      userId: null,
      currencyDigits: () => 2,
    };
    return { ctx, reads };
  }

  it('throws a TypeError for each before any node is evaluated', () => {
    const before = hostMembers();
    let thrown = 0;
    for (const p of HOSTILE.plans) {
      const { ctx, reads } = spiedCtx();
      spyCalls = 0;
      expect(() => evaluatePlan(planOfAst(p.ast, p.v ?? 1), ctx), p.name).toThrow(TypeError);
      expect(() => evaluatePlan(planOfAst(p.ast, p.v ?? 1), ctx), p.name).toThrow(/^formula plan/);
      expect(spyCalls, p.name).toBe(0);
      expect(reads, p.name).toEqual({ field: 0, via: 0, rollup: 0, vars: 0 });
      thrown++;
    }
    expect(thrown).toBe(HOSTILE.plans.length);
    expect(thrown).toBeGreaterThanOrEqual(29);
    expect(hostMembers()).toEqual(before);
  });

  it('evaluates the spied call when the plan is whole', () => {
    const { ctx } = spiedCtx();
    spyCalls = 0;
    const ast: Node = {
      k: 'bin',
      op: '&',
      l: { k: 'call', fn: 'LIM_SPY', args: [], argTypes: [], type: 'text' },
      r: { k: 'text', v: '!' },
    };
    expect(evaluatePlan(planOfAst(ast), ctx)).toEqual({ value: 'spied!' });
    expect(spyCalls).toBe(1);
  });

  it('throws for members that only a prototype carries', () => {
    const { ctx, reads } = spiedCtx();
    const inheritedKind = Object.create({ k: 'num', v: '1' }) as unknown;
    const inheritedOperand = Object.create({ a: { k: 'num', v: '1' } }) as Record<string, unknown>;
    inheritedOperand.k = 'un';
    inheritedOperand.op = '-';
    const inheritedFn = {
      k: 'call',
      args: [],
      argTypes: [],
      type: 'text',
      __proto__: { fn: 'LEN' },
    };
    for (const ast of [inheritedKind, inheritedOperand, inheritedFn]) {
      expect(() => evaluatePlan(planOfAst(ast), ctx)).toThrow(TypeError);
    }
    expect(reads.field).toBe(0);
  });

  it('throws a TypeError, not a stack overflow, for a plan 100,000 levels deep', () => {
    let ast: Node = { k: 'num', v: '1' };
    for (let i = 0; i < 100_000; i++) ast = { k: 'un', op: '-', a: ast };
    const { ctx } = spiedCtx();
    expect(() => evaluatePlan(planOfAst(ast), ctx)).toThrow(TypeError);
    let where: unknown = { op: 'eq' };
    for (let i = 0; i < 100_000; i++) where = { op: 'not', arg: where };
    const rollup = { k: 'rollup', fn: 'COUNT', typeId: 't', fieldId: 'f', where };
    expect(() => evaluatePlan(planOfAst(rollup), ctx)).toThrow(TypeError);
  });

  it('keeps a __proto__ member of a rollup condition as data in the rollup key', () => {
    const where = JSON.parse(
      '{"op": "eq", "left": {"field": "__proto__"}, "right": {"value": 1}, "__proto__": {"x": 1}}',
    ) as unknown;
    const keys: string[] = [];
    const { ctx } = spiedCtx();
    ctx.rollup = (key) => {
      keys.push(key);
      return dec('7');
    };
    const rollup = { k: 'rollup', fn: 'COUNT', typeId: 't', fieldId: 'f', where };
    expect(evaluatePlan(planOfAst(rollup), ctx)).toEqual({ value: dec('7') });
    expect(keys).toHaveLength(1);
    expect(JSON.parse(keys[0] as string)[4]).toEqual(where);
    expect(Object.getPrototypeOf(Object.prototype)).toBeNull();
  });
});
