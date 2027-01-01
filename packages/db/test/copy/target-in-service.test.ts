// A move and the life of its databases (finding TS6B-F45, track TS6D; migration 3032). A removal looks
// inside a `retired` database once and then drops it. So a move only fills a database that is in
// service at the moment it writes, looked at in the same statement: when it is scheduled, when its copy
// begins, when its window opens and right before its switch; a copy that runs ends when its target is
// closed. And a database that an open move names, as its target or with the old copy still in it, can
// be disabled, but it is not retired, which a removal needs. The removal itself:
// ../hosts/remove.slow.test.ts. On three databases of this file, for its cases change the registry.
import type postgres from 'postgres';
import { afterAll, afterEach, beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import type { MoveState, SqlRunner } from '../../src/contract.ts';
import { requestAbort } from '../../src/copy/clean.ts';
import { type MoveDeps, type MoveLimits, type MoveRun, runMove } from '../../src/copy/move.ts';
import type { TableName } from '../../src/copy/policies.ts';
import { setState } from '../../src/copy/rows.ts';
import type { CopySide } from '../../src/copy/session.ts';
import { newId } from '../../src/id.ts';
import { platformRunner } from '../../src/move-guard.ts';
import { scheduleTenantMove } from '../../src/move-schedule.ts';
import { DatabasesError, setDatabase } from '../../src/registry-write.ts';
import { endTenantPools } from '../../src/tenant-db.ts';
import { pollUntil } from '../../src/testing.ts';
import { createMultiTenant } from '../multi.ts';
import {
  FAST,
  hostedAt,
  moveOf,
  plantMove,
  plantReady,
  rowsByTable,
  scratchMulti,
  seedEveryTable,
  setMove,
  sharesOfTables,
} from './kit.ts';

const multi = scratchMulti('inservice');
afterAll(endTenantPools);

/** The same few connections to the platform database for every case. */
const connections = new Map<string, postgres.Sql>();
const sqlOf = (who: 'mover' | 'owner' | 'admin'): postgres.Sql => {
  const sql =
    connections.get(who) ?? multi.platform.connect(who === 'admin' ? 'admin' : 'migrator');
  connections.set(who, sql);
  return sql;
};

let lines: string[] = [];
beforeEach(() => {
  lines = [];
});
const said = (event: string): boolean => lines.some((line) => line.startsWith(`${event} `));

/** What a target must not be. The last two are kept from being `active` by the registry's own guard. */
const AWAY: readonly (readonly [what: string, set: string])[] = [
  ['draining', `state = 'draining'`],
  ['disabled', `state = 'disabled'`],
  ['under removal', `provider_ref = '{"removing": "true"}'`],
  ['removed', `removed_ref = '{}'`],
];
const IN_SERVICE = `state = 'active', provider_ref = '{}', removed_ref = null`;
/** Changes `b` past the triggers, as the owner of the table could. */
const setB = (set: string): string =>
  multi.platform.psql(
    `set session_replication_role = replica; update platform.databases set ${set} where id = 'b'`,
  );
afterEach(() => void setB(IN_SERVICE));

const sides: Partial<Record<'main' | 'b', CopySide>> = {};
/** One connection of the test itself to a database, kept for the file. */
function side(id: 'main' | 'b'): CopySide {
  sides[id] ??= { databaseId: id, lanes: [platformRunner(multi[id].connect())] };
  return sides[id];
}
const lane = (id: 'main' | 'b'): SqlRunner => side(id).lanes[0] as SqlRunner;
const routeOf = (tenantId: string): string =>
  multi.platform.psql(`select database_id from platform.tenants where id = '${tenantId}'`);

const inTwoDays = () => new Date(Date.now() + 49 * 60 * 60_000);
const schedule = (platform: SqlRunner, tenantId: string) =>
  scheduleTenantMove(
    platform,
    { tenantId, toDatabaseId: 'b', windowAt: inTwoDays(), reason: 'a test' },
    { hasFiles: false },
  );
const movesOf = (tenantId: string): string =>
  multi.platform.psql(`select count(*) from platform.tenant_moves where tenant_id = '${tenantId}'`);
/** `platform`, with `act` done once, right before the first statement that holds `text`. */
function before(platform: SqlRunner, text: string, act: () => unknown): SqlRunner {
  let done = false;
  return {
    async query(statement, params) {
      if (!done && statement.includes(text)) {
        done = true;
        await act();
      }
      return platform.query(statement, params);
    },
  };
}
/** The message of the refusal, or `accepted`. */
const answer = (going: Promise<unknown>): Promise<string> =>
  going.then(
    () => 'accepted',
    (error: Error) => error.message,
  );
/**
 * Until a statement with `text` waits for a lock on the platform database. It gives up before its case
 * does, so that the transaction the case holds ends before the next `setB` waits for it.
 */
const waiting = (text: string): Promise<boolean> =>
  pollUntil(
    async () =>
      multi.platform.psql(
        `select exists (select from pg_stat_activity
                         where datname = current_database() and wait_event_type = 'Lock'
                           and pid <> pg_backend_pid() and query like '%${text}%')`,
      ) === 't',
    2_500,
  );

// ---------- a move fills only a database that is in service ----------

describe('the schedule of a move', () => {
  /** Why no move was scheduled; null when one was. */
  const codesOf = async (going: ReturnType<typeof schedule>): Promise<string[] | null> => {
    const planned = await going;
    return 'problems' in planned ? planned.problems.map(({ code }) => code) : null;
  };

  it.each(AWAY)('writes no move to a target that is %s since the look at it', async (_, set) => {
    const { tenantId } = await createMultiTenant(multi.env, 'main');
    // The staff API schedules with the role of the staff server.
    const platform = platformRunner(sqlOf('admin'));
    const closes = before(platform, 'insert into platform.tenant_moves', () => setB(set));
    expect(await codesOf(schedule(closes, tenantId))).toEqual(['target_not_active']);
    expect(movesOf(tenantId)).toBe('0');
    // The look before the insert sees it as well.
    const later = schedule(platformRunner(sqlOf('admin')), tenantId);
    expect(await codesOf(later)).toEqual(['target_not_active']);
  });

  it('waits for a change of the target that is not committed yet, and says what it is then', async () => {
    const { tenantId } = await createMultiTenant(multi.env, 'main');
    const planned = await sqlOf('owner').begin(async (tx) => {
      await tx.unsafe(`update platform.databases set state = 'draining' where id = 'b'`);
      const going = schedule(platformRunner(sqlOf('mover')), tenantId);
      await waiting('insert into platform.tenant_moves');
      return { going };
    });
    expect(await codesOf(planned.going)).toEqual(['target_not_active']);
    expect(movesOf(tenantId)).toBe('0');
  });

  it('that is not committed yet holds a retiring of the target back, which is then refused', async () => {
    const { tenantId } = await createMultiTenant(multi.env, 'main');
    const closing = await sqlOf('mover').begin(async (tx) => {
      expect(await schedule(platformRunner(tx), tenantId)).toHaveProperty('id');
      const going = answer(
        sqlOf('owner').unsafe(`update platform.databases set state = 'retired' where id = 'b'`),
      );
      await waiting('update platform.databases set state');
      return { going };
    });
    expect(await closing.going).toBe('DATABASE_IN_MOVE');
  });
});

describe('a change of state', () => {
  const INTO: readonly (readonly [MoveState, MoveState])[] = [
    ['scheduled', 'copying'],
    ['ready', 'copying'],
    ['ready', 'read_only'],
    ['verifying', 'switching'],
  ];

  it.each(INTO.flatMap(([from, to]) => AWAY.map(([what, set]) => [from, to, what, set] as const)))(
    'from %s to %s is refused for a target that is %s, and nothing is written',
    async (from, to, _, set) => {
      const { moveId } = await plantMove(multi.env, from);
      const was = await moveOf(multi.env, moveId);
      const platform = platformRunner(sqlOf('mover'));
      setB(set);
      await expect(setState(platform, moveId, from, to, { error: 'late' })).rejects.toMatchObject({
        code: 'database_not_active',
        found: from,
      });
      expect(await moveOf(multi.env, moveId)).toEqual(was);
      // What leads back, and what follows the switch, never asks for it.
      await setState(platform, moveId, from, 'ready');
      setB(IN_SERVICE);
      await setState(platform, moveId, 'ready', from);
      await setState(platform, moveId, from, to);
      expect((await moveOf(multi.env, moveId)).state).toBe(to);
    },
  );

  it.each(INTO)(
    'from %s to %s waits for a change of the target that is not committed yet',
    async (from, to) => {
      const { moveId } = await plantMove(multi.env, from);
      const mover = platformRunner(sqlOf('mover'));
      const going = await sqlOf('owner').begin(async (tx) => {
        await tx.unsafe(`update platform.databases set state = 'draining' where id = 'b'`);
        const stored = answer(setState(mover, moveId, from, to));
        await waiting('update platform.tenant_moves');
        return { stored };
      });
      expect(await going.stored).toContain('database_not_active');
      expect((await moveOf(multi.env, moveId)).state).toBe(from);
    },
  );
});

/** One unit of work of a move, without a throttle. */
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
    { windowLock: { lockMs: 100, pauseMs: 50, totalMs: 600 }, ...limits },
  );

