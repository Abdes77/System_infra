// The end of a move (`copy/clean.ts`, TS6DS07d): given up before its switch, and the old copy removed
// after it. On three databases of this file, laid out like target `multi`: the cases change routes and
// end backends. A case that deletes compares what must stay, before and after (`keeping`): the rows of
// a neighbour in both databases and those of the copy the tenant is served from. A run is killed by
// `dyingAt`, which ends its platform connection at a point: from then on it can store nothing.
import { setTimeout as delay } from 'node:timers/promises';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
} from 'vitest';
import type { MoveState, SqlRunner } from '../../src/contract.ts';
import { ABORT_POINTS, CLEAN_POINTS } from '../../src/copy/clean.ts';
import { type HostingState, readHosting } from '../../src/copy/hosting.ts';
import {
  abortMove,
  type MoveDeps,
  type MoveLimits,
  type MoveRun,
  runMove,
} from '../../src/copy/index.ts';
import type { TableName } from '../../src/copy/policies.ts';
import type { CopySide } from '../../src/copy/session.ts';
import type { MovePoint } from '../../src/copy/window.ts';
import type { Env } from '../../src/env.ts';
import { platformRunner } from '../../src/move-guard.ts';
import { endTenantPools } from '../../src/tenant-db.ts';
import { pollUntil } from '../../src/testing.ts';
import { createMultiTenant } from '../multi.ts';
import {
  addMove,
  clientRoles,
  clientWrite,
  cutRunner,
  dyingAt,
  FAST,
  hostedAt,
  moveOf,
  openOnBothSides,
  plantMove,
  plantReady,
  rowsByTable,
  scratchMulti,
  seedEveryTable,
  setHosted,
  setMove,
  sharesOfTables,
  tenantOfMove,
} from './kit.ts';

const multi = scratchMulti('clean');
const openTwice = openOnBothSides(multi);
const DAY = 24 * 60 * 60_000;
type Db = 'main' | 'b';
type Hosted = HostingState | null;

/** Connections of the test itself. */
let sides: Record<Db, CopySide>;
let order: string[];
/** A tenant with rows in both databases that no case names. */
let neighbour: string;
const laneOf = (db: Db): SqlRunner => sides[db].lanes[0] as SqlRunner;

beforeAll(async () => {
  const side = (databaseId: Db): CopySide => ({
    databaseId,
    lanes: [platformRunner(multi[databaseId].connect())],
  });
  sides = { main: side('main'), b: side('b') };
  const tables = await laneOf('main').query<{ name: string }>(
    'select t as name from tenant_fn.purge_order() t',
  );
  order = tables.map(({ name }) => name);
  neighbour = (await createMultiTenant(multi.env, 'main')).tenantId;
  await seedEveryTable(laneOf('main'), neighbour);
  await seedEveryTable(laneOf('b'), neighbour);
}, 60_000);
afterAll(endTenantPools);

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
const eventsOf = (name: string): Record<string, unknown>[] =>
  lines
    .filter((line) => line.startsWith(`${name} `))
    .map((line) => JSON.parse(line.slice(name.length + 1)));

const move = (moveId: string) => moveOf(multi.env, moveId);
const hosted = (tenantId: string) => hostedAt(multi.env, tenantId);
const write = (tenantId: string) => clientWrite(multi.env, tenantId);
/** What staff do to a move that is `copying` or `ready`. */
const ASK = `cursor = cursor || '{"abort_requested": true}'`;

type Call = typeof runMove;
const caller =
  (call: Call) =>
  (moveId: string, deps: MoveDeps = {}, limits: MoveLimits = {}): Promise<MoveRun> =>
    call(
      moveId,
      {
        env: multi.env,
        wait: false,
        throttle: FAST,
        log: (line) => lines.push(line),
        rebuildPointers: async () => {},
        sleep: () => delay(5),
        ...deps,
      },
      {
        windowLock: { lockMs: 100, pauseMs: 50, totalMs: 600 },
        ...limits,
        async at(point) {
          // Not at each table: nothing opens a side between two of them.
          if (
            !point.startsWith('table ') &&
            (await openTwice(await tenantOfMove(multi.env, moveId)))
          )
            twice.push(point);
          await limits.at?.(point);
        },
      },
    );
const turn = caller(runMove);
const giveUp = caller(abortMove);

const aborted = { state: 'aborted', next: null, at: null, error: null, refusals: [], ended: null };
const done = { state: 'done', next: null, error: null, ended: null };

/** How many rows the tenant has in each table that has one, also in those a move does not copy. */
async function countsOf(db: Db, tenantId: string): Promise<Record<string, number>> {
  const tables = order.map((name): TableName => `tenant.${name}`);
  const rows = await rowsByTable(sides[db], tenantId, tables);
  return Object.fromEntries(
    Object.entries(rows).flatMap(([name, of]) => (of.length > 0 ? [[name, of.length]] : [])),
  );
}

