// The window of a move (`copy/window.ts`, TS6DS07b): when it opens, what it does while the tenant is
// read-only, and every way it is given up. On three databases of this file, because its runs hold
// `erp:online:meta`, which a test of `pnpm db:online` on a shared database would keep from them.
// `limits.at` is called before each part, so a case acts at an exact place and never waits a time
// and hopes.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import { bumpFeedEpoch } from '../../src/change-feed.ts';
import { TenantMovingError } from '../../src/contract.ts';
import type { MoveHook } from '../../src/copy/hooks.ts';
import { type MoveDeps, type MoveLimits, type MoveRun, runMove } from '../../src/copy/move.ts';
import { reportingCopySees } from '../../src/copy/reporting-copy.ts';
import { writeTenant } from '../../src/copy/session.ts';
import {
  GIVE_UP_POINTS,
  type MovePoint,
  WINDOW_POINTS,
  WindowError,
} from '../../src/copy/window.ts';
import type { Env } from '../../src/env.ts';
import { newId } from '../../src/id.ts';
import { migrate, withMigrationLock } from '../../src/migrate.ts';
import { platformRunner, WINDOW_STATES, withToolLocks } from '../../src/move-guard.ts';
import { rescheduleTenantMove } from '../../src/move-schedule.ts';
import { endReportingPools, endTenantPools, tenantDbFor } from '../../src/tenant-db.ts';
import { pollUntil, withConn } from '../../src/testing.ts';
import { commitChange } from '../../src/write-path.ts';
import {
  clientRoles,
  clientWrite,
  dyingAt,
  FAST,
  hostedAt,
  insertRow,
  moveOf,
  newRow,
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

const multi = scratchMulti('window');
const openTwice = openOnBothSides(multi);
const MINUTE = 60_000;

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

const SHORT = { lockMs: 100, pauseMs: 50, totalMs: 600 };
/** One unit of work: the window and the switch are one. */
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
      windowLock: SHORT,
      ...limits,
      async at(point) {
        // Not at each table, as in clean.test.ts: nothing opens a side between two of them.
        if (!point.startsWith('table ') && (await openTwice(await tenantOfMove(multi.env, moveId))))
          twice.push(point);
        await limits.at?.(point);
      },
    },
  );
const move = (moveId: string) => moveOf(multi.env, moveId);
const hosted = (tenantId: string) => hostedAt(multi.env, tenantId);
const write = (tenantId: string, hold?: () => Promise<void>) =>
  clientWrite(multi.env, tenantId, hold);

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

/** A client's write that stays open until `end`, or the end of the case. */
async function heldWrite(tenantId: string) {
  let end = (): void => {};
  const ended = new Promise<void>((resolve) => {
    end = resolve;
  });
  let done: Promise<string> | undefined;
  await new Promise<void>((entered, failed) => {
    done = write(tenantId, () => {
      entered();
      return ended;
    });
    done.catch(failed);
  });
  onTestFinished(async () => {
    end();
    await done?.catch(() => {});
  });
  return { end, done: done as Promise<string> };
}

const switched = { state: 'switched', next: null, error: null, ended: null };

/** The tenant works on its source as before, and the move says why its window did not go through. */
async function givenUp(moveId: string, tenantId: string, code: string): Promise<void> {
  const row = await move(moveId);
  expect(row).toMatchObject({ state: 'ready', error: code, switchedAt: null });
  expect(row.readOnlyEndedAt?.getTime()).toBeGreaterThanOrEqual(
    row.readOnlyStartedAt?.getTime() ?? Number.NaN,
  );
  expect(await hosted(tenantId)).toEqual(['active', 'incoming']);
  const id = await write(tenantId);
  expect(await clientRoles(multi.env, tenantId)).toContain(id);
}

// ---------- the tenant and its neighbours meanwhile ----------

