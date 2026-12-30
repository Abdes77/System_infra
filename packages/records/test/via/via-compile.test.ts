// The SQL of a compiled rule (step T12CS05 review; docs/contracts/permissions.md §3.2; design
// part 12, 2.9). The suites of this folder run under row security, which would hide a subquery
// that lost its own tenant condition, so the text is pinned here: a rule without `via` compiles
// to exactly what `compileCondition` gives for its `when`, and every branch subquery names the
// store's tenant, the target type and live rows, with every id and value a parameter. A branch
// names its target's table when its SQL is built, so the SQL is built inside a read transaction
// of a test tenant (the seam of design part-02 2.15: `tableOf` throws outside one).
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AccessPolicy, AccessRule } from '../../src/index.ts';
import { compileCondition, compileRule } from '../../src/store/condition.ts';
import { tableOf } from '../../src/store/get.ts';
import { testJsonColumn } from '../../src/testing.ts';
import { eq, f, other, rule, STORAGES, typeIn, USER, viaSchema } from './support.ts';

describe.each(STORAGES)('the SQL of a compiled rule, %s storage', (storage) => {
  const schema = viaSchema();
  const contact = typeIn(schema, storage);
  const account = typeIn(schema, other(storage));
  let tenant: TestTenant;
  let tenantId: string;
  const open = eq(f(account, 'boolean'), true);
  const policy: AccessPolicy = {
    types: { [account.id]: rule({ read: { allow: true, when: open } }) },
  };
  const ctx = {
    db: {} as TenantDb,
    schema,
    policy,
    actor: { userId: USER, staffId: null, requestId: 'test.via' },
    now: () => new Date(0),
  };
  beforeAll(async () => {
    tenant = await createTestTenant();
    tenantId = tenant.tenantId;
    ctx.db = getTenantDb(tenantId);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });
  /** `fn` run inside a read transaction of the test tenant, where `tableOf` names a table. */
  const inTx = <T>(fn: () => T): Promise<T> => ctx.db.read(async () => fn());
  /** The SQL and the parameters of `grant` over the contact type, after one earlier parameter. */
  const compiled = (grant: AccessRule) =>
    inTx(() => {
      const params: unknown[] = ['first'];
      const sql = compileRule(ctx, contact, grant)?.condition?.(params);
      return { sql, params };
    });
  /** The table of the account type in the test tenant's layout. */
  const accountTable = () => inTx(() => tableOf(account));
  /** The same for a bare condition of `type`, its parameters starting at `$first`. */
  const bare = (type: typeof contact, when: AccessRule['when'], first: number) =>
    inTx(() => {
      const params: unknown[] = Array.from({ length: first - 1 }, () => 'earlier');
      const sql = compileCondition(ctx, type, when)?.(params);
      return { sql, params: params.slice(first - 1) };
    });
  const mine = eq(f(contact, 'text'), 'mine');

  it('a rule without via is its when alone, as before; without when it has no condition', async () => {
    const plain = await bare(contact, mine, 2);
    expect(await compiled({ allow: true, when: mine })).toEqual({
      sql: plain.sql,
      params: ['first', ...plain.params],
    });
    expect(compileRule(ctx, contact, { allow: true })).toEqual({ condition: null });
    expect(compileRule(ctx, contact, { allow: false, when: mine })).toBeNull();
    expect(compileRule(ctx, contact, undefined)).toBeNull();
  });

  it('a reference branch is a subquery bound to the tenant, the target type and live rows', async () => {
    const field = f(contact, 'account');
    const column =
      storage === 'json'
        ? `(r.${testJsonColumn(contact.id)}->>'${field}')::uuid`
        : `(r.extra->>'${field}')::uuid`;
    const own = await bare(contact, mine, 2);
    const target = await bare(account, open, 5);
    const table = await accountTable();
    expect(await compiled({ allow: true, when: mine, via: [{ field }] })).toEqual({
      sql:
        `(${own.sql} or ((${column}) in (select r.id from ${table} r ` +
        `where r.tenant_id = $3::uuid and r.type_id = $4::uuid and r.deleted_at is null ` +
        `and ${target.sql})))`,
      params: ['first', ...own.params, tenantId, account.id, ...target.params],
    });
  });

  it('a multiReference branch goes through the link rows of the tenant and the same subquery', async () => {
    const field = f(contact, 'accounts');
    const own = await bare(contact, mine, 2);
    const target = await bare(account, open, 7);
    const table = await accountTable();
    expect(await compiled({ allow: true, when: mine, via: [{ field }] })).toEqual({
      sql:
        `(${own.sql} or (exists (select 1 from tenant.record_links l ` +
        `where l.tenant_id = $3::uuid and l.from_record_id = r.id and l.field_id = $4::uuid ` +
        `and l.to_record_id in (select r.id from ${table} r ` +
        `where r.tenant_id = $5::uuid and r.type_id = $6::uuid and r.deleted_at is null ` +
        `and ${target.sql}))))`,
      params: ['first', ...own.params, tenantId, field, tenantId, account.id, ...target.params],
    });
  });

  it('a rule with only false branches admits nothing, whatever the target allows', async () => {
    const field = f(contact, 'ghost');
    expect(await compiled({ allow: true, via: [{ field }] } as AccessRule)).toEqual({
      sql: 'false',
      params: ['first'],
    });
    expect(await compiled({ allow: true, via: [] } as AccessRule)).toEqual({
      sql: 'false',
      params: ['first'],
    });
  });
});
