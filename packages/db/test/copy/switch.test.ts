// The switch of a move (`copy/switch.ts`, TS6DS07b): what changes with it, what leads back from it,
// and what a run does with a move that another one left anywhere. On three databases of this file:
// the cases change the registry, and the runs hold `erp:online:meta`. `limits.at` is called before
// each part; a run is killed there by ending its platform connection, and the answer to a commit is
// lost by a cut on the way to the platform database.
import { afterAll, afterEach, beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import { readChanges } from '../../src/change-feed.ts';
import type { MoveState } from '../../src/contract.ts';
import type { HookedMove, MoveHook } from '../../src/copy/hooks.ts';
import type { HostingState } from '../../src/copy/hosting.ts';
import { type MoveDeps, type MoveLimits, type MoveRun, runMove } from '../../src/copy/move.ts';
import { fitsHosting } from '../../src/copy/preflight.ts';
import { writeTenant } from '../../src/copy/session.ts';
import { type MovePoint, SWITCH_POINTS } from '../../src/copy/window.ts';
import type { Env } from '../../src/env.ts';
import { endTenantPools, tenantDbFor } from '../../src/tenant-db.ts';
import { pollUntil, withConn } from '../../src/testing.ts';
import {
  clientRoles,
  clientWrite,
  cutAtSwitch,
  dyingAt,
  FAST,
  hostedAt,
  inRegions,
  insertRow,
  moveOf,
  newRow,
  openOnBothSides,
  plantMove,
  plantReady,
  scratchMulti,
  setHosted,
  setMove,
  tenantOfMove,
} from './kit.ts';

const multi = scratchMulti('switch');
const openTwice = openOnBothSides(multi);
const DAY = 24 * 60 * 60_000;
const NOWHERE = 'postgres://nobody@127.0.0.1:1/none';
type Hosted = HostingState | null;

let lines: string[] = [];
/** The tenants that were `active` on both sides at once, at any point of any run. */
let twice: string[] = [];
beforeEach(() => {
  lines = [];
  twice = [];
});
afterEach(() => {
  expect(twice).toEqual([]);
  expect(lines.join('\n')).not.toMatch(/postgres(ql)?:|_local/);
});
afterAll(endTenantPools);

const eventsOf = (name: string): Record<string, unknown>[] =>
  lines
    .filter((line) => line.startsWith(`${name} `))
    .map((line) => JSON.parse(line.slice(name.length + 1)));

const turn = (moveId: string, deps: MoveDeps = {}, limits: MoveLimits = {}): Promise<MoveRun> =>
  runMove(
    moveId,
    {
      env: multi.env,
      wait: false,
      throttle: FAST,
      log: (line) => lines.push(line),
      rebuildPointers: async () => {},
      sleep: async () => {},
      ...deps,
    },
    {
      windowLock: { lockMs: 100, pauseMs: 50, totalMs: 600 },
      ...limits,
      async at(point) {
        if (await openTwice(await tenantOfMove(multi.env, moveId))) twice.push(point);
        await limits.at?.(point);
      },
    },
  );
const move = (moveId: string) => moveOf(multi.env, moveId);
const hosted = (tenantId: string) => hostedAt(multi.env, tenantId);
const write = (tenantId: string) => clientWrite(multi.env, tenantId);

/** Does something at one point of a run, the first time only. */
const once = (point: MovePoint, act: () => unknown): MoveLimits => {
  let done = false;
  return {
    async at(now) {
      if (done || now !== point) return;
      done = true;
      await act();
    },
  };
};

const switched = { state: 'switched', next: null, error: null, ended: null };
const marks = { sourceMoved: true, queueRebuilt: true };

const routeOf = (tenantId: string): string =>
  multi.platform.psql(
    `select database_id || ' ' || region from platform.tenants where id = '${tenantId}'`,
  );
const epochOf = (db: 'main' | 'b', tenantId: string): string =>
  multi[db].psql(`select epoch from tenant.change_feed_epoch where tenant_id = '${tenantId}'`);

/** The tenant is served from the target, once and for good. */
async function onTarget(moveId: string, tenantId: string, before: string[]): Promise<void> {
  expect(await move(moveId)).toMatchObject({ state: 'switched', error: null, stats: marks });
  expect(await hosted(tenantId)).toEqual(['moved', 'active']);
  expect(routeOf(tenantId)).toMatch(/^b /);
  expect(epochOf('b', tenantId)).toBe('2');
  const id = await write(tenantId);
  expect((await clientRoles(multi.env, tenantId)).sort()).toEqual([...before, id].sort());
  // The write is on the target alone.
  const there = `select count(*) from tenant.user_roles where role_id = '${id}'`;
  expect([multi.main.psql(there), multi.b.psql(there)]).toEqual(['0', '1']);
}

/** The tenant works on its source as before. */
async function onSource(moveId: string, tenantId: string, code: string): Promise<void> {
  expect(await move(moveId)).toMatchObject({ state: 'ready', error: code, switchedAt: null });
  expect(await hosted(tenantId)).toEqual(['active', 'incoming']);
  expect(routeOf(tenantId)).toMatch(/^main /);
  const id = await write(tenantId);
  expect(await clientRoles(multi.env, tenantId)).toContain(id);
}

/** Sets columns of the registry row of `b` past its trigger, until the case ends. */
function setTarget(set: string): void {
  const change = (text: string): string =>
    multi.platform.psql(
      `set session_replication_role = replica; update platform.databases set ${text} where id = 'b'`,
    );
  onTestFinished(() => void change(`state = 'active', kind = 'shared'`));
  change(set);
}

/**
 * The last `set_state` of a run that was cut off: it has seen its lock, and its commit is on the way.
 * `commit` lets it arrive once somebody waits for it.
 */
async function lateState(db: 'main' | 'b', tenantId: string, state: HostingState) {
  let commit = (): void => {};
  const committing = new Promise<void>((resolve) => {
    commit = resolve;
  });
  onTestFinished(() => commit());
  let done: Promise<unknown> = Promise.resolve();
  await new Promise<void>((ready) => {
    done = multi[db].connect().begin(async (tx) => {
      await tx.unsafe(
        `select pg_advisory_xact_lock(hashtextextended('erp:hosting:${tenantId}', 0))`,
      );
      await tx.unsafe(`select hosting.set_state('${tenantId}', '${state}', null)`);
      ready();
      await committing;
    });
  });
  return {
    async commit(): Promise<void> {
      await pollUntil(
        () =>
          multi[db].psql(
            `select count(*) from pg_stat_activity
              where datname = current_database() and wait_event = 'advisory'`,
          ) === '1',
      );
      commit();
      await done;
    },
  };
}

// ---------- the whole of it ----------

describe('the switch', () => {
  it('takes along who knew the old database, the feed, the region and the sequences', async () => {
    const DIRTY = 'tenant.record_type_move_dirty';
    inRegions(multi, { main: 'na', b: 'ca' });
    const { moveId, tenantId } = await plantReady(multi.env);
    expect(routeOf(tenantId)).toBe('main na');
    const before = [await write(tenantId)];
    await withConn(
      'migrator',
      'tenant',
      (c) =>
        writeTenant(c, tenantId, (tx) =>
          insertRow(tx, DIRTY, { ...newRow(DIRTY, tenantId), seq: 5_000 }),
        ),
      multi.env,
    );
    // Both roles have the old route in memory.
    const client = tenantDbFor(tenantId, 'client', multi.env);
    const old = await client.read((tx) => readChanges(tx, 0n));
    await tenantDbFor(tenantId, 'admin', multi.env).read(async () => {});
    expect(old.epoch).toBe(1);

    const rebuilt: unknown[] = [];
    const run = await turn(moveId, {
      async rebuildPointers(options) {
        rebuilt.push([options, (await move(moveId)).state, await hosted(tenantId)]);
      },
    });
    expect(run).toMatchObject(switched);
    // Only after the switch, when both roles are sent to the target.
    expect(rebuilt).toEqual(
      ['client', 'admin'].map((role) => [{ tenantId, role }, 'switched', ['moved', 'active']]),
    );
    const { switchedAt, readOnlyEndedAt, cleanupAfter, ...row } = await move(moveId);
    expect(row).toMatchObject({ error: null });
    expect(readOnlyEndedAt).toEqual(switchedAt);
    expect(Number(cleanupAfter) - Number(switchedAt)).toBe(7 * DAY);
    expect(routeOf(tenantId)).toBe('b ca');

    expect((await client.read((tx) => readChanges(tx, old.horizon))).epoch).toBe(2);
    const admin = tenantDbFor(tenantId, 'admin', multi.env);
    const name = await admin.read((tx) => tx.query('select current_database() as name'));
    expect(name).toEqual([{ name: multi.b.name }]);
    await onTarget(moveId, tenantId, before);
    const next = `select nextval(pg_get_serial_sequence('${DIRTY}', 'seq'))`;
    expect(multi.b.psql(next)).toBe('5001');
  });

  it('never sets a sequence back that is further already', async () => {
    const DIRTY = 'tenant.record_type_move_dirty';
    const next = `select nextval(pg_get_serial_sequence('${DIRTY}', 'seq'))`;
    multi.b.psql(`select setval(pg_get_serial_sequence('${DIRTY}', 'seq'), 9000)`);
    const other = await plantReady(multi.env);
    await withConn(
      'migrator',
      'tenant',
      (c) =>
        writeTenant(c, other.tenantId, (tx) =>
          insertRow(tx, DIRTY, { ...newRow(DIRTY, other.tenantId), seq: 6_000 }),
        ),
      multi.env,
    );
    expect(await turn(other.moveId)).toMatchObject(switched);
    expect(multi.b.psql(next)).toBe('9001');
  });

  it('touches a dedicated target, whose worker may sleep, and no shared one', async () => {
    const touched = () =>
      multi.platform.psql(`select touched_at >= now() - interval '1 minute' from platform.databases
                            where id = 'b'`);
    onTestFinished(
      () => void multi.platform.psql('update platform.databases set touched_at = null'),
    );
    multi.platform.psql(`update platform.databases set touched_at = '2026-01-01'`);
    expect(await turn((await plantReady(multi.env)).moveId)).toMatchObject(switched);
    expect(touched()).toBe('f');
    // The other cases left tenants there; a dedicated target has none.
    multi.platform.psql(
      `set session_replication_role = replica;
       update platform.tenants set database_id = 'main' where database_id = 'b'`,
    );
    setTarget(`kind = 'dedicated'`);
    const { moveId } = await plantReady(multi.env);
    expect(touched()).toBe('f');
    expect(await turn(moveId)).toMatchObject(switched);
    expect(touched()).toBe('t');
  });

  it('one run takes a move from its schedule to the target, and keeps the old copy as asked', async () => {
    const { moveId, tenantId } = await plantMove(multi.env);
    await setMove(multi.env, moveId, 'notice_hours = 0');
    const before = [await write(tenantId)];
    // A definition of stored totals goes along, its data does not.
    const definition = newRow('tenant.totals_rollups', tenantId);
    await withConn(
      'migrator',
      'tenant',
      (c) =>
        writeTenant(c, tenantId, async (tx) => {
          await insertRow(tx, 'tenant.totals_rollups', { ...definition, state: 'live' });
          for (const name of [
            'tenant.totals_rollup_rows',
            'tenant.totals_rollup_members',
          ] as const) {
            await insertRow(tx, name, { ...newRow(name, tenantId), rollup_id: definition.id });
          }
        }),
      multi.env,
    );
    expect(await turn(moveId, { wait: true, now: true, keepDays: 3 })).toMatchObject(switched);
    const { switchedAt, cleanupAfter, windowAt } = await move(moveId);
    expect(Number(cleanupAfter) - Number(switchedAt)).toBe(3 * DAY);
    expect(Number(windowAt)).toBeGreaterThan(Number(switchedAt));
    await onTarget(moveId, tenantId, before);
    // It names the epoch of before: no answer comes from it, and the upkeep builds it anew.
    const totals = multi.b.psql(
      `select state, (select e.epoch from tenant.change_feed_epoch e
                         where e.tenant_id = r.tenant_id) - r.epoch,
                (select count(*) from tenant.totals_rollup_rows where rollup_id = r.id),
                (select count(*) from tenant.totals_rollup_members where rollup_id = r.id)
           from tenant.totals_rollups r where r.id = '${definition.id}'`,
    );
    expect(totals).toBe('live|1|0|0');
  });

  it('moves a tenant from na to ca, from its notice to the cleaning', async () => {
    inRegions(multi, { main: 'na', b: 'ca' });
    const { moveId, tenantId } = await plantMove(multi.env);
    await setMove(multi.env, moveId, 'expected_minutes = 1');
    const before = [await write(tenantId)];
    const due = (region: string) =>
      multi.platform.psql(
        `select id from platform_api.tenant_moves_due_notices_region('${region}', 100)`,
      );
    expect(due('na')).toContain(moveId);
    expect(due('eu')).not.toContain(moveId);
    const { windowAt } = await move(moveId);
    multi.platform.psql(
      `select platform_api.tenant_move_notice_sent('${moveId}', '${windowAt.toISOString()}')`,
    );
    expect(due('na')).not.toContain(moveId);
    // Its people were told of the time: the copy is made, and the window waits for it.
    let ready = await turn(moveId);
    for (let i = 0; ready.state === 'copying' && i < 10; i++) ready = await turn(moveId);
    expect(ready).toMatchObject({ state: 'ready', error: null });
    expect(routeOf(tenantId)).toBe('main na');
    const atWindow = () => Number(windowAt) + 1_000;
    expect(await turn(moveId, { clock: atWindow })).toMatchObject(switched);
    expect(routeOf(tenantId)).toBe('b ca');
    await onTarget(moveId, tenantId, before);
    const later = () => atWindow() + 8 * DAY;
    expect(await turn(moveId, { clock: later })).toMatchObject({ state: 'done', error: null });
    const old = `select count(*) from tenant.user_roles where tenant_id = '${tenantId}'`;
    expect([multi.main.psql(old), multi.b.psql(old)]).toEqual(['0', '2']);
    expect(routeOf(tenantId)).toBe('b ca');
  });

  it('a run that waits sleeps until the window and opens it', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    await setMove(multi.env, moveId, `window_at = now() + interval '14 minutes'`);
    let slept = 0;
    const waits: number[] = [];
    const run = await turn(moveId, {
      wait: true,
      clock: () => Date.now() + slept,
      sleep: async (ms) => {
        waits.push(Math.round(ms / 60_000));
        slept += ms;
      },
    });
    expect(run).toMatchObject(switched);
    expect(waits).toEqual([10, 4]);
    await onTarget(moveId, tenantId, []);
  });

  it('is ended by a run that is stopped in it', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    const before = [await write(tenantId)];
    const stop = new AbortController();
    const limits = once('sequences', () => stop.abort());
    const run = await turn(moveId, { signal: stop.signal, wait: true }, limits);
    expect(run).toMatchObject({ state: 'switched', next: null, error: null, ended: 'stopped' });
    await onTarget(moveId, tenantId, before);
  });

  it.each([-1, Number.NaN, 4_000])('keepDays %s is refused', async (keepDays) => {
    const { moveId } = await plantReady(multi.env);
    await expect(turn(moveId, { keepDays })).rejects.toThrow(TypeError);
  });
});

