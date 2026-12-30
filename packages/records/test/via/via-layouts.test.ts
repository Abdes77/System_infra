// Link-rule branches on both record layouts (review of the T12C merge of main; design part 12,
// 2.9; design part-02 2.15; docs/contracts/permissions.md §3.2). Since the merge a branch names
// its target's table when its SQL is built, inside the transaction that runs it, and a branch
// built outside a tenant transaction names a placeholder. This suite pins, for one `legacy` and
// one `split` tenant in the same run: the branch names that tenant's own table (by name, not
// through `tableOf`), it still binds the tenant and the target type and applies the target's read
// rule, a reference to another tenant's readable record admits nothing, and the text built
// outside a transaction differs only by the placeholder, which fails as soon as it is run.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { setRecordStorage } from '@erp/db/storage';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AccessPolicy, AccessRule, RecordTypeDef, SchemaView } from '../../src/index.ts';
import { compileRule } from '../../src/store/condition.ts';
import { tableOf } from '../../src/store/get.ts';
import { systemPolicy } from '../../src/system.ts';
import { insertRawRecord } from '../../src/testing.ts';
import {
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
  USER,
  viaSchema,
} from './support.ts';

type Layout = 'legacy' | 'split';
const LAYOUTS: readonly Layout[] = ['legacy', 'split'];
/** What a branch built outside a tenant transaction names (condition.ts). */
const PLACEHOLDER = '"no tenant transaction"';

/** The table a layout keeps the rows of `type` in, written out. */
const expectedTable = (type: RecordTypeDef, layout: Layout): string => {
  if (type.storage !== 'json') return `tenant."${type.table}"`;
  return layout === 'split' ? 'tenant.records_v2' : 'tenant.records';
};