describe('a run whose target is closed after its checks', () => {
  const error = 'database_not_active';
  const close = () => void setB(`state = 'draining'`);

  it('begins no copy, puts itself off, and ends by its checks at the next turn', async () => {
    const { moveId, tenantId } = await plantMove(multi.env);
    const hooks = [{ name: 'closes', preflight: close }];
    const run = await turn(moveId, { hooks });
    expect(run).toMatchObject({ state: 'scheduled', next: 'start', error });
    expect(await hostedAt(multi.env, tenantId)).toEqual([null, null]);
    expect(said('db.move_copying')).toBe(false);
    expect(await turn(moveId)).toMatchObject({ state: 'failed', error: 'database_state' });
  });

  it.each(AWAY)(
    'copies nothing in a later run while it is %s, and goes on after that',
    async (_, set) => {
      const { moveId, tenantId } = await plantMove(multi.env);
      expect(await turn(moveId)).toMatchObject({ state: 'copying', error: null });
      setB(set);
      const was = (await moveOf(multi.env, moveId)).cursor;
      expect(await turn(moveId)).toMatchObject({ state: 'copying', error: 'database_state' });
      expect((await moveOf(multi.env, moveId)).cursor).toEqual(was);
      expect(await hostedAt(multi.env, tenantId)).toEqual([null, 'incoming']);
      setB(IN_SERVICE);
      expect(await turn(moveId)).toMatchObject({ state: 'copying', error: null });
    },
  );

  it('ends a copy that runs, and the move can still be given up', async () => {
    const { moveId, tenantId } = await plantMove(multi.env);
    const tables = sharesOfTables(4)[0] as TableName[];
    await seedEveryTable(lane('main'), tenantId, tables);
    const kept = await rowsByTable(side('main'), tenantId);
    const withRows = /^db\.move_table .*"rows":[1-9]/;
    const copied = () => lines.filter((line) => withRows.test(line)).length;
    const log = (line: string) => {
      lines.push(line);
      // Staff disable it after the first table that had a row.
      if (copied() === 1) setB(`state = 'disabled'`);
    };
    // A run that did not end would wait for its window: the first long pause is the one of `ready`.
    const stop = new AbortController();
    const sleep = async (ms: number) => {
      if (ms > 60_000) stop.abort();
    };
    const run = await turn(moveId, { wait: true, log, sleep, signal: stop.signal });
    expect(run).toMatchObject({ state: 'copying', next: 'copy', error, ended: null });
    // The batch that was on its way when the run looked is the last one.
    expect(copied()).toBeLessThanOrEqual(2);
    expect(copied()).toBeLessThan(tables.length);
    expect((await moveOf(multi.env, moveId)).cursor.copy).not.toHaveProperty('copied');

    // The target answers: its rows go, and the tenant never left its source.
    await requestAbort(platformRunner(sqlOf('owner')), moveId);
    expect(await turn(moveId)).toMatchObject({ state: 'aborted', error: null });
    expect(await hostedAt(multi.env, tenantId)).toEqual([null, null]);
    expect(Object.values(await rowsByTable(side('b'), tenantId)).flat()).toEqual([]);
    expect(await rowsByTable(side('main'), tenantId)).toEqual(kept);
    expect(routeOf(tenantId)).toBe('main');
  }, 60_000);

  it('ends a run that waits for its window, at the next beat', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    await setMove(multi.env, moveId, `window_at = now() + interval '2 days'`);
    let pauses = 0;
    const sleep = async (): Promise<void> => {
      pauses += 1;
      if (pauses > 1) throw new Error('the run went on after its target was disabled');
      setB(`state = 'disabled'`);
      // Long enough for two beats.
      await new Promise((done) => setTimeout(done, 400));
      // In service again before the run reads anything else: only a beat can have seen it.
      setB(IN_SERVICE);
    };
    const run = await turn(moveId, { wait: true, sleep }, { beatMs: 100 });
    expect(run).toMatchObject({ state: 'ready', next: 'round', error, ended: null });
    expect(pauses).toBe(1);
    expect(await hostedAt(multi.env, tenantId)).toEqual([null, 'incoming']);
  });

  it('opens no window: the workspace was never read-only', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    const run = await turn(
      moveId,
      {},
      {
        async at(point) {
          if (point === 'state read_only') close();
        },
      },
    );
    expect(run).toMatchObject({ state: 'ready', next: 'window', error });
    expect(said('db.move_read_only')).toBe(false);
    expect((await moveOf(multi.env, moveId)).readOnlyStartedAt).toBeNull();
    expect(await hostedAt(multi.env, tenantId)).toEqual([null, 'incoming']);
  });

  it('gives its window up before the switch begins', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    const points: string[] = [];
    const run = await turn(
      moveId,
      {},
      {
        async at(point) {
          points.push(point);
          if (point === 'state switching') close();
        },
      },
    );
    expect(run).toMatchObject({ state: 'ready', next: 'window', error });
    expect(points).toContain('state switching');
    // The first part of the switch.
    expect(points).not.toContain('sequences');
    expect(await hostedAt(multi.env, tenantId)).toEqual(['active', 'incoming']);
    setB(IN_SERVICE);
    expect(await turn(moveId)).toMatchObject({ state: 'switched', error: null });
  });

  it('gives its window up after 5 s when somebody holds the row of the target', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    const holder = multi.platform.connect();
    let held = false;
    const run = await turn(
      moveId,
      {},
      {
        async at(point) {
          if (point !== 'state switching') return;
          await holder.unsafe('begin');
          // Should the run wait without an end, the case ends all the same.
          await holder.unsafe(`set local idle_in_transaction_session_timeout = '15s'`);
          await holder.unsafe(`update platform.databases set note = 'a test' where id = 'b'`);
          held = true;
        },
      },
    );
    expect(held).toBe(true);
    expect(run).toMatchObject({ state: 'ready', next: 'window', error: 'row_locked' });
    // Nobody has let go of the row, and the tenant works all the same.
    expect(await hostedAt(multi.env, tenantId)).toEqual(['active', 'incoming']);
    await holder.unsafe('rollback');
    expect(await turn(moveId)).toMatchObject({ state: 'switched', error: null });
  }, 30_000);
});

