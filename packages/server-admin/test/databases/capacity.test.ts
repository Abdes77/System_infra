// TS6CS11: the hourly look at the room of the tenant databases (autobuild/SPEC.md Q30.43), its
// call in the admin cron route and the alert `database_last_open`. The platform is a scratch
// database of this file (staff-roles/scratch.ts), so no `accepts_new` of the shared one changes.
// Every test uses database ids and a region of its own.
import { createServer, connect as netConnect, type Server, type Socket } from 'node:net';
import { authDb, credentialAad, parseKeyRing, sealSecret } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type { DrainOptions } from '@erp/jobs';
import { DRAIN_BUDGET_MS } from '@erp/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminApp, TICKS_RESERVE_MS } from '../../src/app.ts';
import {
  CAPACITY_CURSOR,
  type CapacityOptions,
  databaseCapacityTick,
} from '../../src/databases/capacity.ts';
import { DATABASE_LAST_OPEN_RULE } from '../../src/fleet/alert-rules.ts';
import { ADMIN_TEST_HOST } from '../../src/testing.ts';
import {
  createScratchPlatform,
  SCRATCH_TIMEOUT_MS,
  type ScratchPlatform,
} from '../staff-roles/scratch.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const drain = vi.hoisted(() => ({ run: null as ((o: unknown) => Promise<unknown>) | null }));
vi.mock('@erp/jobs', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/jobs')>();
  return {
    ...real,
    drainOnce: (o: DrainOptions) => (drain.run ? drain.run(o) : real.drainOnce(o)),
  };
});
const tickSpy = vi.hoisted(() => ({ calls: 0, stub: false }));
vi.mock('../../src/databases/capacity.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/databases/capacity.ts')>();
  return {
    ...real,
    databaseCapacityTick: async (o: CapacityOptions) => {
      tickSpy.calls++;
      // The app's own default must never look at the shared test platform from here.
      if (tickSpy.stub) return { measured: 0, failed: 0, skipped: 0, closed: 0 };
      return real.databaseCapacityTick(o);
    },
  };
});

const SIZE_SQL = 'select pg_database_size(current_database())';
const HOUR = 3_600_000;
const run = newId().replaceAll('-', '').slice(-8);
let scratch: ScratchPlatform;
let env: Record<string, string>;
let plan: string;
let n = 0;
let id: (name: string) => string;
let region: string;
let clock: number;
let reported: string[];
let lines: string[];
const open: { server: Server; sockets: Socket[] }[] = [];

beforeAll(async () => {
  scratch = createScratchPlatform('capacity');
  env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !/^postgres(ql)?:\/\//.test(value)) env[key] = value;
  }
  Object.assign(env, scratch.env);
  const [row] = await scratch.admin.query<{ key: string }>(
    'select key from platform.plans order by key limit 1',
  );
  if (row) plan = row.key;
  else {
    plan = 'capacity';
    await scratch.admin.query(
      `insert into platform.plans (key, name) values ($1, '{"en":"c"}'::jsonb)`,
      [plan],
    );
  }
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  for (const { server, sockets } of open) {
    for (const socket of sockets) socket.destroy();
    server.close();
  }
  scratch?.drop();
}, SCRATCH_TIMEOUT_MS);

beforeEach(async () => {
  n++;
  const tag = `c${run}${n}`;
  id = (name) => `${tag}${name}`;
  region = `r${tag}`;
  clock = Math.floor(Date.now() / HOUR) * HOUR + 1_000;
  reported = [];
  lines = [];
  for (const level of ['info', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => void lines.push(args.join(' ')));
  }
  // The rows of earlier tests leave the look: `preparing` is refused while a tenant is there (3012).
  await asOperator(`delete from platform.tenants where database_id like $1`, [`c${run}%`]);
  await asOperator(`update platform.databases set state = 'preparing'`);
  await setCursor('');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  drain.run = null;
  tickSpy.stub = false;
});

/** What only the operator's commands write: erp_admin brings no database into service (3012, 3013). */
const asOperator = (sql: string, params: unknown[] = []) =>
  authDb('migrator', scratch.env).query(sql, params);

const setCursor = (value: string) =>
  scratch.admin.query('select platform_api.job_cursor_set($1::text, $2::text)', [
    CAPACITY_CURSOR,
    value,
  ]);

