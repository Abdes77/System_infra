// Link rules on every write of the store (step T12CS05; docs/contracts/permissions.md §4.2,
// §4.3; design part 12, 2.9). Contacts may be created, updated and removed through their
// `account` (`reference`) or `accounts` (`multiReference`) field when the account is readable
// (`boolean` true). `create` and `update` test the new row after its link rows are written, in
// the same transaction; `update` and `remove` test the stored row first. A refusal leaves no row,
// no link row, no history row, no audit row and no event. On both storage settings.
import { ForbiddenError, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AccessPolicy, AccessRule, RecordStore } from '../../src/index.ts';
import { tableOf } from '../../src/store/get.ts';
import { systemPolicy } from '../../src/system.ts';
import {
  asOwner,
  byId,
  eq,
  errorOf,
  FALSE,
  f,
  other,
  rule,
  STORAGES,
  storeOf,
  typeIn,
  viaSchema,
} from './support.ts';

describe.each(STORAGES)('link rules on writes, %s storage', (storage) => {
  const schema = viaSchema();
  const contact = typeIn(schema, storage);
  const account = typeIn(schema, other(storage));
  let tenant: TestTenant;
  let db: TenantDb;
  let sys: RecordStore;
  let user: RecordStore;
  /** A1 is readable (`boolean` true), A2 is not. */
  let A1: string;
  let A2: string;

  const branches: AccessRule = {
    allow: true,
    when: FALSE,
    via: [{ field: f(contact, 'account') }, { field: f(contact, 'accounts') }],
  };
  const policy: AccessPolicy = {
    types: {
      [contact.id]: rule({
        read: { allow: true },
        create: branches,
        update: branches,
        delete: branches,
      }),
      [account.id]: rule({ read: { allow: true, when: eq(f(account, 'boolean'), true) } }),
    },
  };

  /** Everything a write leaves behind, counted in the tenant. */
  const trace = async () => {
    // The contact table in the tenant's own layout (`tableOf` names it inside a transaction).
    const table = await db.read(async () => tableOf(contact));
    return (
      await asOwner<Record<string, number>>(
        tenant,
        `select (select count(*) from tenant.audit_log)::int as audit,
          (select count(*) from tenant.outbox)::int as outbox,
          (select count(*) from tenant.record_versions)::int as versions,
          (select count(*) from tenant.record_links)::int as links,
          (select count(*) from ${table} where type_id = $1::uuid)::int as records`,
        [contact.id],
      )
    )[0];
  };
  /** The `to_record_id` of the link rows of `id`, sorted. */
  const linksOf = async (id: string) =>
    (
      await asOwner<{ to: string }>(
        tenant,
        'select to_record_id::text as "to" from tenant.record_links where from_record_id = $1::uuid',
        [id],
      )
    )
      .map((r) => r.to)
      .sort();
  /** `fn` is refused with `ForbiddenError` and leaves nothing behind. */
  const refusedCleanly = async (fn: () => Promise<unknown>) => {
    const before = await trace();
    expect(await errorOf(fn)).toBeInstanceOf(ForbiddenError);
    expect(await trace()).toEqual(before);
  };
  const newContact = async (values: Record<string, unknown>) =>
    sys.create(contact.id, { values: byId(contact, { text: 'Contact', ...values }) });

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    sys = storeOf(db, schema, systemPolicy());
    user = storeOf(db, schema, policy);
    A1 = (await sys.create(account.id, { values: byId(account, { text: 'A1', boolean: true }) }))
      .id;
    A2 = (await sys.create(account.id, { values: byId(account, { text: 'A2', boolean: false }) }))
      .id;
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('create through a readable account is allowed, through an unreadable one refused', async () => {
    const made = await user.create(contact.id, { values: byId(contact, { account: A1 }) });
    expect(made.values[f(contact, 'account')]).toBe(A1);
    const id = newId();
    await refusedCleanly(() =>
      user.create(contact.id, { id, values: byId(contact, { text: 'No', account: A2 }) }),
    );
    await refusedCleanly(() => user.create(contact.id, { values: byId(contact, { text: 'No' }) }));
    expect(await sys.get(contact.id, id)).toBeNull();
  });

  it('create sees the new multiReference value: its link rows are written before the test', async () => {
    const made = await user.create(contact.id, { values: byId(contact, { accounts: [A2, A1] }) });
    expect(await linksOf(made.id)).toEqual([A1, A2].sort());
    const id = newId();
    await refusedCleanly(() =>
      user.create(contact.id, { id, values: byId(contact, { accounts: [A2] }) }),
    );
    expect(await linksOf(id)).toEqual([]);
    expect(await sys.get(contact.id, id)).toBeNull();
  });

  it('update is refused on the stored row and on the new row (moving to an unreadable account)', async () => {
    // The stored row points at an unreadable account.
    const stored = await newContact({ account: A2 });
    await refusedCleanly(() =>
      user.update(contact.id, stored.id, {
        expectedVersion: 1,
        values: byId(contact, { account: A1 }),
      }),
    );
    expect((await sys.get(contact.id, stored.id))?.values[f(contact, 'account')]).toBe(A2);
    // The new row would point at an unreadable account.
    const moving = await newContact({ account: A1 });
    await refusedCleanly(() =>
      user.update(contact.id, moving.id, {
        expectedVersion: 1,
        values: byId(contact, { account: A2 }),
      }),
    );
    const kept = await sys.get(contact.id, moving.id);
    expect(kept?.values[f(contact, 'account')]).toBe(A1);
    expect(kept?.version).toBe(1);
    // An update that keeps a readable account is allowed.
    const moved = await user.update(contact.id, moving.id, {
      expectedVersion: 1,
      values: byId(contact, { text: 'Moved' }),
    });
    expect(moved.version).toBe(2);
  });

  it('update sees the new multiReference value: the old links do not let it through', async () => {
    const c = await newContact({ accounts: [A1] });
    // Tested against the old link rows, [A1] would let [A2] through.
    await refusedCleanly(() =>
      user.update(contact.id, c.id, {
        expectedVersion: 1,
        values: byId(contact, { accounts: [A2] }),
      }),
    );
    expect(await linksOf(c.id)).toEqual([A1]);
    expect((await sys.get(contact.id, c.id))?.values[f(contact, 'accounts')]).toEqual([A1]);
    const kept = await user.update(contact.id, c.id, {
      expectedVersion: 1,
      values: byId(contact, { accounts: [A2, A1] }),
    });
    expect(kept.version).toBe(2);
    expect(await linksOf(c.id)).toEqual([A1, A2].sort());
    // A stored row whose only account is unreadable is refused before anything is written.
    const out = await newContact({ accounts: [A2] });
    await refusedCleanly(() =>
      user.update(contact.id, out.id, {
        expectedVersion: 1,
        values: byId(contact, { accounts: [A1] }),
      }),
    );
    expect(await linksOf(out.id)).toEqual([A2]);
  });

  it('remove is judged on the stored row', async () => {
    const blocked = await newContact({ account: A2 });
    await refusedCleanly(() => user.remove(contact.id, blocked.id, { expectedVersion: 1 }));
    expect(await sys.get(contact.id, blocked.id)).not.toBeNull();
    const many = await newContact({ accounts: [A2] });
    await refusedCleanly(() => user.remove(contact.id, many.id, { expectedVersion: 1 }));
    const gone = await newContact({ accounts: [A2, A1] });
    await user.remove(contact.id, gone.id, { expectedVersion: 1 });
    expect(await sys.get(contact.id, gone.id)).toBeNull();
    const plain = await newContact({ account: A1 });
    await user.remove(contact.id, plain.id, { expectedVersion: 1 });
    expect(await sys.get(contact.id, plain.id)).toBeNull();
  });

  it('a malformed via or 21 branches refuse every write', async () => {
    const c = await newContact({ account: A1 });
    const broken = (via: unknown): AccessPolicy => ({
      types: {
        ...policy.types,
        [contact.id]: rule({
          read: { allow: true },
          create: { allow: true, when: { v: 1, root: { op: 'and', args: [] } }, via } as AccessRule,
          update: { allow: true, via } as AccessRule,
          delete: { allow: true, via } as AccessRule,
        }),
      },
    });
    const many = Array.from({ length: 21 }, () => ({ field: f(contact, 'account') }));
    for (const via of [many, { field: f(contact, 'account') }, [{ field: 1 }]]) {
      const s = storeOf(db, schema, broken(via));
      await refusedCleanly(() => s.create(contact.id, { values: byId(contact, { account: A1 }) }));
      await refusedCleanly(() =>
        s.update(contact.id, c.id, { expectedVersion: 1, values: byId(contact, { text: 'X' }) }),
      );
      await refusedCleanly(() => s.remove(contact.id, c.id, { expectedVersion: 1 }));
    }
  });
});
