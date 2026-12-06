// Frozen contract test: docs/contracts/records.md §4 (R37). Every case of expr-cases.json,
// evaluated by the browser module, once with each sample type.
import { describe, expect, it } from 'vitest';
import type { ExprRecord, Scope } from '../../src/contract.ts';
import { evaluate, parseExpr } from '../../src/expr/index.ts';
import table from './expr-cases.json';
import { reasonOf, STORAGES, sampleType, valuesById, withIds } from './support.ts';

const records: Record<string, { values: object }> = table.records;

describe.each(STORAGES)('evaluate with the %s sample type', (storage) => {
  it.each(table.cases)('$name ($clause)', async (c) => {
    const type = sampleType(storage);
    const spec = c.record === null ? undefined : records[c.record];
    const row = spec && { ...spec, values: valuesById(type, spec.values) };
    const record: ExprRecord | null = row ? { type, row } : null;
    const scope = (c.scope ?? table.scope) as Scope;
    const run = () => evaluate(parseExpr(withIds(type, c.expr)), record, scope);
    if (typeof c.expected === 'boolean') expect(run()).toBe(c.expected);
    else expect(await reasonOf(run)).toBe(c.expected.error);
  });
});

describe('expr-cases.json', () => {
  it('holds at least 80 cases, each with a clause and a known record', () => {
    expect(table.cases.length).toBeGreaterThanOrEqual(80);
    for (const c of table.cases) {
      expect(c.clause, c.name).toMatch(/^§\d/);
      expect(c.record === null || c.record in records, c.name).toBe(true);
    }
    expect(new Set(table.cases.map((c) => c.name)).size).toBe(table.cases.length);
  });
  it.each(['R35', 'R36', 'R37'])('cites %s', (requirement) => {
    expect(table.cases.some((c) => c.clause.split(' ').includes(requirement))).toBe(true);
  });
});