// ---------- what leads back ----------

describe('a target that may not take the tenant any more', () => {
  it.each<[string, MovePoint, string]>([
    ['draining before the first part', 'sequences', 'database_not_active'],
    ['draining before the platform update', 'route', 'database_not_active'],
    ['dedicated, with another tenant', 'route', 'database_in_use'],
  ])('%s: given up', async (what, point, code) => {
    const { moveId, tenantId } = await plantReady(multi.env);
    await write(tenantId);
    const act = async (): Promise<void> => {
      if (code === 'database_in_use') {
        const other = await plantMove(multi.env);
        setTarget(`kind = 'dedicated'`);
        multi.platform.psql(
          `set session_replication_role = replica;
           update platform.tenants set database_id = 'b' where id = '${other.tenantId}'`,
        );
      } else setTarget(`state = 'draining'`);
    };
    let there: Hosted = null;
    const limits = once(point, act);
    const run = await turn(
      moveId,
      {},
      {
        async at(now) {
          await limits.at?.(now);
          // The source opens only when the target is shut again.
          if (now === 'source active') [, there] = await hosted(tenantId);
        },
      },
    );
    expect(run, what).toMatchObject({ state: 'ready', next: 'window', error: code });
    expect(there).toBe('incoming');
    expect(eventsOf('db.move_window_failed')).toMatchObject([{ error: code }]);
    await onSource(moveId, tenantId, code);
    multi.platform.psql(
      `set session_replication_role = replica;
       update platform.databases set state = 'active', kind = 'shared' where id = 'b'`,
    );
    // The epoch of the first try does not count.
    expect(await turn(moveId)).toMatchObject(switched);
    expect(epochOf('b', tenantId)).toBe('2');
  });

  it('killed after the refusal, before the target is shut: the next run shuts it first', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    const dying = dyingAt(multi.env, moveId, 'target incoming');
    const limits = once('route', () => setTarget(`state = 'draining'`));
    const first = await turn(
      moveId,
      { env: dying.env, signal: dying.signal },
      {
        async at(point) {
          await limits.at?.(point);
          await dying.at(point);
        },
      },
    );
    expect(first).toMatchObject({ ended: 'lock_lost' });
    expect(await hosted(tenantId)).toEqual(['read_only', 'active']);
    expect(await turn(moveId)).toMatchObject({ state: 'ready', error: 'database_not_active' });
    await onSource(moveId, tenantId, 'database_not_active');
  });

  it('a tenant that was sent elsewhere by hand: nothing is changed', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    const limits = once('sequences', () =>
      multi.platform.psql(
        `insert into platform.databases (id, region) select 'c', region from platform.databases
          where id = 'main';
         update platform.tenants set database_id = 'c' where id = '${tenantId}'`,
      ),
    );
    expect(await turn(moveId, {}, limits)).toMatchObject({
      state: 'switching',
      error: 'route_differs',
    });
    expect(await hosted(tenantId)).toEqual(['read_only', 'incoming']);
  });
});