describe('a window', () => {
  // Every table has rows in one of the cases, which are several because each table takes its time.
  it.each(sharesOfTables(3).map((tables) => [tables[0], tables] as const))(
    'waits for an open write, refuses a later one, and lets reads and neighbours go on, tables from %s on',
    async (_from, tables) => {
      const { moveId, tenantId } = await plantReady(multi.env);
      const { tenantId: neighbour } = await plantMove(multi.env);
      await withConn('migrator', 'tenant', (c) => seedEveryTable(c, tenantId, tables), multi.env);
      const held = await heldWrite(tenantId);
      let refused: unknown;
      let equal = false;
      let connections = '';
      const run = turn(
        moveId,
        {
          hooks: [
            {
              name: 'compare',
              async beforeSwitch() {
                const sides = await Promise.all(
                  (['main', 'b'] as const).map(async (databaseId) => {
                    const sql = multi[databaseId].connect();
                    const rows = await rowsByTable(
                      { databaseId, lanes: [platformRunner(sql)] },
                      tenantId,
                    );
                    // The next case counts the connections of its run.
                    await sql.end();
                    return rows;
                  }),
                );
                expect(sides[1]).toEqual(sides[0]);
                for (const table of tables) {
                  expect(sides[0]?.[table]?.length, table).toBeGreaterThan(0);
                }
                equal = true;
              },
            },
          ],
        },
        {
          windowLock: { lockMs: 2_000, pauseMs: 50, totalMs: 4_000 },
          ...once('verification', async () => {
            connections = multi.main.psql(
              `select count(*) from pg_stat_activity
              where datname = current_database() and usename = 'erp_migrator'`,
            );
            refused = await write(tenantId).catch((error: unknown) => error);
            expect(await clientRoles(multi.env, tenantId)).toContain(await held.done);
            await write(neighbour);
            // Online steps stay out for the whole window.
            expect(multi.platform.psql(ONLINE_FREE)).toBe('f');
          }),
        },
      );
      await pollUntil(
        () =>
          multi.main.psql(
            `select count(*) from pg_locks l join pg_database d on d.oid = l.database
            where d.datname = current_database() and l.locktype = 'advisory' and not l.granted`,
          ) !== '0',
        4_000,
      );
      // The state says `read_only` first; the tenant is, once its last write has ended.
      expect(await move(moveId)).toMatchObject({ state: 'read_only', error: null });
      expect((await hosted(tenantId))[0]).not.toBe('read_only');
      await write(neighbour);
      held.end();
      expect(await run).toMatchObject(switched);
      expect(refused).toBeInstanceOf(TenantMovingError);
      expect(equal).toBe(true);
      // One lane, so that the check leaves the other tenants their processors.
      expect(Number(connections)).toBe(1);
      expect(await clientRoles(multi.env, tenantId)).toContain(await held.done);
      expect(multi.platform.psql(ONLINE_FREE)).toBe('t');
    },
  );

  it('shows that its runner lives', async () => {
    const { moveId } = await plantReady(multi.env);
    const seen: number[] = [];
    await turn(
      moveId,
      {},
      {
        beatMs: 20,
        ...once('verification', async () => {
          seen.push((await move(moveId)).updatedAt.getTime());
          await pollUntil(async () => {
            seen.push((await move(moveId)).updatedAt.getTime());
            return new Set(seen).size > 2;
          }, 3_000);
        }),
      },
    );
    expect((await move(moveId)).state).toBe('switched');
  });

  it('is not held back by the throttle of the copy, nor by busy neighbours', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    await write(tenantId);
    // Rows that only the check finds, so it has to repair them.
    await withConn(
      'migrator',
      'tenant',
      (c) => writeTenant(c, tenantId, (tx) => insertRow(tx, RECORDS, newRow(RECORDS, tenantId))),
      multi.env,
    );
    const slept: number[] = [];
    const throttle = {
      rowsPerSecond: 1,
      maxActive: 0,
      sleep: async (ms: number) => slept.push(ms),
    };
    expect(await turn(moveId, { throttle })).toMatchObject(switched);
    expect(slept.filter((ms) => ms > 100)).toEqual([]);
    expect(eventsOf('db.move_verified')).toMatchObject([{ repaired: [RECORDS] }]);
  });
});

const RECORDS = 'tenant.records';
/** Whether `pnpm db:online` could take its lock now. */
const ONLINE_FREE = `select pg_try_advisory_xact_lock(hashtextextended('erp:online:meta', 0))`;

// ---------- when it opens ----------

describe('an owner tool in the window', () => {
  // Why every tool of the migrator asks `move-guard.ts`: the write stop does not hold the migrator,
  // and nothing is copied after the verification.
  it('is refused by its guard; a write past it after the verification is not on the target', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    const LINKS = 'tenant.portal_links';
    const link = newRow(LINKS, tenantId);
    await withConn(
      'migrator',
      'tenant',
      (c) => writeTenant(c, tenantId, (tx) => insertRow(tx, LINKS, link)),
      multi.env,
    );
    let wrote = false;
    let guarded: unknown;
    const run = await turn(
      moveId,
      {},
      once('hooks beforeSwitch', async () => {
        guarded = await withToolLocks(multi.env, { refusing: WINDOW_STATES }, (guard) =>
          guard(tenantId, async () => {
            wrote = true;
          }),
        );
        await commitChange(tenantDbFor(tenantId, 'migrator', multi.env), {
          actor: { userId: null, staffId: null, requestId: 'past the guard' },
          action: 'test.revoke',
          object: { kind: 'tenant', id: tenantId },
          authorize: async () => {},
          validate: async () => {},
          apply: (tx) =>
            tx.query(`update ${LINKS} set revoked_at = now() where tenant_id = $1::uuid`, [
              tenantId,
            ]),
          audit: () => ({}),
          events: () => [{ topic: 'test.revoke', payload: {} }],
        });
      }),
    );
    expect(run).toMatchObject(switched);
    expect(guarded).toMatchObject({ refused: { move: { id: moveId, state: 'verifying' } } });
    expect(wrote).toBe(false);
    const both = (text: string) => [multi.main.psql(text), multi.b.psql(text)];
    const mine = `tenant_id = '${tenantId}'`;
    expect(both(`select revoked_at is not null from ${LINKS} where ${mine}`)).toEqual(['t', 'f']);
    const rowsIn = (table: string, where: string) =>
      both(
        `select count(*) from (select 1 from tenant.${table} where ${mine} and ${where}
                               union all
                               select 1 from tenant.${table}_v2 where ${mine} and ${where}) x`,
      );
    expect(rowsIn('audit_log', `action = 'test.revoke'`)).toEqual(['1', '0']);
    expect(rowsIn('outbox', `topic = 'test.revoke'`)).toEqual(['1', '0']);
  });
});