describe('a source that is disabled after the switch', () => {
  it('is cleaned all the same when it answers, and the tenant loses no row', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    const tables = sharesOfTables(8)[0] as TableName[];
    await seedEveryTable(lane('main'), tenantId, tables);
    expect(await turn(moveId)).toMatchObject({ state: 'switched', error: null });
    const moved = await rowsByTable(side('b'), tenantId);
    expect(Object.values(moved).flat().length).toBeGreaterThan(0);
    onTestFinished(() => {
      multi.platform.psql(
        `set session_replication_role = replica;
         update platform.databases set state = 'active' where id = 'main'`,
      );
    });
    await sqlOf('owner').unsafe(
      `update platform.databases set state = 'disabled' where id = 'main'`,
    );
    await setMove(multi.env, moveId, 'cleanup_after = now()');
    expect(await turn(moveId)).toMatchObject({ state: 'done', error: null });
    expect(await hostedAt(multi.env, tenantId)).toEqual(['moved', 'active']);
    expect(Object.values(await rowsByTable(side('main'), tenantId)).flat()).toEqual([]);
    expect(await rowsByTable(side('b'), tenantId)).toEqual(moved);
  }, 60_000);
});

// ---------- a database of an open move is not removed ----------

describe('a database that a move names', () => {
  const OPEN: readonly MoveState[] = [
    'scheduled',
    'copying',
    'ready',
    'read_only',
    'verifying',
    'switching',
    'switched',
    'cleaning',
  ];
  const OVER: readonly MoveState[] = ['done', 'aborted', 'failed'];
  const CLOSED = ['retired', 'preparing'] as const;

  /** Two empty databases that are registered alone, and a move between them that is in `state`. */
  async function plantBetween(state: MoveState): Promise<[from: string, to: string]> {
    const key = newId().replaceAll('-', '').slice(-12);
    const [from, to] = [`f${key}`, `t${key}`] as const;
    const { tenantId } = await createMultiTenant(multi.env, 'main');
    const move = newId();
    onTestFinished(() => {
      multi.platform.psql(
        `delete from platform.tenant_moves where id = '${move}';
         delete from platform.databases where id in ('${from}', '${to}')`,
      );
    });
    multi.platform.psql(
      `insert into platform.databases (id, region)
         select k, region from platform.databases, unnest(array['${from}', '${to}']) k where id = 'main';
       insert into platform.tenant_moves
         (id, tenant_id, from_database_id, to_database_id, state, window_at, reason)
         values ('${move}', '${tenantId}', '${from}', '${to}', '${state}', now(), 'a test')`,
    );
    return [from, to];
  }
  const stateOf = (id: string): string =>
    multi.platform.psql(`select state from platform.databases where id = '${id}'`);

  /** Sets it as the operator's command (`owner`) or the staff app (`admin`) does, past no trigger. */
  const setAs = (role: 'owner' | 'admin', id: string, to: string): Promise<string> =>
    answer(sqlOf(role).unsafe('update platform.databases set state = $2 where id = $1', [id, to]));

  it.each(OPEN)('is not removed while the move is %s, whoever asks', async (state) => {
    for (const id of await plantBetween(state)) {
      for (const role of ['owner', 'admin'] as const) {
        for (const to of CLOSED) {
          expect(await setAs(role, id, to), `${role} ${to}`).toBe('DATABASE_IN_MOVE');
        }
      }
      const refused = setDatabase(sqlOf('owner'), { id, state: 'retired' });
      await expect(refused).rejects.toBeInstanceOf(DatabasesError);
      await expect(refused).rejects.toThrow(
        `an open move of a tenant names database ${id}, so it cannot be set to retired; ` +
          'see pnpm db:move list --open: before its switch a move can be given up, after it wait ' +
          'until its old copy is removed; the database can be set to draining or disabled meanwhile',
      );
      expect(stateOf(id)).toBe('active');
      for (const to of ['draining', 'active']) {
        expect(await setAs('owner', id, to)).toBe('accepted');
      }
    }
  });

  it.each(OPEN)(
    'can leave the work while the move is %s, and is not removed from there',
    async (state) => {
      for (const id of await plantBetween(state)) {
        for (const role of ['owner', 'admin'] as const) {
          expect(await setAs(role, id, 'disabled')).toBe('accepted');
          for (const to of CLOSED) {
            expect(await setAs(role, id, to), `${role} ${to}`).toBe('DATABASE_IN_MOVE');
          }
          expect(stateOf(id)).toBe('disabled');
          expect(await setAs('owner', id, 'active')).toBe('accepted');
        }
        await setDatabase(sqlOf('owner'), { id, state: 'disabled' });
        await expect(setDatabase(sqlOf('owner'), { id, state: 'retired' })).rejects.toThrow(
          `an open move of a tenant names database ${id}`,
        );
        expect(stateOf(id)).toBe('disabled');
      }
    },
  );

  it.each(OVER)('is retired once the move is %s', async (state) => {
    const owner = sqlOf('owner');
    for (const id of await plantBetween(state)) {
      await setDatabase(owner, { id, state: 'disabled' });
      await setDatabase(owner, { id, state: 'retired' });
      expect(stateOf(id)).toBe('retired');
    }
  });

  it('and where tenants live is refused for them first, as before', async () => {
    await plantMove(multi.env);
    const closing = sqlOf('owner').unsafe(
      `update platform.databases set state = 'disabled' where id = 'main'`,
    );
    expect(await answer(closing)).toBe('DATABASE_IN_USE');
  });
});
