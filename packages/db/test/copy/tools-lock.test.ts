// The owner tools and a move keep apart (TS6DS06d): `pnpm db:logs switch`, `pnpm db:storage revert`
// and `pnpm feed:reset` hold the lock `erp:tenant-tools:<tenant>` of the platform database shared
// while they write a tenant, and `setState` takes it exclusively into `copying` and `read_only`.
// Everything runs in one scratch database, which is platform and tenant database in one. No case
// waits a time and hopes: the test holds a row the tool needs, or the lock, and looks in `pg_locks`
// and at the tries of the other side.
import { afterEach, beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { main as feedReset } from '../../../../tools/db/feed-reset.mjs';
import { main as dbLogs } from '../../../../tools/db/logs.mjs';
import { main as dbStorage } from '../../../../tools/db/storage.mjs';
import type { MoveState, Row, SqlRunner } from '../../src/contract.ts';
import { setState } from '../../src/copy/rows.ts';
import { newId } from '../../src/id.ts';
import {
  commandLogsSwitchOptions,
  type LogsSwitchPoint,
  switchLogs,
} from '../../src/logs-switch.ts';
import { platformRunner, withToolLocks } from '../../src/move-guard.ts';
import { pollUntil } from '../../src/testing.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from '../dated/scratch.ts';
import { toolLocks } from './kit.ts';

const dbs = scratchDatabases('erp_ts6d_tools_');
let db: ScratchDb;
/** One connection of the migrator for what the test reads and writes at once. */
let own: SqlRunner;

beforeAll(async () => {
  db = await dbs.createMigrated();
  // `db:logs switch` begins nothing while a database that is in use has no address; no tenant lives there.
  db.env.MIGRATOR_TENANT_DATABASE_URL_OTHER = db.env.MIGRATOR_TENANT_DATABASE_URL as string;
  own = platformRunner(db.connect());
  await own.query(`insert into platform.plans (key, name) values ('moves', 'Moves')`);
  await own.query(
    `insert into platform.databases (id, region, state, accepts_new)
     select 'other', region, 'active', false from platform.databases where id = 'main'`,
  );
  await flagSetAt('1 day');
}, SCRATCH_TIMEOUT_MS);

/** What a case still holds, and the calls it started: first the one ends, then the other. */
const holds: (() => unknown)[] = [];
const calls: Promise<unknown>[] = [];

afterEach(async () => {
  for (const release of holds.splice(0)) await release();
  await Promise.allSettled(calls.splice(0));
  await own.query('delete from platform.tenant_moves');
  await own.query(`update platform.tenants set status = 'closed', closed_at = now()`);
});

/** The database was switched to the dated tables this long ago; past 75 s nothing waits for it. */
const flagSetAt = (ago: string): Promise<Row[]> =>
  own.query(
    `insert into lifecycle.settings (key, value, updated_at)
     values ('logs', 'v2', now() - $1::text::interval)
     on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at`,
    [ago],
  );

/** Statements of the test in a transaction of the tenant; it stays open until it is ended. */
async function openTx(tenantId: string) {
  const sql = db.connect();
  const c = platformRunner(sql);
  let open = true;
  const end = async (how: 'commit' | 'rollback') => {
    if (!open) return;
    open = false;
    await c.query(how);
    await sql.end({ timeout: 5 });
  };
  holds.push(() => end('rollback'));
  await c.query('begin');
  const [row] = await c.query<{ pid: number }>(
    `select pg_backend_pid() as pid, set_config('app.tenant_id', $1, true)`,
    [tenantId],
  );
  return {
    query: c.query,
    pid: row?.pid as number,
    commit: () => end('commit'),
    rollback: () => end('rollback'),
  };
}

/**
 * A new active tenant with something to do for each tool: `old` rows in the old audit table, a
 * split record storage and an epoch.
 */
async function newTenant(old = 1): Promise<string> {
  const id = newId();
  await own.query(
    `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
     select $1::uuid, 'Tools', $2, 'active', region, id, 'moves'
       from platform.databases where id = 'main'`,
    [id, `m${id.replaceAll('-', '').slice(-20)}`],
  );
  const tx = await openTx(id);
  await tx.query(
    `insert into tenant.audit_log (tenant_id, id, action, object_kind, object_id)
     select $1::uuid, ($2 || lpad(to_hex(n), 12, '0'))::uuid, 'test.create', 'test', n::text
       from generate_series(1, $3::int) n`,
    [id, newId().slice(0, 24), old],
  );
  await tx.query(
    `insert into tenant.storage_state (tenant_id, key, value) values ($1::uuid, 'records', 'split')`,
    [id],
  );
  await tx.query('insert into tenant.change_feed_epoch (tenant_id, epoch) values ($1::uuid, 1)', [
    id,
  ]);
  await tx.commit();
  return id;
}

/** What the three tools change of a tenant, and the audit rows of their writes. */
async function rowsOf(tenantId: string) {
  const tx = await openTx(tenantId);
  const [row] = await tx.query<{
    old: number;
    storage: string;
    epoch: number;
    writes: Record<string, number>;
  }>(
    `select (select count(*)::int from tenant.audit_log where tenant_id = $1::uuid) as old,
            (select value from tenant.storage_state
              where tenant_id = $1::uuid and key = 'records') as storage,
            (select epoch::int from tenant.change_feed_epoch where tenant_id = $1::uuid) as epoch,
            (select coalesce(jsonb_object_agg(a.action, a.n), '{}') from (
               select action, count(*)::int as n from tenant.audit_log_v2
                where tenant_id = $1::uuid and action <> 'test.create' group by action) a) as writes`,
    [tenantId],
  );
  await tx.rollback();
  return row;
}
const untouched = (old = 1) => ({ old, storage: 'split', epoch: 1, writes: {} });

async function plant(tenantId: string, state: MoveState = 'scheduled'): Promise<string> {
  const id = newId();
  await own.query(
    `insert into platform.tenant_moves
       (id, tenant_id, from_database_id, to_database_id, state, window_at, reason)
     values ($1::uuid, $2::uuid, 'main', 'other', $3, now() + interval '3 days', 'a test')`,
    [id, tenantId, state],
  );
  return id;
}
const stateOf = async (id: string) =>
  (await own.query('select state from platform.tenant_moves where id = $1::uuid', [id]))[0]?.state;

type Main = (
  argv: string[],
  io: { out: (l: string) => void; err: (l: string) => void; lockMs?: number },
  env: Record<string, string>,
) => Promise<number>;

interface Tool {
  name: string;
  main: Main;
  argv: (tenantId: string) => string[];
  /** Locks the row that the tool writes. */
  hold: string;
  /** What the tool changes. */
  done: object;
  /** The line of a tenant it leaves alone. */
  refusal: (tenantId: string, why: string) => string;
}
const LOGS: Tool = {
  name: 'db:logs switch',
  main: dbLogs as unknown as Main,
  argv: () => ['switch'],
  hold: 'select from tenant.audit_log where tenant_id = $1::uuid order by id limit 1 for update',
  done: { old: 0, writes: { 'logs.copy': 1, 'logs.delete': 1 } },
  refusal: (t, why) => `tenant ${t}: skipped: ${why}`,
};
const STORAGE: Tool = {
  name: 'db:storage revert',
  main: dbStorage as unknown as Main,
  argv: (t) => ['revert', '--tenant', t],
  hold: 'select from tenant.storage_state where tenant_id = $1::uuid for update',
  done: { storage: 'legacy', writes: { 'record_storage.revert': 1 } },
  refusal: (t, why) => `db:storage: tenant ${t}: refused: ${why}`,
};
const FEED: Tool = {
  name: 'feed:reset',
  main: feedReset as unknown as Main,
  argv: (t) => ['--tenant', t],
  hold: 'select from tenant.change_feed_epoch where tenant_id = $1::uuid for update',
  done: { epoch: 2, writes: { 'feed.epoch_bumped': 1 } },
  refusal: (t, why) => `tenant ${t}: refused: ${why}`,
};

/** Starts a call and tells whether it has ended, however it ended. */
function start<T>(call: Promise<T>) {
  const started = { promise: call, ended: false };
  const ended = () => {
    started.ended = true;
  };
  call.then(ended, ended);
  calls.push(call);
  return started;
}

/** Starts a tool as its command does; `promise` resolves to its exit code and all its lines. */
function startTool(tool: Tool, argv: string[], lockMs?: number) {
  const lines: string[] = [];
  const add = (l: string) => {
    lines.push(l);
  };
  return start(
    tool
      .main(argv, { out: add, err: add, ...(lockMs ? { lockMs } : {}) }, db.env)
      .then((code) => ({ code, lines })),
  );
}

/** Resolves when `call` waits for a lock the backend `pid` holds. */
const waitsFor = (pid: number, call: { ended: boolean }) =>
  pollUntil(async () => {
    if (call.ended) throw new Error('the call ended and did not wait');
    const [row] = await own.query<{ waits: boolean }>(
      `select exists (select from pg_locks l
         where not l.granted and $1::int = any(pg_blocking_pids(l.pid))) as waits`,
      [pid],
    );
    return row?.waits;
  });

/** Resolves when a tool has tried twice for the lock of its tenant, or has ended. */
async function triedTwice(tool: { ended: boolean }): Promise<void> {
  const tries = new Set<string>();
  await pollUntil(async () => {
    const found = await own.query<{ at: string }>(
      `select query_start::text as at from pg_stat_activity
        where datname = current_database() and pid <> pg_backend_pid()
          and query like '%pg_try_advisory_lock_shared%'`,
    );
    for (const { at } of found) tries.add(at);
    return tool.ended || tries.size >= 2;
  });
}

/** Starts `setState` on a connection of its own; `twice` resolves as `triedTwice` does. */
function startMove(id: string, from: MoveState, to: MoveState, lockMs?: number) {
  const { query } = platformRunner(db.connect());
  let tries = 0;
  const runner: SqlRunner = {
    query(text, params) {
      if (text.includes('pg_try_advisory_xact_lock')) tries += 1;
      return query(text, params);
    },
  };
  const move = start(setState(runner, id, from, to, {}, lockMs));
  return Object.assign(move, {
    twice: () => pollUntil(() => move.ended || tries >= 2),
  });
}

/** The move cannot take `to` until `release` lets the tool go on and the tool has ended. */
async function moveWaits(
  id: string,
  tenantId: string,
  to: MoveState,
  release: () => Promise<void>,
) {
  expect(await startMove(id, 'scheduled', to, 200).promise.catch((e) => e)).toMatchObject({
    name: 'MoveBusyError',
    code: 'tool_running',
  });
  expect(await stateOf(id)).toBe('scheduled');
  const move = startMove(id, 'scheduled', to);
  await move.twice();
  expect(move.ended, 'setState returned while the tool was writing').toBe(false);
  expect(await stateOf(id)).toBe('scheduled');
  expect(await toolLocks(own, tenantId)).toMatchObject([{ mode: 'ShareLock' }]);
  await release();
  await move.promise;
  expect(await stateOf(id)).toBe(to);
}

describe('the tool first', () => {
  const cases = [LOGS, STORAGE, FEED].flatMap((tool) =>
    (['copying', 'read_only'] as const).map((to) => ({ name: tool.name, tool, to })),
  );

  it.each(cases)('$name in the middle of its write keeps a move out of $to', async (c) => {
    const t = await newTenant();
    const id = await plant(t);
    const row = await openTx(t);
    await row.query(c.tool.hold, [t]);
    const tool = startTool(c.tool, c.tool.argv(t));
    await waitsFor(row.pid, tool);
    await moveWaits(id, t, c.to, row.rollback);
    expect((await tool.promise).code).toBe(0);
    expect(await rowsOf(t)).toEqual({ ...untouched(), ...c.tool.done });
    expect(await toolLocks(own, t)).toEqual([]);
  });

  it.each(['copying', 'read_only'] as const)(
    'db:logs switch between two batches keeps a move out of %s',
    async (to) => {
      const t = await newTenant();
      const id = await plant(t);
      const options = commandLogsSwitchOptions(db.env, () => {});
      let reached = () => {};
      let goOn = () => {};
      const copied = new Promise<void>((r) => {
        reached = r;
      });
      const gate = new Promise<void>((r) => {
        goOn = r;
      });
      holds.push(goOn);
      const run = start(
        switchLogs({
          ...options,
          async at(point, place) {
            if (point === 'copied') {
              reached();
              await gate;
            }
            await options.at?.(point, place);
          },
        }),
      );
      await copied;
      // The first batch is written and no transaction of the tool is open.
      expect(await rowsOf(t)).toEqual({ ...untouched(), writes: { 'logs.copy': 1 } });
      await moveWaits(id, t, to, async () => goOn());
      expect(await run.promise).toMatchObject({ copied: 1, deleted: 1 });
      expect(await rowsOf(t)).toEqual({ ...untouched(), ...LOGS.done });
      expect(await toolLocks(own, t)).toEqual([]);
    },
  );
});

describe('the move first', () => {
  const cases = [
    { tool: LOGS, to: 'copying' },
    { tool: LOGS, to: 'read_only' },
    { tool: STORAGE, to: 'copying' },
    { tool: STORAGE, to: 'read_only' },
    { tool: FEED, to: 'read_only' },
  ].map((c) => ({ ...c, name: c.tool.name }));

  /** A transaction that has the lock and the new state, as `setState` just before its commit. */
  async function moving(tenantId: string, id: string, to: string) {
    const tx = await openTx(tenantId);
    await tx.query(
      `select pg_advisory_xact_lock(hashtextextended('erp:tenant-tools:' || $1::text, 0))`,
      [tenantId],
    );
    await tx.query('update platform.tenant_moves set state = $2 where id = $1::uuid', [id, to]);
    return tx;
  }

  it.each(cases)('$name writes nothing before $to is committed, and refuses then', async (c) => {
    const t = await newTenant();
    const id = await plant(t);
    const move = await moving(t, id, c.to);
    const tool = startTool(c.tool, c.tool.argv(t));
    await triedTwice(tool);
    expect(await rowsOf(t), 'the tool wrote beside the move').toEqual(untouched());
    expect(tool.ended).toBe(false);
    await move.commit();
    const { code, lines } = await tool.promise;
    expect(code).toBe(1);
    expect(lines).toContain(
      c.tool.refusal(
        t,
        `its move ${id} is in state ${c.to}; run this again when the move has ended`,
      ),
    );
    expect(await rowsOf(t)).toEqual(untouched());
    expect(await toolLocks(own, t)).toEqual([]);
  });

  it.each(cases)('$name does its work when $to is rolled back', async (c) => {
    const t = await newTenant();
    const move = await moving(t, await plant(t), c.to);
    const tool = startTool(c.tool, c.tool.argv(t));
    await triedTwice(tool);
    expect(await rowsOf(t), 'the tool wrote beside the move').toEqual(untouched());
    await move.rollback();
    expect((await tool.promise).code).toBe(0);
    expect(await rowsOf(t)).toEqual({ ...untouched(), ...c.tool.done });
    expect(await toolLocks(own, t)).toEqual([]);
  });

  it.each([LOGS, STORAGE, FEED])('$name leaves the tenant alone when its limit ends', async (c) => {
    const t = await newTenant();
    const move = await moving(t, await plant(t), 'read_only');
    const { code, lines } = await startTool(c, c.argv(t), 200).promise;
    expect(code).toBe(1);
    expect(lines).toContain(
      c.refusal(t, 'a move of it is beginning; run this again when the move has ended'),
    );
    expect(await rowsOf(t)).toEqual(untouched());
    await move.rollback();
  });
});

describe('the tools beside each other and beside db:online', () => {
  it('feed:reset --all waits for no window and not for erp:online:meta', async () => {
    const [window, copied, still] = [await newTenant(), await newTenant(), await newTenant()];
    const id = await plant(window, 'read_only');
    await plant(copied, 'copying');
    const online = await openTx(still);
    await online.query(`select pg_advisory_xact_lock(hashtextextended('erp:online:meta', 0))`);
    const { code, lines } = await startTool(FEED, ['--all'], 200).promise;
    expect(code).toBe(1);
    expect(lines).toEqual([
      `tenant ${window}: refused: its move ${id} is in state read_only; run this again when the move has ended`,
      `tenant ${copied}: epoch 2`,
      `tenant ${still}: epoch 2`,
      'feed:reset 2 tenants',
      'feed:reset: 1 tenant(s) failed',
    ]);
    expect(await rowsOf(window)).toEqual(untouched());
  });

  it('feed:reset is not held back by db:logs switch that writes the same tenant', async () => {
    const t = await newTenant();
    const row = await openTx(t);
    await row.query(LOGS.hold, [t]);
    const logs = startTool(LOGS, ['switch']);
    await waitsFor(row.pid, logs);
    const feed = await startTool(FEED, ['--tenant', t], 200).promise;
    expect(feed).toEqual({ code: 0, lines: [`tenant ${t}: epoch 2`, 'feed:reset 1 tenants'] });
    expect(logs.ended).toBe(false);
    await row.rollback();
    expect((await logs.promise).code).toBe(0);
  });

  it('db:logs switch holds one tenant at a time, and none while it waits after the flag', async () => {
    const [a, b] = [await newTenant(), await newTenant()];
    const held: Record<string, number[]> = {};
    const look = async (point: LogsSwitchPoint | 'wait') => {
      const [ofA, ofB] = [await toolLocks(own, a), await toolLocks(own, b)];
      held[point] = [...(held[point] ?? []), ofA.length, ofB.length];
    };
    await flagSetAt('1 second');
    onTestFinished(async () => {
      await flagSetAt('1 day');
    });
    const options = commandLogsSwitchOptions(db.env, () => {});
    await switchLogs({
      ...options,
      wait: () => look('wait'),
      async at(point, place) {
        if (point === 'copied' || point === 'deleted') await look(point);
        await options.at?.(point, place);
      },
    });
    expect(held).toEqual({ wait: [0, 0], copied: [1, 0, 0, 1], deleted: [1, 0, 0, 1] });
  });
});

describe('a lock that is lost, and one that is let go', () => {
  /** Ends the one backend that holds the lock of the tenant, and waits until the lock is gone. */
  async function endHolder(tenantId: string): Promise<void> {
    const [holder] = await toolLocks(own, tenantId);
    expect(holder).toBeDefined();
    await own.query('select pg_terminate_backend($1::int)', [holder?.pid]);
    await pollUntil(async () => (await toolLocks(own, tenantId)).length === 0);
  }
  const lost = (t: string) =>
    `the lock that keeps a move off tenant ${t} was lost with its connection; run this again`;

  it('db:logs switch writes no further batch, exits 1, and finishes when it runs again', async () => {
    const t = await newTenant(1001);
    const row = await openTx(t);
    await row.query(LOGS.hold, [t]);
    // Both copy batches are written; the first of the two delete batches waits for the row.
    const tool = startTool(LOGS, ['switch']);
    await waitsFor(row.pid, tool);
    await endHolder(t);
    await row.rollback();
    const { code, lines } = await tool.promise;
    expect(code).toBe(1);
    expect(lines.at(-1)).toBe(`db:logs: ${lost(t)}`);
    expect(await rowsOf(t)).toEqual({
      ...untouched(1),
      writes: { 'logs.copy': 2, 'logs.delete': 1 },
    });
    expect((await startTool(LOGS, ['switch']).promise).code).toBe(0);
    expect(await rowsOf(t)).toMatchObject({ old: 0 });
    expect(await toolLocks(own, t)).toEqual([]);
  });

  it('db:logs switch notices it between two batches, before the next begins', async () => {
    const t = await newTenant(1001);
    const options = commandLogsSwitchOptions(db.env, () => {});
    const run = switchLogs({
      ...options,
      async at(point, place) {
        if (point === 'copied') await endHolder(t);
        await options.at?.(point, place);
      },
    });
    await expect(run).rejects.toThrow(lost(t));
    expect(await rowsOf(t)).toEqual({ ...untouched(1001), writes: { 'logs.copy': 1 } });
    expect(await toolLocks(own, t)).toEqual([]);
  });

  it.each([STORAGE, FEED])('$name fails after its write, and may run again', async (c) => {
    const t = await newTenant();
    const row = await openTx(t);
    await row.query(c.hold, [t]);
    const tool = startTool(c, c.argv(t));
    await waitsFor(row.pid, tool);
    await endHolder(t);
    await row.rollback();
    const { code, lines } = await tool.promise;
    expect(code).toBe(1);
    expect(lines.join('\n')).toContain(lost(t));
    expect((await startTool(c, c.argv(t)).promise).code).toBe(0);
  });

  it('feed:reset --all goes on with the next tenant on a new connection', async () => {
    const [a, b] = [await newTenant(), await newTenant()];
    const row = await openTx(a);
    await row.query(FEED.hold, [a]);
    const tool = startTool(FEED, ['--all']);
    await waitsFor(row.pid, tool);
    await endHolder(a);
    await row.rollback();
    expect(await tool.promise).toEqual({
      code: 1,
      lines: [
        `tenant ${a}: failed: ${lost(a)}`,
        `tenant ${b}: epoch 2`,
        'feed:reset 1 tenants',
        'feed:reset: 1 tenant(s) failed',
      ],
    });
  });

  it('is let go after each tenant, a refusal and a throw included, on the same connection', async () => {
    const [done, moved, broken] = [await newTenant(), await newTenant(), await newTenant()];
    await plant(moved, 'ready');
    await withToolLocks(db.env, {}, async (guarded) => {
      const written = await guarded(done, async () => (await toolLocks(own, done)).length);
      expect(written).toEqual({ refused: null, result: 1 });
      expect(await toolLocks(own, done)).toEqual([]);
      const refused = await guarded(moved, async () => {
        throw new Error('it wrote a tenant that is being moved');
      });
      expect(refused.refused).toMatchObject({ move: { tenantId: moved, state: 'ready' } });
      expect(await toolLocks(own, moved)).toEqual([]);
      const thrown = guarded(broken, async () => {
        throw new Error('broken');
      });
      await expect(thrown).rejects.toThrow('broken');
      expect(await toolLocks(own, broken)).toEqual([]);
    });
  });
});