interface Row {
  accepts_new: boolean;
  size_bytes: string | null;
  size_measured_at: Date | null;
}
const rowOf = async (databaseId: string): Promise<Row> =>
  (
    await scratch.admin.query<Row & Record<string, unknown>>(
      `select accepts_new, size_bytes, size_measured_at from platform.databases where id = $1`,
      [databaseId],
    )
  )[0] as Row;

/** A registry row; with `url` the environment names its admin connection. */
async function database(
  name: string,
  opts: {
    kind?: 'shared' | 'dedicated';
    maxTenants?: number;
    maxBytes?: number;
    tenants?: number;
    closedTenants?: number;
    url?: string | null;
    region?: string;
  } = {},
): Promise<string> {
  const databaseId = id(name);
  const where = opts.region ?? region;
  await asOperator(
    `insert into platform.databases (id, region, kind, max_tenants, max_bytes)
     values ($1, $2, $3, $4, $5::bigint)`,
    [databaseId, where, opts.kind ?? 'shared', opts.maxTenants ?? 100, opts.maxBytes ?? 1e12],
  );
  await addTenants(databaseId, opts.tenants ?? 0, 'active', where);
  await addTenants(databaseId, opts.closedTenants ?? 0, 'closed', where);
  if (opts.url !== null) {
    env[`ADMIN_TENANT_DATABASE_URL_${databaseId.toUpperCase()}`] = opts.url ?? scratch.urls.admin;
  }
  return databaseId;
}

async function addTenants(databaseId: string, count: number, status: string, where = region) {
  for (let i = 0; i < count; i++) {
    const tenantId = newId();
    await scratch.admin.query(
      `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
       values ($1::uuid, 'c', $2, $3, $4, $5, $6)`,
      [tenantId, `c-${tenantId.slice(-20)}`, status, where, databaseId, plan],
    );
  }
}

const options = (extra: Partial<CapacityOptions> = {}): CapacityOptions => ({
  env,
  deadline: clock + 10_000,
  now: () => new Date(clock),
  requestId: 'capacity-test',
  report: (error) => void reported.push((error as Error).message),
  ...extra,
});
const tick = (extra: Partial<CapacityOptions> = {}) => databaseCapacityTick(options(extra));
const recorded = (bytes = 1_000) => {
  const read: string[] = [];
  return {
    read,
    size: async (databaseId: string) => {
      read.push(databaseId);
      return bytes;
    },
  };
};
const fullLines = () =>
  lines
    .filter((l) => l.startsWith('db.capacity_full '))
    .map((l) => JSON.parse(l.slice('db.capacity_full '.length)));
const cursor = async () =>
  (
    await scratch.admin.query<{ c: string | null }>(
      'select platform_api.job_cursor_get($1::text) as c',
      [CAPACITY_CURSOR],
    )
  )[0]?.c ?? null;

/** A server on a port of its own that hands each connection to `on`. */
async function serve(on: (socket: Socket, sockets: Socket[]) => void): Promise<number> {
  const sockets: Socket[] = [];
  const server = createServer((socket) => {
    sockets.push(socket);
    socket.on('error', () => {});
    on(socket, sockets);
  });
  open.push({ server, sockets });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as { port: number }).port;
}
const through = (url: string, port: number): string => {
  const u = new URL(url);
  u.hostname = '127.0.0.1';
  u.port = String(port);
  return u.toString();
};

