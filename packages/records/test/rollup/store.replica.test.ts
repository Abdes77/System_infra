// TS9CS05b (design part 32, 2.4 and 2.14): stored totals read on a real PostgreSQL hot standby. Run
// only by `pnpm test:replica`, which starts the standby and hands its `erp_client` URL to this file
// as the reporting copy of `main`. The stand-in of the other suites is the writable database itself:
// only here the horizon, the epoch, `now()` and the statements of a stored answer run in recovery.
import { getTenantDb, type TenantDb, type TenantReadTx } from '@erp/db';
import { endReportingPools, setReportingProbeForTests } from '@erp/db/testing';
import { afterAll, describe, expect, it } from 'vitest';
import { CATCH_UP_MS, caughtUp } from '../../../db/test/replica-support.ts';
import type { TotalsOptions } from '../../src/index.ts';
import { countOf, type Query, storeOf } from './store-support.ts';
import {
  buildAll,
  byId,
  definition,
  HORIZON_HOOK_MS,
  horizonPast,
  idOf,
  putRecords,
  record,
  rollupOf,
  runPass,
  STORAGES,
  sampleType,
  startRollup,
  testTenants,
} from './support.ts';

const tenantDb = testTenants();

/** Where a transaction of the reporting handle ran. */
interface Run {
  recovery: boolean;
  source: TenantReadTx['source'];
  asOf: Date | undefined;
}

afterAll(async () => {
  setReportingProbeForTests(null);
  await endReportingPools();
});

describe.each(STORAGES)('stored totals on a real hot standby, %s storage', (storage) => {
  it(
    'replica-two-keys: two group keys from stored totals in recovery, equal to the live answer, with no later time than the copy',
    async () => {
      const type = sampleType(storage);
      const f = (key: string) => idOf(type, key);
      const db = await tenantDb();
      const eur = (amount: number) => ({ amount, currency: 'EUR' });
      await putRecords(db, type, [
        record({ choice: 'todo', number: 1, money: eur(10), date: '2026-01-02' }),
        record({ choice: 'todo', number: 2, date: '2026-02-20' }),
        record({ choice: 'done', number: 4, money: eur(30), date: '2026-02-03' }),
        record({ number: 8 }),
      ]);
      const def = definition(type, {
        dateField: f('date'),
        grain: 'day',
        dims: [f('choice')],
        measures: [f('number'), f('money')],
      });
      const id = await startRollup(db, def);
      await buildAll(db, id, type);
      await horizonPast(db);
      await runPass(db, id, type);

      const runs: Run[] = [];
      const copy = getTenantDb(db.tenantId, 'client', { copy: 'reporting' });
      const watched: TenantDb = {
        ...copy,
        read: (fn) =>
          copy.read(async (tx) => {
            const [row] = await tx.query<{ recovery: boolean }>(
              'select pg_is_in_recovery() as recovery',
            );
            runs.push({ recovery: row?.recovery === true, source: tx.source, asOf: tx.asOf });
            return fn(tx);
          }),
      };
      const query = {
        typeId: type.id,
        groupBy: { field: f('choice') },
        thenBy: { field: f('date'), period: 'month' },
        measures: [
          { fn: 'count' },
          { fn: 'sum', field: f('number') },
          { fn: 'avg', field: f('money') },
        ],
      } satisfies Query & { typeId: string };
      const onCopy = async (q: Query & { typeId: string }, options?: TotalsOptions) => {
        runs.length = 0;
        const answer = await storeOf(watched, type, { rollups: true }).totals(q, options);
        expect(runs.length).toBeGreaterThan(0);
        for (const run of runs) expect(run).toMatchObject({ recovery: true, source: 'reporting' });
        return answer;
      };
      /** No later than the copy, and no later than `at` when a change is pending. */
      const expectTime = (computedAt: string | undefined, at?: Date | null) => {
        const asOf = runs.at(-1)?.asOf as Date;
        const latest = at ? Math.min(at.getTime(), asOf.getTime()) : asOf.getTime();
        expect(Date.parse(computedAt ?? '')).toBeLessThanOrEqual(latest);
        expect(Date.parse(computedAt ?? '')).toBeGreaterThan(latest - 120_000);
      };

      await caughtUp();
      const { computedAt, ...stored } = await onCopy(query);
      expectTime(computedAt);
      expect(stored.groups).toHaveLength(4);
      expect(stored).toEqual(await storeOf(db, type).totals(query));
      expect(stored).toEqual(await storeOf(copy, type).totals(query));

      // A change the pass has not seen: the standby knows that it is pending.
      const count = { typeId: type.id, measures: [{ fn: 'count' as const }] };
      await storeOf(db, type).create(type.id, { values: byId(type, { choice: 'todo' }) });
      await caughtUp();
      const { syncedAt } = await rollupOf(db, id);
      const pending = await onCopy(count);
      expect(countOf(pending)).toBe(4);
      expectTime(pending.computedAt, syncedAt);
      const fresh = await onCopy(count, { fresh: true });
      expect([countOf(fresh), fresh.computedAt]).toEqual([5, undefined]);
    },
    2 * CATCH_UP_MS + HORIZON_HOOK_MS,
  );
});