describe('pnpm db:migrate and the window', () => {
  const LOCK = `(hashtextextended('erp:migrate:meta', 0))`;

  it('a migration that changes rows and reaches the target first waits, and is not undone there', async () => {
    // Back to `main`, which is migrated before `b`: there the target comes first.
    const { moveId, tenantId } = await plantReady(multi.env, 'ready', true);
    await write(tenantId);
    const changed = newId();
    const dir = mkdtempSync(join(tmpdir(), 'erp-window-'));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
    const path = join(dir, `9999_${moveId.slice(-12)}.sql`);
    writeFileSync(
      path,
      `alter table tenant.user_roles no force row level security;
       update tenant.user_roles set user_id = '${changed}' where tenant_id = '${tenantId}';
       alter table tenant.user_roles force row level security;`,
    );
    // The run of the migrations stops before the source, whose rows stay as they are for the window.
    const gate = platformRunner(multi.b.connect());
    const said: string[] = [];
    let migrating: Promise<unknown> | undefined;
    const run = await turn(
      moveId,
      {},
      once('source read_only', async () => {
        await gate.query(`select pg_advisory_lock_shared${LOCK}`);
        migrating = migrate({
          env: multi.env,
          extraFiles: [{ kind: 'tenant', path }],
          log: (line) => said.push(line),
        });
        migrating.catch(() => {});
        await pollUntil(async () => said.some((line) => /waiting for it|applied/.test(line)));
      }),
    );
    await gate.query(`select pg_advisory_unlock_shared${LOCK}`);
    await migrating;
    expect(run).toMatchObject(switched);
    const users = (db: 'main' | 'b') =>
      multi[db].psql(`select user_id from tenant.user_roles where tenant_id = '${tenantId}'`);
    expect([users('main'), users('b')]).toEqual([changed, changed]);
    expect(said[0]).toContain(`the window of the move ${moveId} holds the migration lock; waiting`);
  });

  it.each(['main', 'b'] as const)('no window opens while one is at work in %s', async (db) => {
    const { moveId, tenantId } = await plantReady(multi.env);
    const other = platformRunner(multi[db].connect());
    const release = () => other.query(`select pg_advisory_unlock_all()`);
    onTestFinished(() => void release());
    await other.query(`select pg_advisory_lock${LOCK}`);
    expect(await turn(moveId)).toMatchObject({ next: 'window', error: 'migration_running' });
    expect(eventsOf('db.move_read_only')).toEqual([]);
    expect(await hosted(tenantId)).toEqual([null, 'incoming']);
    // A window that another run left is given up: nobody knows how long the migration takes.
    const left = await plantReady(multi.env, 'read_only');
    await setHosted(multi.env, left.tenantId, 'read_only');
    await setMove(multi.env, left.moveId, 'read_only_started_at = now()');
    expect(await turn(left.moveId)).toMatchObject({ state: 'ready', error: 'migration_running' });
    expect(await hosted(left.tenantId)).toEqual(['active', 'incoming']);
    // Neither has kept a lock in the other database, nor here.
    await release();
    for (const side of [multi.main, multi.b]) {
      const free = `select pg_try_advisory_xact_lock${LOCK}`;
      expect(side.psql(free)).toBe('t');
    }
    for (const id of [moveId, left.moveId]) expect(await turn(id)).toMatchObject(switched);
  });

  it.each(['only', 'also'] as const)(
    'no window opens before a migration that waits for one (%s the generated phase)',
    async (generated) => {
      const first = await plantReady(multi.env);
      const second = await plantReady(multi.env);
      const left = await plantReady(multi.env, 'read_only');
      await setHosted(multi.env, left.tenantId, 'read_only');
      const said: string[] = [];
      let ended = false;
      let migrating: Promise<unknown> | undefined;
      const inside = once('verification', async () => {
        const log = (line: string) => said.push(line);
        migrating = migrate({ env: multi.env, generated, log }).finally(() => {
          ended = true;
        });
        migrating.catch(() => {});
        await pollUntil(async () => said.length > 0);
        expect(said).toEqual([
          expect.stringContaining(
            `the window of the move ${first.moveId} holds the migration lock`,
          ),
        ]);
        // The next one stands behind the migration, although a window is open that it could share with.
        const kept = await turn(second.moveId);
        expect(kept).toMatchObject({ state: 'ready', next: 'window', error: 'migration_running' });
        expect((await move(second.moveId)).readOnlyStartedAt).toBeNull();
        // One that a run left open goes on: its tenant cannot save.
        expect(await turn(left.moveId)).toMatchObject(switched);
        expect(ended).toBe(false);
      });
      expect(await turn(first.moveId, {}, inside)).toMatchObject(switched);
      await migrating;
      expect(ended).toBe(true);
      expect(said.filter((line) => line.includes('holds the migration lock'))).toHaveLength(1);
      expect(await turn(second.moveId)).toMatchObject(switched);
    },
  );

  it('a migration that is killed while it waits leaves nothing that keeps a window out', async () => {
    const { moveId } = await plantReady(multi.env);
    const window = platformRunner(multi.main.connect());
    onTestFinished(() => void window.query('select pg_advisory_unlock_all()'));
    await window.query(`select pg_advisory_lock_shared${LOCK}`);
    const waiting = multi.main.connect();
    const said: string[] = [];
    const killed = withMigrationLock(
      waiting,
      'meta',
      (what) => said.push(what),
      async () => 'came in',
    ).catch((error: { code?: string }) => error.code);
    await pollUntil(async () => said.length > 0);
    expect(said).toEqual(['another run holds the migration lock; waiting for it']);
    expect(await turn(moveId)).toMatchObject({ next: 'window', error: 'migration_running' });
    // Its process ends, and the server ends its session.
    await waiting.end({ timeout: 0 });
    await killed;
    await pollUntil(
      async () =>
        multi.main.psql(
          `select pg_try_advisory_xact_lock(hashtextextended('erp:migrate:meta:waiting', 0))`,
        ) === 't',
    );
    expect(await turn(moveId)).toMatchObject(switched);
  });

  it('two windows on one pair of databases do not keep each other out', async () => {
    const first = await plantReady(multi.env);
    const second = await plantReady(multi.env);
    const inside = once('verification', async () => {
      expect(await turn(second.moveId)).toMatchObject(switched);
    });
    expect(await turn(first.moveId, {}, inside)).toMatchObject(switched);
  });
});

