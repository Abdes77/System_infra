// Private PostgreSQL 16 clusters (tools/standby/pg-local.mjs) against real servers: a migrated pair
// runs at once on two ports with `wal_level = logical`, every role with the attributes of design
// 2.3, a wrong password refused over TCP, the same migrations on both sides and every URL
// connecting; `kill()` makes connections fail and `restart()` brings the server back; `stop()`
// removes the folder, also after `kill()`; a folder whose owner process died with its server
// still running is stopped and removed by the next start, while a killed cluster of a live owner
// survives it. The shared cluster keeps running untouched and no cluster takes its port.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { beforeAll, describe, expect, it } from 'vitest';
import { psql, roles } from '../../db/lib.mjs';
import { pidAlive, ROLE_NAMES, STANDBY_TMP, startCluster } from '../pg-local.mjs';
import { CLUSTER_START_MS, usePair } from './support.ts';

const SHARED_PORT = 5432;
const CASE_MS = 120_000;
const pair = usePair();
let sharedStart = '';

beforeAll(() => {
  sharedStart = psql('select pg_postmaster_start_time()');
});

async function withSql<T>(url: string, run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = postgres(url, { max: 1, connect_timeout: 5, onnotice: () => {} });
  try {
    return await run(sql);
  } finally {
    await sql.end({ timeout: 1 });
  }
}

async function connects(url: string): Promise<boolean> {
  try {
    return await withSql(url, async (sql) => (await sql`select 1 as one`)[0]?.one === 1);
  } catch {
    return false;
  }
}

function postgresUid(): number {
  return Number(spawnSync('id', ['-u', 'postgres'], { encoding: 'utf8' }).stdout);
}

describe('a migrated pair', () => {
  it('runs two clusters at once on different ports, neither the shared one', () => {
    const { a, b } = pair();
    expect(a.port).not.toBe(b.port);
    for (const port of [a.port, b.port]) expect(port).not.toBe(SHARED_PORT);
    for (const c of [a, b]) {
      expect(c.dir.startsWith(`${STANDBY_TMP}/`)).toBe(true);
      expect(c.dir).toContain('.tmp/standby/');
      expect(existsSync(join(c.dir, 'data', 'PG_VERSION'))).toBe(true);
      const data = statSync(join(c.dir, 'data'));
      expect(data.mode & 0o777).toBe(0o700);
      // As root the server runs as the postgres user, which owns the data folder.
      const owner = process.getuid?.() === 0 ? postgresUid() : process.getuid?.();
      expect(data.uid).toBe(owner);
    }
  });

  it('has wal_level logical and the replication limits on both', async () => {
    for (const c of [pair().a, pair().b]) {
      const rows = await c.query(
        'postgres',
        `select name, setting from pg_settings
          where name in ('wal_level', 'max_replication_slots', 'max_wal_senders', 'listen_addresses')
          order by name`,
      );
      expect(Object.fromEntries(rows.map((r) => [r.name, r.setting]))).toEqual({
        listen_addresses: '127.0.0.1',
        max_replication_slots: '10',
        max_wal_senders: '10',
        wal_level: 'logical',
      });
    }
  });

  it('creates every role with the attributes of design 2.3', async () => {
    const plain = { login: true, super: false, bypassrls: false, replication: false };
    const expected: Record<string, { attrs: typeof plain; member: string[] }> = {
      erp_migrator: { attrs: plain, member: ['pg_signal_backend'] },
      erp_client: { attrs: plain, member: [] },
      erp_admin: { attrs: plain, member: [] },
      erp_dispatch: { attrs: plain, member: [] },
      erp_finder_import: { attrs: plain, member: [] },
      erp_ops: { attrs: plain, member: [] },
      erp_replicator: {
        attrs: { ...plain, bypassrls: true, replication: true },
        member: ['pg_create_subscription', 'pg_monitor', 'pg_read_all_data', 'pg_write_all_data'],
      },
      erp_backup: { attrs: { ...plain, bypassrls: true }, member: ['pg_read_all_data'] },
    };
    for (const c of [pair().a, pair().b]) {
      const found = await c.query(
        'erp',
        `select rolname, rolcanlogin as login, rolsuper as super, rolbypassrls as bypassrls,
                rolreplication as replication, rolcreaterole, rolcreatedb
           from pg_roles where rolname like 'erp\\_%' order by rolname`,
      );
      expect(found.map((r) => r.rolname).sort()).toEqual(Object.keys(expected).sort());
      for (const r of found) {
        const want = expected[r.rolname];
        expect({
          login: r.login,
          super: r.super,
          bypassrls: r.bypassrls,
          replication: r.replication,
        }).toEqual(want?.attrs);
        expect([r.rolcreaterole, r.rolcreatedb]).toEqual([false, false]);
      }
      const members = await c.query(
        'erp',
        `select m.rolname as member, g.rolname as granted
           from pg_auth_members a
           join pg_roles m on m.oid = a.member
           join pg_roles g on g.oid = a.roleid
          where m.rolname like 'erp\\_%' and g.rolname like 'pg\\_%'
          order by 1, 2`,
      );
      for (const [role, want] of Object.entries(expected)) {
        expect(members.filter((m) => m.member === role).map((m) => m.granted)).toEqual(want.member);
      }
      const [db] = await c.query(
        'erp',
        `select pg_get_userbyid(datdba) as owner,
                has_database_privilege('erp_replicator', 'erp', 'CREATE') as replicator_create
           from pg_database where datname = 'erp'`,
      );
      expect(db).toEqual({ owner: 'erp_migrator', replicator_create: true });
    }
  });

  it('refuses a wrong password over TCP', async () => {
    const url = new URL(pair().a.url('erp', 'client'));
    url.password = 'not-the-password';
    const error = await withSql(url.toString(), (sql) => sql`select 1`).then(
      () => undefined,
      (e: { code?: string }) => e,
    );
    expect(error?.code).toBe('28P01');
    expect(await connects(pair().a.url('erp', 'client'))).toBe(true);
  });

  it('migrates both sides with migrate(): the same bookkeeping', async () => {
    const { a, b } = pair();
    const read = (c: typeof a) =>
      c.query('erp', 'select kind, name, checksum from meta.schema_migrations order by kind, name');
    const [onA, onB] = await Promise.all([read(a), read(b)]);
    expect(onA.length).toBeGreaterThan(0);
    expect(onA.some((r) => r.kind === 'platform')).toBe(true);
    expect(onA.some((r) => r.kind === 'tenant')).toBe(true);
    expect([...onB]).toEqual([...onA]);
  });

  it('connects with every url() on both sides, the local passwords for the setup roles', async () => {
    const { a, b } = pair();
    for (const c of [a, b]) {
      for (const [role, name] of Object.entries(ROLE_NAMES)) {
        const url = c.url('erp', role);
        expect(new URL(url).host).toBe(`127.0.0.1:${c.port}`);
        if (name in roles) {
          expect(decodeURIComponent(new URL(url).password)).toBe(roles[name as keyof typeof roles]);
        }
        const [row] = await withSql(url, (sql) => sql`select current_user as who`);
        expect(row?.who).toBe(name);
      }
    }
  });

  it('gives the variables of each side and of the standby', () => {
    const { a, b, primaryEnv, standbyEnv, standbyVars } = pair();
    for (const [env, c] of [
      [primaryEnv, a],
      [standbyEnv, b],
    ] as const) {
      expect(Object.keys(env).sort()).toEqual(
        ['ADMIN', 'CLIENT', 'MIGRATOR', 'OPS'].flatMap((p) => [
          `${p}_PLATFORM_DATABASE_URL`,
          `${p}_TENANT_DATABASE_URL`,
        ]),
      );
      expect(env.MIGRATOR_TENANT_DATABASE_URL).toBe(c.url('erp', 'migrator'));
      expect(env.CLIENT_PLATFORM_DATABASE_URL).toBe(c.url('erp', 'client'));
      expect(env.ADMIN_TENANT_DATABASE_URL).toBe(c.url('erp', 'admin'));
    }
    expect(standbyVars).toEqual({
      STANDBY_URLS: `main=${b.url('erp', 'migrator')}`,
      STANDBY_REPLICATOR_URLS: `main=${b.url('erp', 'replicator')}`,
      STANDBY_SOURCE_URLS: `main=${a.url('erp', 'replicator')}`,
    });
  });
});

