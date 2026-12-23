// The tables of the assistant (TAS8S02, docs/design/part-46.md section 3): `tenant.assistant_settings`
// of tenant migration 4600, written as erp_client inside a tenant context, and
// `platform.assistant_switch` of platform migration 4601 with `platform_api.assistant_mode()`. The
// switch is one row that every test of the run shares: whatever changes it here is rolled back.
import postgres from 'postgres';
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../src/contract.ts';
import { commandEnv, loadDbEnv } from '../src/env.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { LOCAL_SUPERUSER, newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, DENIED, insertSql, inTenant } from './contract/support.ts';

const CHECK = '23514';
const UNIQUE = '23505';
const NOT_NULL = '23502';
const MODES = ['on', 'ask_always', 'read_only', 'off'];

const setTenant = (c: SqlRunner, tenantId: string) =>
  c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
/** Runs a writing statement in a savepoint: the number of rows it touched, or the SQLSTATE. */
const attempt = (c: SqlRunner, text: string, params: readonly unknown[] = []) =>
  countOrCode(c, `with w as (${text} returning 1) select count(*)::int as n from w`, params);
const insertSettings = (c: SqlRunner, tenantId: string, userId: string) => {
  const { text, params } = insertSql('assistant_settings', {
    tenant_id: tenantId,
    user_id: userId,
  });
  return attempt(c, text, params);
};

describe('tenant.assistant_settings', () => {
  it('a row with only its key asks before saving and does not speak', async () => {
    const [tenant, user] = [newTenantId(), newId()];
    for (const { id, target } of tenantDatabases()) {
      const rows = await inTenant('client', target, tenant, async (c) => {
        await insertSettings(c, tenant, user);
        return c.query(
          `select tenant_id, user_id, ask_before_saving, speak_answers, updated_at = now() as stamped
             from tenant.assistant_settings`,
        );
      });
      expect(rows, id).toEqual([
        {
          tenant_id: tenant,
          user_id: user,
          ask_before_saving: true,
          speak_answers: false,
          stamped: true,
        },
      ]);
    }
  });

  it('refuses a second row of one user in one tenant, not another user’s or another tenant’s', async () => {
    const [a, b, user] = [newTenantId(), newTenantId(), newId()];
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, a, async (c) => {
        const own = [
          await insertSettings(c, a, user),
          await insertSettings(c, a, user),
          await insertSettings(c, a, newId()),
        ];
        await setTenant(c, b);
        return [...own, await insertSettings(c, b, user)];
      });
      expect(got, id).toEqual([1, UNIQUE, 1, 1]);
    }
  });

  it('another tenant’s context reads and changes nothing, nor does a session without a tenant', async () => {
    const [a, b, user] = [newTenantId(), newTenantId(), newId()];
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, a, async (c) => {
        await insertSettings(c, a, user);
        const tried: Record<string, unknown> = {};
        for (const [who, tenantId] of [
          ['b', b],
          ['none', ''],
        ] as const) {
          await setTenant(c, tenantId);
          tried[who] = [
            await countOrCode(c, 'select count(*)::int as n from tenant.assistant_settings'),
            await attempt(c, 'update tenant.assistant_settings set ask_before_saving = false'),
            await attempt(c, 'delete from tenant.assistant_settings'),
            await insertSettings(c, a, newId()),
          ];
        }
        await setTenant(c, a);
        const left = await c.query(
          'select user_id, ask_before_saving from tenant.assistant_settings',
        );
        return { ...tried, left };
      });
      expect(got, id).toEqual({
        b: [0, 0, 0, DENIED],
        none: [0, 0, 0, DENIED],
        left: [{ user_id: user, ask_before_saving: true }],
      });
    }
  });

  it('has its primary key start with tenant_id, no foreign key, and is protected', async () => {
    for (const { id, target } of tenantDatabases()) {
      const [shape] = await withConn('migrator', target, (c) =>
        c.query(
          `select (select string_agg(a.attname::text, ',' order by k.n) from pg_index i
                     cross join unnest(i.indkey) with ordinality k(attnum, n)
                     join pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
                    where i.indrelid = c.oid and i.indisprimary) as key,
                  (select count(*)::int from pg_constraint o
                    where o.conrelid = c.oid and o.contype = 'f') as fks,
                  c.relrowsecurity as rls, c.relforcerowsecurity as forced
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'tenant' and c.relname = 'assistant_settings'`,
        ),
      );
      expect(shape, id).toEqual({ key: 'tenant_id,user_id', fks: 0, rls: true, forced: true });
    }
  });
});