describe('a window that does not open', () => {
  /** The tenant never noticed anything. */
  async function untouched(moveId: string, tenantId: string, code: string): Promise<void> {
    const row = await move(moveId);
    expect(row).toMatchObject({ state: 'ready', error: code, readOnlyStartedAt: null });
    expect((await hosted(tenantId))[0]).not.toBe('read_only');
    expect(eventsOf('db.move_read_only')).toEqual([]);
    await write(tenantId);
  }

  it.each([
    ['notice_missing', `notice_hours = 48`],
    ['window_missed', `window_at = now() - interval '61 minutes'`],
    [
      'window_missed',
      `window_at = now() - interval '61 minutes', notice_hours = 48, notice_sent_at = now()`,
    ],
  ])('%s: %s', async (code, set) => {
    const { moveId, tenantId } = await plantReady(multi.env);
    await setMove(multi.env, moveId, set);
    expect(await turn(moveId)).toMatchObject({ state: 'ready', next: 'window', error: code });
    await untouched(moveId, tenantId, code);
  });

  it.each([
    ['59 minutes late', `window_at = now() - interval '59 minutes'`, {}],
    ['with its notice', `notice_hours = 48, notice_sent_at = now()`, {}],
    ['now, before its time', `window_at = now() + interval '3 days'`, { now: true }],
  ])('but one that is %s does', async (_what, set, deps) => {
    const { moveId } = await plantReady(multi.env);
    await setMove(multi.env, moveId, set);
    expect(await turn(moveId, deps)).toMatchObject(switched);
  });

  it('now is nothing for a move that people were told a time of', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    const at = `window_at = now() + interval '1 minute', notice_hours = 48, notice_sent_at = now()`;
    await setMove(multi.env, moveId, at);
    const { windowAt } = await move(moveId);
    expect(await turn(moveId, { now: true })).toMatchObject({ next: 'window', at: windowAt });
    expect(await hosted(tenantId)).toEqual([null, 'incoming']);
  });

  it('a check that refuses now, although the run has passed it before', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    const seen = (ago: string): string =>
      multi.b.psql(`update jobs.workers set seen_at = now() - interval '${ago}'`);
    const sees: MoveDeps['reportingCopySees'] = async () => {
      seen('6 minutes');
      return 'none';
    };
    const run = await turn(moveId, { reportingCopySees: sees });
    expect(run).toMatchObject({ next: 'window', error: 'target_not_served' });
    expect(run.refusals.map(({ code }) => code)).toEqual(['target_not_served']);
    await untouched(moveId, tenantId, 'target_not_served');
    seen('0 minutes');
    expect(await turn(moveId)).toMatchObject(switched);
  });

  it('without a way to rebuild the queue', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    expect(await turn(moveId, { rebuildPointers: undefined })).toMatchObject({ next: 'window' });
    await untouched(moveId, tenantId, 'rebuild_missing');
  });

  it('while pnpm db:online holds its lock, or an owner tool writes the tenant', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    const other = platformRunner(multi.platform.connect());
    const key = (name: string): string => `(hashtextextended('${name}', 0))`;
    const online = key('erp:online:meta');
    const step = async (): Promise<'none'> => {
      await other.query(`select pg_advisory_lock${online}`);
      return 'none';
    };
    expect(await turn(moveId, { reportingCopySees: step })).toMatchObject({ next: 'window' });
    await untouched(moveId, tenantId, 'online_step_running');
    await other.query(`select pg_advisory_unlock${online}`);

    const tool = key(`erp:tenant-tools:${tenantId}`);
    await other.query(`select pg_advisory_lock_shared${tool}`);
    expect(await turn(moveId, {}, { toolLockMs: 100 })).toMatchObject({ next: 'window' });
    await untouched(moveId, tenantId, 'tool_running');
    await other.query(`select pg_advisory_unlock_shared${tool}`);
    expect(await turn(moveId)).toMatchObject(switched);
  });

  it('after staff asked to stop the move, also in the last moment', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    const abort = () =>
      setMove(multi.env, moveId, `cursor = cursor || '{"abort_requested": true}'`);
    expect(await turn(moveId, {}, once('state read_only', abort))).toMatchObject({
      next: 'window',
    });
    await untouched(moveId, tenantId, 'abort_requested');
    // The next run does what they asked for (clean.test.ts).
    expect(await turn(moveId)).toMatchObject({ state: 'aborted', next: null, error: null });
  });

  it('after staff gave the move another time, also in the last moment', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    const windowAt = new Date(Date.now() + 80 * MINUTE);
    // As `moves.reschedule` of the staff API does it, which is told that the move has its new time.
    const again = async (): Promise<void> => {
      const changed = await withConn(
        'migrator',
        'platform',
        (c) => rescheduleTenantMove(c, { id: moveId, windowAt }),
        multi.env,
      );
      expect(changed).toEqual({ id: moveId });
    };
    expect(await turn(moveId, {}, once('state read_only', again))).toMatchObject({
      state: 'ready',
      next: 'round',
      error: null,
      ended: null,
    });
    expect(await move(moveId)).toMatchObject({
      state: 'ready',
      windowAt,
      error: null,
      readOnlyStartedAt: null,
    });
    expect((await hosted(tenantId))[0]).not.toBe('read_only');
    expect(eventsOf('db.move_read_only')).toEqual([]);
    await write(tenantId);
    // The next turn keeps the copy fresh until the new time, and opens nothing.
    expect(await turn(moveId)).toMatchObject({ state: 'ready', next: 'round', error: null });
    expect(await move(moveId)).toMatchObject({ state: 'ready', readOnlyStartedAt: null });
  });
});

