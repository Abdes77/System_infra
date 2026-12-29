// `evaluator(expr, type, scope)(record)` is `evaluate(expr, record, scope)` checked once (step
// TS10AS00): over every case of the frozen expr-cases.json, with both sample types as
// expr-browser.test.ts runs them, both give the same result, or both throw an ExprError of the
// same reason, and the evaluator throws it when it is built, before any record.
import { describe, expect, it } from 'vitest';
import type { ExprRecord, Scope } from '../../src/contract.ts';
import { ExprError, evaluate, evaluator, parseExpr } from '../../src/expr/index.ts';
import table from '../contract/expr-cases.json';
import { STORAGES, sampleType, valuesById, withIds } from '../contract/support.ts';

const records: Record<string, { values: object }> = table.records;

/** The outcome of `fn`: its result, or the reason of the ExprError it throws. */
function outcome(fn: () => boolean): boolean | { error: string } {
  try {
    return fn();
  } catch (e) {
    if (e instanceof ExprError) return { error: e.reason };
    throw e;
  }
}

describe.each(STORAGES)('evaluator equals evaluate with the %s sample type', (storage) => {
  it.each(table.cases)('$name ($clause)', (c) => {
    const type = sampleType(storage);
    const spec = c.record === null ? undefined : records[c.record];
    const row = spec && { ...spec, values: valuesById(type, spec.values) };
    const record: ExprRecord | null = row ? { type, row } : null;
    const scope = (c.scope ?? table.scope) as Scope;
    // parsed inside each call, as expr-browser.test.ts does: a refused document is a case too
    const expr = () => parseExpr(withIds(type, c.expr));
    const before = outcome(() => evaluate(expr(), record, scope));
    // the type of the record, or none without a record, as evaluate checks it
    const built = outcome(() => {
      evaluator(expr(), record ? type : null, scope);
      return true;
    });
    const after = outcome(() => evaluator(expr(), record ? type : null, scope)(record));
    expect(after).toEqual(before);
    expect(after).toEqual(c.expected);
    // an ExprError comes from the check, so building the evaluator throws it already
    if (typeof before === 'object') expect(built).toEqual(before);
    else expect(built).toBe(true);
  });
});

describe('one evaluator over many records', () => {
  it('checks once and answers each record as evaluate does', () => {
    const type = sampleType('json');
    const scope = table.scope as Scope;
    const expr = parseExpr(withIds(type, { v: 1, root: { op: 'empty', arg: { field: '$text' } } }));
    const run = evaluator(expr, type, scope);
    const all = Object.values(records).map(
      (spec): ExprRecord => ({ type, row: { ...spec, values: valuesById(type, spec.values) } }),
    );
    expect(all.length).toBeGreaterThan(1);
    for (const record of all) expect(run(record)).toBe(evaluate(expr, record, scope));
    expect(new Set(all.map((r) => run(r))).size).toBe(2);
  });
});
