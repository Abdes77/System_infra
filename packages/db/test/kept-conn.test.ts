// The connection the tenant helpers of `@erp/db/testing` keep between two calls (`createTestTenant`,
// `purgeTenant`, `grantTenantFeature`): used again instead of opened again, closed soon after the
// last call and at once when a helper fails, so no test meets what an earlier one left. And the one
// `withConn` hands on in K1 (ERP_TEST_KEEP_CONNS), which must be as good as a new one.
import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import { readdirSync, readFileSync } from 'node:fs';
import type { Socket } from 'node:net';
import { join } from 'node:path';
import type { SqlRunner } from '@erp/db';
import {
  closeConnections,
  createTestTenant,
  pollUntil,
  purgeTenant,
  tenantDatabases,
  withConn,
  withTenantConn,
} from '@erp/db/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

describe('the connection the tenant helpers keep', () => {
  it('serves one call after another, and is closed soon after the last', async () => {
    // The helpers take their timer when they load: loaded beside a clock that stands still, the
    // keep time passes only where this test says so, however long a call waits beside the suite.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.resetModules();
    const helpers = await import('@erp/db/testing');
    const opened: Socket[] = [];
    const note = (message: unknown) => {
      opened.push((message as { socket: Socket }).socket);
    };
    subscribe('net.client.socket', note);
    try {
      for (let i = 0; i < 5; i++) {
        await helpers.purgeTenant((await helpers.createTestTenant()).tenantId);
      }
      expect(opened.some((socket) => socket.destroyed)).toBe(false);
    } finally {
      unsubscribe('net.client.socket', note);
      await vi.advanceTimersByTimeAsync(200);
      vi.useRealTimers();
    }
    // The migrator on the platform and on `main`, the admin on every tenant database.
    expect(opened.length).toBeLessThanOrEqual(2 + tenantDatabases().length);
    await pollUntil(() => opened.every((socket) => socket.destroyed));
  });

  it('ends with a call that fails: nothing of it stays, and the next call works', async () => {
    const first = await createTestTenant();
    await expect(createTestTenant({ subdomain: first.subdomain })).rejects.toMatchObject({
      code: '23505',
    });
    const next = await createTestTenant();
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query('select id::text as id from platform.tenants where subdomain = any($1::text[])', [
        [first.subdomain, next.subdomain],
      ]),
    );
    expect(rows.map((r) => r.id).sort()).toEqual([first.tenantId, next.tenantId].sort());
    for (const t of [first, next]) await purgeTenant(t.tenantId);
  });
});