describe('the reporting copy of the target', () => {
  it('one question a turn: behind, then seen', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    const asked: unknown[][] = [];
    const sees =
      (sight: 'behind' | 'yes'): MoveDeps['reportingCopySees'] =>
      async (...args) => {
        asked.push(args);
        return sight;
      };
    const run = await turn(moveId, { reportingCopySees: sees('behind') });
    expect(run).toMatchObject({ state: 'ready', next: 'window', error: 'reporting_behind' });
    expect(asked).toEqual([[tenantId, 'b', multi.env]]);
    expect(await hosted(tenantId)).toEqual([null, 'incoming']);
    expect(await turn(moveId, { reportingCopySees: sees('yes') })).toMatchObject(switched);
  });

  it('a run that waits asks for 60 s, every 2 s', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    let slept = 0;
    const waits = new Set<number>();
    const run = await turn(moveId, {
      wait: true,
      clock: () => Date.now() + slept,
      sleep: async (ms) => {
        slept += ms;
        waits.add(ms);
      },
      reportingCopySees: async () => 'behind',
    });
    expect(run).toMatchObject({ state: 'ready', error: 'reporting_behind' });
    expect([...waits]).toEqual([2_000]);
    expect(slept).toBeGreaterThanOrEqual(58_000);
    expect(slept).toBeLessThanOrEqual(60_000);
    expect(await hosted(tenantId)).toEqual([null, 'incoming']);
  });

  it('is asked itself: a stand-in that has the row, and an address that is not the target', async () => {
    onTestFinished(endReportingPools);
    const { moveId } = await plantReady(multi.env);
    const copyAt = (url: string | undefined): Env => ({
      ...multi.env,
      REPORTING_TENANT_DATABASE_URL_B: `${url}?application_name=erp_window_copy`,
    });
    const wrong = copyAt(multi.env.CLIENT_TENANT_DATABASE_URL);
    expect(await reportingCopySees((await move(moveId)).tenantId, 'b', wrong)).toBe('behind');
    expect(await turn(moveId, { env: wrong })).toMatchObject({ error: 'reporting_behind' });
    const right = copyAt(multi.env.CLIENT_TENANT_DATABASE_URL_B);
    expect(await turn(moveId, { env: right })).toMatchObject(switched);
  });
});