describe('the hourly capacity look', () => {
  it('capacity-writes: the size read from the database and its time stand in the row', async () => {
    const a = await database('a');
    const summary = await tick();
    expect(summary).toMatchObject({ measured: 1, failed: 0 });
    const row = await rowOf(a);
    expect(Number(row.size_bytes)).toBeGreaterThan(1_000_000);
    expect(row.size_measured_at?.getTime()).toBe(clock);
    expect(await cursor()).toBe(new Date(clock).toISOString().slice(0, 13));
    expect(reported).toEqual([]);
  });

  it('capacity-hourly: a second call in the hour reads nothing, the next hour reads again', async () => {
    const a = await database('a');
    const { read, size } = recorded();
    await tick({ size });
    clock += 60_000;
    await tick({ size });
    expect(read).toEqual([a]);
    clock += HOUR;
    await tick({ size });
    expect(read).toEqual([a, a]);
  });

  it('capacity-cut-off: with the deadline spent, two calls reach every database once', async () => {
    const a = await database('a');
    const b = await database('b');
    const { read, size } = recorded();
    await tick({ size, deadline: clock });
    expect(read).toEqual([a]);
    expect(await cursor()).toBe('');
    await tick({ size, deadline: clock });
    expect(read).toEqual([a, b]);
    expect(await cursor()).not.toBe('');
    await tick({ size, deadline: clock });
    expect(read).toEqual([a, b]);
  });

  it('capacity-asleep: a dedicated database untouched since its measure is not connected to; a touched one is', async () => {
    const never = await database('n', { kind: 'dedicated' });
    const asleep = await database('s', { kind: 'dedicated' });
    const old = await database('o', { kind: 'dedicated' });
    const touched = await database('t', { kind: 'dedicated' });
    await scratch.admin.query(
      `update platform.databases set size_measured_at = $1::timestamptz where id = any($2::text[])`,
      [new Date(clock - 2 * HOUR).toISOString(), [asleep, old, touched]],
    );
    const touch = (databaseId: string, at: number) =>
      scratch.admin.query(
        `update platform.databases set touched_at = $2::timestamptz where id = $1`,
        [databaseId, new Date(at).toISOString()],
      );
    await touch(old, clock - 3 * HOUR);
    await touch(touched, clock - HOUR);
    const { read, size } = recorded();
    await tick({ size });
    expect(read.sort()).toEqual([never, touched].sort());
  });

  it('capacity-full-tenants: 90 % of the tenants closes, one below does not, closed tenants do not count', async () => {
    const full = await database('f', { maxTenants: 10, tenants: 9 });
    const below = await database('b', { maxTenants: 10, tenants: 8, closedTenants: 3 });
    const summary = await tick({ size: recorded().size });
    expect(summary.closed).toBe(1);
    expect((await rowOf(full)).accepts_new).toBe(false);
    expect((await rowOf(below)).accepts_new).toBe(true);
    expect(fullLines()).toEqual([{ databaseId: full, reason: 'tenants', value: 9, limit: 10 }]);
    expect(reported).toEqual([]);
  });

  it('capacity-full-bytes: 90 % of the bytes closes, one byte below does not', async () => {
    const full = await database('f', { maxBytes: 1_000 });
    const below = await database('b', { maxBytes: 1_000 });
    await tick({ size: async (databaseId) => (databaseId === full ? 900 : 899) });
    expect((await rowOf(full)).accepts_new).toBe(false);
    expect((await rowOf(below)).accepts_new).toBe(true);
    expect(fullLines()).toEqual([{ databaseId: full, reason: 'bytes', value: 900, limit: 1_000 }]);
  });

  it('capacity-last-open: the only accepting shared database of a region stays open, with lastOpen and one report', async () => {
    const only = await database('a', { maxTenants: 1, tenants: 1 });
    await database('x', { region: `${region}other` });
    await tick({ size: recorded().size });
    expect((await rowOf(only)).accepts_new).toBe(true);
    const line = { databaseId: only, reason: 'tenants', value: 1, limit: 1, lastOpen: true };
    expect(fullLines()).toEqual([line]);
    expect(reported).toEqual([`db.capacity_full ${JSON.stringify(line)}`]);
  });

  it('capacity-last-open: two full ones looked at by two calls at the same time: one stays open', async () => {
    const a = await database('a', { maxTenants: 1, tenants: 1 });
    const b = await database('b', { maxTenants: 1, tenants: 1 });
    // Both calls have listed the databases before either judges one.
    let arrived = 0;
    let release = () => {};
    const together = new Promise<void>((resolve) => {
      release = resolve;
    });
    const size = async () => {
      if (++arrived === 4) release();
      await together;
      return 1;
    };
    await Promise.all([tick({ size }), tick({ size })]);
    expect([(await rowOf(a)).accepts_new, (await rowOf(b)).accepts_new].sort()).toEqual([
      false,
      true,
    ]);
    expect(fullLines().filter((l) => !l.lastOpen)).toHaveLength(1);
  });

  it('a sign-up that holds a row staff just closed and asks for the one the look holds is not ended: the look gives way and tries again', async () => {
    const a = await database('a', { maxTenants: 1, tenants: 1 });
    const b = await database('b');
    const waiting = (count: number) =>
      vi.waitFor(
        async () => {
          const [row] = await scratch.admin.query<{ n: number }>(
            `select count(*)::int as n from pg_stat_activity
              where datname = current_database() and wait_event_type = 'Lock'`,
          );
          expect(row?.n).toBe(count);
        },
        { timeout: 2_000, interval: 5 },
      );
    const tenantId = newId();
    let signUp: Promise<unknown> = Promise.resolve();
    let look: Promise<unknown> = Promise.resolve();
    // Staff close b; the sign-up waits for b, then the look holds a and waits for b too.
    await scratch.admin.transaction(async (tx) => {
      await tx.query(`update platform.databases set accepts_new = false where id = $1`, [b]);
      signUp = scratch.admin.query(
        `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
         values ($1::uuid, 'c', $2, 'active', $3, $4, $5)`,
        [tenantId, `c-${tenantId.slice(-20)}`, region, b, plan],
      );
      signUp.catch(() => {});
      await waiting(1);
      look = tick({
        size: async () => 1,
        list: async () => [
          { id: a, kind: 'shared', region, sizeMeasuredAt: null, touchedAt: null },
        ],
      });
      await waiting(2);
    });
    await signUp;
    await look;
    const [placed] = await scratch.admin.query<{ database_id: string }>(
      'select database_id from platform.tenants where id = $1::uuid',
      [tenantId],
    );
    expect(placed?.database_id).toBe(a);
    expect((await rowOf(a)).accepts_new).toBe(true);
    expect(fullLines()).toMatchObject([{ databaseId: a, lastOpen: true }]);
    expect(reported).toHaveLength(1);
  });

  it('alert-last-open: 90 % and alone gives one condition; a second accepting one, below 90 %, or closed give none', async () => {
    for (const [key, value] of Object.entries(scratch.env)) vi.stubEnv(key, value);
    const only = await database('a', { maxTenants: 10, maxBytes: 1_000, tenants: 9 });
    await database('x', { region: `${region}other` });
    const evaluate = () =>
      DATABASE_LAST_OPEN_RULE.evaluate({ now: new Date(clock), databaseIds: [only] });
    const set = (sql: string, databaseId = only) =>
      scratch.admin.query(`update platform.databases set ${sql} where id = $1`, [databaseId]);
    expect(await evaluate()).toEqual([
      {
        key: `database_last_open:${only}`,
        subjectId: only,
        params: { databaseId: only, reason: 'tenants', percent: 90 },
      },
    ]);
    await set('max_tenants = 100, size_bytes = 950');
    expect((await evaluate()).map((c) => c.params)).toEqual([
      { databaseId: only, reason: 'bytes', percent: 95 },
    ]);
    await set('size_bytes = 899');
    expect(await evaluate()).toEqual([]);
    await set('size_bytes = 900');
    const second = await database('b');
    expect(await evaluate()).toEqual([]);
    await set('accepts_new = false', second);
    expect(await evaluate()).toHaveLength(1);
    await set('accepts_new = false');
    expect(await evaluate()).toEqual([]);
  });

  it('capacity-never-opens: far below the limit a closed database stays closed', async () => {
    const closed = await database('a');
    await database('b');
    await scratch.admin.query(`update platform.databases set accepts_new = false where id = $1`, [
      closed,
    ]);
    await tick({ size: recorded(1).size });
    expect((await rowOf(closed)).accepts_new).toBe(false);
    expect((await rowOf(closed)).size_bytes).toBe('1');
  });

  it('capacity-dedicated: a full dedicated database is never closed', async () => {
    const own = await database('d', { kind: 'dedicated', maxTenants: 1, tenants: 1, maxBytes: 1 });
    await database('s');
    await tick({ size: recorded(10).size });
    expect((await rowOf(own)).accepts_new).toBe(true);
    expect(fullLines()).toEqual([]);
  });

  it('capacity-one-fails: a database that hangs first is reported once and the others are measured, the deadline spent in every call', async () => {
    const port = await serve(() => {});
    const hangs = await database('a', { url: through(scratch.urls.admin, port) });
    const b = await database('b');
    const c = await database('c');
    const call = () => tick({ deadline: clock, limitMs: 100 });
    expect(await call()).toMatchObject({ measured: 0, failed: 1 });
    expect(await call()).toMatchObject({ measured: 1, failed: 0 });
    expect(await call()).toMatchObject({ measured: 1, failed: 0 });
    expect((await rowOf(b)).size_measured_at).not.toBeNull();
    expect((await rowOf(c)).size_measured_at).not.toBeNull();
    expect((await rowOf(hangs)).size_measured_at).toBeNull();
    expect(reported).toEqual(['admin cron: databases.capacity failed']);
    expect(await cursor()).not.toBe('');
  });

  it('capacity-one-fails: a failed database comes after the untried ones and the call ends the hour', async () => {
    const a = await database('a');
    const b = await database('b');
    const read: string[] = [];
    const size = async (databaseId: string) => {
      read.push(databaseId);
      if (databaseId === a) throw new Error('broken');
      return 1;
    };
    await tick({ size, deadline: clock });
    await tick({ size, deadline: clock });
    expect(read).toEqual([a, b]);
    expect(await cursor()).not.toBe('');
    expect(reported).toHaveLength(1);
  });

  it('capacity-full-tenants: a shared database whose size read fails is still judged by its tenants, once in the hour', async () => {
    const full = await database('a', { maxTenants: 10, tenants: 9 });
    const last = await database('b', { maxTenants: 10, tenants: 9 });
    await database('c');
    const size = async (databaseId: string) => {
      if (databaseId === full || databaseId === last) throw new Error('broken');
      return 1;
    };
    await tick({ size, deadline: clock });
    expect((await rowOf(full)).accepts_new).toBe(false);
    expect((await rowOf(full)).size_measured_at).toBeNull();
    await scratch.admin.query(
      `update platform.databases set accepts_new = false where region = $1 and id <> $2`,
      [region, last],
    );
    await tick({ size, deadline: clock });
    await setCursor('');
    await tick({ size });
    await setCursor('');
    await tick({ size });
    expect(fullLines()).toMatchObject([
      { databaseId: full, reason: 'tenants' },
      { databaseId: last, reason: 'tenants', lastOpen: true },
    ]);
  });

  it('capacity-no-credential: three databases without an admin credential give one line and no report', async () => {
    const without = [
      await database('a', { url: null }),
      await database('b', { url: null }),
      await database('c', { url: null }),
    ];
    const d = await database('d');
    expect(await tick({ deadline: clock })).toMatchObject({ measured: 1, skipped: 3 });
    expect(lines.filter((l) => l.startsWith('db.capacity_skipped '))).toEqual([
      `db.capacity_skipped ${JSON.stringify({ ids: without })}`,
    ]);
    expect((await rowOf(d)).size_measured_at).not.toBeNull();
    expect(reported).toEqual([]);
    expect(await cursor()).not.toBe('');
  });

  it('capacity-no-credential: a key ring that does not parse is one report, and the next call tries again', async () => {
    const ring = `k1:${Buffer.alloc(32, 7).toString('base64')}`;
    const keys = parseKeyRing('DATABASE_SECRET_KEYS', ring, (m) => new Error(m));
    const named = await database('a');
    const sealed = [await database('b', { url: null }), await database('c', { url: null })];
    const migrator = authDb('migrator', env);
    for (const databaseId of sealed) {
      await migrator.query(
        `insert into platform.database_credentials (database_id, role, sealed, key_id)
         values ($1, 'admin', $2, 'k1')`,
        [databaseId, sealSecret(scratch.urls.admin, credentialAad(databaseId, 'admin'), keys)],
      );
    }
    env.DATABASE_SECRET_KEYS = 'not a key ring';
    try {
      expect(await tick()).toMatchObject({ measured: 1, failed: 0, skipped: 0 });
      expect(reported).toEqual(['admin cron: databases.capacity failed']);
      expect(lines.filter((l) => l.includes('could not open the credentials'))).toHaveLength(1);
      expect((await rowOf(named)).size_measured_at).not.toBeNull();
      expect(await cursor()).toBe('');
      env.DATABASE_SECRET_KEYS = ring;
      expect(await tick()).toMatchObject({ measured: 2 });
      expect(reported).toHaveLength(1);
      expect(await cursor()).not.toBe('');
    } finally {
      delete env.DATABASE_SECRET_KEYS;
    }
  });

  it('s6c-4: the statements sent to the tenant database are the size read alone: no tenant is set, no table of schema tenant is named', async () => {
    const statements: string[] = [];
    const startup: string[] = [];
    const target = new URL(scratch.urls.admin);
    // Stands between the driver and PostgreSQL and reads what the driver sends: the startup
    // message, then `Q` (simple query) and `P` (parse) messages hold every statement.
    const port = await serve((socket, sockets) => {
      const server = netConnect(Number(target.port || 5432), target.hostname);
      sockets.push(server);
      server.on('error', () => {});
      server.pipe(socket);
      let buffer = Buffer.alloc(0);
      let started = false;
      socket.on('data', (data) => {
        server.write(data);
        buffer = Buffer.concat([buffer, data]);
        for (;;) {
          const head = started ? 1 : 0;
          if (buffer.length < head + 4) return;
          const end = head + buffer.readUInt32BE(head);
          if (buffer.length < end) return;
          const body = buffer.subarray(head + 4, end);
          if (!started) {
            startup.push(body.toString('latin1'));
            started = true;
          } else if (buffer[0] === 0x51) {
            statements.push(body.subarray(0, body.indexOf(0)).toString());
          } else if (buffer[0] === 0x50) {
            const from = body.indexOf(0) + 1;
            statements.push(body.subarray(from, body.indexOf(0, from)).toString());
          }
          buffer = buffer.subarray(end);
        }
      });
    });
    const a = await database('a', { url: through(scratch.urls.admin, port) });
    expect(await tick()).toMatchObject({ measured: 1 });
    expect((await rowOf(a)).size_bytes).not.toBeNull();
    // The driver asks the catalog for its array types when it opens a connection.
    const own = statements.filter((s) => !/from pg_catalog\.pg_type/.test(s));
    expect(own).toEqual([SIZE_SQL]);
    expect(startup).toHaveLength(1);
    for (const sent of [...statements, ...startup]) {
      expect(sent).not.toMatch(/\btenant\w*\.|app\.tenant|set_config/i);
    }
  });
});

