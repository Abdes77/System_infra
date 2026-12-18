// Named actions on the store (step T12DS03b; docs/contracts/records.md §6.2, §6.16,
// docs/contracts/permissions.md §3.11; design part 12, 2.14). `allows` answers the four actions
// and `export`, on the type and on one record; `list` with `action: 'export'` holds the records on
// which `read` and `export` both hold, in the SQL, so pages and cursors follow. An absent `export`
// is `read`, `{ allow: false }` removes it, and an export rule wider than `read` is bounded by it.
// The suite runs on both storage settings (the contact of one, the account of the other).
import { ForbiddenError, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  type AccessRule,
  NotFoundError,
  type RecordRow,
  type TypePolicy,
} from '../../src/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { insertRawRecord } from '../../src/testing.ts';
import {
  byId,
  eq,
  errorOf,
  FALSE,
  f,
  NONE,
  other,
  rule,
  STORAGES,
  storeOf,
  typeIn,
  viaSchema,
} from '../via/support.ts';

const ALLOW: AccessRule = { allow: true };

describe.each(STORAGES)('named actions on the store, %s storage', (storage) => {
  const schema = viaSchema();
  const contact = typeIn(schema, storage);
  const account = typeIn(schema, other(storage));
  let tenant: TestTenant;
  let db: TenantDb;
  /** Record ids by their `text`. */
  const ids: Record<string, string> = {};
  const id = (text: string) => ids[text] as string;

  const num = (op: 'lte' | 'gte', n: number) =>
    ({
      v: 1,
      root: { op, left: { field: f(contact, 'number') }, right: { value: n } },
    }) as AccessRule['when'];
  const when = (w: AccessRule['when']): AccessRule => ({ allow: true, when: w });
  /** Accounts with `boolean` true are readable. */
  const openAccounts: AccessRule = { allow: true, when: eq(f(account, 'boolean'), true) };
  const policy = (contactRule: Partial<TypePolicy>): AccessPolicy => ({
    types: {
      [contact.id]: rule(contactRule),
      [account.id]: rule({ read: openAccounts }),
    },
  });
  const store = (p: AccessPolicy) => storeOf(db, schema, p);
  const textOf = (row: RecordRow) => row.values[f(contact, 'text')] as string;

  /** Every page of a list of contacts by text, `limit` rows a page. */
  const pages = async (p: AccessPolicy, action?: string, limit = 2) => {
    const out: { texts: string[]; next: boolean }[] = [];
    let cursor: string | undefined;
    do {
      const page = await store(p).list({
        typeId: contact.id,
        sort: [{ field: f(contact, 'text'), dir: 'asc' }],
        limit,
        ...(action ? { action } : {}),
        ...(cursor ? { cursor } : {}),
      });
      out.push({ texts: page.rows.map(textOf), next: page.nextCursor !== null });
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    return out;
  };
  const listed = async (p: AccessPolicy, action?: string) =>
    (await pages(p, action)).flatMap((page) => page.texts);
  /** The contacts among C1 to C6 and the deleted C9 on which `allows(action, id)` is true. */
  const allowedOn = async (p: AccessPolicy, action: string) => {
    const out: string[] = [];
    for (const t of ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C9']) {
      if (await store(p).allows(contact.id, action, id(t))) out.push(t);
    }
    return out;
  };

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    const sys = storeOf(db, schema, systemPolicy());
    for (const [text, open] of [
      ['A1', true],
      ['A2', false],
    ] as const) {
      ids[text] = (
        await sys.create(account.id, { values: byId(account, { text, boolean: open }) })
      ).id;
    }
    const links: Record<string, Record<string, unknown>> = {
      C1: { account: id('A1') },
      C2: { account: id('A2') },
      C3: { account: id('A1') },
      C4: { accounts: [id('A2'), id('A1')] },
      C5: {},
      C6: { account: id('A1') },
    };
    for (const [n, text] of ['C1', 'C2', 'C3', 'C4', 'C5', 'C6'].entries()) {
      const values = { text, number: n + 1, boolean: true, ...links[text] };
      ids[text] = (await sys.create(contact.id, { values: byId(contact, values) })).id;
    }
    // C9 would be readable and exportable by its values, but it is deleted.
    ids.C9 = (
      await insertRawRecord(db, contact.id, byId(contact, { text: 'C9', number: 1 }), {
        schema,
        deletedAt: new Date().toISOString(),
      })
    ).id;
  }, 60_000);

  afterAll(async () => {
    if (tenant) await purgeTenant(tenant.tenantId);
  });

  it('answers the four actions and an absent export (= read) on the type and on each record', async () => {
    const p = policy({
      read: when(num('lte', 4)),
      create: ALLOW,
      update: when(eq(f(contact, 'text'), 'C2')),
    });
    const s = store(p);
    const onType = async (action: string) => s.allows(contact.id, action);
    expect(await onType('read')).toBe(true);
    expect(await onType('create')).toBe(true);
    expect(await onType('update')).toBe(true);
    expect(await onType('delete')).toBe(false);
    expect(await onType('export')).toBe(true);
    expect(await onType('approve')).toBe(false);
    expect(await onType('Not a key')).toBe(false);

    expect(await allowedOn(p, 'read')).toEqual(['C1', 'C2', 'C3', 'C4']);
    expect(await allowedOn(p, 'export')).toEqual(['C1', 'C2', 'C3', 'C4']);
    expect(await allowedOn(p, 'create')).toEqual(['C1', 'C2', 'C3', 'C4']);
    expect(await allowedOn(p, 'update')).toEqual(['C2']);
    expect(await allowedOn(p, 'delete')).toEqual([]);
    // An id that is no UUID, or names no record of the type, is refused without an error.
    expect(await s.allows(contact.id, 'export', 'not-an-id')).toBe(false);
    expect(await s.allows(contact.id, 'export', id('A1'))).toBe(false);
    expect(await errorOf(() => s.allows(newId(), 'read'))).toBeInstanceOf(NotFoundError);

    // Without `export`, the export list is the read list, page for page.
    expect(await pages(p, 'export')).toEqual(await pages(p));
    expect(await errorOf(() => s.list({ typeId: contact.id, action: 'approve' }))).toBeInstanceOf(
      ForbiddenError,
    );
    // Under the system policy everything that is read is exported.
    expect(await store(systemPolicy()).allows(contact.id, 'export')).toBe(true);
    expect(await allowedOn(systemPolicy(), 'export')).toEqual(['C1', 'C2', 'C3', 'C4', 'C5', 'C6']);
  });

  it('refuses everything with `export: { allow: false }`, the read staying as it was', async () => {
    const p = policy({ read: ALLOW, actions: { export: NONE } });
    expect(await store(p).allows(contact.id, 'export')).toBe(false);
    expect(await allowedOn(p, 'export')).toEqual([]);
    expect(await allowedOn(p, 'read')).toEqual(['C1', 'C2', 'C3', 'C4', 'C5', 'C6']);
    expect(
      await errorOf(() => store(p).list({ typeId: contact.id, action: 'export' })),
    ).toBeInstanceOf(ForbiddenError);
    expect(await listed(p)).toEqual(['C1', 'C2', 'C3', 'C4', 'C5', 'C6']);
    // A type the caller may not read exports nothing, whatever its export rule says.
    const unread = policy({ read: NONE, actions: { export: ALLOW } });
    expect(await store(unread).allows(contact.id, 'export')).toBe(false);
    expect(await allowedOn(unread, 'export')).toEqual([]);
  });

  it('lists and answers only the records under a narrower export condition, paging correctly', async () => {
    const p = policy({ read: when(num('lte', 4)), actions: { export: when(num('gte', 3)) } });
    expect(await store(p).allows(contact.id, 'export')).toBe(true);
    expect(await allowedOn(p, 'export')).toEqual(['C3', 'C4']);
    expect(await pages(p, 'export', 1)).toEqual([
      { texts: ['C3'], next: true },
      { texts: ['C4'], next: false },
    ]);
    expect(await listed(p)).toEqual(['C1', 'C2', 'C3', 'C4']);
  });

  it('bounds an export condition wider than read by read', async () => {
    for (const exportRule of [ALLOW, when(num('lte', 5))]) {
      const p = policy({ read: when(num('lte', 2)), actions: { export: exportRule } });
      expect(await allowedOn(p, 'export')).toEqual(['C1', 'C2']);
      expect(await listed(p, 'export')).toEqual(['C1', 'C2']);
    }
  });

  it('follows the link-rule branches of an export rule and of the read rule', async () => {
    // Exported: the contacts whose account (or one of whose accounts) the caller reads (A1).
    const branches = { allow: true, when: FALSE, via: [{ field: f(contact, 'account') }] };
    const p = policy({
      read: ALLOW,
      actions: {
        export: { ...branches, via: [...branches.via, { field: f(contact, 'accounts') }] },
      },
    });
    expect(await allowedOn(p, 'export')).toEqual(['C1', 'C3', 'C4', 'C6']);
    expect(await listed(p, 'export')).toEqual(['C1', 'C3', 'C4', 'C6']);
    // Read through a branch, exported by a condition: both hold.
    const q = policy({ read: branches, actions: { export: when(num('gte', 3)) } });
    expect(await allowedOn(q, 'read')).toEqual(['C1', 'C3', 'C6']);
    expect(await allowedOn(q, 'export')).toEqual(['C3', 'C6']);
    expect(await listed(q, 'export')).toEqual(['C3', 'C6']);
    // Read through a branch, no `export` rule: the export is that read, record for record.
    const r = policy({ read: branches });
    expect(await allowedOn(r, 'export')).toEqual(['C1', 'C3', 'C6']);
    expect(await listed(r, 'export')).toEqual(['C1', 'C3', 'C6']);
    expect(await pages(r, 'export')).toEqual(await pages(r));
  });

  it('keeps hidden fields out of an export list', async () => {
    const hidden = f(contact, 'boolean');
    const p = policy({ read: ALLOW, hidden: [hidden] });
    const page = await store(p).list({ typeId: contact.id, action: 'export', limit: 10 });
    expect(page.rows.map(textOf).sort()).toEqual(['C1', 'C2', 'C3', 'C4', 'C5', 'C6']);
    for (const row of page.rows) expect(Object.hasOwn(row.values, hidden)).toBe(false);
  });

  it("refuses a read list's cursor on an export list, and the other way round", async () => {
    const p = policy({ read: ALLOW, actions: { export: when(num('gte', 2)) } });
    const query = {
      typeId: contact.id,
      sort: [{ field: f(contact, 'text'), dir: 'asc' as const }],
      limit: 1,
    };
    const read = await store(p).list(query);
    const exported = await store(p).list({ ...query, action: 'export' });
    expect(read.rows.map(textOf)).toEqual(['C1']);
    expect(exported.rows.map(textOf)).toEqual(['C2']);
    const invalid = { issues: [{ path: 'cursor', code: 'invalid_cursor' }] };
    expect(
      await errorOf(() =>
        store(p).list({ ...query, action: 'export', cursor: read.nextCursor as string }),
      ),
    ).toMatchObject(invalid);
    expect(
      await errorOf(() => store(p).list({ ...query, cursor: exported.nextCursor as string })),
    ).toMatchObject(invalid);
    // `action: 'read'` is the read list: its cursor is the read list's.
    const next = await store(p).list({
      ...query,
      action: 'read',
      cursor: read.nextCursor as string,
    });
    expect(next.rows.map(textOf)).toEqual(['C2']);
  });
});
