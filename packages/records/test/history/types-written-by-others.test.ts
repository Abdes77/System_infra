// `typesWrittenByOthers` (T12DS06, second review; configuration.md §7.14): the types under which
// anyone but the user ever wrote a record. A write of nobody counts, a record that is deleted
// since counts, a record of the user that somebody else changed counts, another tenant's does not.
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  createRecordStore,
  type RecordStore,
  type RecordTypeDef,
  typesWrittenByOthers,
} from '../../src/index.ts';
import { systemPolicy } from '../../src/system.ts';

const [ME, OTHER] = [newId(), newId()];
const type = (key: string): RecordTypeDef => ({ id: newId(), key, storage: 'json', fields: [] });
const mine = type('mine');
const theirs = type('theirs');
const nobodys = type('nobodys');
const deleted = type('deleted');
const changed = type('changed');
const elsewhere = type('elsewhere');
const empty = type('empty');
const types = [mine, theirs, nobodys, deleted, changed, elsewhere, empty];
const tenants: string[] = [];
let db: TenantDb;

const store = (of: TenantDb, userId: string | null): RecordStore =>
  createRecordStore({
    db: of,
    schema: { types },
    policy: systemPolicy(),
    actor: { userId, staffId: null, requestId: 'test.types-written' },
  });

beforeAll(async () => {
  const [a, b] = [await createTestTenant(), await createTestTenant()];
  tenants.push(a.tenantId, b.tenantId);
  db = getTenantDb(a.tenantId);
  const [me, other] = [store(db, ME), store(db, OTHER)];
  await me.create(mine.id, { values: {} });
  await other.create(theirs.id, { values: {} });
  await store(db, null).create(nobodys.id, { values: {} });
  const row = await other.create(deleted.id, { values: {} });
  await other.remove(deleted.id, row.id, { expectedVersion: 1 });
  const own = await me.create(changed.id, { values: {} });
  await other.update(changed.id, own.id, { expectedVersion: 1, values: {} });
  await me.update(changed.id, own.id, { expectedVersion: 2, values: {} });
  await store(getTenantDb(b.tenantId), OTHER).create(elsewhere.id, { values: {} });
}, 60_000);
afterAll(async () => {
  for (const id of tenants) await purgeTenant(id);
});

it('names the types anyone else ever wrote a record of, in this tenant alone', async () => {
  const ids = types.map((t) => t.id);
  const sorted = (...of: RecordTypeDef[]) => of.map((t) => t.id).sort();
  const asked = (userId: string, of = ids) => db.read((tx) => typesWrittenByOthers(tx, of, userId));
  expect(await asked(ME)).toEqual(sorted(theirs, nobodys, deleted, changed));
  expect(await asked(OTHER)).toEqual(sorted(mine, nobodys, changed));
  expect(await asked(ME, [mine.id, empty.id])).toEqual([]);
  expect(await asked(ME, [])).toEqual([]);
});