describe('the cron route', () => {
  const cron = () =>
    new Request(`https://${ADMIN_TEST_HOST}/api/internal/cron`, {
      method: 'POST',
      headers: { 'x-cron-secret': 'capacity-secret' },
    });
  const quiet = {
    getStaffSession: () => null,
    fleetTick: false,
    rolloutTick: false,
    // It would take the due operation of another test file on the shared test platform.
    lifecycleTick: false,
    staffTasks: false,
  } as const;

  it('capacity-reserve: a drain that uses all its time leaves 3 s for parts and capacity', async () => {
    vi.stubEnv('CRON_SECRET', 'capacity-secret');
    const budgets: number[] = [];
    drain.run = async (o) => {
      const { budgetMs = 0 } = o as DrainOptions;
      budgets.push(budgetMs);
      clock += budgetMs;
      return { ran: true, jobs: 0, failed: 0 };
    };
    const left: number[] = [];
    const app = createAdminApp({
      ...quiet,
      cronPartsSeams: { databaseIds: async () => [], now: () => new Date(clock) },
      capacityTick: async ({ deadline, now }) =>
        void left.push(deadline - (now?.().getTime() ?? 0)),
    });
    expect((await app.fetch(cron())).status).toBe(200);
    expect(budgets).toEqual([DRAIN_BUDGET_MS - TICKS_RESERVE_MS]);
    expect(TICKS_RESERVE_MS).toBe(3_000);
    expect(left).toEqual([3_000]);
  });

  it('runs the look by default, and none for an app that was given a list of databases', async () => {
    vi.stubEnv('CRON_SECRET', 'capacity-secret');
    drain.run = async () => ({ ran: false, jobs: 0, failed: 0 });
    tickSpy.stub = true;
    const none = { databaseIds: async () => [] as string[] };
    const before = tickSpy.calls;
    await createAdminApp({ ...quiet, cronDrainSeams: { databaseIds: [] } }).fetch(cron());
    await createAdminApp({ ...quiet, cronPartsSeams: none }).fetch(cron());
    expect(tickSpy.calls).toBe(before);
    // No list: the default look runs (stubbed here; the look at the parts is given no database).
    await createAdminApp({
      ...quiet,
      cronPartsSeams: { configuredIds: () => [], environmentIds: () => [], status: async () => [] },
    }).fetch(cron());
    expect(tickSpy.calls).toBe(before + 1);
  });
});
