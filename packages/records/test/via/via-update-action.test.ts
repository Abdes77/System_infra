// A link rule that asks whether the caller may update the linked record (chain F repair F3;
// docs/contracts/records.md §3.4, permissions.md §3.2, §4.2, §4.3). A branch
// `{ field, action: 'update' }` holds on a contact only when its account is one the caller may read
// and update under the same policy. Accounts: `mine` is readable and updatable, `theirs` readable
// only, `unread` would pass the update condition but is not readable (so it never counts), and
// `gone` is removed. Reading, creating, changing, moving and removing a contact are each judged by
// it; a branch without `action`, and one with `read`, mean what a branch always meant. An action
// the store does not know never allows. On both storage settings.
import { ForbiddenError, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AccessBranch, AccessPolicy, AccessRule, RecordStore } from '../../src/index.ts';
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

describe.each(STORAGES)('link rules that ask for update, %s storage', (storage) => {
  const schema = viaSchema();
  const contact = typeIn(schema, storage);
  const account = typeIn(schema, other(storage));
  let tenant: TestTenant;
  let db: TenantDb;
  let sys: RecordStore;
  let mine: string;
  let theirs: string;
  let unread: string;
  let gone: string;

  const one = f(contact, 'account');
  const many = f(contact, 'accounts');
  /** A rule that allows through `branches` alone. */
  const through = (...branches: AccessBranch[]): AccessRule => ({
    allow: true,
    when: FALSE,
    via: branches,
  });
  const UPDATE = through({ field: one, action: 'update' });
  /** Accounts: read where `boolean` is true, update where `text` is `mine`. */
  const accounts = rule({
    read: { allow: true, when: eq(f(account, 'boolean'), true) },
    update: { allow: true, when: eq(f(account, 'text'), 'mine') },
  });
  /** Contacts are read freely and written by `write`; `over` replaces rules of either type. */
  const policyOf = (
    write: AccessRule,
    over: { contact?: Partial<AccessPolicy['types'][string]>; account?: typeof accounts } = {},
  ): AccessPolicy => ({
    types: {
      [contact.id]: rule({
        read: { allow: true },
        create: write,
        update: write,
        delete: write,
        ...over.contact,
      }),
      [account.id]: over.account ?? accounts,
    },
  });
  const user = (policy: AccessPolicy): RecordStore => storeOf(db, schema, policy);

  /** Everything a write leaves behind, counted in the tenant. */
  const trace = async () => {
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
  /** `fn` is refused with `ForbiddenError` and leaves nothing behind. */
  const refusedCleanly = async (fn: () => Promise<unknown>) => {
    const before = await trace();
    expect(await errorOf(fn)).toBeInstanceOf(ForbiddenError);
    expect(await trace()).toEqual(before);
  };
  const newContact = async (text: string, values: Record<string, unknown>) =>
    sys.create(contact.id, { values: byId(contact, { text, ...values }) });
  const accountOf = async (id: string) =>
    (await sys.get(contact.id, id))?.values[one] as string | undefined;
  /** The texts of the contacts named `<prefix>…` that `store` lists, sorted. */
  const listed = async (store: RecordStore, prefix: string): Promise<string[]> => {
    const page = await store.list({ typeId: contact.id, limit: 100 });
    return page.rows
      .map((r) => String(r.values[f(contact, 'text')]))
      .filter((t) => t.startsWith(prefix))
      .sort();
  };

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    sys = storeOf(db, schema, systemPolicy());
    const make = async (text: string, boolean: boolean) =>
      (await sys.create(account.id, { values: byId(account, { text, boolean }) })).id;
    mine = await make('mine', true);
    theirs = await make('theirs', true);
    unread = await make('mine', false);
    gone = await make('mine', true);
    await newContact('read on mine', { account: mine });
    await newContact('read on theirs', { account: theirs });
    await newContact('read on unread', { account: unread });
    await newContact('read on gone', { account: gone });
    await newContact('read on none', {});
    await newContact('read many mine', { accounts: [theirs, mine] });
    await newContact('read many theirs', { accounts: [theirs, unread] });
    await sys.remove(account.id, gone, { expectedVersion: 1 });
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('reading: only the contacts whose account the caller may read and update', async () => {
    const reading = (...branches: AccessBranch[]) =>
      user(policyOf(UPDATE, { contact: { read: through(...branches) } }));
    const narrow = reading({ field: one, action: 'update' });
    expect(await listed(narrow, 'read ')).toEqual(['read on mine']);
    expect(await listed(reading({ field: many, action: 'update' }), 'read ')).toEqual([
      'read many mine',
    ]);
    // `get`, `getMany` and `totals` agree with `list`.
    const all = await sys.list({ typeId: contact.id, limit: 100 });
    const idOf = (text: string) =>
      all.rows.find((r) => r.values[f(contact, 'text')] === text)?.id as string;
    expect(await narrow.get(contact.id, idOf('read on mine'))).not.toBeNull();
    for (const text of ['read on theirs', 'read on unread', 'read on gone', 'read on none']) {
      expect(await narrow.get(contact.id, idOf(text))).toBeNull();
    }
    const got = await narrow.getMany(
      contact.id,
      all.rows.map((r) => r.id),
    );
    expect(got.map((r) => r.values[f(contact, 'text')])).toEqual(['read on mine']);
    const totals = await narrow.totals({ typeId: contact.id, measures: [{ fn: 'count' }] });
    expect(totals.groups.map((g) => g.values)).toEqual([[1]]);
    // A branch without `action`, and one with `read`, mean what a branch always meant.
    const wide = ['read on mine', 'read on theirs'];
    expect(await listed(reading({ field: one }), 'read ')).toEqual(wide);
    expect(await listed(reading({ field: one, action: 'read' }), 'read ')).toEqual(wide);
    expect(await listed(reading({ field: many }), 'read ')).toEqual([
      'read many mine',
      'read many theirs',
    ]);
  });

  it('create: only on an account the caller may update', async () => {
    const store = user(policyOf(UPDATE));
    const made = await store.create(contact.id, { values: byId(contact, { account: mine }) });
    expect(made.values[one]).toBe(mine);
    for (const target of [theirs, unread, gone]) {
      const id = newId();
      await refusedCleanly(() =>
        store.create(contact.id, { id, values: byId(contact, { text: 'No', account: target }) }),
      );
      expect(await sys.get(contact.id, id)).toBeNull();
    }
    await refusedCleanly(() => store.create(contact.id, { values: byId(contact, { text: 'No' }) }));
    // The same rule without `action` lets the readable account through, as it always did.
    const wide = user(policyOf(through({ field: one })));
    expect(
      (await wide.create(contact.id, { values: byId(contact, { account: theirs }) })).values[one],
    ).toBe(theirs);
    await refusedCleanly(() =>
      wide.create(contact.id, { values: byId(contact, { text: 'No', account: unread }) }),
    );
  });

  it('update: refused on a stored row whose account the caller may not update', async () => {
    const store = user(policyOf(UPDATE));
    for (const target of [theirs, unread]) {
      const stored = await newContact('stored', { account: target });
      await refusedCleanly(() =>
        store.update(contact.id, stored.id, {
          expectedVersion: 1,
          values: byId(contact, { text: 'changed' }),
        }),
      );
      // Nor may it be taken away to an account of the caller's.
      await refusedCleanly(() =>
        store.update(contact.id, stored.id, {
          expectedVersion: 1,
          values: byId(contact, { account: mine }),
        }),
      );
      expect(await accountOf(stored.id)).toBe(target);
    }
    const own = await newContact('own', { account: mine });
    const changed = await store.update(contact.id, own.id, {
      expectedVersion: 1,
      values: byId(contact, { text: 'changed' }),
    });
    expect(changed.version).toBe(2);
  });

  it('a contact is not moved to an account the caller may not update', async () => {
    const store = user(policyOf(UPDATE));
    const moving = await newContact('moving', { account: mine });
    for (const target of [theirs, unread, gone, null]) {
      await refusedCleanly(() =>
        store.update(contact.id, moving.id, {
          expectedVersion: 1,
          values: byId(contact, { account: target }),
        }),
      );
      expect(await accountOf(moving.id)).toBe(mine);
    }
    // The role's own condition and the link hold together (design part 12, 2.10).
    const owned = user(
      policyOf(through({ field: one, action: 'update', when: eq(f(contact, 'text'), 'moving') })),
    );
    const kept = await owned.update(contact.id, moving.id, {
      expectedVersion: 1,
      values: byId(contact, { boolean: true }),
    });
    expect(kept.version).toBe(2);
    await refusedCleanly(() =>
      owned.update(contact.id, moving.id, {
        expectedVersion: 2,
        values: byId(contact, { text: 'renamed' }),
      }),
    );
  });

  it('remove: judged on the stored row', async () => {
    const store = user(policyOf(UPDATE));
    for (const target of [theirs, unread]) {
      const blocked = await newContact('blocked', { account: target });
      await refusedCleanly(() => store.remove(contact.id, blocked.id, { expectedVersion: 1 }));
      expect(await sys.get(contact.id, blocked.id)).not.toBeNull();
    }
    const own = await newContact('own', { account: mine });
    await store.remove(contact.id, own.id, { expectedVersion: 1 });
    expect(await sys.get(contact.id, own.id)).toBeNull();
  });

  it('a multiReference field: one of its accounts must be one the caller may update', async () => {
    const store = user(policyOf(through({ field: many, action: 'update' })));
    const made = await store.create(contact.id, {
      values: byId(contact, { accounts: [theirs, mine] }),
    });
    await refusedCleanly(() =>
      store.create(contact.id, { values: byId(contact, { text: 'No', accounts: [theirs] }) }),
    );
    // Dropping the one account the caller may update is refused on the new row.
    await refusedCleanly(() =>
      store.update(contact.id, made.id, {
        expectedVersion: 1,
        values: byId(contact, { accounts: [theirs, unread] }),
      }),
    );
    expect((await sys.get(contact.id, made.id))?.values[many]).toEqual([theirs, mine]);
  });

  it('the account’s update rule decides: absent, conditional by link only, or unconditional', async () => {
    const stored = await newContact('stored', { account: mine });
    const refusedAll = async (store: RecordStore) => {
      await refusedCleanly(() =>
        store.create(contact.id, { values: byId(contact, { text: 'No', account: mine }) }),
      );
      await refusedCleanly(() =>
        store.update(contact.id, stored.id, {
          expectedVersion: 1,
          values: byId(contact, { text: 'X' }),
        }),
      );
      await refusedCleanly(() => store.remove(contact.id, stored.id, { expectedVersion: 1 }));
    };
    // No update right on accounts at all.
    await refusedAll(user(policyOf(UPDATE, { account: rule({ read: accounts.read }) })));
    // An update rule that allows through its own links only: one step, so it admits nothing.
    const linked = { allow: true, via: [{ field: f(account, 'account') }] } as AccessRule;
    await refusedAll(user(policyOf(UPDATE, { account: rule({ ...accounts, update: linked }) })));
    const viaOnly: AccessRule = {
      allow: true,
      when: FALSE,
      via: [{ field: f(account, 'account') }],
    };
    await refusedAll(user(policyOf(UPDATE, { account: rule({ ...accounts, update: viaOnly }) })));
    // An update condition that does not compile admits nothing.
    const broken = { allow: true, when: eq(newId(), 'x') } as AccessRule;
    await refusedAll(user(policyOf(UPDATE, { account: rule({ ...accounts, update: broken }) })));
    // An unconditional update rule: every readable account counts, the unreadable one still not.
    const open = user(
      policyOf(UPDATE, { account: rule({ ...accounts, update: { allow: true } }) }),
    );
    const made = await open.create(contact.id, { values: byId(contact, { account: theirs }) });
    expect(made.values[one]).toBe(theirs);
    await refusedCleanly(() =>
      open.create(contact.id, { values: byId(contact, { text: 'No', account: unread }) }),
    );
  });

  it('an action the store does not know never allows, for reading and for writing', async () => {
    const stored = await newContact('stored', { account: mine });
    for (const action of ['delete', 'create', 'export', '', 'Update', null, 1]) {
      const bad = through({ field: one, action } as unknown as AccessBranch);
      // Beside a branch that would allow, and with a condition that holds: still refused.
      const mixed = {
        allow: true,
        when: { v: 1, root: { op: 'and', args: [] } },
        via: [{ field: one }, { field: one, action }],
      } as unknown as AccessRule;
      for (const write of [bad, mixed]) {
        const store = user(policyOf(write));
        await refusedCleanly(() =>
          store.create(contact.id, { values: byId(contact, { text: 'No', account: mine }) }),
        );
        await refusedCleanly(() =>
          store.update(contact.id, stored.id, {
            expectedVersion: 1,
            values: byId(contact, { text: 'X' }),
          }),
        );
        await refusedCleanly(() => store.remove(contact.id, stored.id, { expectedVersion: 1 }));
        const reader = user(policyOf(UPDATE, { contact: { read: write } }));
        expect(await errorOf(() => reader.list({ typeId: contact.id, limit: 10 }))).toBeInstanceOf(
          ForbiddenError,
        );
        expect(await errorOf(() => reader.get(contact.id, stored.id))).toBeInstanceOf(
          ForbiddenError,
        );
        expect(await reader.getMany(contact.id, [stored.id])).toEqual([]);
      }
    }
  });
});