/** Runs `fn` as `role` on the platform database in a transaction that is rolled back. */
const rolledBack = <T>(role: 'client' | 'admin', fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  withConn(role, 'platform', async (c) => {
    await c.query('begin');
    try {
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });

/**
 * What `assistant_mode()` answers erp_client after each of `changes`, all in one transaction that
 * is rolled back. No product role may both write the switch and act as erp_client, so the session
 * is the local superuser's, who becomes erp_client for the call alone.
 */
async function modesAsClient(changes: readonly string[]): Promise<unknown[]> {
  const url = new URL(loadDbEnv('migrator', commandEnv(undefined)).platformUrl);
  url.username = LOCAL_SUPERUSER.name;
  url.password = LOCAL_SUPERUSER.password;
  const sql = postgres(url.toString(), { max: 1, onnotice: () => {} });
  try {
    await sql.unsafe('begin');
    const out: unknown[] = [];
    for (const change of changes) {
      await sql.unsafe(change);
      await sql.unsafe('set local session authorization erp_client');
      const [row] = await sql.unsafe(
        'select current_user::text as who, platform_api.assistant_mode() as mode',
      );
      out.push({ ...row });
      await sql.unsafe('reset session authorization');
    }
    return out;
  } finally {
    // Closing the connection rolls the open transaction back.
    await sql.end({ timeout: 5 });
  }
}

describe('platform.assistant_switch', () => {
  it('refuses a second row, an unknown mode and a null mode; erp_admin updates the row', async () => {
    const got = await rolledBack('admin', async (c) => {
      const insert = 'insert into platform.assistant_switch (id, mode) values';
      const update = 'update platform.assistant_switch set mode =';
      const refused = {
        second: await attempt(c, `${insert} (2, 'on')`),
        sameId: await attempt(c, `${insert} (1, 'on')`),
        unknown: await attempt(c, `${update} 'paused'`),
        empty: await attempt(c, `${update} ''`),
        null: await attempt(c, `${update} null`),
      };
      const updated: (number | string)[] = [];
      for (const mode of MODES) updated.push(await attempt(c, `${update} '${mode}'`));
      const staff = await attempt(
        c,
        `${update} 'read_only', reason = 'a test', set_by = $1::uuid, set_at = now()`,
        [newId()],
      );
      return { refused, updated, staff };
    });
    expect(got).toEqual({
      refused: { second: CHECK, sameId: UNIQUE, unknown: CHECK, empty: CHECK, null: NOT_NULL },
      updated: [1, 1, 1, 1],
      staff: 1,
    });
  });

  it('a row with only its defaults has the id 1 and the mode on', async () => {
    const rows = await rolledBack('admin', async (c) => {
      await c.query('delete from platform.assistant_switch');
      await c.query('insert into platform.assistant_switch default values');
      return c.query('select * from platform.assistant_switch');
    });
    expect(rows).toEqual([{ id: 1, mode: 'on', reason: null, set_by: null, set_at: null }]);
  });

  it('erp_client cannot select, insert, update or delete it', async () => {
    const got = await rolledBack('client', async (c) => [
      await countOrCode(c, 'select count(*)::int as n from platform.assistant_switch'),
      // Without `returning`, which would ask for SELECT as well and hide a granted write.
      await countOrCode(c, `insert into platform.assistant_switch (id, mode) values (1, 'on')`),
      await countOrCode(c, `update platform.assistant_switch set mode = 'on'`),
      await countOrCode(c, 'delete from platform.assistant_switch'),
    ]);
    expect(got).toEqual([DENIED, DENIED, DENIED, DENIED]);
  });
});

describe('platform_api.assistant_mode', () => {
  it('gives erp_client each of the four modes, and off when the row is missing', async () => {
    const got = await modesAsClient([
      ...MODES.map((mode) => `update platform.assistant_switch set mode = '${mode}'`),
      `update platform.assistant_switch set mode = 'on'`,
      'delete from platform.assistant_switch',
    ]);
    expect(got).toEqual([...MODES, 'on', 'off'].map((mode) => ({ who: 'erp_client', mode })));
  });

  it('answers the client and the staff role through platformApi, and nobody else may run it', async () => {
    expect(MODES).toContain(await platformApi('client').assistant_mode());
    expect(MODES).toContain(await platformApi('admin').assistant_mode());
    const [held] = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select (select array_agg(r.rolname::text order by r.rolname) from pg_roles r
                  where r.rolname like 'erp\\_%' and r.oid <> p.proowner
                    and has_function_privilege(r.oid, p.oid, 'EXECUTE')) as may_run,
                exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0) as open
           from pg_proc p where p.oid = 'platform_api.assistant_mode()'::regprocedure`,
      ),
    );
    expect(held).toEqual({ may_run: ['erp_admin', 'erp_client'], open: false });
  });
});