/** Expects `fn` to change no row of the neighbour, nor of the tenant in the databases `live`. */
async function keeping(tenantId: string, live: readonly Db[], fn: () => Promise<void>) {
  const read = async () => {
    const [main, b] = await Promise.all(
      (['main', 'b'] as const).map(async (db) => {
        const found = [await rowsByTable(sides[db], neighbour)];
        if (live.includes(db)) found.push(await rowsByTable(sides[db], tenantId));
        return found;
      }),
    );
    return [main, b];
  };
  const before = await read();
  for (const copy of before.flatMap((found) => found ?? [])) {
    expect(Object.values(copy).flat().length).toBeGreaterThan(0);
  }
  await fn();
  expect(await read()).toEqual(before);
}

/** The tenant works on `main`, `b` has no row of it, and the hosting row there is `there`. */
async function backOnSource(moveId: string, tenantId: string, there: Hosted = null) {
  expect(await move(moveId)).toMatchObject({ state: 'aborted', error: null, switchedAt: null });
  const [source, target] = await hosted(tenantId);
  expect([null, 'active']).toContain(source);
  expect(target).toBe(there);
  expect(await countsOf('b', tenantId)).toEqual({});
  // No run copied after the abort was asked for.
  expect(eventsOf('db.move_table')).toEqual([]);
  const id = await write(tenantId);
  expect(await clientRoles(multi.env, tenantId)).toContain(id);
  const at = `select count(*) from tenant.user_roles where role_id = '${id}'`;
  expect([multi.main.psql(at), multi.b.psql(at)]).toEqual(['1', '0']);
}

const IN_WINDOW: readonly MoveState[] = ['read_only', 'verifying'];

/**
 * A move in a state before its switch, with rows of the tenant in every table, or each of `tables`, of
 * both databases.
 */
async function plantCopied(state: MoveState, tables?: readonly TableName[]) {
  if (state === 'scheduled') {
    const planted = await plantMove(multi.env);
    await seedEveryTable(laneOf('main'), planted.tenantId, tables);
    return planted;
  }
  const planted = await plantReady(multi.env, state);
  const { moveId, tenantId } = planted;
  await seedEveryTable(laneOf('main'), tenantId, tables);
  await seedEveryTable(laneOf('b'), tenantId, tables);
  const window = IN_WINDOW.includes(state);
  if (window) await setHosted(multi.env, tenantId, 'read_only');
  await setMove(
    multi.env,
    moveId,
    `stats = '{"targetHostingBefore": null}'${window ? ', read_only_started_at = now()' : ''}`,
  );
  return planted;
}

/** What an app role is told in a database that has the tenant's `moved` row. */
async function refusedIn(db: Db, tenantId: string): Promise<void> {
  for (const role of ['client', 'admin'] as const) {
    const app = platformRunner(multi[db].connect(role));
    for (const writes of [false, true]) {
      await expect(
        app.query('select hosting.enter($1::uuid, $2, $3)', [tenantId, db, writes]),
      ).rejects.toThrow('TENANT_MOVED');
    }
  }
}

// ---------- the abort ----------

