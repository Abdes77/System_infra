// Review of step TPERFS02b by TPERFS03 (docs/REQUIREMENTS.md section 12): the candidates a read
// rule gives (`scopeStepOf`) are never too few. Whenever it gives ids, every record the rule
// admits holds one of them in the scope field, checked here with the store's own evaluator
// (`evaluate` through `evaluator`, which checks each rule once; whose meaning of `in`, `eq` and null equals the SQL's: expr-cases.json) over many
// generated rules and every record of a small universe. Then the shapes of the brief that must
// give none, beyond those of `scope-index/plan.test.ts`. Pure: no database.
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { evaluator } from '../../src/expr/index.ts';
import { parseExpr } from '../../src/expr/schema.ts';
import {
  type AccessRule,
  type Expr,
  ExprError,
  type ExprNode,
  type ExprRecord,
  type Operand,
  type RecordTypeDef,
  type Values,
} from '../../src/index.ts';
import { scopeStepOf } from '../../src/store/index-plan.ts';
import { expr, fieldId, inIds, scopeSchema, typeIn } from '../scope-index/fixture.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

vi.stubEnv('RECORD_INDEX', '');

/**
 * `evaluate` checks the whole rule again at every call (`checkExpr`, whose `parseExpr` validates
 * it with Zod's unions): about 95 % of each call, and the same for every record of the universe.
 * `parseExpr` is a pure function of its input, so the file keeps its answer per input object:
 * each rule is still validated by the store's own `parseExpr` and then checked, typed and run by
 * `evaluate` on every record, but not validated 60 times over (TVSP2S03: 1.6 of the case's
 * 2.4 s alone). A refused input is never kept, so it is refused at every call as before.
 */
vi.mock('../../src/expr/schema.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/expr/schema.ts')>();
  const parsed = new WeakMap<object, Expr>();
  return {
    ...original,
    parseExpr(input: unknown): Expr {
      if (typeof input !== 'object' || input === null) return original.parseExpr(input);
      const known = parsed.get(input);
      if (known) return known;
      const result = original.parseExpr(input);
      parsed.set(input, result);
      return result;
    },
  };
});

const schema = scopeSchema();
const type = typeIn(schema, 'json');
const UNIT = fieldId(type, 'unit');
const HOME = fieldId(type, 'home');
const USER = fieldId(type, 'user');
const CHOICE = fieldId(type, 'choice');
const REFERENCE = fieldId(type, 'reference');
const POOL = [newId(), newId(), newId(), newId()];
const SCOPE = { user: { id: POOL[0] as string }, now: '2026-12-11T00:00:00.000Z' };

