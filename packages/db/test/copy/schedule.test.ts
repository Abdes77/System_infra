// The rules of a move's schedule (`move-schedule.ts`, TS6DS08b; docs/design/part-30.md 2.22, 2.23) and
// the drain of `pnpm db:move`, which schedules by them. On three databases of this file: the cases
// change the registry, and a drain takes every tenant of its source.
import { afterAll, afterEach, describe, expect, it, onTestFinished } from 'vitest';
import { main } from '../../../../tools/db/move.mjs';
import type { SqlRunner } from '../../src/contract.ts';
import type { MoveRow } from '../../src/copy/rows.ts';
import { newId } from '../../src/id.ts';
import {
  type MoveProblem,
  openOperations,
  rescheduleTenantMove,
  type ScheduleMoveDeps,
  type ScheduleMoveInput,
  scheduleTenantMove,
} from '../../src/move-schedule.ts';
import { endTenantPools } from '../../src/tenant-db.ts';
import { pollUntil, withConn } from '../../src/testing.ts';
import { createMultiTenant } from '../multi.ts';
import { inRegions, moveOf, plantMove, scratchMulti, seeWorker, setMove } from './kit.ts';

const multi = scratchMulti('schedule');
const HOUR = 60 * 60_000;
const MINUTE = 60_000;
afterAll(endTenantPools);

const onPlatform = <T>(fn: (platform: SqlRunner) => Promise<T>): Promise<T> =>
  withConn('migrator', 'platform', fn, multi.env);
const tenantIn = async (id: 'main' | 'b' = 'main'): Promise<string> =>
  (await createMultiTenant(multi.env, id)).tenantId;
const inHours = (hours: number): Date => new Date(Date.now() + hours * HOUR);

const schedule = (
  tenantId: string,
  input: Partial<ScheduleMoveInput> = {},
  deps: Partial<ScheduleMoveDeps> = {},
) =>
  onPlatform((platform) =>
    scheduleTenantMove(
      platform,
      { tenantId, toDatabaseId: 'b', windowAt: inHours(49), reason: 'a test', ...input },
      { hasFiles: false, ...deps },
    ),
  );
type Answer = { id: string } | { problems: MoveProblem[] };
const codesOf = (answer: Answer): string[] =>
  'problems' in answer ? answer.problems.map(({ code }) => code) : [];
const idOf = (answer: Answer): string => {
  if ('id' in answer) return answer.id;
  throw new Error(`not scheduled: ${codesOf(answer)}`);
};
const movesOf = (tenantId: string): string[] =>
  multi.platform
    .psql(`select state from platform.tenant_moves where tenant_id = '${tenantId}'`)
    .split('\n')
    .filter(Boolean);

/** Registers a database that nothing connects to, for the running test. */
function register(kind: string, columns: Record<string, string> = {}): string {
  const id = `d${newId().replaceAll('-', '').slice(-12)}`;
  const all = { state: `'active'`, region: 'region', accepts_new: 'true', ...columns };
  onTestFinished(() => {
    multi.platform.psql(`delete from platform.databases where id = '${id}'`);
  });
  multi.platform.psql(
    `insert into platform.databases (id, kind, ${Object.keys(all).join(', ')})
     select '${id}', '${kind}', ${Object.values(all).join(', ')}
       from platform.databases where id = 'main'`,
  );
  return id;
}
/** Changes a row of the registry for the running test. */
function change(id: string, set: string, back: string): void {
  onTestFinished(() => {
    multi.platform.psql(`update platform.databases set ${back} where id = '${id}'`);
  });
  multi.platform.psql(`update platform.databases set ${set} where id = '${id}'`);
}