// ---------- killed ----------

describe('a run killed in the switch', () => {
  it.each(SWITCH_POINTS)('before "%s": the next one brings it to its end', async (point) => {
    const { moveId, tenantId } = await plantReady(multi.env);
    const before = [await write(tenantId)];
    const dying = dyingAt(multi.env, moveId, point);
    const first = await turn(moveId, { env: dying.env, signal: dying.signal }, { at: dying.at });
    expect(dying.died()).toBe(true);
    const at = SWITCH_POINTS.indexOf(point);
    const { state } = await move(moveId);
    expect(state).toBe(at < SWITCH_POINTS.indexOf('source moved') ? 'switching' : 'switched');
    // The last point has nothing after it that a hold of the move is needed for.
    expect(first).toMatchObject({ state: null, ended: 'lock_lost' });
    const [source, target] = await hosted(tenantId);
    expect(source).toBe(at < SWITCH_POINTS.indexOf('mark sourceMoved') ? 'read_only' : 'moved');
    expect(target).toBe(at < SWITCH_POINTS.indexOf('route') ? 'incoming' : 'active');
    expect(await clientRoles(multi.env, tenantId)).toEqual(before);

    let rebuilt = 0;
    const rebuildPointers = async (): Promise<void> => {
      rebuilt += 1;
    };
    expect(await turn(moveId, { rebuildPointers })).toMatchObject(switched);
    expect(rebuilt).toBe(point === 'hooks afterSwitch' ? 0 : 2);
    await onTarget(moveId, tenantId, before);
    // And nothing more after that.
    lines = [];
    expect(await turn(moveId, { rebuildPointers })).toMatchObject(switched);
    expect(lines).toEqual([]);
  });
});

