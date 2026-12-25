// `holdReadable` (F-A2, `src/store/rights.ts`): whether the caller may read a record, asked in the
// transaction of a write kept beside it, with the record held until that transaction ends. It
// answers as `get` answers; a remove that began first is waited for, one that comes later waits.
import {
  type Change,
  commitChange,
  getTenantDb,
  type TenantDb,
  type TenantWriteTx,
  type TestTenant,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  createRecordStore,
  holdReadable,
  type RecordTypeDef,
  type TypePolicy,
} from '../src/index.ts';
import { systemPolicy } from '../src/system.ts';
import { insertRawRecord, sampleSchema } from '../src/testing.ts';

const USER = newId();
const OTHER = newId();
const actor = { userId: USER, staffId: null, requestId: 'test.hold-readable' };

/** `work` inside one write transaction. */
const change = <T>(work: (tx: TenantWriteTx) => Promise<T>): Change<T> => ({
  actor,
  action: 'test.hold',
  object: { kind: 'test', id: newId() },
  authorize: async () => {},
  validate: async () => {},
  apply: work,
  audit: () => ({}),
  events: () => [{ topic: 'test.held', payload: {} }],
});
/** A promise and what settles it. */
function gate() {
  let open = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
}

describe.each(['json', 'table'] as const)('holdReadable on %s storage', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  let type: RecordTypeDef;
  const deps = (policy: AccessPolicy) => ({ db, schema: sampleSchema(), policy, actor });
  const reading = (read: TypePolicy['read']): AccessPolicy => ({
    types: {
      [type.id]: {
        read,
        create: { allow: false },
        update: { allow: false },
        delete: { allow: false },
        hidden: [],
        readonly: [],
      },
    },
  });
  const insert = async (ownerId = USER): Promise<string> => {
    const text = type.fields.find((f) => f.key === 'text')?.id as string;
    const row = await insertRawRecord(db, type.id, { [text]: 'Held' } as never, { ownerId });
    return row.id;
  };
  const holds = (policy: AccessPolicy, id: string, typeId = type.id) =>
    commitChange(
      db,
      change((tx) => holdReadable(tx, deps(policy), typeId, id)),
    );
  const system = () => createRecordStore(deps(systemPolicy()));

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    type = sampleSchema().types.find((t) => t.storage === storage) as RecordTypeDef;
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('answers as get answers', async () => {
    const own = reading({
      allow: true,
      when: { v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } } },
    });
    const mine = await insert();
    const theirs = await insert(OTHER);
    expect(await holds(own, mine)).toBe(true);
    expect(await holds(own, theirs)).toBe(false);
    expect(await holds(reading({ allow: true }), theirs)).toBe(true);
    expect(await holds(reading({ allow: false }), mine)).toBe(false);
    expect(await holds({ types: {} }, mine)).toBe(false);
    expect(await holds(own, newId())).toBe(false);
    expect(await holds(own, 'no id')).toBe(false);
    expect(await holds(own, mine, newId())).toBe(false);
    await system().remove(type.id, mine, { expectedVersion: 1 });
    expect(await holds(own, mine)).toBe(false);
  });

  it('makes a later remove wait until the write has ended', async () => {
    const id = await insert();
    const held = gate();
    const go = gate();
    const order: string[] = [];
    const write = commitChange(
      db,
      change(async (tx) => {
        expect(await holdReadable(tx, deps(systemPolicy()), type.id, id)).toBe(true);
        held.open();
        await go.opened;
        order.push('write');
      }),
    );
    await held.opened;
    const remove = system()
      .remove(type.id, id, { expectedVersion: 1 })
      .then(() => order.push('remove'));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(order).toEqual([]);
    go.open();
    await Promise.all([write, remove]);
    expect(order).toEqual(['write', 'remove']);
  });

  it('waits for a remove that began first, and then answers false', async () => {
    const id = await insert();
    const removed = gate();
    const go = gate();
    // The two statements of `remove`: the row `for update`, then its `deleted_at`.
    const remove = commitChange(
      db,
      change(async (tx) => {
        const json = tx.storage.records === 'split' ? 'records_v2' : 'records';
        const table = `tenant.${storage === 'json' ? json : type.table}`;
        const where = 'where tenant_id = $1::uuid and id = $2::uuid';
        await tx.query(`select 1 from ${table} ${where} for update`, [tx.tenantId, id]);
        await tx.query(`update ${table} set deleted_at = now() ${where}`, [tx.tenantId, id]);
        removed.open();
        await go.opened;
      }),
    );
    void remove.catch(() => removed.open());
    await removed.opened;
    const answer = holds(systemPolicy(), id);
    setTimeout(go.open, 300);
    await remove;
    expect(await answer).toBe(false);
  });
});