describe('an abort', () => {
  // Each state with every table, in two cases, because each table takes its time.
  it.each(
    (['scheduled', 'copying', 'ready', 'read_only', 'verifying'] as const).flatMap((state) =>
      sharesOfTables(2).map((tables) => [state, tables[0], tables] as const),
    ),
  )(
    'from %s: the tenant works on the source, and the target is as before, tables from %s on',
    async (state, _from, tables) => {
      const { moveId, tenantId } = await plantCopied(state, tables);
      await keeping(tenantId, ['main'], async () => {
        expect(await giveUp(moveId)).toEqual(aborted);
      });
      const { readOnlyEndedAt } = await move(moveId);
      expect(readOnlyEndedAt !== null).toBe(IN_WINDOW.includes(state));
      await backOnSource(moveId, tenantId);
      // Once more it is no error, and a run finds nothing to do.
      const before = await move(moveId);
      expect(await giveUp(moveId)).toEqual(aborted);
      expect(await turn(moveId)).toEqual(aborted);
      expect(await move(moveId)).toEqual(before);
      // The target takes the tenant again.
      const next = await addMove(multi.env, tenantId);
      expect(await turn(next)).toMatchObject({ state: 'copying', error: null });
    },
  );

  it.each<MoveState>(['switching', 'switched', 'cleaning', 'done', 'failed'])(
    'from %s is refused with the state',
    async (state) => {
      const { moveId, tenantId } = await plantReady(multi.env, state);
      const before = await move(moveId);
      await expect(giveUp(moveId)).rejects.toMatchObject({
        code: 'move_state_changed',
        found: state,
      });
      expect(await move(moveId)).toEqual(before);
      expect(await hosted(tenantId)).toEqual([null, 'incoming']);
    },
  );

  it('would be seen by these cases if it left the tenant open on both sides', async () => {
    const { tenantId } = await createMultiTenant(multi.env, 'main');
    await setHosted(multi.env, tenantId, 'active', 'incoming');
    expect(await openTwice(tenantId)).toBe(false);
    await setHosted(multi.env, tenantId, undefined, 'active');
    expect(await openTwice(tenantId)).toBe(true);
  });

  it('of a move that is not there throws', async () => {
    await expect(giveUp(neighbour)).rejects.toThrow('there is no move');
  });

  it.each<MoveState>(['scheduled', 'copying', 'ready', 'verifying'])(
    'that staff asked for in %s is done by the next run, though a deletion of the tenant is queued',
    async (state) => {
      const { moveId, tenantId } = await plantCopied(state);
      await setMove(multi.env, moveId, ASK);
      multi.platform.psql(
        `insert into platform.tenant_operations (id, tenant_id, kind, state)
         values (gen_random_uuid(), '${tenantId}', 'delete', 'queued')`,
      );
      expect(await turn(moveId)).toEqual(aborted);
      await backOnSource(moveId, tenantId);
    },
  );

  describe.each(
    sharesOfTables(3).map((tables) => ({ from: tables[0], to: tables.at(-1), tables })),
  )('of a move back with rows in every table from $from to $to', ({ tables }) => {
    // The copy is made ahead, so that the time of the case is for the abort.
    let back: Awaited<ReturnType<typeof plantMove>>;
    beforeEach(async () => {
      back = await plantMove(multi.env);
      await setHosted(multi.env, back.tenantId, 'active', 'moved');
      await seedEveryTable(laneOf('main'), back.tenantId, tables);
      await turn(back.moveId);
      await turn(back.moveId);
    }, 20_000);

    it('leaves the row of the earlier stay, and app roles are refused there', async () => {
      const { moveId, tenantId } = back;
      expect(await hosted(tenantId)).toEqual(['active', 'incoming']);
      expect(Object.keys(await countsOf('b', tenantId))).toEqual(expect.arrayContaining(tables));
      lines = [];
      await keeping(tenantId, ['main'], async () => {
        // Killed after the row was put back, too.
        const dying = dyingAt(multi.env, moveId, 'state aborted');
        await giveUp(moveId, { env: dying.env, signal: dying.signal }, { at: dying.at });
        expect((await move(moveId)).state).toBe('copying');
        expect(await turn(moveId)).toEqual(aborted);
      });
      await backOnSource(moveId, tenantId, 'moved');
      expect(await readHosting(laneOf('b'), tenantId)).toEqual({ state: 'moved', movedTo: 'main' });
      await refusedIn('b', tenantId);
    });
  });

  it('is finished without a purge where the target has no incoming row', async () => {
    for (const there of [null, 'moved'] as const) {
      const { moveId, tenantId } = await plantReady(multi.env, 'copying');
      await setHosted(multi.env, tenantId, undefined, there);
      const points: string[] = [];
      const at = async (point: MovePoint) => points.push(point);
      expect(await giveUp(moveId, {}, { at })).toEqual(aborted);
      expect(points).toEqual(['state aborted']);
      await backOnSource(moveId, tenantId, there);
    }
  });
});

describe('an abort killed at any point', () => {
  const points = (window: boolean): MovePoint[] => [
    ...(window ? (['source active', 'state ready'] as const) : []),
    ...ABORT_POINTS.slice(0, 1),
    'table user_roles',
    ...ABORT_POINTS.slice(1),
  ];
  it.each([
    ...points(true).map((point) => ['verifying', point] as const),
    ...points(false).map((point) => ['copying', point] as const),
  ])('from %s, before "%s": the next run ends it and never copies on', async (state, point) => {
    const { moveId, tenantId } = await plantCopied(state);
    const dying = dyingAt(multi.env, moveId, point);
    await keeping(tenantId, ['main'], async () => {
      const first = await giveUp(
        moveId,
        { env: dying.env, signal: dying.signal },
        { at: dying.at },
      );
      expect(dying.died()).toBe(true);
      expect(first).toMatchObject({ state: null, ended: 'lock_lost' });
      const after = await move(moveId);
      expect(after.cursor).toMatchObject({ abort_requested: true });
      const early = point === 'source active' || point === 'state ready';
      expect(after.state).toBe(state === 'copying' ? 'copying' : early ? 'verifying' : 'ready');
      // As long as rows may be left the target is shut.
      const [, there] = await hosted(tenantId);
      expect(there).toBe(point === 'state aborted' ? null : 'incoming');
      expect(await turn(moveId, { wait: true })).toEqual(aborted);
    });
    await backOnSource(moveId, tenantId);
  });
});

