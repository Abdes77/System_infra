// The cases of the condition functions against the engine: what the configuration accepts and
// refuses, that each list is as long and as wide as TUI02-CONDITION.md asks, and that what the
// lines show is a condition the record store runs (records.md §4.3).
import { parseRoleCondition, ROLE_VARIABLES } from '@erp/config';
import { type Expr, evaluate, parseExpr } from '@erp/records/expr';
import { FIELD_TYPES, type RecordTypeDef, SYSTEM_FIELDS } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import type { Line, Lines } from '../../src/condition/types.ts';
import {
  FIELDS,
  KEPT_CASES,
  KEPT_RULES,
  LINK_FIELDS,
  OPEN_CASES,
  PERSON_A,
  REFUSED_CASES,
  TYPE_ID,
} from './cases.ts';

const RECORD_TYPE: RecordTypeDef = {
  id: TYPE_ID,
  key: 'job',
  storage: 'json',
  fields: FIELDS.filter((f) => !Object.hasOwn(SYSTEM_FIELDS, f.id)).map((f, i) => ({
    id: f.id,
    key: `f${i}`,
    type: f.type,
    ...(f.options ? { options: f.options.map((o) => ({ id: o.id })) } : {}),
    ...(f.targetTypeId ? { targetTypeId: f.targetTypeId } : {}),
  })),
};
/** Runs a condition as the store does, on a record without values; throws what the store refuses. */
const run = (expr: Expr): boolean =>
  evaluate(
    expr,
    { type: RECORD_TYPE, row: { values: {} } },
    { user: { id: PERSON_A }, now: '2026-12-23T12:00:00.000Z' },
  );

/** Every object in `x`, itself included. */
function* objects(x: unknown): Generator<Record<string, unknown>> {
  if (typeof x !== 'object' || x === null) return;
  if (!Array.isArray(x)) yield x as Record<string, unknown>;
  for (const member of Object.values(x)) yield* objects(member);
}
const linesOf = (group: Lines): Line[] =>
  group.rules.flatMap((r) => ('rules' in r ? linesOf(r) : [r]));
const emptyGroups = (group: Lines): number =>
  group.rules.length === 0
    ? 1
    : group.rules.reduce((n, r) => n + ('rules' in r ? emptyGroups(r) : 0), 0);

const shown = KEPT_CASES.filter((c) => c.shown === 'lines');
const kept = KEPT_CASES.filter((c) => c.shown === 'kept');

describe('the lists', () => {
  it('are as long as the design file asks', () => {
    expect(KEPT_CASES.length).toBeGreaterThanOrEqual(40);
    expect(KEPT_RULES.length).toBeGreaterThanOrEqual(12);
    expect(OPEN_CASES.length).toBeGreaterThanOrEqual(25);
    expect(REFUSED_CASES.length).toBeGreaterThanOrEqual(12);
    expect(shown.length).toBeGreaterThanOrEqual(40);
    expect(kept.length).toBeGreaterThanOrEqual(12);
  });

  it('name each case once', () => {
    for (const cases of [KEPT_CASES, KEPT_RULES, OPEN_CASES, REFUSED_CASES]) {
      const names = cases.map((c) => c.name);
      expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
    }
  });

  it('hold each condition once', () => {
    const texts = KEPT_CASES.map((c) => JSON.stringify(c.when));
    expect(texts.filter((t, i) => texts.indexOf(t) !== i)).toEqual([]);
  });
});

describe('the fields', () => {
  it('are one of every field type and every system field with its type', () => {
    expect(new Set(FIELDS.map((f) => f.type))).toEqual(new Set(Object.keys(FIELD_TYPES)));
    for (const [name, { type }] of Object.entries(SYSTEM_FIELDS)) {
      expect(FIELDS.find((f) => f.id === name)?.type, name).toBe(type);
    }
    const ids = [...FIELDS, ...LINK_FIELDS].map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('KEPT_CASES', () => {
  it('show every field type and every operator as lines', () => {
    const ops = new Set<unknown>();
    const types = new Set<unknown>();
    for (const c of shown) {
      for (const o of objects(c.when)) {
        if ('op' in o) ops.add(o.op);
        if ('field' in o) types.add(c.fields.find((f) => f.id === o.field)?.type);
      }
    }
    const all = new Set<string>(Object.values(FIELD_TYPES).flatMap((t) => [...t.ops]));
    for (const op of ['and', 'or', 'not', 'empty', ...all]) expect(ops, op).toContain(op);
    expect(types).toEqual(new Set(Object.keys(FIELD_TYPES)));
  });

  it('name every role variable', () => {
    const names = new Set<unknown>();
    for (const c of KEPT_CASES) for (const o of objects(c.when)) if ('var' in o) names.add(o.var);
    for (const { name } of ROLE_VARIABLES) expect(names).toContain(name);
    for (const name of ['user.id', 'now']) expect(names).toContain(name);
  });

  it.each(KEPT_CASES)('the configuration accepts: $name', ({ when }) => {
    expect(() => parseRoleCondition(when)).not.toThrow();
  });

  it.each(shown)('the record store runs: $name', ({ when }) => {
    expect(() => run(parseRoleCondition(when))).not.toThrow();
  });
});

describe('KEPT_RULES', () => {
  it.each(KEPT_RULES)('is a rule of permissions.md §1.3: $name', ({ rule }) => {
    const { allow, when, via, ...rest } = rule as Record<string, unknown>;
    expect(typeof allow).toBe('boolean');
    expect(rest).toEqual({});
    if (when !== undefined) expect(() => parseRoleCondition(when)).not.toThrow();
    if (via === undefined) return;
    const links = [...FIELDS, ...LINK_FIELDS]
      .filter((f) => f.type === 'reference' || f.type === 'multiReference')
      .map((f) => f.id);
    const entries = via as { field: string }[];
    expect(entries.length).toBeGreaterThanOrEqual(1);
    expect(entries.length).toBeLessThanOrEqual(20);
    for (const entry of entries) {
      expect(Object.keys(entry)).toEqual(['field']);
      expect(links).toContain(entry.field);
    }
  });

  it('hold the kinds the design file names', () => {
    const rules = KEPT_RULES.map((r) => r.rule as Record<string, unknown>);
    expect(rules).toContainEqual({ allow: false });
    expect(rules.some((r) => r.allow === false && r.when !== undefined)).toBe(true);
    expect(rules.some((r) => r.when !== undefined && r.via !== undefined)).toBe(true);
    expect(rules.some((r) => Array.isArray(r.via) && r.via.length === 20)).toBe(true);
  });
});

describe('OPEN_CASES', () => {
  it.each(OPEN_CASES)('counts no more than it holds: $name', ({ lines, open }) => {
    const all = linesOf(lines);
    if (all.length === 0) expect(open).toBe(0);
    else {
      expect(open).toBeGreaterThanOrEqual(1);
      expect(open).toBeLessThanOrEqual(all.length + emptyGroups(lines));
    }
  });
});

describe('REFUSED_CASES', () => {
  it.each(REFUSED_CASES)('the engine refuses: $name', ({ when }) => {
    expect(() => parseRoleCondition(when)).toThrow();
  });

  it('are refused by `parseExpr` too, so nobody can read them', () => {
    const accepted = REFUSED_CASES.filter(({ when }) => {
      try {
        parseExpr(when);
        return true;
      } catch {
        return false;
      }
    });
    expect(accepted).toEqual([]);
  });
});