// ---------- the platform database is away ----------

describe('the connection to the platform is cut at the commit of the switch', () => {
  it.each(['before', 'after'] as const)('%s the commit', async (when) => {
    const { moveId, tenantId } = await plantReady(multi.env);
    const before = [await write(tenantId)];
    const cut = await cutAtSwitch(multi.env, when);
    const places: string[] = [];
    let pauses = 0;
    const run = await turn(
      moveId,
      {
        env: cut.env,
        async sleep() {
          pauses += 1;
          expect(cut.wasCut()).toBe(true);
          // Nobody can tell what is stored, so neither side is touched.
          expect(await hosted(tenantId)).toEqual(['read_only', 'active']);
          expect((await move(moveId)).state).toBe(when === 'after' ? 'switched' : 'switching');
          if (pauses === 4) await cut.mend();
        },
      },
      {
        at: async (point) => {
          places.push(point);
        },
      },
    );
    expect(run).toMatchObject(switched);
    expect(pauses).toBe(4);
    expect(eventsOf('db.move_platform_away').length).toBeGreaterThanOrEqual(2);
    expect(places.filter((place) => place === 'route')).toHaveLength(when === 'after' ? 1 : 2);
    await onTarget(moveId, tenantId, before);
  });

  it('a platform that stays away: the stopped run ends and has changed no hosting row', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    const before = [await write(tenantId)];
    const cut = await cutAtSwitch(multi.env, 'after');
    const stop = new AbortController();
    let pauses = 0;
    const sleep = async (): Promise<void> => {
      pauses += 1;
      if (pauses === 20) stop.abort();
    };
    const run = await turn(moveId, { env: cut.env, signal: stop.signal, sleep });
    expect(run).toMatchObject({ state: null, ended: 'lock_lost' });
    expect(pauses).toBe(20);
    expect(await hosted(tenantId)).toEqual(['read_only', 'active']);
    expect(await turn(moveId)).toMatchObject(switched);
    await onTarget(moveId, tenantId, before);
  });

  it('an error that is no refusal: looked up on a new connection and done again', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    // The row of the tenant is held by somebody until the first pause.
    const holder = multi.platform.connect();
    let hold = Promise.resolve<unknown>(undefined);
    let free = (): void => {};
    const freed = new Promise<void>((resolve) => {
      free = resolve;
    });
    onTestFinished(() => free());
    const limits = once('route', async () => {
      await new Promise<void>((held) => {
        hold = holder.begin(async (tx) => {
          await tx.unsafe(`select 1 from platform.tenants where id = '${tenantId}' for update`);
          held();
          await freed;
        });
      });
      // The statement is cancelled instead of waiting for its limit of 5 s.
      void pollUntil(
        () =>
          multi.platform.psql(
            `select pg_cancel_backend(pid) from pg_stat_activity
              where datname = current_database() and wait_event_type = 'Lock'
                and query like 'update platform.tenants t%'`,
          ) === 't',
      );
    });
    const sleep = async (): Promise<void> => {
      expect(await move(moveId)).toMatchObject({ state: 'switching', error: '57014' });
      expect(await hosted(tenantId)).toEqual(['read_only', 'active']);
      free();
      await hold;
    };
    expect(await turn(moveId, { sleep }, limits)).toMatchObject(switched);
    await onTarget(moveId, tenantId, []);
  });
});

// ---------- the target is away ----------