describe('scheduleTenantMove', () => {
  it('writes the row of the move, from the database the tenant lives in', async () => {
    const tenantId = await tenantIn();
    const staffId = newId();
    const windowAt = inHours(5);
    const id = idOf(
      await schedule(tenantId, { windowAt, noticeHours: 4, expectedMinutes: 3, staffId }),
    );
    expect(await moveOf(multi.env, id)).toMatchObject({
      tenantId,
      fromDatabaseId: 'main',
      toDatabaseId: 'b',
      state: 'scheduled',
      windowAt,
      noticeHours: 4,
      expectedMinutes: 3,
      noticeSentAt: null,
      cursor: {},
      stats: {},
      error: null,
    } satisfies Partial<MoveRow>);
    const row = multi.platform.psql(
      `select reason, requested_by_staff_id from platform.tenant_moves where id = '${id}'`,
    );
    expect(row).toBe(`a test|${staffId}`);
  });

  it('answers 48 hours of notice and no minutes when nobody says otherwise', async () => {
    const id = idOf(await schedule(await tenantIn()));
    expect(await moveOf(multi.env, id)).toMatchObject({ noticeHours: 48, expectedMinutes: null });
  });

  it('same_database', async () => {
    const tenantId = await tenantIn('b');
    // Not that the database is full of this tenant, or anything else about it as a target.
    expect(codesOf(await schedule(tenantId))).toEqual(['same_database']);
    expect(movesOf(tenantId)).toEqual([]);
  });

  it('target_not_active: unknown, not active, or a restored copy', async () => {
    const tenantId = await tenantIn();
    const targets = [
      'nowhere',
      register('shared', { state: `'preparing'` }),
      register('shared', { state: `'draining'` }),
      register('restore'),
    ];
    for (const toDatabaseId of targets) {
      const answer = await schedule(tenantId, { toDatabaseId }, { served: false });
      expect(codesOf(answer), toDatabaseId).toEqual(['target_not_active']);
    }
    expect(movesOf(tenantId)).toEqual([]);
  });

  it('target_full: a shared target that does not accept, or holds as many as it may', async () => {
    const tenantId = await tenantIn();
    const closed = register('shared', { accepts_new: 'false' });
    expect(codesOf(await schedule(tenantId, { toDatabaseId: closed }))).toEqual(['target_full']);

    const small = register('shared', { max_tenants: '1' });
    // One on its way counts: both would arrive.
    const other = idOf(await schedule(await tenantIn(), { toDatabaseId: small }));
    expect(codesOf(await schedule(tenantId, { toDatabaseId: small }))).toEqual(['target_full']);
    await setMove(multi.env, other, `state = 'aborted'`);
    expect(codesOf(await schedule(tenantId, { toDatabaseId: small }))).toEqual([]);
    multi.platform.psql(`delete from platform.tenant_moves where to_database_id = '${small}'`);

    await tenantIn('b');
    change('b', 'max_tenants = 1', 'max_tenants = 2000');
    expect(codesOf(await schedule(tenantId))).toEqual(['target_full']);
    multi.platform.psql(`update platform.databases set max_tenants = 2 where id = 'b'`);
    expect(codesOf(await schedule(tenantId))).toEqual([]);
  });

  it('target_not_empty: a dedicated target with a tenant, or one on its way', async () => {
    const tenantId = await tenantIn();
    // It need not accept new tenants: that switch is for the placement in shared ones.
    const empty = register('dedicated', { accepts_new: 'false' });
    const first = idOf(await schedule(await tenantIn(), { toDatabaseId: empty }));
    expect(codesOf(await schedule(tenantId, { toDatabaseId: empty }))).toEqual([
      'target_not_empty',
    ]);
    await setMove(multi.env, first, `state = 'failed'`);
    expect(codesOf(await schedule(tenantId, { toDatabaseId: empty }))).toEqual([]);
    multi.platform.psql(`delete from platform.tenant_moves where to_database_id = '${empty}'`);

    await tenantIn('b');
    change('b', `kind = 'dedicated'`, `kind = 'shared'`);
    expect(codesOf(await schedule(tenantId))).toEqual(['target_not_empty']);
  });

  it('target_not_served: only when the caller could look', async () => {
    const tenantId = await tenantIn();
    const answer = await schedule(tenantId, {}, { served: false });
    expect(codesOf(answer)).toEqual(['target_not_served']);
    expect(codesOf(await schedule(tenantId, {}, { served: true }))).toEqual([]);
  });

  it('cross_region: with files, between two regions of one deployment', async () => {
    inRegions(multi, { main: 'na', b: 'ca' });
    const near = register('shared');
    for (const [from, to] of [
      ['main', 'b'],
      ['b', 'main'],
    ] as const) {
      const tenantId = await tenantIn(from);
      const files = await schedule(tenantId, { toDatabaseId: to }, { hasFiles: true });
      expect(codesOf(files), from).toEqual(['cross_region']);
      expect(movesOf(tenantId)).toEqual([]);
      idOf(await schedule(tenantId, { toDatabaseId: to }));
    }
    // In one region the files stay reachable.
    idOf(await schedule(await tenantIn(), { toDatabaseId: near }, { hasFiles: true }));
    multi.platform.psql(`delete from platform.tenant_moves where to_database_id = '${near}'`);
  });

  it('cross_region: with and without files, to a region that another deployment serves', async () => {
    const tenantId = await tenantIn();
    for (const region of ['na', 'ca']) {
      const toDatabaseId = register('shared', { region: `'${region}'` });
      for (const hasFiles of [false, true]) {
        const answer = await schedule(tenantId, { toDatabaseId }, { hasFiles });
        expect(codesOf(answer), region).toEqual(['cross_region']);
      }
    }
    expect(movesOf(tenantId)).toEqual([]);
  });

  it('too_soon: a window nearer than its notice', async () => {
    const tenantId = await tenantIn();
    const now = Date.now();
    const clock = () => now;
    const at = (ms: number, noticeHours?: number) =>
      schedule(tenantId, { windowAt: new Date(now + ms), noticeHours }, { clock });
    const answer = await at(48 * HOUR - 1);
    expect(answer).toEqual({
      problems: [{ code: 'too_soon', message: expect.stringContaining('less than 48 hours') }],
    });
    expect(codesOf(await at(-1, 0))).toEqual(['too_soon']);
    expect(codesOf(await at(0, 0))).toEqual([]);
  });

  it('open_move, tenant_not_active and operation_open, all that apply at once', async () => {
    const { tenantId } = await plantMove(multi.env, 'switched');
    expect(codesOf(await schedule(tenantId))).toEqual(['open_move']);

    multi.platform.psql(
      `insert into platform.tenant_operations (id, tenant_id, kind, state)
       values ('${newId()}', '${tenantId}', 'delete', 'queued')`,
    );
    multi.platform.psql(`update platform.tenants set status = 'closed' where id = '${tenantId}'`);
    const answer = await schedule(tenantId, { windowAt: inHours(1) });
    expect(codesOf(answer)).toEqual([
      'tenant_not_active',
      'too_soon',
      'open_move',
      'operation_open',
    ]);
    expect(await onPlatform((c) => openOperations(c, tenantId))).toEqual(['deletion']);
    expect(codesOf(await schedule(newId()))).toEqual(['tenant_not_active']);
  });

  it('operation_open: a deletion that failed past its line stays one, one before it does not', async () => {
    const tenantId = await tenantIn();
    const failed = (cursor: object) =>
      multi.platform.psql(
        `delete from platform.tenant_operations where tenant_id = '${tenantId}';
         insert into platform.tenant_operations (id, tenant_id, kind, state, cursor)
         values ('${newId()}', '${tenantId}', 'delete', 'failed', '${JSON.stringify(cursor)}')`,
      );
    failed({ phase: 'objects', removalStartedAt: '2026-01-01T00:00:00.000Z' });
    expect(codesOf(await schedule(tenantId))).toEqual(['operation_open']);
    expect(await onPlatform((c) => openOperations(c, tenantId))).toEqual(['deletion']);
    failed({ phase: 'purge' });
    expect(codesOf(await schedule(tenantId))).toEqual(['operation_open']);
    failed({ phase: 'objects' });
    expect(codesOf(await schedule(tenantId))).toEqual([]);
  });

  it('two at once give one move, and the other caller an answer, not an error', async () => {
    const tenantId = await tenantIn();
    const answers = await Promise.all([1, 2, 3, 4].map(() => schedule(tenantId)));
    expect(answers.flatMap(codesOf)).toEqual(['open_move', 'open_move', 'open_move']);
    expect(movesOf(tenantId)).toEqual(['scheduled']);
  });

  it('the one that waited for the other goes on with its own transaction', async () => {
    const tenantId = await tenantIn();
    const input = { tenantId, toDatabaseId: 'b', windowAt: inHours(49), reason: 'a test' };
    const add = (platform: SqlRunner) => scheduleTenantMove(platform, input, { hasFiles: false });
    await onPlatform(async (first) => {
      await first.query('begin');
      expect(codesOf(await add(first))).toEqual([]);
      const second = onPlatform(async (platform) => {
        await platform.query('begin');
        const answer = await add(platform);
        const [row] = await platform.query<{ alive: number }>('select 1 as alive');
        await platform.query('commit');
        return { codes: codesOf(answer), alive: row?.alive };
      });
      await pollUntil(
        () =>
          multi.platform.psql(
            `select count(*) from pg_stat_activity
              where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0`,
          ) === '1',
      );
      await first.query('commit');
      expect(await second).toEqual({ codes: ['open_move'], alive: 1 });
    });
    expect(movesOf(tenantId)).toEqual(['scheduled']);
  });

  it('waits for a change of the tenant under way, and gives a tenant closed by it no move', async () => {
    const tenantId = await tenantIn();
    await onPlatform(async (closing) => {
      await closing.query('begin');
      await closing.query(`update platform.tenants set status = 'closed' where id = $1::uuid`, [
        tenantId,
      ]);
      const answer = schedule(tenantId);
      await pollUntil(
        () =>
          multi.platform.psql(
            `select count(*) from pg_stat_activity
              where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0`,
          ) === '1',
      );
      await closing.query('commit');
      expect(codesOf(await answer)).toEqual(['tenant_not_active']);
    });
    expect(movesOf(tenantId)).toEqual([]);
  });

  it('takes no time and no notice that is none', async () => {
    const tenantId = newId();
    await expect(schedule(tenantId, { windowAt: new Date('x') })).rejects.toThrow(TypeError);
    await expect(schedule(tenantId, { noticeHours: 1.5 })).rejects.toThrow(TypeError);
    await expect(schedule(tenantId, { noticeHours: -1 })).rejects.toThrow(TypeError);
  });
});