describe('an abort beside a runner that is at work', () => {
  it('in the bulk copy: it stops within one batch and gives the move up itself', async () => {
    const { moveId, tenantId } = await plantMove(multi.env);
    await seedEveryTable(laneOf('main'), tenantId);
    let asked: Promise<MoveRun> | undefined;
    let copied = 0;
    const run = await turn(moveId, {
      wait: true,
      log: (line) => {
        lines.push(line);
        if (!line.startsWith('db.move_table')) return;
        copied += 1;
        if (copied !== 3) return;
        // As the command stores it, before the next batch.
        multi.platform.psql(`update platform.tenant_moves set ${ASK} where id = '${moveId}'`);
        asked = giveUp(moveId);
      },
    });
    expect(run).toEqual(aborted);
    expect(await asked).toEqual(aborted);
    expect(copied).toBeLessThanOrEqual(4);
    lines = [];
    await backOnSource(moveId, tenantId);
  });

  it('in the pause between two rounds: it is woken', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    await setMove(multi.env, moveId, `window_at = now() + interval '3 days'`);
    // The first pause is one of ten minutes.
    const run = turn(moveId, { wait: true, sleep: undefined }, { beatMs: 50 });
    await pollUntil(() => eventsOf('db.move_pass').length > 0, 4_000);
    expect(await giveUp(moveId)).toEqual(aborted);
    expect(await run).toEqual(aborted);
    expect(eventsOf('db.move_aborted')).toHaveLength(1);
    await backOnSource(moveId, tenantId);
  });

  it('in the window: given up, and the same run ends the move', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    await write(tenantId);
    let asked: Promise<MoveRun> | undefined;
    const at = async (point: MovePoint): Promise<void> => {
      if (point !== 'verification') return;
      asked = giveUp(moveId);
      await pollUntil(async () => 'abort_requested' in (await move(moveId)).cursor);
    };
    expect(await turn(moveId, { wait: true }, { at })).toEqual(aborted);
    expect(await asked).toEqual(aborted);
    expect(eventsOf('db.move_window_failed')).toMatchObject([{ error: 'abort_requested' }]);
    await backOnSource(moveId, tenantId);
  });

  it('stops waiting for it at the signal, and what was asked for stays', async () => {
    const { moveId, tenantId } = await plantCopied('copying');
    const holder = platformRunner(multi.platform.connect());
    const lock = `(hashtextextended('erp:move:${moveId}', 0))`;
    await holder.query(`select pg_advisory_lock${lock}`);
    const stop = new AbortController();
    const sleep = async (): Promise<void> => stop.abort();
    expect(await giveUp(moveId, { signal: stop.signal, sleep })).toMatchObject({ ended: 'busy' });
    expect(lines.map((line) => line.split(' ')[0])).toEqual([
      'db.move_abort_waits',
      'db.move_busy',
    ]);
    expect((await move(moveId)).state).toBe('copying');
    await holder.query(`select pg_advisory_unlock${lock}`);
    expect(await turn(moveId)).toEqual(aborted);
    await backOnSource(moveId, tenantId);
  });
});