describe('a target that is away in the switch', () => {
  const NAME = 'MIGRATOR_TENANT_DATABASE_URL_B';
  /** The environment of a run, and how its target goes away and comes back. */
  function leaving() {
    const env: Env = { ...multi.env };
    return {
      env,
      leave(): void {
        env[NAME] = NOWHERE;
        multi.b.psql(
          `select pg_terminate_backend(pid, 5000) from pg_stat_activity
            where datname = current_database() and usename = 'erp_migrator'`,
        );
      },
      comeBack(): void {
        env[NAME] = multi.env[NAME];
      },
    };
  }
  /** Whether the target was not asked to open yet, and the platform knows it, before this point. */
  const isShut = (point: (typeof SWITCH_POINTS)[number]): boolean =>
    SWITCH_POINTS.indexOf(point) < SWITCH_POINTS.indexOf('target active');

  it.each(['sequences', 'epoch'] as const)(
    'before "%s", not asked to open yet: the window is given up at once',
    async (point) => {
      const { moveId, tenantId } = await plantReady(multi.env);
      await write(tenantId);
      const away = leaving();
      let pauses = 0;
      const sleep = async (): Promise<void> => {
        pauses += 1;
      };
      const run = await turn(moveId, { env: away.env, sleep }, once(point, away.leave));
      expect(run).toMatchObject({ state: 'ready', next: 'window', error: 'connection_lost' });
      // Nobody waited for it.
      expect(pauses).toBe(0);
      await onSource(moveId, tenantId, 'connection_lost');
      expect(await turn(moveId)).toMatchObject(switched);
    },
  );

  it('before "target active": tried until it is back', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    const before = [await write(tenantId)];
    const away = leaving();
    let pauses = 0;
    const sleep = async (): Promise<void> => {
      pauses += 1;
      expect(await hosted(tenantId)).toEqual(['read_only', 'incoming']);
      if (pauses === 3) away.comeBack();
    };
    const limits = once('target active', away.leave);
    expect(await turn(moveId, { env: away.env, sleep }, limits)).toMatchObject(switched);
    expect(eventsOf('db.move_window_waits').map(({ tries }) => tries)).toEqual([1, 2, 3]);
    await onTarget(moveId, tenantId, before);
  });

  const BEFORE_ROUTE = SWITCH_POINTS.slice(0, SWITCH_POINTS.indexOf('route') + 1);
  it.each(BEFORE_ROUTE)(
    'after a run that was killed before "%s": the mark says whether the source may open',
    async (point) => {
      const { moveId, tenantId } = await plantReady(multi.env);
      const before = [await write(tenantId)];
      const dying = dyingAt(multi.env, moveId, point);
      await turn(moveId, { env: dying.env, signal: dying.signal }, { at: dying.at });
      expect(dying.died()).toBe(true);
      const found = await hosted(tenantId);
      const away = leaving();
      away.leave();
      let pauses = 0;
      const sleep = async (): Promise<void> => {
        pauses += 1;
        expect(await hosted(tenantId)).toEqual(found);
        if (pauses === 2) away.comeBack();
      };
      const run = await turn(moveId, { env: away.env, sleep });
      if (isShut(point)) {
        expect(run).toMatchObject({ state: 'ready', error: 'connection_lost' });
        expect(pauses).toBe(0);
        await onSource(moveId, tenantId, 'connection_lost');
        return;
      }
      expect(run).toMatchObject(switched);
      expect(pauses).toBe(2);
      await onTarget(moveId, tenantId, before);
    },
  );

  it('and disabled: the next run gives the window up and says why', async () => {
    const { moveId, tenantId } = await plantReady(multi.env, 'switching');
    await setHosted(multi.env, tenantId, 'read_only');
    setTarget(`state = 'disabled'`);
    const away = leaving();
    away.leave();
    const run = await turn(moveId, { env: away.env });
    expect(run).toMatchObject({ state: 'ready', error: 'database_not_active' });
    await onSource(moveId, tenantId, 'database_not_active');
  });

  it('with a tenant that was sent elsewhere by hand: nothing is changed', async () => {
    const { moveId, tenantId } = await plantReady(multi.env, 'switching');
    await setHosted(multi.env, tenantId, 'read_only');
    multi.platform.psql(`update platform.tenants set database_id = 'b' where id = '${tenantId}'`);
    const away = leaving();
    away.leave();
    const run = await turn(moveId, { env: away.env });
    expect(run).toMatchObject({ state: 'switching', error: 'route_differs' });
    expect(await hosted(tenantId)).toEqual(['read_only', 'incoming']);
  });

  it('the mark of an earlier window counts for that window only', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    // The first window asks the target to open, and is given up with it.
    const first = await turn(
      moveId,
      {},
      once('route', () => setTarget(`state = 'draining'`)),
    );
    expect(first).toMatchObject({ state: 'ready', error: 'database_not_active' });
    expect((await move(moveId)).stats).toHaveProperty('targetOpening');
    setTarget(`state = 'active'`);
    const away = leaving();
    const run = await turn(moveId, { env: away.env }, once('epoch', away.leave));
    expect(run).toMatchObject({ state: 'ready', error: 'connection_lost' });
    await onSource(moveId, tenantId, 'connection_lost');
  });

  it('a target that is found open without a mark is shut before the source opens', async () => {
    const { moveId, tenantId } = await plantReady(multi.env, 'switching');
    await setHosted(multi.env, tenantId, 'read_only', 'active');
    setTarget(`state = 'draining'`);
    const run = await turn(moveId);
    expect(run).toMatchObject({ state: 'ready', error: 'database_not_active' });
    await onSource(moveId, tenantId, 'database_not_active');
  });

  it('a target that is found open without a mark is marked before it is shut', async () => {
    const { moveId, tenantId } = await plantReady(multi.env, 'switching');
    await setHosted(multi.env, tenantId, 'read_only', 'active');
    const dying = dyingAt(multi.env, moveId, 'target incoming');
    await turn(moveId, { env: dying.env, signal: dying.signal }, { at: dying.at });
    expect(dying.died()).toBe(true);
    // It is still open, and away for the next run: the source stays shut.
    const away = leaving();
    away.leave();
    let pauses = 0;
    const sleep = async (): Promise<void> => {
      pauses += 1;
      expect(await hosted(tenantId)).toEqual(['read_only', 'active']);
      if (pauses === 2) away.comeBack();
    };
    expect(await turn(moveId, { env: away.env, sleep })).toMatchObject(switched);
    expect(pauses).toBe(2);
    await onTarget(moveId, tenantId, []);
  });
});

