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
    const def = (contract.records.totals as unknown as { '~orpc': { inputSchema: unknown } })[
      '~orpc'
    ];
    expect(def.inputSchema).toBe(schemas.totalsQuerySchema);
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
});