describe('kill, restart, stop and the sweep', () => {
  it(
    'kill() fails connections, a later start leaves the killed cluster of a live owner, restart() brings it back',
    async () => {
      const c = await startCluster();
      const url = c.url('postgres', 'migrator');
      expect(await connects(url)).toBe(true);
      await c.kill();
      expect(await connects(url)).toBe(false);
      expect(existsSync(c.dir)).toBe(true);

      const d = await startCluster();
      expect(d.port).not.toBe(SHARED_PORT);
      expect(existsSync(c.dir)).toBe(true);

      const port = c.port;
      await c.restart();
      expect(c.port).toBe(port);
      expect(await connects(url)).toBe(true);

      await d.stop();
      expect(existsSync(d.dir)).toBe(false);
      await d.stop();

      await c.kill();
      await c.stop();
      expect(existsSync(c.dir)).toBe(false);
      await c.stop();
    },
    CASE_MS,
  );

  it(
    'stops and removes a cluster whose owner process died with its server running',
    async () => {
      const module = fileURLToPath(new URL('../pg-local.mjs', import.meta.url));
      // The owner ends by SIGKILL: no exit handler runs, its server keeps running.
      const code = `
        import { startCluster } from ${JSON.stringify(module)};
        const c = await startCluster();
        process.stdout.write(JSON.stringify({ dir: c.dir, port: c.port }) + '\\n', () =>
          process.kill(process.pid, 'SIGKILL'));
      `;
      const child = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
        encoding: 'utf8',
        timeout: CLUSTER_START_MS,
      });
      expect(child.signal, child.stderr).toBe('SIGKILL');
      const orphan = JSON.parse(child.stdout.trim()) as { dir: string; port: number };
      const pid = Number(
        readFileSync(join(orphan.dir, 'data', 'postmaster.pid'), 'utf8').split('\n')[0],
      );
      const orphanUrl = `postgres://erp_client:${roles.erp_client}@127.0.0.1:${orphan.port}/postgres`;
      expect(pidAlive(pid)).toBe(true);
      expect(await connects(orphanUrl)).toBe(true);

      const next = await startCluster();
      try {
        expect(existsSync(orphan.dir)).toBe(false);
        expect(pidAlive(pid)).toBe(false);
        expect(await connects(orphanUrl)).toBe(false);
      } finally {
        await next.stop();
      }
    },
    CASE_MS,
  );

  it('left the shared cluster running as it was', () => {
    expect(psql('select pg_postmaster_start_time()')).toBe(sharedStart);
  });
});