// ---------- the target answers, and is not trusted ----------

/** What was compared before is not trusted: packages/db/test/copy/lost.test.ts has the lost rows. */
describe('a target that is found in the switch, before the route names it,', () => {
  /** As a run leaves it that was killed before it asked the target to open. */
  async function plantShut() {
    const planted = await plantReady(multi.env, 'switching');
    await setHosted(multi.env, planted.tenantId, 'read_only');
    return planted;
  }
  const refusing: MoveHook = {
    name: 'no',
    beforeSwitch() {
      throw Object.assign(new Error('no'), { code: 'no_says' });
    },
  };

  it.each<Hosted>(['incoming', 'active'])('%s: compared again before it opens', async (target) => {
    const { moveId, tenantId } = await plantShut();
    await setHosted(multi.env, tenantId, undefined, target);
    const role = newRow('tenant.user_roles', tenantId);
    await withConn(
      'migrator',
      'tenant',
      (c) => writeTenant(c, tenantId, (tx) => insertRow(tx, 'tenant.user_roles', role)),
      multi.env,
    );
    expect(await turn(moveId)).toMatchObject(switched);
    expect(eventsOf('db.move_verified')).toHaveLength(1);
    await onTarget(moveId, tenantId, [String(role.role_id)]);
  });

  it.each<Hosted>(['incoming', 'active'])(
    '%s: shut when the window fails then, and the tenant works on its source',
    async (target) => {
      const { moveId, tenantId } = await plantShut();
      await setHosted(multi.env, tenantId, undefined, target);
      const run = await turn(moveId, { hooks: [refusing] });
      expect(run).toMatchObject({ state: 'ready', next: 'window', error: 'no_says' });
      await onSource(moveId, tenantId, 'no_says');
    },
  );

  /** A run that finds the target open is killed before `point`; whether it was still open then. */
  const AGAIN: [MovePoint, boolean][] = [
    ['target incoming', true],
    ['source read_only', false],
    ['state verifying', false],
    ['state switching', false],
    ['target active', false],
    ['route', true],
  ];
  async function plantKilledAgain(point: MovePoint) {
    const planted = await plantReady(multi.env);
    const before = [await write(planted.tenantId)];
    for (const at of ['route', point] as const) {
      const dying = dyingAt(multi.env, planted.moveId, at);
      const deps = { env: dying.env, signal: dying.signal };
      await turn(planted.moveId, deps, { at: dying.at });
      expect(dying.died(), at).toBe(true);
    }
    return { ...planted, before };
  }

  it.each(AGAIN)('active, killed before "%s": the next run ends it', async (point, open) => {
    const { moveId, tenantId, before } = await plantKilledAgain(point);
    expect(await hosted(tenantId)).toEqual(['read_only', open ? 'active' : 'incoming']);
    expect(await turn(moveId)).toMatchObject(switched);
    await onTarget(moveId, tenantId, before);
  });

  it.each(AGAIN)('active, killed before "%s", and then away', async (point, open) => {
    const { moveId, tenantId, before } = await plantKilledAgain(point);
    const found = await hosted(tenantId);
    const { state } = await move(moveId);
    const env: Env = { ...multi.env, MIGRATOR_TENANT_DATABASE_URL_B: NOWHERE };
    let pauses = 0;
    const sleep = async (): Promise<void> => {
      pauses += 1;
      expect(await hosted(tenantId)).toEqual(found);
      if (pauses === 2) Object.assign(env, multi.env);
    };
    const run = await turn(moveId, { env, sleep });
    if (state === 'verifying') {
      // It was seen shut before this state was stored, so the tenant need not wait for it.
      expect(open).toBe(false);
      expect(run).toMatchObject({ state: 'ready', error: 'connection_lost' });
      await onSource(moveId, tenantId, 'connection_lost');
      return;
    }
    expect(run).toMatchObject(switched);
    expect(pauses).toBe(2);
    await onTarget(moveId, tenantId, before);
  });

  it('and out of service: the window is given up', async () => {
    const { moveId, tenantId } = await plantShut();
    setTarget(`state = 'draining'`);
    expect(await turn(moveId)).toMatchObject({ state: 'ready', error: 'database_not_active' });
    await onSource(moveId, tenantId, 'database_not_active');
  });

  it.each<Hosted>(['incoming', 'active', null])(
    'and says %s of a tenant that was sent elsewhere by hand: nothing is changed',
    async (target) => {
      const { moveId, tenantId } = await plantShut();
      await setHosted(multi.env, tenantId, undefined, target);
      multi.platform.psql(`update platform.tenants set database_id = 'b' where id = '${tenantId}'`);
      const run = await turn(moveId);
      expect(run).toMatchObject({ state: 'switching', error: 'route_differs' });
      expect(await hosted(tenantId)).toEqual(['read_only', target]);
    },
  );

  it('is waited for while a run that was cut off still opens it', async () => {
    const { moveId, tenantId } = await plantShut();
    const late = await lateState('b', tenantId, 'active');
    const limits = { windowLock: { lockMs: 2_000, pauseMs: 50, totalMs: 4_000 } };
    // Taken for shut, it would be open beside the source once this hook gives the window up.
    const run = turn(moveId, { hooks: [refusing] }, limits);
    await late.commit();
    expect(await run).toMatchObject({ state: 'ready', error: 'no_says' });
    await onSource(moveId, tenantId, 'no_says');
  });
});

// ---------- after the switch ----------

