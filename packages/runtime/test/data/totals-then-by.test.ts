// T10BS01: a totals query of a block carries `thenBy` (docs/contracts/records.md §6.7): the
// runtime sends it to `records.totals` and keys its cache by it, so two queries that differ only
// in their second grouping never share an answer.
import type { TotalsQuery } from '@erp/blocks';
import { describe, expect, it, vi } from 'vitest';
import { totalsKey } from '../../src/data/keys.ts';
import { totalsOptions } from '../../src/data/queries.ts';
import type { RuntimeApi } from '../../src/data/RuntimeDataProvider.tsx';

const TENANT = '0190a5e0-0000-7000-8000-00000000000a';
const base: TotalsQuery = {
  typeId: '0190a5e0-0000-7000-8000-000000000100',
  groupBy: { field: '0190a5e0-0000-7000-8000-000000000108' },
  measures: [{ fn: 'count' }],
};
const paired: TotalsQuery = {
  ...base,
  thenBy: { field: '0190a5e0-0000-7000-8000-000000000105', period: 'month' },
};

function apiWith(totals: (input: unknown) => Promise<unknown>): RuntimeApi {
  return { records: { totals } } as unknown as RuntimeApi;
}

describe('totals with thenBy in the runtime', () => {
  it('keys the cache by thenBy', () => {
    expect(totalsKey(TENANT, paired)).not.toEqual(totalsKey(TENANT, base));
    expect(totalsKey(TENANT, paired)).toEqual(totalsKey(TENANT, { ...paired }));
    expect(totalsKey(TENANT, { ...paired, thenBy: { field: 'other' } })).not.toEqual(
      totalsKey(TENANT, paired),
    );
  });

  it('sends thenBy to records.totals, and nothing for it without one', async () => {
    const totals = vi.fn(async () => ({ groups: [], truncated: false }));
    const api = apiWith(totals);
    const run = async (q: TotalsQuery) => {
      const fn = totalsOptions(api, TENANT, q).queryFn as unknown as () => Promise<unknown>;
      await fn();
    };
    await run(paired);
    await run(base);
    expect(totals.mock.calls).toEqual([
      [
        {
          typeId: paired.typeId,
          groupBy: paired.groupBy,
          thenBy: paired.thenBy,
          measures: paired.measures,
        },
      ],
      [{ typeId: base.typeId, groupBy: base.groupBy, measures: base.measures }],
    ]);
  });
});
