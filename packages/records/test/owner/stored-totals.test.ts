// Stored totals after a hand-over (docs/contracts/permissions.md §5.2; records.md §6.17). They keep
// the owner of each record as a value, and a total scoped to "my own records" may be answered from
// them. So the change log must name the record, also when no field value changed, and the next pass
// must move it from the giver to the new owner. On both storage settings.

import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { beforeAll, describe, expect, it } from 'vitest';
import { setRecordOwner } from '../../src/index.ts';
import {
  A,
  B,
  COUNT,
  countOf,
  lines,
  OWN,
  policyFor,
  served,
  storeOf,
  wentLive,
  when,
} from '../rollup/store-support.ts';
import {
  buildAll,
  definition,
  horizonPast,
  runPass,
  STORAGES,
  sampleType,
  startRollup,
  testTenants,
} from '../rollup/support.ts';

/** How long the wait for the other files' open transactions may take, and a hook with it. */
const WAIT_MS = 60_000;
const HOOK_MS = 90_000;

describe.each(STORAGES)('stored totals after a hand-over, %s storage', (storage) => {
  const type = sampleType(storage);
  const tenantDb = testTenants();

  const own = policyFor(type, { read: when(OWN) });
  let db: TenantDb;
  let id: string;
  let given: string;
  const counts = async (ask: typeof served) => [
    countOf(await ask(db, type, COUNT, { policy: own, user: A })),
    countOf(await ask(db, type, COUNT, { policy: own, user: B })),
  ];

  // The other test files share the database; their open transactions hold the change log back. That
  // wait is as long as the longest of them, so it stands in hooks and not in the time of a case.
  beforeAll(async () => {
    db = await tenantDb();
    const records = [];
    for (let i = 0; i < 3; i += 1) {
      records.push(await storeOf(db, type).create(type.id, { values: {} }));
    }
    given = records[0]?.id as string;
    await horizonPast(db, WAIT_MS);
    id = await startRollup(db, definition(type, { dims: ['ownerId'] }));
    await buildAll(db, id, type);
  }, HOOK_MS);

  it('count the records for their owner before the hand-over', async () => {
    expect(await counts(served)).toEqual([3, 0]);
  });

  describe('once a record is handed over', () => {
    beforeAll(async () => {
      await setRecordOwner(
        {
          db,
          schema: { types: [type] },
          policy: policyFor(type),
          actor: { userId: A, staffId: null, requestId: `test.${newId()}` },
        },
        type.id,
        given,
        { expectedVersion: 1, ownerId: B },
      );
    });

    it('asked afresh before the next pass, the change waits and the total is computed live', async () => {
      const fresh: typeof served = (d, t, q, deps) => wentLive(d, t, q, deps, { fresh: true });
      expect(await counts(fresh)).toEqual([2, 1]);
    });

    describe('and nothing older is open', () => {
      beforeAll(() => horizonPast(db, WAIT_MS), HOOK_MS);

      it('count the record for its new owner and no longer for the giver', async () => {
        expect(await runPass(db, id, type)).toBe(1);
        expect(await counts(served)).toEqual([2, 1]);
        const byOwner = { ...COUNT, groupBy: { field: 'ownerId' } };
        const groups = lines(await served(db, type, byOwner, { policy: policyFor(type) }));
        expect(new Map(groups as [string, number][])).toEqual(
          new Map([
            [A, 2],
            [B, 1],
          ]),
        );
      });
    });
  });
});