describe('an abort beside a batch that is still open', () => {
  /**
   * A copy whose first batch of roles hangs in its commit on the target, after the runner saw its
   * lock, and which then loses that lock: what the server still does nobody can stop.
   */
  async function hangingCopy() {
    const { moveId, tenantId } = await plantMove(multi.env);
    const role = await write(tenantId);
    const holder = platformRunner(multi.b.connect());
    await holder.query('select pg_advisory_lock(4711)');
    multi.b.psql(
      `create function tenant_fn.hang() returns trigger language plpgsql as
         'begin perform pg_advisory_xact_lock_shared(4711); return null; end';
       create constraint trigger hang after insert on tenant.user_roles
         deferrable initially deferred for each row
         when (new.role_id = '${role}') execute function tenant_fn.hang();
       alter table tenant.user_roles enable always trigger hang`,
    );
    const release = () => holder.query('select pg_advisory_unlock(4711)');
    onTestFinished(async () => {
      await release();
      multi.b.psql('drop function tenant_fn.hang() cascade');
    });
    const copying = turn(moveId, { wait: true });
    const pid = await pollUntil(
      () =>
        multi.b.psql(
          `select pid from pg_stat_activity where datname = current_database()
              and wait_event = 'advisory' and query = 'commit'`,
        ) || undefined,
      4_000,
    );
    cutRunner(multi.platform, moveId);
    lines = [];
    const lives = () =>
      multi.b.psql(`select count(*) from pg_stat_activity where pid = ${pid}`) === '1';
    const rows = () =>
      Number(multi.b.psql(`select count(*) from tenant.user_roles where role_id = '${role}'`));
    return { moveId, tenantId, copying, release, lives, rows };
  }

  it('the purge begins after it has ended, and no row is left', async () => {
    const { moveId, tenantId, copying, release, lives, rows } = await hangingCopy();
    const seen: unknown[] = [];
    const at = async (point: MovePoint): Promise<void> => {
      if (point === 'target emptied') seen.push(lives(), rows());
    };
    const abort = giveUp(moveId, {}, { at });
    // It has asked for the lock of the lanes, in vain.
    await pollUntil(
      () =>
        multi.b.psql(
          `select count(*) from pg_stat_activity where datname = current_database()
              and pid <> pg_backend_pid() and query like '%pg_try_advisory_lock(%erp:copy:%'`,
        ) === '1',
      4_000,
    );
    expect([lives(), rows(), seen]).toEqual([true, 0, []]);
    await release();
    expect(await copying).toMatchObject({ ended: 'lock_lost' });
    expect(await abort).toEqual(aborted);
    // The batch did land, before the purge began.
    expect(seen).toEqual([false, 1]);
    await backOnSource(moveId, tenantId);
  });

  it('one that does not end: nothing is deleted, and the next run goes on', async () => {
    const { moveId, tenantId, copying, release } = await hangingCopy();
    expect(await giveUp(moveId, {}, { copyEndMs: 200 })).toMatchObject({
      state: 'copying',
      next: 'abort',
      error: 'copy_running',
    });
    expect((await hosted(tenantId))[1]).toBe('incoming');
    await release();
    await copying;
    expect(await turn(moveId)).toEqual(aborted);
    await backOnSource(moveId, tenantId);
  });
});

describe('an abort waits for the locks of the tenant', () => {
  it('a client write that is open while the source is opened is not lost', async () => {
    const { moveId, tenantId } = await plantReady(multi.env, 'read_only');
    await setHosted(multi.env, tenantId, 'active');
    let end = (): void => {};
    const ending = new Promise<void>((resolve) => {
      end = resolve;
    });
    onTestFinished(() => end());
    let open = (): void => {};
    const opened = new Promise<void>((resolve) => {
      open = resolve;
    });
    const writing = clientWrite(multi.env, tenantId, async () => {
      open();
      await ending;
    });
    await opened;
    // Without the lock, as nothing but this test does it.
    multi.main.psql(`select hosting.set_state('${tenantId}', 'read_only', null)`);
    let pauses = 0;
    const sleep = async (): Promise<void> => {
      pauses += 1;
      expect(await hosted(tenantId)).toEqual(['read_only', 'incoming']);
      if (pauses === 2) {
        end();
        await writing;
      }
    };
    expect(await giveUp(moveId, { sleep })).toEqual(aborted);
    expect(pauses).toBe(2);
    expect(await clientRoles(multi.env, tenantId)).toEqual([await writing]);
    await backOnSource(moveId, tenantId);
  });

  it('a transaction that is open on the target when its row is put back', async () => {
    const { moveId, tenantId } = await plantCopied('ready', ['tenant.files', 'tenant.user_roles']);
    const holder = platformRunner(multi.b.connect());
    const hold = async (): Promise<void> => {
      await holder.query('begin');
      await holder.query(
        `select pg_advisory_xact_lock_shared(hashtextextended('erp:hosting:${tenantId}', 0))`,
      );
    };
    const at = async (point: MovePoint): Promise<void> => {
      if (point === 'target put back') await hold();
    };
    // Past its limit the state stays, and the next run goes on.
    expect(await giveUp(moveId, {}, { at })).toMatchObject({
      state: 'ready',
      next: 'abort',
      error: 'window_lock',
    });
    expect((await hosted(tenantId))[1]).toBe('incoming');
    await holder.query('rollback');
    expect(await turn(moveId)).toEqual(aborted);
    await backOnSource(moveId, tenantId);
  });
});