// ---------- giving up ----------

interface Failure {
  code: string;
  what: string;
  deps?: () => MoveDeps;
  limits?: (planted: { moveId: string; tenantId: string }) => MoveLimits;
  undo?: (planted: { moveId: string; tenantId: string }) => unknown;
  /** What the log says beside the code. */
  log?: { event?: string; detail?: object };
  thrown?: string;
}
const hook = (beforeSwitch: MoveHook['beforeSwitch']): MoveHook[] => [{ name: 'a', beforeSwitch }];
const PLACEMENTS = 'tenant.record_type_placements';

const FAILURES: Failure[] = [
  {
    code: 'type_move_running',
    what: 'a type that began to move after the checks',
    limits: ({ tenantId }) =>
      once('source read_only', () =>
        withConn(
          'migrator',
          'tenant',
          (c) =>
            writeTenant(c, tenantId, (tx) =>
              insertRow(tx, PLACEMENTS, { ...newRow(PLACEMENTS, tenantId), state: 'copying' }),
            ),
          multi.env,
        ),
      ),
    undo: ({ tenantId }) =>
      multi.main.psql(
        `set session_replication_role = replica;
         delete from ${PLACEMENTS} where tenant_id = '${tenantId}'`,
      ),
    log: { detail: { tables: [PLACEMENTS] } },
  },
  {
    code: 'copy_too_old',
    what: 'an epoch that was raised after the checks',
    limits: ({ tenantId }) => once('final round', () => bumpFeedEpoch(tenantId, multi.env)),
  },
  {
    code: 'verify_failed',
    what: 'a row the target never keeps',
    limits: () =>
      once('source read_only', () =>
        multi.b.psql(
          `create function tenant_fn.lose() returns trigger language plpgsql as
             'begin return null; end';
           create trigger lose before insert on tenant.user_roles
             for each row execute function tenant_fn.lose();
           alter table tenant.user_roles enable always trigger lose`,
        ),
      ),
    undo: () => multi.b.psql('drop function tenant_fn.lose() cascade'),
    log: { event: 'db.move_verify_failed', detail: { buckets: { 'tenant.user_roles': 1 } } },
  },
  {
    code: 'connection_lost',
    what: 'lanes that end in the check',
    limits: () =>
      once('verification', () =>
        multi.main.psql(
          `select pg_terminate_backend(pid, 5000) from pg_stat_activity
            where datname = current_database() and usename = 'erp_migrator'`,
        ),
      ),
  },
  {
    code: 'abort_requested',
    what: 'a stop that staff asked for in the check',
    limits: ({ moveId }) =>
      once('verification', () =>
        setMove(multi.env, moveId, `cursor = cursor || '{"abort_requested": true}'`),
      ),
    undo: ({ moveId }) => setMove(multi.env, moveId, `cursor = cursor - 'abort_requested'`),
  },
  {
    code: 'files_missing',
    what: 'a hook that throws a code',
    deps: () => ({
      hooks: hook(() => {
        throw Object.assign(new Error('postgres://secret'), { code: 'files_missing' });
      }),
    }),
  },
  {
    code: 'hook_failed',
    what: 'a hook that throws without one',
    deps: () => ({
      hooks: hook(async () => {
        throw Object.assign(new Error('gone'), { code: 'ECONNRESET' });
      }),
    }),
  },
  {
    code: 'unexpected',
    what: 'an error nobody foresaw, thrown on afterwards',
    limits: () =>
      once('state switching', () => {
        throw new TypeError('a bug');
      }),
    thrown: 'a bug',
  },
];

