// T02BS15 (records.md §6.7): `exactCount` is an option of the store only. The input of
// `records.totals` (also the AI's `totals` tool) drops it, so no request can lift the count cap;
// the output carries the optional `capped: true` and nothing else under that key.
import { describe, expect, it } from 'vitest';
import { contract, schemas } from '../src/index.ts';

const query = { typeId: 't', measures: [{ fn: 'count' }] };

describe('totals schemas', () => {
  it('drops exactCount from a request', () => {
    const parsed = schemas.totalsQuerySchema.parse({ ...query, exactCount: true });
    expect(parsed).toEqual(query);
    expect('exactCount' in parsed).toBe(false);
  });

  it('is the input schema of records.totals', () => {
    const def = (
      contract.records.totals as unknown as {
        '~orpc': { inputSchema: { shape: Record<string, unknown>; parse(v: unknown): unknown } };
      }
    )['~orpc'];
    // The query's keys and `fresh` (design part-06 4.1), each with the query's own schema.
    const shape = def.inputSchema.shape;
    expect(Object.keys(shape).sort()).toEqual(
      [...Object.keys(schemas.totalsQuerySchema.shape), 'fresh'].sort(),
    );
    for (const [key, schema] of Object.entries(schemas.totalsQuerySchema.shape)) {
      expect(shape[key], key).toBe(schema);
    }
    // A request still cannot lift the count cap; `fresh` is kept.
    const parsed = def.inputSchema.parse({ ...query, exactCount: true, fresh: true });
    expect(parsed).toEqual({ ...query, fresh: true });
    expect('exactCount' in (parsed as object)).toBe(false);
  });

  it('keeps capped: true on the result and refuses any other value', () => {
    const result = { groups: [{ key: null, values: [10_000] }], truncated: false };
    expect(schemas.totalsResultSchema.parse({ ...result, capped: true })).toEqual({
      ...result,
      capped: true,
    });
    expect(schemas.totalsResultSchema.parse(result)).toEqual(result);
    expect(schemas.totalsResultSchema.safeParse({ ...result, capped: false }).success).toBe(false);
  });

  // TS9BS01: the two members of an answer from stored totals.
  it('keeps computedAt and the advice, and refuses what is no instant or no known reason', () => {
    const result = { groups: [], truncated: false };
    const ok = (more: object) => schemas.totalsResultSchema.safeParse({ ...result, ...more });
    const computedAt = '2026-12-22T09:30:00.000Z';
    expect(ok({ computedAt }).data).toEqual({ ...result, computedAt });
    expect(ok({ computedAt: 'yesterday' }).success).toBe(false);
    const reasons = ['preparing', 'behind', 'scope', 'filter', 'group', 'measure', 'none'];
    expect(schemas.totalsAdviceSchema.options).toEqual(reasons);
    for (const reason of reasons) {
      expect(ok({ advice: { reason } }).data).toEqual({ ...result, advice: { reason } });
    }
    expect(ok({ advice: { reason: 'other' } }).success).toBe(false);
    expect(ok({ advice: {} }).success).toBe(false);
  });
});