describe('an abort that cannot go on', () => {
  it('a target that is away does not keep the tenant from its source', async () => {
    const { moveId, tenantId } = await plantCopied('verifying');
    const env: Env = {
      ...multi.env,
      MIGRATOR_TENANT_DATABASE_URL_B: 'postgres://nobody@127.0.0.1:1/none',
    };
    await expect(giveUp(moveId, { env })).rejects.toThrow();
    expect(await move(moveId)).toMatchObject({ state: 'ready', cursor: { abort_requested: true } });
    expect(await hosted(tenantId)).toEqual(['active', 'incoming']);
    await write(tenantId);
    expect(await turn(moveId)).toEqual(aborted);
    await backOnSource(moveId, tenantId);
  });

  // docs/design/part-11.md 2.10: a deletion past its line shuts the tenant's database for good.
  it.each<[string, MoveState, () => string | null]>([
    [
      'that a deletion past its line has shut',
      'verifying',
      () => '{"phase": "objects", "removalStartedAt": "2026-01-01T00:00:00.000Z"}',
    ],
    ['that no window of the move has shut', 'ready', () => null],
  ])('a source %s stays shut, and the target is emptied', async (_what, state, cursor) => {
    const { moveId, tenantId } = await plantCopied(state);
    const deletion = cursor();
    if (deletion === null) await setHosted(multi.env, tenantId, 'read_only');
    else {
      multi.platform.psql(
        `insert into platform.tenant_operations (id, tenant_id, kind, state, cursor)
         values (gen_random_uuid(), '${tenantId}', 'delete', 'failed', '${deletion}')`,
      );
    }
    await keeping(tenantId, ['main'], async () => {
      expect(await giveUp(moveId)).toEqual(aborted);
    });
    expect(await hosted(tenantId)).toEqual(['read_only', null]);
    expect(await countsOf('b', tenantId)).toEqual({});
    expect(eventsOf('db.move_source_kept_shut')).toHaveLength(deletion === null ? 0 : 1);
  });

  it('a tenant that lives in the target by now: nothing is deleted', async () => {
    const { moveId, tenantId } = await plantCopied('ready');
    multi.platform.psql(`update platform.tenants set database_id = 'b' where id = '${tenantId}'`);
    await keeping(tenantId, ['main', 'b'], async () => {
      // The run that waits does not try it again either.
      const run = await giveUp(moveId, { wait: true });
      expect(run).toMatchObject({ state: 'ready', next: null, error: 'lives_here', ended: null });
      expect(run.refusals).toMatchObject([{ code: 'lives_here' }]);
      expect((await move(moveId)).error).toBe('lives_here');
      expect(eventsOf('db.move_purge_refused')).toHaveLength(1);
    });
    expect((await hosted(tenantId))[1]).toBe('incoming');
  });

  it.each<[Hosted, Hosted]>([
    ['read_only', 'active'],
    ['active', 'restored'],
    ['moved', 'incoming'],
  ])('a source that is %s and a target that is %s: nothing is changed', async (source, target) => {
    const { moveId, tenantId } = await plantCopied('verifying');
    await setHosted(multi.env, tenantId, source, target);
    await keeping(tenantId, ['main', 'b'], async () => {
      const run = await giveUp(moveId);
      expect(run).toMatchObject({ state: 'verifying', next: null, error: 'not_hosted' });
      expect(run.refusals).toMatchObject([{ detail: [`main: ${source}`, `b: ${target}`] }]);
    });
    expect(await hosted(tenantId)).toEqual([source, target]);
  });
});

// ---------- the cleaning ----------