describe('the queue and the hooks', () => {
  it.each(['client', 'admin'])(
    'a rebuild that throws for %s: both again by the next run',
    async (bad) => {
      const { moveId, tenantId } = await plantReady(multi.env);
      const calls: string[] = [];
      const rebuild =
        (failing: string): MoveDeps['rebuildPointers'] =>
        async ({ role }) => {
          calls.push(role);
          if (role === failing) throw Object.assign(new Error('postgres://x'), { code: '42501' });
        };
      const run = await turn(moveId, { rebuildPointers: rebuild(bad) });
      expect(run).toMatchObject({ state: 'switched', next: 'finish', error: 'rebuild_failed' });
      expect(eventsOf('db.move_rebuild_failed')).toMatchObject([{ role: bad, error: '42501' }]);
      const { stats } = await move(moveId);
      expect(stats).toMatchObject({ sourceMoved: true });
      expect(stats).not.toHaveProperty('queueRebuilt');
      // The tenant works on the target meanwhile.
      await write(tenantId);
      calls.length = 0;
      expect(await turn(moveId, { rebuildPointers: rebuild('nobody') })).toMatchObject(switched);
      expect(calls).toEqual(['client', 'admin']);
      expect((await move(moveId)).stats).toMatchObject(marks);
    },
  );

  /** Three hooks that write down each call. */
  function hooksOf(calls: unknown[], failing: Partial<Record<string, string>> = {}): MoveHook[] {
    const call = (name: string, point: string) => async (hooked: HookedMove, ctx: object) => {
      const { state } = await move(hooked.id);
      calls.push([name, point, state]);
      expect(Object.keys(ctx).sort()).toEqual(['log', 'signal']);
      if (failing[point] === name) throw Object.assign(new Error('no'), { code: `${name}_says` });
    };
    return ['one', 'two'].map((name) => ({
      name,
      preflight: call(name, 'preflight'),
      beforeSwitch: call(name, 'beforeSwitch'),
      afterSwitch: call(name, 'afterSwitch'),
    }));
  }
  const pair = (point: string, state: MoveState) =>
    ['one', 'two'].map((name) => [name, point, state]);

  it('are called at three points, one after the other, with the move and its databases', async () => {
    const { moveId, tenantId } = await plantMove(multi.env);
    await setMove(multi.env, moveId, 'notice_hours = 0, window_at = now()');
    const calls: unknown[] = [];
    let seen: HookedMove | undefined;
    const last: MoveHook = {
      name: 'last',
      beforeSwitch(hooked, { log, signal }) {
        seen = hooked;
        expect(signal.aborted).toBe(false);
        log('test.hook', { files: 3 });
      },
    };
    const deps = { hooks: [...hooksOf(calls), last] };
    expect(await turn(moveId, deps)).toMatchObject({ state: 'copying' });
    expect(calls.splice(0)).toEqual(pair('preflight', 'scheduled'));
    expect(await turn(moveId, { ...deps, wait: true })).toMatchObject(switched);
    // Every check of the engine is followed by theirs: of the new run, and of the window.
    expect(calls).toEqual([
      ...pair('preflight', 'copying'),
      ...pair('preflight', 'ready'),
      ...pair('beforeSwitch', 'verifying'),
      ...pair('afterSwitch', 'switched'),
    ]);
    const [main, b] = ['main', 'b'].map((id) => ({
      id,
      kind: 'shared',
      state: 'active',
      acceptsNew: true,
      region: expect.any(String),
      host: expect.any(String),
    }));
    expect(seen).toMatchObject({ id: moveId, tenantId, from: main, to: b });
    expect(eventsOf('test.hook')).toMatchObject([{ hook: 'last', move: moveId, files: 3 }]);
    expect((await move(moveId)).stats).toMatchObject({ hooks: { one: 'done', two: 'done' } });
  });

  it('a throw in preflight refuses: a scheduled move ends, a window does not open', async () => {
    const calls: unknown[] = [];
    const hooks = hooksOf(calls, { preflight: 'one' });
    const early = await plantMove(multi.env);
    const run = await turn(early.moveId, { hooks });
    expect(run).toMatchObject({ state: 'failed', error: 'one_says' });
    expect(run.refusals).toMatchObject([{ code: 'one_says', detail: ['one'] }]);
    const { moveId, tenantId } = await plantReady(multi.env);
    expect(await turn(moveId, { hooks })).toMatchObject({ state: 'ready', error: 'one_says' });
    expect(calls).toEqual([
      ['one', 'preflight', 'scheduled'],
      ['one', 'preflight', 'ready'],
    ]);
    expect(await hosted(tenantId)).toEqual([null, 'incoming']);
  });

  it('a throw in beforeSwitch gives up, and the hooks after it are not called', async () => {
    const calls: unknown[] = [];
    const { moveId, tenantId } = await plantReady(multi.env);
    const run = await turn(moveId, { hooks: hooksOf(calls, { beforeSwitch: 'one' }) });
    expect(run).toMatchObject({ state: 'ready', error: 'one_says' });
    expect(calls.at(-1)).toEqual(['one', 'beforeSwitch', 'verifying']);
    await onSource(moveId, tenantId, 'one_says');
  });

  it('a throw in afterSwitch is kept, and only that hook is called again', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    const calls: unknown[] = [];
    const run = await turn(moveId, { hooks: hooksOf(calls, { afterSwitch: 'one' }) });
    expect(run).toMatchObject({ state: 'switched', next: 'finish', error: 'hook_failed' });
    expect(eventsOf('db.move_hook_failed')).toMatchObject([{ hook: 'one', error: 'one_says' }]);
    expect((await move(moveId)).stats).toMatchObject({
      ...marks,
      hooks: { one: 'one_says', two: 'done' },
    });
    await write(tenantId);
    calls.length = 0;
    // A run without that hook does not count it as done.
    expect(await turn(moveId, { hooks: [] })).toMatchObject({ next: 'finish' });
    expect((await move(moveId)).stats.hooks).toEqual({ one: 'hook_missing', two: 'done' });
    expect(await turn(moveId, { hooks: hooksOf(calls) })).toMatchObject(switched);
    expect(calls).toEqual([['one', 'afterSwitch', 'switched']]);
    expect((await move(moveId)).stats.hooks).toEqual({ one: 'done', two: 'done' });
  });
});

// ---------- what a run finds ----------