describe('the connection withConn hands on in K1', () => {
  beforeEach(() => {
    vi.stubEnv('ERP_TEST_KEEP_CONNS', '1');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  const LOCK = '7120934411';
  const pidOf = async (c: SqlRunner) =>
    Number((await c.query('select pg_backend_pid() as pid'))[0]?.pid);
  /** All of a session a caller can leave behind, as the next caller finds it. */
  const stateOf = async (c: SqlRunner) => {
    const [row] = await c.query(
      `select current_user::text as who, session_user::text as session,
              current_setting('app.tenant_id', true) as tenant,
              current_setting('erp.document_write', true) as document_write,
              current_setting('statement_timeout') as timeout, current_setting('search_path') as path,
              current_setting('row_security') as row_security,
              now() = statement_timestamp() as no_transaction,
              to_regclass('pg_temp.kept_left') is null as no_table,
              (select count(*)::int from pg_cursors where is_holdable) as cursors,
              (select count(*)::int from pg_prepared_statements) as prepared,
              (select count(*)::int from pg_listening_channels()) as channels,
              (select count(*)::int from pg_locks
                where pid = pg_backend_pid() and locktype = 'advisory') as locks,
              (select count(*)::int from pg_stat_xact_user_tables
                where n_tup_ins + n_tup_upd + n_tup_del > 0) as written`,
    );
    return row;
  };

  it('is the same one, and holds nothing of the call before', async () => {
    vi.stubEnv('ERP_TEST_KEEP_CONNS', '');
    const asNew = await withConn('migrator', 'platform', stateOf);
    expect(asNew).toMatchObject({ no_transaction: true, no_table: true, prepared: 0, locks: 0 });
    vi.stubEnv('ERP_TEST_KEEP_CONNS', '1');
    const first = await withConn('migrator', 'platform', async (c) => {
      await c.query(`set statement_timeout = '7s'`);
      await c.query('set search_path = platform');
      await c.query('set row_security = off');
      await c.query('create temporary table kept_left (n int)');
      await c.query('insert into kept_left values (1)');
      await c.query('prepare kept_statement as select 1');
      await c.query('listen kept_channel');
      await c.query('declare kept_cursor cursor with hold for select 1');
      await c.query('select pg_advisory_lock($1::int8)', [LOCK]);
      const left = await stateOf(c);
      expect(left).toMatchObject({ timeout: '7s', no_table: false, locks: 1, cursors: 1 });
      expect(left).toMatchObject({ prepared: 1, channels: 1, row_security: 'off' });
      // And a transaction nobody ends.
      await c.query('begin');
      await c.query('insert into platform.features (key) values ($1)', ['zz.kept_left']);
      return pidOf(c);
    });
    const [next, state, rows] = await withConn('migrator', 'platform', async (c) => [
      await pidOf(c),
      await stateOf(c),
      await c.query(`select key from platform.features where key = 'zz.kept_left'`),
    ]);
    expect(next).toBe(first);
    expect(state).toEqual(asNew);
    expect(rows).toEqual([]);
  });

  it.each([
    ['app.tenant_id', 'the session', false],
    ['app.tenant_id', 'a transaction', true],
    ['erp.document_write', 'a transaction', true],
  ])(
    '%s once set for %s: the next caller finds it missing, not empty',
    async (name, _for, local) => {
      const first = await withConn('client', 'tenant', async (c) => {
        await c.query('begin');
        await c.query('select set_config($1, $2, $3)', [name, 'left', local]);
        await c.query('commit');
        return pidOf(c);
      });
      for (let i = 0; i < 4; i += 1) {
        const [pid, state] = await withConn('client', 'tenant', async (c) => [
          await pidOf(c),
          await stateOf(c),
        ]);
        expect(pid).not.toBe(first);
        expect(state).toMatchObject({ tenant: null, document_write: null });
      }
    },
  );

  it('withTenantConn takes one another tenant was set on, and sets its own first', async () => {
    const [a, b] = ['7c1d0e52-0000-7000-8000-00000000000a', '7c1d0e52-0000-7000-8000-00000000000b'];
    const seen = async (c: SqlRunner) => ({
      pid: await pidOf(c),
      tenant: (await stateOf(c))?.tenant,
    });
    const first = await withTenantConn('migrator', 'tenant', a, seen);
    const second = await withTenantConn('migrator', 'tenant', b, seen);
    expect([first.tenant, second.tenant]).toEqual([a, b]);
    expect(second.pid).toBe(first.pid);
    expect((await withConn('migrator', 'tenant', seen)).pid).not.toBe(first.pid);
  });

  it('one on which erp.document_write was set goes to nobody, nor one of a tenant of another role', async () => {
    const tenant = '7c1d0e52-0000-7000-8000-00000000000a';
    const first = await withTenantConn('migrator', 'tenant', tenant, async (c) => {
      await c.query(`select set_config('erp.document_write', 'on', true)`);
      return pidOf(c);
    });
    const next = await withTenantConn('migrator', 'tenant', tenant, async (c) => [
      await pidOf(c),
      (await stateOf(c))?.document_write,
    ]);
    expect(next[0]).not.toBe(first);
    expect(next[1]).toBeNull();
    const client = await withTenantConn('client', 'tenant', tenant, pidOf);
    expect(await withTenantConn('client', 'tenant', tenant, pidOf)).not.toBe(client);
  });

  it('the settings the migrations name are the two that are asked between two calls', () => {
    const dir = join(import.meta.dirname, '..', 'migrations');
    const named = new Set<string>();
    for (const file of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
      if (!file.endsWith('.sql')) continue;
      const text = readFileSync(join(dir, file), 'utf8');
      for (const [, name] of text.matchAll(/(?:current_setting|set_config)\(\s*'(\w+\.\w+)'/g))
        named.add(name as string);
    }
    expect([...named].sort()).toEqual(['app.tenant_id', 'erp.document_write']);
  });

  it('every call has a session of its own when the variable is not set', async () => {
    vi.stubEnv('ERP_TEST_KEEP_CONNS', '');
    const pids = [
      await withConn('client', 'platform', pidOf),
      await withConn('client', 'platform', pidOf),
    ];
    expect(pids[0]).not.toBe(pids[1]);
  });

  it('takes back a role the call before took', async () => {
    const first = await withConn('migrator', 'platform', async (c) => {
      const [row] = await c.query(
        `select r.rolname::text as role from pg_roles r
          where pg_has_role(current_user, r.oid, 'set') and r.rolname <> current_user limit 1`,
      );
      // Without a role to take, `set role none` still says who the session is.
      await c.query(row ? `set role "${String(row.role)}"` : 'set role none');
      return pidOf(c);
    });
    const [pid, state] = await withConn('migrator', 'platform', async (c) => [
      await pidOf(c),
      await stateOf(c),
    ]);
    expect(pid).toBe(first);
    expect(state).toMatchObject({ who: 'erp_migrator', session: 'erp_migrator' });
  });

  it('two calls at once have one each', async () => {
    const pids = await withConn('client', 'platform', async (a) => [
      await pidOf(a),
      await withConn('client', 'platform', pidOf),
    ]);
    expect(pids[0]).not.toBe(pids[1]);
  });

  it('is closed when the call failed, and when it left a statement running', async () => {
    const pids: number[] = [];
    await expect(
      withConn('client', 'tenant', async (c) => {
        pids.push(await pidOf(c));
        await c.query('select 1 / 0');
      }),
    ).rejects.toThrow('division by zero');
    let running: Promise<unknown> | undefined;
    await withConn('client', 'tenant', async (c) => {
      pids.push(await pidOf(c));
      running = c.query('select pg_sleep(0.05)');
    });
    await running;
    pids.push(await withConn('client', 'tenant', pidOf));
    expect(new Set(pids).size).toBe(3);
  });

  it('cannot be used by a call that has ended', async () => {
    const late = await withConn('client', 'platform', async (c) => c);
    await expect(late.query('select 1')).rejects.toThrow('used after its call had ended');
  });
});