describe.each(STORAGES)('link-rule branches on both record layouts, %s storage', (storage) => {
  const schema = viaSchema();
  const contact = typeIn(schema, storage);
  const account = typeIn(schema, other(storage));
  const openAccounts: AccessRule = { allow: true, when: eq(f(account, 'boolean'), true) };
  const through: AccessRule = { allow: true, when: FALSE, via: [{ field: f(contact, 'account') }] };
  const policy: AccessPolicy = {
    types: { [contact.id]: rule({ read: through }), [account.id]: rule({ read: openAccounts }) },
  };
  const ctxOf = (db: TenantDb) => ({
    db,
    schema,
    policy,
    actor: { userId: USER, staffId: null, requestId: 'test.via' },
    now: () => new Date(0),
  });
  const textOf = (values: Record<string, unknown>) => values[f(contact, 'text')];

  const tenants: TestTenant[] = [];
  const pinned = {} as Record<Layout, { db: TenantDb; ids: Record<string, string> }>;

  beforeAll(async () => {
    // Another tenant with a readable account: a contact pointing at it must stay unreadable.
    // The two layouts of the shared record table are the subject.
    const stranger = await createTestTenant({ placement: 'shared' });
    tenants.push(stranger);
    const strangerDb = getTenantDb(stranger.tenantId);
    const foreign = await storeOf(strangerDb, schema, systemPolicy()).create(account.id, {
      values: byId(account, { text: 'S1', boolean: true }),
    });
    for (const layout of LAYOUTS) {
      const tenant = await createTestTenant({ placement: 'shared' });
      tenants.push(tenant);
      await setRecordStorage(tenant.tenantId, layout);
      const db = getTenantDb(tenant.tenantId);
      const sys = storeOf(db, schema, systemPolicy());
      const ids: Record<string, string> = {};
      ids.A1 = (
        await sys.create(account.id, { values: byId(account, { text: 'A1', boolean: true }) })
      ).id;
      ids.A2 = (
        await sys.create(account.id, { values: byId(account, { text: 'A2', boolean: false }) })
      ).id;
      ids.C1 = (
        await sys.create(contact.id, { values: byId(contact, { text: 'C1', account: ids.A1 }) })
      ).id;
      ids.C2 = (
        await sys.create(contact.id, { values: byId(contact, { text: 'C2', account: ids.A2 }) })
      ).id;
      // Written without the store, which would refuse a reference to a record it cannot find.
      ids.C3 = (
        await insertRawRecord(db, contact.id, byId(contact, { text: 'C3', account: foreign.id }), {
          schema,
        })
      ).id;
      pinned[layout] = { db, ids };
    }
  });
  afterAll(async () => {
    for (const tenant of tenants) await purgeTenant(tenant.tenantId);
  });

  it.each(LAYOUTS)(
    '%s: the branch names the layout table, the tenant and the type',
    async (layout) => {
      const { db } = pinned[layout];
      const got = await db.read(async (tx) => {
        const params: unknown[] = [];
        const sql = compileRule(ctxOf(db), contact, through)?.condition?.(params);
        return { records: tx.storage.records, sql, params };
      });
      expect(got.records).toBe(layout);
      expect(got.sql).toContain(
        `select r.id from ${expectedTable(account, layout)} r where r.tenant_id = $`,
      );
      expect(got.sql).not.toContain(PLACEHOLDER);
      expect(got.params).toContain(db.tenantId);
      expect(got.params).toContain(account.id);
    },
  );

  it.each(LAYOUTS)(
    '%s: reads admit only contacts of readable accounts of the tenant',
    async (layout) => {
      const { db, ids } = pinned[layout];
      const store = storeOf(db, schema, policy);
      const page = await store.list({ typeId: contact.id });
      expect(page.rows.map((r) => textOf(r.values))).toEqual(['C1']);
      expect((await store.get(contact.id, ids.C1 as string))?.id).toBe(ids.C1);
      expect(await store.get(contact.id, ids.C2 as string)).toBeNull();
      // The account C3 points at is readable, but in another tenant.
      expect(await store.get(contact.id, ids.C3 as string)).toBeNull();
      const totals = await store.totals({ typeId: contact.id, measures: [{ fn: 'count' }] });
      expect(totals.groups.map((g) => g.values)).toEqual([[1]]);
    },
  );

  it.each(LAYOUTS)(
    '%s: text built outside a transaction differs only by the placeholder, which fails when run',
    async (layout) => {
      const { db } = pinned[layout];
      // Outside a transaction the rule compiles as inside: the branch is not dropped.
      const compiled = compileRule(ctxOf(db), contact, through);
      expect(compiled?.condition).toBeTypeOf('function');
      const outside: unknown[] = [contact.id];
      const outsideSql = compiled?.condition?.(outside) as string;
      expect(outsideSql).toContain(`select r.id from ${PLACEHOLDER} r where r.tenant_id = $`);

      const inside = await db.read(async () => {
        const params: unknown[] = [contact.id];
        const sql = compileRule(ctxOf(db), contact, through)?.condition?.(params) as string;
        return { sql, params, table: tableOf(account), own: tableOf(contact) };
      });
      expect(inside.table).toBe(expectedTable(account, layout));
      expect(outsideSql.replaceAll(PLACEHOLDER, inside.table)).toBe(inside.sql);
      expect(outside).toEqual(inside.params);

      // Run by mistake, the placeholder text is refused by the database: no row is returned.
      const run = await errorOf(() =>
        db.read((tx) =>
          tx.query(
            `select r.id from ${inside.own} r where r.type_id = $1::uuid and ${outsideSql}`,
            outside,
          ),
        ),
      );
      expect(run).toBeInstanceOf(Error);
      expect(String((run as Error).message)).toContain('no tenant transaction');
      expect((run as { code?: unknown }).code).toBe('42P01');
    },
  );

  it('a typed target with a table name tableOf refuses makes the branch false, in and out of a transaction', async () => {
    const { db } = pinned.split;
    const broken: SchemaView = {
      types: schema.types.map((t) =>
        t.id === account.id ? { ...t, storage: 'table', table: 'Bad-Name' } : t,
      ),
    };
    const ctx = { ...ctxOf(db), schema: broken };
    const viaOnly = { allow: true, via: through.via } as AccessRule;
    const outside: unknown[] = [];
    expect(compileRule(ctx, contact, viaOnly)?.condition?.(outside)).toBe('false');
    const inside = await db.read(async () => {
      const params: unknown[] = [];
      return compileRule(ctx, contact, viaOnly)?.condition?.(params);
    });
    expect(inside).toBe('false');
  });
});
