// The Calendly routes of scheduling (TSCHS03b, docs/design/part-37.md 3 and 5):
// `platform.schedule_hook_routes` with its three functions of platform migration 3722, called as
// erp_client. A route key is held by one tenant and one connection, only that tenant releases
// it, and `find` answers the tenant and connection id alone. The table's checks refuse a bad kind
// or key. Built on the route cases of `inbox-tables.test.ts`.
import { describe, expect, it } from 'vitest';
import { type DbRole, PlatformApiError } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { createTestTenant, newTenantId, withConn } from '../src/testing.ts';

const CHECK = '23514';
const RUN = newId().replaceAll('-', '').slice(-10);
const NAMES = ['schedule_route_claim', 'schedule_route_find', 'schedule_route_release'];
const pa = (role: DbRole = 'client') => platformApi(role);
const sql = (text: string, params: unknown[] = [], role: DbRole = 'migrator') =>
  withConn(role, 'platform', (c) => c.query(text, params));
/** The PlatformApiError code a call fails with, the SQLSTATE of another error, or 'resolved'. */
const failure = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'resolved',
    (e: unknown) =>
      e instanceof PlatformApiError ? e.code : String((e as { code?: unknown }).code ?? e),
  );
let seq = 0;
const key = (label: string): string => `${label}-${RUN}-${++seq}`;
/** Every route row of one tenant, as text, to prove nothing changed. */
const routesOf = async (tenantId: string): Promise<string[]> =>
  (
    await sql(
      `select x::text as r from platform.schedule_hook_routes x
        where x.tenant_id = $1::uuid order by 1`,
      [tenantId],
    )
  ).map((r) => String(r.r));