describe('giving up', () => {
  it.each(FAILURES)('$code: $what', async (failure) => {
    const { code, deps, limits, undo, log, thrown } = failure;
    const planted = await plantReady(multi.env);
    const { moveId, tenantId } = planted;
    await write(tenantId);
    try {
      const run = turn(moveId, deps?.(), limits?.(planted));
      if (thrown) await expect(run).rejects.toThrow(thrown);
      else {
        expect(await run).toMatchObject({ state: 'ready', next: 'window', error: code });
        expect((await run).at?.getTime()).toBeGreaterThan(Date.now());
      }
    } finally {
      await undo?.(planted);
    }
    const event = log?.event ?? 'db.move_window_failed';
    expect(eventsOf(event)).toMatchObject([{ error: code, ...log?.detail }]);
    await givenUp(moveId, tenantId, code);
    // Nothing is left behind that keeps the next window from it.
    let run = await turn(moveId);
    if (code === 'copy_too_old') {
      expect(run).toMatchObject({ state: 'copying', error: null });
      for (let turns = 0; run.state !== 'switched' && turns < 5; turns++) run = await turn(moveId);
    }
    expect(run).toMatchObject(switched);
    expect((await move(moveId)).readOnlyEndedAt).toEqual((await move(moveId)).switchedAt);
  });

  it('connection_lost: a target that is away does not keep the tenant from its source', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    await write(tenantId);
    const env: Env = { ...multi.env };
    const limits = once('verification', () => {
      env.MIGRATOR_TENANT_DATABASE_URL_B = 'postgres://nobody@127.0.0.1:1/none';
      multi.b.psql(
        `select pg_terminate_backend(pid, 5000) from pg_stat_activity
          where datname = current_database() and usename = 'erp_migrator'`,
      );
    });
    expect(await turn(moveId, { env }, limits)).toMatchObject({ error: 'connection_lost' });
    expect(eventsOf('db.move_give_up_waits')).toEqual([]);
    await givenUp(moveId, tenantId, 'connection_lost');
    // Nor does it when a run finds the tenant read-only.
    await setHosted(multi.env, tenantId, 'read_only');
    await setMove(multi.env, moveId, `state = 'verifying'`);
    expect(await turn(moveId, { env })).toMatchObject({ state: 'ready', error: 'connection_lost' });
    await givenUp(moveId, tenantId, 'connection_lost');
  });

  it('window_lock: a write that does not end', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    const held = await heldWrite(tenantId);
    // The lock is as long in the way of giving up, which goes on until it works.
    const run = await turn(moveId, { sleep: async () => held.end() });
    expect(run).toMatchObject({ state: 'ready', next: 'window', error: 'window_lock' });
    expect(eventsOf('db.move_give_up_waits')).toMatchObject([{ error: 'window_lock', tries: 1 }]);
    await givenUp(moveId, tenantId, 'window_lock');
  });

  it('stopped: the signal of the run, in the window', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    await write(tenantId);
    const stop = new AbortController();
    const run = await turn(
      moveId,
      { signal: stop.signal, wait: true },
      once('verification', () => stop.abort()),
    );
    expect(run).toMatchObject({ state: 'ready', error: 'stopped', ended: 'stopped' });
    await givenUp(moveId, tenantId, 'stopped');
  });

  it('is tried again until it works', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    await write(tenantId);
    const name = 'MIGRATOR_TENANT_DATABASE_URL';
    const env: Env = { ...multi.env };
    let failing = 3;
    const at = async (point: MovePoint): Promise<void> => {
      if (point === 'verification') throw new WindowError('a_test');
      if (point !== 'source active') return;
      expect((await hosted(tenantId))[0]).toBe('read_only');
      env[name] = failing-- > 0 ? 'postgres://nobody@127.0.0.1:1/none' : multi.env[name];
    };
    expect(await turn(moveId, { env }, { at })).toMatchObject({ state: 'ready', error: 'a_test' });
    expect(eventsOf('db.move_give_up_waits').map(({ tries }) => tries)).toEqual([1, 2, 3]);
    await givenUp(moveId, tenantId, 'a_test');
  });
});

// ---------- a run that ends in the window ----------

