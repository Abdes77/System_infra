// A move and the life of its databases (finding TS6B-F45, track TS6D; migration 3032). A removal looks
// inside a `retired` database once and then drops it. So a move only fills a database that is in
// service at the moment it writes, looked at in the same statement: when it is scheduled, when its copy
// begins, when its window opens and right before its switch. And a database that an open move names, as
// its target or with the old copy still in it, is not taken out of service. The removal itself:
// ../hosts/remove.slow.test.ts. On three databases of this file, for its cases change the registry.
import type postgres from 'postgres';
import { afterAll, afterEach, beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import type { MoveState, SqlRunner } from '../../src/contract.ts';
import { type MoveDeps, type MoveLimits, type MoveRun, runMove } from '../../src/copy/move.ts';
import { setState } from '../../src/copy/rows.ts';
import { newId } from '../../src/id.ts';
import { platformRunner } from '../../src/move-guard.ts';
import { scheduleTenantMove } from '../../src/move-schedule.ts';
import { DatabasesError, setDatabase } from '../../src/registry-write.ts';
import { endTenantPools } from '../../src/tenant-db.ts';
import { pollUntil } from '../../src/testing.ts';
import { createMultiTenant } from '../multi.ts';
import { FAST, hostedAt, moveOf, plantMove, plantReady, scratchMulti } from './kit.ts';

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

const inTwoDays = () => new Date(Date.now() + 49 * 60 * 60_000);
const schedule = (platform: SqlRunner, tenantId: string) =>
  scheduleTenantMove(
    platform,
    { tenantId, toDatabaseId: 'b', windowAt: inTwoDays(), reason: 'a test' },
    { hasFiles: false },
  );
const movesOf = (tenantId: string): string =>
  multi.platform.psql(
    `select count(*) from platform.tenant_moves where tenant_id = '${tenantId}'`,
  );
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
/** Until a statement with `text` waits for a lock on the platform database. */
const waiting = (text: string): Promise<boolean> =>
  pollUntil(
    async () =>
      multi.platform.psql(
        `select exists (select from pg_stat_activity
                         where datname = current_database() and wait_event_type = 'Lock'
                           and pid <> pg_backend_pid() and query like '%${text}%')`,
      ) === 't',
  );

// ---------- a move fills only a database that is in service ----------

describe('the schedule of a move', () => {
  it.each(AWAY)('writes no move to a target that is %s since the look at it', async (_, set) => {
    const { tenantId } = await createMultiTenant(multi.env, 'main');
    // The staff API schedules with the role of the staff server.
    const platform = platformRunner(sqlOf('admin'));
    const closes = before(platform, 'insert into platform.tenant_moves', () => setB(set));
    expect(await schedule(closes, tenantId)).toHaveProperty('problems');
    expect(movesOf(tenantId)).toBe('0');
  });

  it('waits for a change of the target that is not committed yet, and says what it is then', async () => {
    const { tenantId } = await createMultiTenant(multi.env, 'main');
    const planned = await sqlOf('owner').begin(async (tx) => {
      await tx.unsafe(`update platform.databases set state = 'draining' where id = 'b'`);
      const going = schedule(platformRunner(sqlOf('mover')), tenantId);
      await waiting('insert into platform.tenant_moves');
      return { going };
    });
    const closed = await planned.going;
    expect('problems' in closed && closed.problems.map(({ code }) => code)).toEqual([
      'target_not_active',
    ]);
    expect(movesOf(tenantId)).toBe('0');
  });

  it('that is not committed yet holds a closing of the target back, which is then refused', async () => {
    const { tenantId } = await createMultiTenant(multi.env, 'main');
    const closing = await sqlOf('mover').begin(async (tx) => {
      expect(await schedule(platformRunner(tx), tenantId)).toHaveProperty('id');
      const going = answer(
        sqlOf('owner').unsafe(`update platform.databases set state = 'disabled' where id = 'b'`),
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
      await expect(
        setState(platform, moveId, from, to, { error: 'late' }),
      ).rejects.toMatchObject({ code: 'database_not_active', found: from });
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

describe('a run whose target is closed right after its checks', () => {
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
  const error = 'database_not_active';
  const close = () => void setB(`state = 'draining'`);

  it('begins no copy, puts itself off, and ends by its checks at the next turn', async () => {
    const { moveId, tenantId } = await plantMove(multi.env);
    const hooks = [{ name: 'closes', preflight: close }];
    expect(await turn(moveId, { hooks })).toMatchObject({ state: 'scheduled', next: 'start', error });
    expect(await hostedAt(multi.env, tenantId)).toEqual([null, null]);
    expect(said('db.move_copying')).toBe(false);
    expect(await turn(moveId)).toMatchObject({ state: 'failed', error: 'database_state' });
  });

  it('copies nothing more in a later run, and goes on once the target is back', async () => {
    const { moveId } = await plantMove(multi.env);
    expect(await turn(moveId)).toMatchObject({ state: 'copying', error: null });
    close();
    const was = (await moveOf(multi.env, moveId)).cursor;
    expect(await turn(moveId)).toMatchObject({ state: 'copying', error: 'database_state' });
    expect((await moveOf(multi.env, moveId)).cursor).toEqual(was);
    setB(IN_SERVICE);
    expect(await turn(moveId)).toMatchObject({ state: 'copying', error: null });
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
});

// ---------- a database of an open move stays in service ----------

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
  const CLOSED = ['disabled', 'retired', 'preparing'] as const;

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

  it.each(OPEN)('is not closed while the move is %s, whoever asks', async (state) => {
    for (const id of await plantBetween(state)) {
      for (const role of ['owner', 'admin'] as const) {
        const set = (to: string) =>
          answer(sqlOf(role).unsafe('update platform.databases set state = $2 where id = $1', [id, to]));
        for (const to of CLOSED) expect(await set(to), `${role} ${to}`).toBe('DATABASE_IN_MOVE');
      }
      const owner = sqlOf('owner');
      for (const to of ['draining', 'active']) {
        await owner.unsafe('update platform.databases set state = $2 where id = $1', [id, to]);
      }
      for (const to of ['disabled', 'retired'] as const) {
        const refused = setDatabase(owner, { id, state: to });
        await expect(refused).rejects.toBeInstanceOf(DatabasesError);
        await expect(refused).rejects.toThrow(
          `an open move of a tenant names database ${id}, so it cannot be set to ${to}; ` +
            'wait until the move is cleaned, or give it up (pnpm db:move list --open shows it)',
        );
      }
      expect(stateOf(id)).toBe('active');
    }
  });

  it.each(OVER)('is closed once the move is %s', async (state) => {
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
