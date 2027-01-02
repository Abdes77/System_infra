// What follows an erasure once the caller hands its `events` to `commitChange` (step T12IS03): one
// line in the change log with the new version, and a stored total that counts the record follows.
import type { TenantDb } from '@erp/db';
import { beforeAll, describe, expect, it } from 'vitest';
import { eraseRecordValues } from '../../src/store/erase.ts';
import { served, storeOf } from '../rollup/store-support.ts';
import {
  buildAll,
  byId,
  definition,
  HORIZON_HOOK_MS,
  horizonPast,
  idOf,
  runPass,
  STORAGES,
  sampleType,
  startRollup,
  testTenants,
} from '../rollup/support.ts';
import { actor, cause, inChange } from './support.ts';

describe.each(STORAGES)('after an erasure, %s storage', (storage) => {
  const type = sampleType(storage);
  const tenantDb = testTenants();
  const number = idOf(type, 'number');
  const sum = { measures: [{ fn: 'sum' as const, field: number }] };
  let db: TenantDb;
  let rollup: string;
  let id: string;
  const total = async () => (await served(db, type, sum)).groups[0]?.values[0];

  beforeAll(async () => {
    db = await tenantDb();
    const made = [];
    for (const n of [20, 22]) {
      made.push(
        await storeOf(db, type).create(type.id, { values: byId(type, { number: n }) as never }),
      );
    }
    id = made[1]?.id as string;
    await horizonPast(db);
    rollup = await startRollup(db, definition(type, { measures: [number] }));
    await buildAll(db, rollup, type);
  }, HORIZON_HOOK_MS);

  it('the total held the value before', async () => {
    expect(await total()).toBe(42);
  });

  describe('once the record is emptied', () => {
    beforeAll(async () => {
      await inChange(
        db,
        (tx) =>
          eraseRecordValues(
            tx,
            { types: [type] },
            {
              ...{ typeId: type.id, id, fieldIds: [number], actor, cause },
            },
          ),
        (r) => r.events,
      );
      await horizonPast(db);
    }, HORIZON_HOOK_MS);

    it('the change log has one line of it, with the new version', async () => {
      const lines = await db.read((tx) =>
        tx.query(
          `select kind, type_id::text as type, version from tenant.change_log
            where tenant_id = $1::uuid and record_id = $2::uuid and version > 1`,
          [tx.tenantId, id],
        ),
      );
      expect(lines).toEqual([{ kind: 'updated', type: type.id, version: 2 }]);
    });

    it('the stored total counts without it', async () => {
      expect(await runPass(db, rollup, type)).toBe(1);
      expect(await total()).toBe(20);
    });
  });
});