describe('a run killed in the window', () => {
  /** Runs until the tenant is switched, and answers the states on the way. */
  async function goOn(moveId: string): Promise<string[]> {
    const states: string[] = [];
    while (states.at(-1) !== 'switched' && states.length < 4) {
      states.push(String((await turn(moveId)).state));
    }
    return states;
  }

  it.each(WINDOW_POINTS)('before "%s": the next run brings it to its end', async (point) => {
    const { moveId, tenantId } = await plantReady(multi.env);
    const id = await write(tenantId);
    const dying = dyingAt(multi.env, moveId, point);
    const first = await turn(moveId, { env: dying.env, signal: dying.signal }, { at: dying.at });
    expect(dying.died()).toBe(true);
    expect(first).toMatchObject({ state: null, ended: 'lock_lost' });
    const [source, target] = await hosted(tenantId);
    // It wrote nothing more: neither side was opened or shut by a run without its lock.
    expect(target).toBe('incoming');
    expect(source).toBe(WINDOW_POINTS.indexOf(point) < 2 ? 'active' : 'read_only');
    const last = await goOn(moveId);
    expect(last).toEqual(point === 'source read_only' ? ['ready', 'switched'] : ['switched']);
    if (last.length > 1) {
      expect(eventsOf('db.move_window_failed').at(-1)).toMatchObject({ error: 'interrupted' });
    }
    expect(await hosted(tenantId)).toEqual(['moved', 'active']);
    expect(await clientRoles(multi.env, tenantId)).toEqual([id]);
    await write(tenantId);
  });

  it.each(GIVE_UP_POINTS.slice(1))('while giving up, before "%s"', async (point) => {
    const { moveId, tenantId } = await plantReady(multi.env);
    await write(tenantId);
    const dying = dyingAt(multi.env, moveId, point);
    const hooks = hook(() => {
      throw new Error('no');
    });
    const first = await turn(
      moveId,
      { env: dying.env, signal: dying.signal, hooks },
      { at: dying.at },
    );
    expect(first).toMatchObject({ ended: 'lock_lost' });
    const [source] = await hosted(tenantId);
    expect(source).toBe(point === 'state ready' ? 'active' : 'read_only');
    // With the same hook in the way the tenant works on the source again.
    await turn(moveId, { hooks });
    await givenUp(moveId, tenantId, source === 'active' ? 'interrupted' : 'hook_failed');
    expect(await goOn(moveId)).toEqual(['switched']);
  });

  it('found read-only: at once, whatever the clock says; but not beside an online step', async () => {
    const { moveId, tenantId } = await plantReady(multi.env, 'read_only');
    await setHosted(multi.env, tenantId, 'read_only');
    const started = `read_only_started_at = now() - interval '1 day'`;
    await setMove(multi.env, moveId, `${started}, window_at = now() - interval '1 day'`);
    const other = platformRunner(multi.platform.connect());
    const online = `(hashtextextended('erp:online:meta', 0))`;
    await other.query(`select pg_advisory_lock${online}`);
    expect(await turn(moveId)).toMatchObject({ state: 'ready', error: 'online_step_running' });
    await givenUp(moveId, tenantId, 'online_step_running');
    await other.query(`select pg_advisory_unlock${online}`);

    await setHosted(multi.env, tenantId, 'read_only');
    await setMove(multi.env, moveId, `state = 'verifying'`);
    // Neither the clock, nor a copy that is behind, nor the client's URLs stop it.
    const env: Env = {
      ...multi.env,
      REPORTING_TENANT_DATABASE_URL_B: 'postgres://nobody@localhost',
    };
    delete env.CLIENT_PLATFORM_DATABASE_URL;
    delete env.CLIENT_TENANT_DATABASE_URL;
    const reportingCopySees = async () => 'behind' as const;
    expect(await turn(moveId, { env, reportingCopySees })).toMatchObject(switched);
    const { readOnlyStartedAt, readOnlyEndedAt } = await move(moveId);
    expect(Number(readOnlyEndedAt) - Number(readOnlyStartedAt)).toBeGreaterThan(23 * 60 * MINUTE);
  });

  it('found read-only while two checks refuse: given up, and the move names both', async () => {
    const { moveId, tenantId } = await plantReady(multi.env, 'verifying');
    await setHosted(multi.env, tenantId, 'read_only');
    await setMove(multi.env, moveId, 'read_only_started_at = now()');
    const target = (state: string): string =>
      multi.platform.psql(
        `set session_replication_role = replica;
         update platform.databases set state = '${state}' where id = 'b'`,
      );
    onTestFinished(() => void target('active'));
    target('draining');
    multi.b.psql(`update jobs.workers set seen_at = now() - interval '6 minutes'`);
    const error = 'database_state, target_not_served';
    const run = await turn(moveId);
    expect(run).toMatchObject({ state: 'ready', next: 'window', error });
    expect(run.refusals.map(({ code }) => code)).toEqual(error.split(', '));
    expect(eventsOf('db.move_window_failed')).toMatchObject([{ error }]);
    await givenUp(moveId, tenantId, error);
  });

  it('a platform connection lost in the check: the same run goes on with a new one', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    await write(tenantId);
    const run = await turn(
      moveId,
      {},
      once('verification', () => dyingAt(multi.env, moveId, 'verification').at('verification')),
    );
    expect(run).toMatchObject(switched);
    expect(eventsOf('db.move_read_only')).toHaveLength(1);
    expect(eventsOf('db.move_verified')).toHaveLength(1);
    expect(await hosted(tenantId)).toEqual(['moved', 'active']);
  });

  it('a run that lost its lock to another one ends', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    await write(tenantId);
    const other = platformRunner(multi.platform.connect());
    const run = await turn(
      moveId,
      {},
      once('verification', async () => {
        await dyingAt(multi.env, moveId, 'verification').at('verification');
        await other.query(`select pg_advisory_lock(hashtextextended('erp:move:${moveId}', 0))`);
      }),
    );
    expect(run).toMatchObject({ state: null, ended: 'lock_lost' });
    expect(await hosted(tenantId)).toEqual(['read_only', 'incoming']);
    await other.query(`select pg_advisory_unlock(hashtextextended('erp:move:${moveId}', 0))`);
    expect(await turn(moveId)).toMatchObject(switched);
  });
});