describe('the cleaning', () => {
  const later = (days: number) => ({ clock: () => Date.now() + days * DAY });

  /** A tenant that one real run has moved to `b`, whose old copy is in `main`. */
  async function moved(seed: (tenantId: string) => Promise<unknown>) {
    const { moveId, tenantId } = await plantReady(multi.env);
    await seed(tenantId);
    expect(await turn(moveId)).toMatchObject({ state: 'switched', error: null });
    expect(await hosted(tenantId)).toEqual(['moved', 'active']);
    return { moveId, tenantId };
  }
  /** Every table has rows in one of the cases that name a half. */
  const halves = sharesOfTables(2);
  /** The move of each case is made before it, so that the time of the case is for the cleaning. */
  let ahead: Awaited<ReturnType<typeof moved>>;
  beforeEach(async ({ task }) => {
    const half = halves.find(([from]) => task.name.endsWith(` ${from} on`));
    ahead = await moved(
      half ? (tenantId) => seedEveryTable(laneOf('main'), tenantId, half) : write,
    );
  }, 20_000);

  /** The old copy is gone for good and the tenant works on the target. */
  async function cleaned(moveId: string, tenantId: string): Promise<void> {
    expect(await move(moveId)).toMatchObject({ state: 'done', error: null });
    expect(await countsOf('main', tenantId)).toEqual({});
    expect(await readHosting(laneOf('main'), tenantId)).toEqual({ state: 'moved', movedTo: 'b' });
    await refusedIn('main', tenantId);
    const id = await write(tenantId);
    expect(await clientRoles(multi.env, tenantId)).toContain(id);
  }

  it.each(halves.map((tables) => [tables[0], tables] as const))(
    'begins at cleanup_after, and empties the source alone, tables from %s on',
    async (_from, tables) => {
      const { moveId, tenantId } = ahead;
      const old = await countsOf('main', tenantId);
      expect(tables.length).toBeGreaterThan(50);
      expect(Object.keys(old)).toEqual(expect.arrayContaining(tables));
      await keeping(tenantId, ['b'], async () => {
        const before = await move(moveId);
        expect(await turn(moveId, { ...later(6.99), wait: true })).toMatchObject({
          state: 'switched',
          next: null,
          error: null,
        });
        expect(await move(moveId)).toEqual(before);
        expect(await countsOf('main', tenantId)).toEqual(old);
        expect(await turn(moveId, { ...later(7.01), wait: true })).toMatchObject(done);
      });
      await cleaned(moveId, tenantId);
      const rows = Object.values(old).reduce((sum, n) => sum + n, 0);
      expect(eventsOf('db.move_copy_removed')).toMatchObject([{ database: 'main', rows }]);
      lines = [];
      expect(await turn(moveId, later(8))).toMatchObject(done);
      expect(lines).toEqual([]);
    },
  );

  it.each(['its points', 'the tables with rows'])(
    'killed at each of %s, it goes on',
    async (at) => {
      const { moveId, tenantId } = ahead;
      const tables = Object.keys(await countsOf('main', tenantId)).map((name) =>
        name.slice('tenant.'.length),
      );
      expect(tables.length).toBeGreaterThan(2);
      // The table after one with rows: that one is empty then, and this is the next of the pass.
      const next = order.filter((_, i) => tables.includes(order[i - 1] as string));
      const [first, , last] = CLEAN_POINTS;
      const points: readonly MovePoint[] =
        at === 'its points' ? CLEAN_POINTS : next.map((name) => `table ${name}` as const);
      await keeping(tenantId, ['b'], async () => {
        for (const point of points) {
          const dying = dyingAt(multi.env, moveId, point);
          const run = await turn(
            moveId,
            { ...later(8), env: dying.env, signal: dying.signal },
            { at: dying.at },
          );
          expect(dying.died(), point).toBe(true);
          expect(run).toMatchObject({ state: null, ended: 'lock_lost' });
          expect((await move(moveId)).state).toBe(point === first ? 'switched' : 'cleaning');
          const left = Object.keys(await countsOf('main', tenantId));
          const table = point.startsWith('table ')
            ? order.indexOf(point.slice('table '.length))
            : 0;
          const gone = order.slice(0, table).map((name) => `tenant.${name}`);
          expect(left.filter((name) => gone.includes(name))).toEqual([]);
          expect(left.length > 0).toBe(point !== last && point !== `table ${next.at(-1)}`);
          expect(await hosted(tenantId)).toEqual(['moved', 'active']);
        }
        expect(await turn(moveId, later(8))).toMatchObject(done);
      });
      await cleaned(moveId, tenantId);
    },
  );

  it('stopped by the signal between two tables, it goes on', async () => {
    const { moveId, tenantId } = ahead;
    await keeping(tenantId, ['b'], async () => {
      const stop = new AbortController();
      const at = async (point: MovePoint): Promise<void> => {
        if (point === 'table user_roles') stop.abort();
      };
      expect(await turn(moveId, { ...later(8), signal: stop.signal }, { at })).toMatchObject({
        state: 'cleaning',
        error: null,
        ended: 'stopped',
      });
      expect(await countsOf('main', tenantId)).toHaveProperty(['tenant.user_roles']);
      expect(await turn(moveId, later(8))).toMatchObject(done);
    });
    await cleaned(moveId, tenantId);
  });

  it('that has lost its lock deletes nothing more', async () => {
    const { moveId, tenantId } = ahead;
    await keeping(tenantId, ['b'], async () => {
      const at = async (point: MovePoint): Promise<void> => {
        if (point === 'table user_roles') cutRunner(multi.platform, moveId);
      };
      expect(await turn(moveId, later(8), { at })).toMatchObject({ ended: 'lock_lost' });
      expect(await countsOf('main', tenantId)).toHaveProperty(['tenant.user_roles']);
      expect(await turn(moveId, later(8))).toMatchObject(done);
    });
    await cleaned(moveId, tenantId);
  });

  it('with a lane that is lost, the same run goes on', async () => {
    const { moveId, tenantId } = ahead;
    await keeping(tenantId, ['b'], async () => {
      let lost = false;
      const losing = async (point: MovePoint): Promise<void> => {
        if (lost || point !== 'table user_roles') return;
        lost = true;
        multi.main.psql(
          `select pg_terminate_backend(pid, 5000) from pg_stat_activity
            where datname = current_database() and usename = 'erp_migrator'`,
        );
      };
      expect(await turn(moveId, later(8), { at: losing })).toMatchObject(done);
      expect(eventsOf('db.move_lane_lost')).toHaveLength(1);
    });
    await cleaned(moveId, tenantId);
  });

  it('is not begun while the target does not answer: the state says that the old copy is whole', async () => {
    const { moveId, tenantId } = ahead;
    const env: Env = {
      ...multi.env,
      MIGRATOR_TENANT_DATABASE_URL_B: 'postgres://nobody@127.0.0.1:1/none',
    };
    await keeping(tenantId, ['main', 'b'], async () => {
      await expect(turn(moveId, { ...later(8), env })).rejects.toThrow();
      expect((await move(moveId)).state).toBe('switched');
      expect(eventsOf('db.move_cleaning')).toEqual([]);
    });
    expect(await turn(moveId, later(8))).toMatchObject(done);
    await cleaned(moveId, tenantId);
  });

  // The target is asked before `cleaning` is stored, the source with each batch.
  it.each<[string, string, MoveState, (tenantId: string, broken: boolean) => unknown]>([
    [
      'the tenant lives in the source again',
      'lives_here',
      'cleaning',
      (id, broken) =>
        multi.platform.psql(
          `update platform.tenants set database_id = '${broken ? 'main' : 'b'}' where id = '${id}'`,
        ),
    ],
    [
      'the source is open again',
      'state_differs',
      'cleaning',
      (id, broken) => setHosted(multi.env, id, broken ? 'read_only' : 'moved'),
    ],
    [
      'the target is not open',
      'not_hosted',
      'switched',
      (id, broken) => setHosted(multi.env, id, undefined, broken ? 'incoming' : 'active'),
    ],
  ])('stops when %s, deletes nothing and is not tried again', async (_what, code, state, set) => {
    const { moveId, tenantId } = ahead;
    await keeping(tenantId, ['main', 'b'], async () => {
      await set(tenantId, true);
      const run = await turn(moveId, { ...later(8), wait: true });
      expect(run).toMatchObject({ state, next: null, error: code, ended: null });
      expect(run.refusals).toMatchObject([{ code }]);
      expect((await move(moveId)).error).toBe(code);
      expect(eventsOf('db.move_purge_refused')).toMatchObject([{ error: code }]);
    });
    // Someone has looked, and runs it again.
    await set(tenantId, false);
    expect(await turn(moveId, later(8))).toMatchObject(done);
    await cleaned(moveId, tenantId);
  });
});

