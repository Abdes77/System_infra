// K1, part 14 (docs/design/part-14.md section 5). Case 1: the reference rates, as the client
// role. A second put of a stored day changes nothing; each batch of the inputs is refused whole
// with INVALID_BATCH and stores nothing; the table itself refuses every verb (42501). The inputs
// are in packages/server/test/isolation-inputs/money.ts. Case 1 owns the codes QB? and the
// weekdays 75 to 100 days back: before and after, the migrator deletes its codes on any day and
// every row on a day of its band.
import './faults.ts';
import { type FxRateItem, PlatformApiError, platformApi } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  FX_BAND,
  FX_STORED,
  type FxDays,
  fxDays,
  fxRefusals,
  fxTableStatements,
  fxValidItem,
  shiftDay,
} from '../isolation-inputs/money.ts';

const migrator = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const asClient = platformApi('client');
const OWN_ROWS = `
  select x.provider, x.day::text as day, x.base, x.currency, x.rate::text as rate,
         x.fetched_at::text as fetched_at
    from platform.fx_rates x where x.currency like 'QB_' order by x.day, x.currency`;

let today = '';
let days: FxDays;
const cleanUp = () =>
  migrator(
    `delete from platform.fx_rates x where x.currency like 'QB_' or x.day between $1 and $2`,
    [shiftDay(today, -FX_BAND.from), shiftDay(today, -FX_BAND.to)],
  );

beforeAll(async () => {
  const [row] = await migrator(`select (now() at time zone 'utc')::date::text as today`);
  today = String(row?.today);
  days = fxDays(today);
  await cleanUp();
  const stored = { day: days.stored, ...FX_STORED };
  expect(await asClient.fx_rates_put('ecb', [stored])).toBe(1);
});
afterAll(cleanUp);

describe('part 14: reference rates as the client role', () => {
  it('part 14 case 1: a second put of a stored day returns 0 and the row is unchanged', async () => {
    const before = await migrator(OWN_ROWS);
    expect(before.map((r) => [r.day, r.currency, r.rate])).toEqual([
      [days.stored, 'QBA', '1.500000000000'],
    ]);
    const again = { day: days.stored, currency: FX_STORED.currency, rate: '1.6' };
    expect(await asClient.fx_rates_put('ecb', [again])).toBe(0);
    expect(await migrator(OWN_ROWS)).toEqual(before);
  });

  it.each(fxRefusals.map((r) => [r.name, r] as const))(
    'part 14 case 1: %s is INVALID_BATCH and stores nothing',
    async (_name, refusal) => {
      const before = await migrator(OWN_ROWS);
      const code = await asClient
        .fx_rates_put(refusal.provider as 'ecb', refusal.batch(days) as FxRateItem[])
        .then(
          () => 'resolved',
          (e: unknown) => (e instanceof PlatformApiError ? e.code : String(e)),
        );
      expect(code).toBe('INVALID_BATCH');
      expect(await migrator(OWN_ROWS)).toEqual(before);
    },
  );

  it('part 14 case 1: the valid item of those batches alone is stored (the control)', async () => {
    expect(await asClient.fx_rates_put('ecb', [fxValidItem(days)])).toBe(1);
  });

  it.each(fxTableStatements)(
    'part 14 case 1: the client role is refused on platform.fx_rates (42501): %s',
    async (statement) => {
      const before = await migrator(OWN_ROWS);
      const code = await withConn('client', 'platform', (c) => c.query(statement)).then(
        () => 'accepted',
        (e: { code?: unknown }) => String(e.code),
      );
      expect(code).toBe('42501');
      expect(await migrator(OWN_ROWS)).toEqual(before);
    },
  );
});