/** A small deterministic generator (mulberry32), so a failure can be replayed. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** The rules of the generator: id fields of three kinds, the pool, a null now and then. */
function generator(seed: number) {
  const r = random(seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T;
  const idField = (): Operand => ({ field: pick([UNIT, UNIT, UNIT, HOME, USER]) });
  const constant = (): Operand => (r() < 0.08 ? { value: null } : { value: pick(POOL) });
  const entry = (): Operand => (r() < 0.08 ? { field: HOME } : constant());
  const list = (): Operand[] => Array.from({ length: 1 + Math.floor(r() * 3) }, entry);
  /** A part shaped like a scope: what a role variable becomes after `expandRoleVars`. */
  const scopeLike = (): ExprNode => {
    const k = r();
    if (k < 0.4) return { op: 'in', left: { field: UNIT }, right: list() };
    if (k < 0.6) return { op: 'eq', left: { field: UNIT }, right: constant() };
    if (k < 0.7) return { op: 'eq', left: constant(), right: { field: UNIT } };
    return {
      op: 'or',
      args: Array.from({ length: 1 + Math.floor(r() * 3) }, () => ({
        op: 'in' as const,
        left: r() < 0.85 ? { field: UNIT } : idField(),
        right: list(),
      })),
    };
  };
  const node = (depth: number): ExprNode => {
    const k = r();
    if (depth >= 3 || k < 0.35) {
      const leaf = r();
      if (leaf < 0.35) return scopeLike();
      if (leaf < 0.55) return { op: 'in', left: idField(), right: list() };
      if (leaf < 0.7)
        return { op: 'eq', left: idField(), right: r() < 0.2 ? idField() : constant() };
      if (leaf < 0.8) return { op: 'ne', left: idField(), right: constant() };
      if (leaf < 0.9) return { op: 'empty', arg: idField() };
      return { op: 'eq', left: { field: CHOICE }, right: { value: pick(['todo', 'done']) } };
    }
    if (k < 0.6) return { op: 'and', args: [node(depth + 1), node(depth + 1)] };
    if (k < 0.85) return { op: 'or', args: [node(depth + 1), node(depth + 1)] };
    return { op: 'not', arg: node(depth + 1) };
  };
  return (): ExprNode => {
    const k = r();
    // The roots a policy gives: a scope alone, a scope `and` more, two roles, anything else.
    if (k < 0.25) return scopeLike();
    if (k < 0.55)
      return { op: 'and', args: [node(1), scopeLike(), node(1)].slice(r() < 0.5 ? 1 : 0) };
    if (k < 0.75) return { op: 'or', args: [scopeLike(), node(1)] };
    return node(0);
  };
}

/** Every record of the universe: each unit of the pool or none, two homes or none, a user or none. */
const universe: Values[] = [];
for (const unit of [undefined, ...POOL]) {
  for (const home of [undefined, POOL[0], POOL[1]]) {
    for (const user of [undefined, POOL[2]]) {
      for (const choice of ['todo', 'done']) {
        const values: Values = { [CHOICE]: choice };
        if (unit) values[UNIT] = unit;
        if (home) values[HOME] = home;
        if (user) values[USER] = user;
        universe.push(values);
      }
    }
  }
}

/**
 * The verdict of `when` on each record of `records`: true when it holds, undefined when the store
 * would refuse the rule. The rule is checked once (`evaluator`), then its plan runs on each record.
 */
function verdictsOf(when: Expr, t: RecordTypeDef, records: Values[]): (boolean | undefined)[] {
  let admits: (values: Values) => boolean | undefined;
  try {
    const run = evaluator(when, t, SCOPE);
    admits = (values) => {
      try {
        return run({ type: t, row: { values } });
      } catch (e) {
        if (e instanceof ExprError) return undefined;
        throw e;
      }
    };
  } catch (e) {
    if (e instanceof ExprError) return records.map(() => undefined);
    throw e;
  }
  return records.map(admits);
}

describe('the candidates of a read rule are never too few', () => {
  it('over 4,000 generated rules: every admitted record holds a candidate id', () => {
    const next = generator(20261211);
    let withCandidates = 0;
    let withoutCandidates = 0;
    for (let n = 0; n < 4_000; n++) {
      let when: Expr;
      try {
        when = parseExpr(expr(next()));
      } catch (e) {
        if (e instanceof ExprError) continue;
        throw e;
      }
      const rule: AccessRule = { allow: true, when };
      const step = scopeStepOf(type, rule);
      if (step === null) {
        withoutCandidates++;
        continue;
      }
      // A rule the store refuses on some record is no read rule at all (`compileRule`).
      const verdicts = verdictsOf(when, type, universe);
      if (verdicts.includes(undefined)) continue;
      withCandidates++;
      expect(step.field.id).toBe(UNIT);
      const ids = new Set(step.ids.map((id) => id.toLowerCase()));
      // The rule's text names a failure; it is the same for every record, so it is made once.
      const text = JSON.stringify(when);
      for (const [i, values] of universe.entries()) {
        if (!verdicts[i]) continue;
        const unit = values[UNIT];
        expect(typeof unit === 'string' && ids.has(unit.toLowerCase()), text).toBe(true);
      }
    }
    // The generator reaches both outcomes often, so the check above means something.
    expect(withCandidates).toBeGreaterThan(400);
    expect(withoutCandidates).toBeGreaterThan(400);
  });
});

describe('the shapes that give no candidates, beyond scope-index/plan.test.ts', () => {
  const [a, b] = [POOL[0] as string, POOL[1] as string];
  const rule = (root: ExprNode, extra: Partial<AccessRule> = {}): AccessRule => ({
    allow: true,
    when: expr(root),
    ...extra,
  });
  const otherType: RecordTypeDef = typeIn(scopeSchema(), 'table');
  const OTHER_UNIT = fieldId(otherType, 'unit');

  it('each gives null, and none throws', () => {
    const cases: [string, AccessRule][] = [
      [
        'a variable left in the list',
        rule({ op: 'in', left: { field: UNIT }, right: [{ value: a }, { var: 'user.id' }] }),
      ],
      [
        'a role variable not expanded',
        rule({ op: 'in', left: { field: UNIT }, right: [{ var: 'user.orgUnits' } as never] }),
      ],
      [
        'a null entry',
        rule({ op: 'in', left: { field: UNIT }, right: [{ value: a }, { value: null }] }),
      ],
      ['eq against null', rule({ op: 'eq', left: { field: UNIT }, right: { value: null } })],
      ['a field of another type', rule(inIds(OTHER_UNIT, [a]))],
      [
        'the constant on the left of in',
        rule({ op: 'in', left: { value: a }, right: [{ field: UNIT }] }),
      ],
      ['eq of two fields', rule({ op: 'eq', left: { field: UNIT }, right: { field: HOME } })],
      [
        'chunks nested under or',
        rule({ op: 'or', args: [{ op: 'or', args: [inIds(UNIT, [a])] }, inIds(UNIT, [b])] }),
      ],
      [
        'eq beside in under or',
        rule({
          op: 'or',
          args: [inIds(UNIT, [a]), { op: 'eq', left: { field: UNIT }, right: { value: b } }],
        }),
      ],
      [
        'and nested under and',
        rule({ op: 'and', args: [{ op: 'and', args: [inIds(UNIT, [a])] }] }),
      ],
      ['empty', rule({ op: 'empty', arg: { field: UNIT } })],
      ['an empty via', rule(inIds(UNIT, [a]), { via: [] })],
      [
        'a refused condition',
        { allow: true, when: { v: 1, root: { op: 'xor', args: [] } } as never },
      ],
      [
        'a condition of another version',
        { allow: true, when: { v: 2, root: inIds(UNIT, [a]) } as never },
      ],
      ['a reference field', rule(inIds(REFERENCE, [a]))],
    ];
    for (const [name, r] of cases) expect(scopeStepOf(type, r), name).toBeNull();
  });

  it('a top-level and part qualifies beside parts that do not, and nothing else is taken', () => {
    const r = rule({
      op: 'and',
      args: [
        { op: 'ne', left: { field: UNIT }, right: { value: a } },
        { op: 'or', args: [inIds(UNIT, [a]), inIds(HOME, [b])] },
        inIds(UNIT, [b]),
      ],
    });
    expect(scopeStepOf(type, r)?.ids).toEqual([b]);
  });
});