/** One tenant and two real moves of it, in four cases that follow each other. */
describe('a move to b and back', () => {
  let tenantId: string;
  let role: string;
  let first: string;
  let second: string;
  let rows: Record<TableName, string[]>;
  beforeAll(async () => {
    const tenant = await createMultiTenant(multi.env, 'main');
    tenantId = tenant.tenantId;
    return tenant.remove;
  });

  async function moveNow(back: boolean): Promise<string> {
    const moveId = await addMove(multi.env, tenantId, 'scheduled', back);
    await setMove(multi.env, moveId, 'notice_hours = 0');
    const run = await turn(moveId, { wait: true, now: true, keepDays: 0 });
    expect(run).toMatchObject({ state: 'switched', error: null });
    return moveId;
  }
  const live = async (db: Db): Promise<Record<TableName, string[]>> => {
    // Each switch raises the epoch.
    const { 'tenant.change_feed_epoch': _, ...rest } = await rowsByTable(sides[db], tenantId);
    return rest;
  };

  it('the second cannot begin before the old copy of the first is gone', async () => {
    role = await write(tenantId);
    first = await moveNow(false);
    await expect(addMove(multi.env, tenantId, 'scheduled', true)).rejects.toMatchObject({
      code: '23505',
    });
  });

  it('the cleaning of the first empties the old copy and leaves the live rows', async () => {
    expect(await turn(first)).toMatchObject(done);
    expect(await countsOf('main', tenantId)).toEqual({});
    expect(await clientRoles(multi.env, tenantId)).toEqual([role]);
    rows = await live('b');
  });

  it('the second brings the same rows back, and the first touches them no more', async () => {
    second = await moveNow(true);
    expect(await hosted(tenantId)).toEqual(['active', 'moved']);
    expect(await live('main')).toEqual(rows);
    expect(await turn(first)).toMatchObject(done);
    expect(await live('main')).toEqual(rows);
  });

  it('the cleaning of the second empties b and leaves the live rows', async () => {
    await keeping(tenantId, ['main'], async () => {
      expect(await turn(second)).toMatchObject(done);
    });
    expect(await countsOf('b', tenantId)).toEqual({});
    expect(await live('main')).toEqual(rows);
    expect(await hosted(tenantId)).toEqual(['active', 'moved']);
    await refusedIn('b', tenantId);
    await write(tenantId);
  });
});