/** The tenant's open move. */
async function openOf(tenantId: string): Promise<string | undefined> {
  const [row] = await onPlatform((platform) =>
    platform.query<{ id: string }>(
      `select id::text as id from platform.tenant_moves
        where tenant_id = $1::uuid and state not in ('done', 'aborted', 'failed')`,
      [tenantId],
    ),
  );
  return row?.id;
}

describe('rescheduleTenantMove', () => {
  const reschedule = (id: string, windowAt: Date) =>
    onPlatform((platform) => rescheduleTenantMove(platform, { id, windowAt }));

  it.each(['scheduled', 'copying', 'ready'] as const)(
    'gives a move that is %s a new time, which is announced again',
    async (state) => {
      const { moveId } = await plantMove(multi.env, state);
      await setMove(multi.env, moveId, `notice_sent_at = now(), error = 'verify_failed'`);
      const windowAt = inHours(50);
      expect(await reschedule(moveId, windowAt)).toEqual({ id: moveId });
      expect(await moveOf(multi.env, moveId)).toMatchObject({
        state,
        windowAt,
        noticeSentAt: null,
        error: null,
      });
    },
  );

  it('too_soon by the notice of the move itself, with nothing changed', async () => {
    const { moveId } = await plantMove(multi.env);
    await setMove(multi.env, moveId, 'notice_hours = 10, notice_sent_at = now()');
    const before = await moveOf(multi.env, moveId);
    expect(codesOf(await reschedule(moveId, inHours(9)))).toEqual(['too_soon']);
    expect(await moveOf(multi.env, moveId)).toEqual(before);
    expect(codesOf(await reschedule(moveId, inHours(11)))).toEqual([]);
  });

  it('refuses a move in its window, past it, being given up, or unknown', async () => {
    for (const state of ['read_only', 'verifying', 'switching', 'switched', 'done'] as const) {
      const { moveId } = await plantMove(multi.env, state);
      const before = await moveOf(multi.env, moveId);
      expect(codesOf(await reschedule(moveId, inHours(50))), state).toEqual(['not_reschedulable']);
      expect(await moveOf(multi.env, moveId)).toEqual(before);
    }
    const { moveId } = await plantMove(multi.env, 'ready');
    await setMove(multi.env, moveId, `cursor = '{"abort_requested": true}'`);
    expect(codesOf(await reschedule(moveId, inHours(1)))).toEqual(['not_reschedulable']);
    expect(codesOf(await reschedule(newId(), inHours(50)))).toEqual(['not_reschedulable']);
  });
});