describe('what a run does with what it finds', () => {
  /** state, source, target; then the state after one unit of work, with its error. */
  const rows: [MoveState, Hosted, Hosted, MoveState, (string | null)?][] = [
    ['scheduled', null, null, 'copying'],
    ['scheduled', 'active', 'moved', 'copying'],
    ['copying', null, null, 'ready'],
    ['copying', 'active', 'moved', 'ready'],
    ['copying', 'active', 'incoming', 'ready'],
    ['ready', null, 'incoming', 'switched'],
    ['ready', 'active', 'incoming', 'switched'],
    ['read_only', 'read_only', 'incoming', 'switched'],
    ['verifying', 'read_only', 'incoming', 'switched'],
    ['read_only', null, 'incoming', 'ready', 'interrupted'],
    ['read_only', 'active', 'incoming', 'ready', 'interrupted'],
    ['verifying', 'active', 'incoming', 'ready', 'interrupted'],
    ['switching', 'read_only', 'incoming', 'switched'],
    ['switching', 'read_only', 'active', 'switched'],
    ['switching', 'active', 'incoming', 'ready', 'interrupted'],
    // As the target was before the copy began: it came back from a backup of then.
    ['switching', 'read_only', null, 'ready', 'target_restored'],
    ['switching', 'read_only', 'moved', 'ready', 'target_restored'],
  ];

  it.each(rows)('%s with %s and %s: %s', async (state, source, target, after, error = null) => {
    const { moveId, tenantId } = await plantReady(multi.env, state);
    await setHosted(multi.env, tenantId, source, target);
    expect(await turn(moveId)).toMatchObject({ state: after, error, ended: null });
    const sides = await hosted(tenantId);
    if (after === 'switched') expect(sides).toEqual(['moved', 'active']);
    else if (error) await onSource(moveId, tenantId, error);
    else expect(sides[1]).toBe('incoming');
  });

  it.each<[Hosted, object, string[]]>([
    ['read_only', {}, ['client', 'admin']],
    ['moved', {}, ['client', 'admin']],
    ['moved', { sourceMoved: true }, ['client', 'admin']],
    ['moved', marks, []],
  ])('switched with %s and the marks %o', async (source, stats, roles) => {
    const { moveId, tenantId } = await plantReady(multi.env, 'switched');
    await setHosted(multi.env, tenantId, source, 'active');
    const set = `cleanup_after = now() + interval '1 day', stats = '${JSON.stringify(stats)}'`;
    await setMove(multi.env, moveId, set);
    multi.platform.psql(`update platform.tenants set database_id = 'b' where id = '${tenantId}'`);
    const calls: string[] = [];
    const rebuildPointers: MoveDeps['rebuildPointers'] = async ({ role }) => calls.push(role);
    expect(await turn(moveId, { rebuildPointers })).toMatchObject(switched);
    expect(calls).toEqual(roles);
    expect(await hosted(tenantId)).toEqual(['moved', 'active']);
    expect((await move(moveId)).stats).toEqual(marks);
  });

  it.each<MoveState>(['done', 'aborted', 'failed'])('%s: nothing', async (state) => {
    const { moveId, tenantId } = await plantReady(multi.env, state);
    const before = await move(moveId);
    expect(await turn(moveId)).toMatchObject({ state, next: null, error: null });
    expect(await move(moveId)).toEqual(before);
    expect(await hosted(tenantId)).toEqual([null, 'incoming']);
  });

  /** Both sides open, one side of another move, and one that is shut where it should be open. */
  const WRONG: [Hosted, Hosted][] = [
    ['active', 'active'],
    [null, 'active'],
    ['incoming', 'incoming'],
    ['moved', 'incoming'],
    ['read_only', 'restored'],
  ];
  /** In `switching` the table above has it: a move there cannot be aborted by hand. */
  const NO_ROW: [Hosted, Hosted] = ['read_only', null];
  it.each<MoveState>(['copying', 'ready', 'read_only', 'verifying', 'switching', 'switched'])(
    '%s with any other pair: not_hosted, and nothing is changed',
    async (state) => {
      const { moveId, tenantId } = await plantReady(multi.env, state);
      for (const [source, target] of state === 'switching' ? WRONG : [...WRONG, NO_ROW]) {
        expect(fitsHosting(state, source, target)).toBe(false);
        await setHosted(multi.env, tenantId, source, target);
        // Not through `turn`: a tenant that is open on both sides is what this case plants.
        const deps = {
          env: multi.env,
          wait: false,
          log: () => {},
          rebuildPointers: async () => {},
        };
        const run = await runMove(moveId, deps);
        expect(run, `${source}, ${target}`).toMatchObject({ state, error: 'not_hosted' });
        const detail = [`main: ${source ?? 'no row'}`, `b: ${target ?? 'no row'}`];
        expect(run.refusals).toMatchObject([{ code: 'not_hosted', detail }]);
        expect(await hosted(tenantId)).toEqual([source, target]);
      }
      expect(routeOf(tenantId)).toMatch(/^main /);
    },
  );

  it('waits for a run that was cut off while it opened the source again', async () => {
    const { moveId, tenantId } = await plantReady(multi.env, 'switching');
    await setHosted(multi.env, tenantId, 'read_only');
    const late = await lateState('main', tenantId, 'active');
    const limits = { windowLock: { lockMs: 2_000, pauseMs: 50, totalMs: 4_000 } };
    const run = turn(moveId, {}, limits);
    await late.commit();
    expect(await run).toMatchObject({ state: 'ready', error: 'interrupted' });
    await onSource(moveId, tenantId, 'interrupted');
  });

  it('a run that waits finishes giving up, then opens the window again by itself', async () => {
    const { moveId, tenantId } = await plantReady(multi.env, 'verifying');
    const before = [await write(tenantId)];
    expect(await turn(moveId, { wait: true })).toMatchObject(switched);
    expect(eventsOf('db.move_window_failed')).toMatchObject([{ error: 'interrupted' }]);
    await onTarget(moveId, tenantId, before);
  });
});