describe('the schedule route functions, as erp_client', () => {
  it('are security definer with pg_temp last, granted to erp_client and erp_admin by name only', async () => {
    const rows = await sql(
      `select p.proname::text as name, p.prosecdef as definer,
              pg_get_userbyid(p.proowner)::text as owner,
              array_to_string(p.proconfig, ';') as config,
              has_function_privilege('erp_client', p.oid, 'EXECUTE') as client,
              has_function_privilege('erp_admin', p.oid, 'EXECUTE') as admin,
              coalesce((select bool_or(a.grantee = 0) from aclexplode(p.proacl) a), false)
                as public
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api' and p.proname like 'schedule\\_route%' order by 1`,
    );
    expect(rows.map((r) => r.name)).toEqual(NAMES);
    for (const r of rows) {
      expect(r, String(r.name)).toMatchObject({
        definer: true,
        owner: 'erp_migrator',
        config: 'search_path=pg_catalog, platform, pg_temp',
        client: true,
        admin: true,
        public: false,
      });
    }
  });

  it('erp_client gets 42501 on platform.schedule_hook_routes for every verb', async () => {
    const t = await createTestTenant();
    for (const text of [
      'select 1 from platform.schedule_hook_routes',
      `insert into platform.schedule_hook_routes (kind, external_id, tenant_id, connection_id)
       values ('test', 'x', '${t.tenantId}', '${newId()}')`,
      'update platform.schedule_hook_routes set connection_id = connection_id',
      'delete from platform.schedule_hook_routes',
    ]) {
      expect(await failure(sql(text, [], 'client')), text).toBe('42501');
    }
  });

  it('claim, a repeated claim, ROUTE_TAKEN for another tenant or connection, and find', async () => {
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    const [connA, connB] = [newId(), newId()];
    const id = key('calendly');
    await pa().schedule_route_claim(a.tenantId, 'calendly', id, connA);
    // The same tenant and connection again: nothing changes.
    const held = await routesOf(a.tenantId);
    await pa().schedule_route_claim(a.tenantId, 'calendly', id, connA);
    expect(await routesOf(a.tenantId)).toEqual(held);
    expect(held).toHaveLength(1);

    // Another tenant cannot take it, not even naming A's connection, nor another connection of A.
    expect(await failure(pa().schedule_route_claim(b.tenantId, 'calendly', id, connB))).toBe(
      'ROUTE_TAKEN',
    );
    expect(await failure(pa().schedule_route_claim(b.tenantId, 'calendly', id, connA))).toBe(
      'ROUTE_TAKEN',
    );
    expect(await failure(pa().schedule_route_claim(a.tenantId, 'calendly', id, newId()))).toBe(
      'ROUTE_TAKEN',
    );
    expect(await routesOf(a.tenantId)).toEqual(held);
    expect(await routesOf(b.tenantId)).toEqual([]);

    // The same key under another kind is another route; find answers the pair and nothing else.
    await pa().schedule_route_claim(b.tenantId, 'other', id, connB);
    expect(await pa().schedule_route_find('calendly', id)).toEqual({
      tenantId: a.tenantId,
      connectionId: connA,
    });
    expect(await pa().schedule_route_find('other', id)).toEqual({
      tenantId: b.tenantId,
      connectionId: connB,
    });
    expect(await pa().schedule_route_find('test', id)).toBeNull();
    expect(await pa().schedule_route_find('calendly', key('unknown'))).toBeNull();
    const [found] = await sql('select * from platform_api.schedule_route_find($1, $2)', [
      'calendly',
      id,
    ]);
    expect(Object.keys(found ?? {}).sort()).toEqual(['connection_id', 'tenant_id']);
  });

  it('release deletes only the tenant’s own route', async () => {
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    const [mine, theirs] = [key('mine'), key('theirs')];
    const conn = newId();
    await pa().schedule_route_claim(a.tenantId, 'calendly', mine, conn);
    await pa().schedule_route_claim(b.tenantId, 'calendly', theirs, newId());
    const [beforeA, beforeB] = [await routesOf(a.tenantId), await routesOf(b.tenantId)];

    // B's id with A's key, A's id with B's key, a wrong kind, an unknown key.
    expect(await pa().schedule_route_release(b.tenantId, 'calendly', mine)).toBe(false);
    expect(await pa().schedule_route_release(a.tenantId, 'calendly', theirs)).toBe(false);
    expect(await pa().schedule_route_release(a.tenantId, 'other', mine)).toBe(false);
    expect(await pa().schedule_route_release(a.tenantId, 'calendly', key('none'))).toBe(false);
    expect(await routesOf(a.tenantId)).toEqual(beforeA);
    expect(await routesOf(b.tenantId)).toEqual(beforeB);

    expect(await pa().schedule_route_release(a.tenantId, 'calendly', mine)).toBe(true);
    expect(await pa().schedule_route_release(a.tenantId, 'calendly', mine)).toBe(false);
    expect(await pa().schedule_route_find('calendly', mine)).toBeNull();
    expect(await routesOf(b.tenantId)).toEqual(beforeB);
    // Released, the key is free for another tenant.
    await pa().schedule_route_claim(b.tenantId, 'calendly', mine, conn);
    expect(await pa().schedule_route_find('calendly', mine)).toEqual({
      tenantId: b.tenantId,
      connectionId: conn,
    });
  });

  it('TENANT_NOT_FOUND for an unknown or closed tenant; the table refuses a bad kind or key', async () => {
    const a = await createTestTenant();
    expect(
      await failure(pa().schedule_route_claim(newTenantId(), 'calendly', key('x'), newId())),
    ).toBe('TENANT_NOT_FOUND');
    const closed = await createTestTenant({ status: 'closed' });
    expect(
      await failure(pa().schedule_route_claim(closed.tenantId, 'calendly', key('c'), newId())),
    ).toBe('TENANT_NOT_FOUND');
    expect(await routesOf(closed.tenantId)).toEqual([]);
    for (const [kind, external] of [
      ['Calendly', key('k')],
      ['', key('k')],
      ['calendly', ''],
      ['calendly', 'e'.repeat(321)],
    ] as const) {
      expect(
        await failure(pa().schedule_route_claim(a.tenantId, kind, external, newId())),
        `${kind}/${external.length}`,
      ).toBe(CHECK);
    }
    expect(
      await failure(pa().schedule_route_claim(a.tenantId, 'calendly', null as never, newId())),
    ).toBe('23502');
    expect(await routesOf(a.tenantId)).toEqual([]);
  });

  it('a claim that meets an open claim of another tenant waits for it, then is ROUTE_TAKEN', async () => {
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    const id = key('contest');
    let second: Promise<string> | undefined;
    await withConn('client', 'platform', async (c) => {
      await c.query('begin');
      await c.query('select platform_api.schedule_route_claim($1::uuid, $2, $3, $4::uuid)', [
        a.tenantId,
        'calendly',
        id,
        newId(),
      ]);
      second = failure(pa().schedule_route_claim(b.tenantId, 'calendly', id, newId()));
      // Long enough for the second call to reach the database before the first commits.
      await new Promise((done) => setTimeout(done, 300));
      await c.query('commit');
    });
    expect(await second).toBe('ROUTE_TAKEN');
    expect((await pa().schedule_route_find('calendly', id))?.tenantId).toBe(a.tenantId);
    expect(await routesOf(b.tenantId)).toEqual([]);
  });
});