describe('pnpm db:move drain', () => {
  let printed: string[] = [];
  afterEach(() => {
    expect(printed.join('')).not.toMatch(/postgres(ql)?:\/\/|_local|\bv1\./);
    printed = [];
  });
  const drain = async (start: Date, perHour: number, to = 'b') => {
    const own: string[] = [];
    const write = (text: string) => {
      own.push(text);
      printed.push(text);
    };
    const argv = ['drain', '--from', 'main', '--to', to, '--per-hour', String(perHour)];
    const code = await main(
      [...argv, '--start', start.toISOString(), '--reason', 'out of main'],
      { stdout: { write }, stderr: { write }, stop: new AbortController().signal },
      multi.env,
    );
    return { code, text: own.join('') };
  };
  const accepting = () =>
    multi.platform.psql(`select accepts_new from platform.databases where id = 'main'`);
  const reopened = () => change('main', 'accepts_new = accepts_new', 'accepts_new = true');

  it('spreads the windows of the active tenants without a move, and says who is left', async () => {
    reopened();
    await seeWorker(multi.env, 'tenant:b');
    const tenants = [await tenantIn(), await tenantIn(), await tenantIn()];
    const { tenantId: moving } = await plantMove(multi.env, 'copying');
    const closed = await tenantIn();
    multi.platform.psql(`update platform.tenants set status = 'closed' where id = '${closed}'`);
    const start = inHours(60);
    const { code, text } = await drain(start, 4);
    expect(code, text).toBe(0);
    expect(accepting()).toBe('f');
    const windows: number[] = [];
    for (const tenantId of tenants) {
      const move = await moveOf(multi.env, (await openOf(tenantId)) as string);
      expect(move).toMatchObject({ state: 'scheduled', noticeHours: 48, expectedMinutes: 1 });
      windows.push((move.windowAt.getTime() - start.getTime()) / MINUTE);
    }
    expect(windows.sort((a, b) => a - b)).toEqual([0, 15, 30]);
    expect(movesOf(moving)).toEqual(['copying']);
    expect(movesOf(closed)).toEqual([]);
    expect(text).toContain('main accepts no new tenants');
    expect(text).toContain('3 move(s) scheduled, 0 tenant(s) without one');
    expect(text).toContain('5 tenant(s) still point at main: 4 active, 1 closed');
    expect(text).toContain('cannot be retired');
    expect(text).not.toContain('warning');
  });

  it('warns when a move takes longer than the time to the next one', async () => {
    reopened();
    await seeWorker(multi.env, 'tenant:b');
    await tenantIn();
    const { code, text } = await drain(inHours(60), 120);
    expect(code).toBe(0);
    expect(text).toContain('warning: it is longer than');
  });

  it('stops at a target that takes no tenant, and changes nothing for a start too near', async () => {
    reopened();
    const tenants = [await tenantIn(), await tenantIn()];
    const near = await drain(inHours(47), 4);
    expect(near).toMatchObject({ code: 1, text: expect.stringContaining('--start is less than') });
    expect(accepting()).toBe('t');
    // Nobody serves `b`.
    const { code, text } = await drain(inHours(60), 4);
    expect(code).toBe(1);
    expect(text.match(/target_not_served/g)).toHaveLength(1);
    expect(tenants.flatMap(movesOf)).toEqual([]);
    expect(text).toContain('0 move(s) scheduled, 2 tenant(s) without one');
  });
});
