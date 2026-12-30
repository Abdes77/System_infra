// The row of a move (`copy/rows.ts`, TS6DS06b): each update writes its own keys only, and a change
// of state only happens from the expected state. On target `multi`.
import type postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import type { MoveState, Row, SqlRunner } from '../../src/contract.ts';
import { loadMove, MoveBusyError, saveCursor, saveStats, setState } from '../../src/copy/index.ts';
import { type Env, loadDbEnv } from '../../src/env.ts';
import { newId } from '../../src/id.ts';
import { connect } from '../../src/migrate.ts';
import { platformRunner } from '../../src/move-guard.ts';
import { withConn } from '../../src/testing.ts';
import { multiEnv } from '../multi.ts';
import { plantMove, toolLocks } from './kit.ts';

let env: Env;
let sql: postgres.Sql;
let platform: SqlRunner;
beforeAll(async () => {
  env = await multiEnv();
  sql = connect(loadDbEnv('migrator', env).platformUrl);
  platform = platformRunner(sql);
});
afterAll(() => sql.end({ timeout: 5 }));

const load = async (id: string) => {
  const move = await loadMove(platform, id);
  if (!move) throw new Error('no move');
  return move;
};

/** What the staff procedure does to stop a move, on a connection of its own. */
const requestAbort = (id: string): Promise<Row[]> =>
  withConn(
    'admin',
    'platform',
    (c) =>
      c.query(
        `update platform.tenant_moves
            set cursor = jsonb_set(cursor, '{abort_requested}', 'true') where id = $1::uuid`,
        [id],
      ),
    env,
  );

describe('loadMove', () => {
  it('answers the row with its times and JSON values, and null for an unknown id', async () => {
    const { moveId, tenantId } = await plantMove(env);
    const move = await load(moveId);
    expect(move).toEqual({
      id: moveId,
      tenantId,
      fromDatabaseId: 'main',
      toDatabaseId: 'b',
      state: 'scheduled',
      windowAt: expect.any(Date),
      noticeHours: 48,
      noticeSentAt: null,
      expectedMinutes: null,
      cursor: {},
      stats: {},
      readOnlyStartedAt: null,
      readOnlyEndedAt: null,
      switchedAt: null,
      cleanupAfter: null,
      error: null,
      createdAt: expect.any(Date),
      updatedAt: expect.any(Date),
    });
    expect(await loadMove(platform, newId())).toBeNull();
  });
});

describe('saveCursor and saveStats', () => {
  it('keep abort_requested that staff set between two saves, and the other keys', async () => {
    const { moveId } = await plantMove(env, 'copying');
    const progress = { done: ['tenant.records'], rows: { 'tenant.records': 7 } };
    await saveCursor(platform, moveId, { done: [], rows: {} });
    await saveStats(platform, moveId, { rounds: 1, tables: 3 });
    await requestAbort(moveId);
    await saveCursor(platform, moveId, progress);
    await saveStats(platform, moveId, { rounds: 2, targetHostingBefore: null });
    const move = await load(moveId);
    expect(move.cursor).toEqual({ copy: progress, abort_requested: true });
    expect(move.stats).toEqual({ rounds: 2, tables: 3, targetHostingBefore: null });
    expect(move.state).toBe('copying');
  });

  it('a move that is gone is an error', async () => {
    const gone = { code: 'move_state_changed', found: null };
    await expect(saveCursor(platform, newId(), {})).rejects.toMatchObject(gone);
    await expect(saveStats(platform, newId(), {})).rejects.toMatchObject(gone);
  });
});

describe('setState', () => {
  it('writes the state and the given fields; a field left out stays and null clears one', async () => {
    const { moveId } = await plantMove(env, 'ready');
    const at = new Date('2026-12-24T01:02:03.456Z');
    await setState(platform, moveId, 'ready', 'read_only', { readOnlyStartedAt: at });
    await setState(platform, moveId, 'read_only', 'ready', {
      readOnlyEndedAt: at,
      error: 'window_lock',
    });
    expect(await load(moveId)).toMatchObject({
      state: 'ready',
      readOnlyStartedAt: at,
      readOnlyEndedAt: at,
      switchedAt: null,
      error: 'window_lock',
    });
    await setState(platform, moveId, 'ready', 'ready', {
      error: null,
      switchedAt: at,
      cleanupAfter: at,
    });
    expect(await load(moveId)).toMatchObject({
      state: 'ready',
      readOnlyEndedAt: at,
      switchedAt: at,
      cleanupAfter: at,
      error: null,
    });
  });

  it('throws when another process moved the row on, says where it is, and writes nothing', async () => {
    const { moveId } = await plantMove(env, 'copying');
    await setState(platform, moveId, 'copying', 'ready');
    const late = setState(platform, moveId, 'copying', 'ready', { error: 'late' });
    await expect(late).rejects.toMatchObject({ code: 'move_state_changed', found: 'ready' });
    expect((await load(moveId)).error).toBeNull();
    const none = setState(platform, newId(), 'copying', 'ready');
    await expect(none).rejects.toMatchObject({ code: 'move_state_changed', found: null });
  });

  /** Holds the tenant's lock as an owner tool does while it writes; the answer lets go. */
  async function holdAsTool(tenantId: string): Promise<() => Promise<void>> {
    const tool = connect(loadDbEnv('migrator', env).platformUrl);
    const end = () => tool.end({ timeout: 5 });
    onTestFinished(end);
    await tool.unsafe(
      `select pg_advisory_lock_shared(hashtextextended('erp:tenant-tools:' || $1::text, 0))`,
      [tenantId],
    );
    return end;
  }

  it.each<MoveState>(['copying', 'read_only'])(
    'into %s waits for a tool that writes the tenant; tool_running leaves the row and no transaction',
    async (to) => {
      const { moveId, tenantId } = await plantMove(env, 'ready');
      const before = await load(moveId);
      const letGo = await holdAsTool(tenantId);
      const busy = setState(platform, moveId, 'ready', to, { error: 'late' }, 150);
      await expect(busy).rejects.toMatchObject({ name: 'MoveBusyError', code: 'tool_running' });
      await expect(busy).rejects.toBeInstanceOf(MoveBusyError);
      expect(await load(moveId)).toEqual(before);
      // Outside a transaction each statement has a time of its own.
      const now = async () => (await platform.query('select now()::text as now'))[0]?.now;
      expect(await now()).not.toBe(await now());
      await letGo();
      await setState(platform, moveId, 'ready', to);
      expect((await load(moveId)).state).toBe(to);
      expect(await toolLocks(platform, tenantId)).toEqual([]);
    },
  );

  it('into every other state does not ask for the lock of the tools', async () => {
    const { moveId, tenantId } = await plantMove(env, 'read_only');
    await holdAsTool(tenantId);
    let from: MoveState = 'read_only';
    const others: MoveState[] = ['verifying', 'switching', 'switched', 'cleaning', 'done'];
    for (const to of [...others, 'scheduled', 'ready', 'failed', 'aborted'] as MoveState[]) {
      await setState(platform, moveId, from, to, {}, 0);
      from = to;
    }
    expect((await load(moveId)).state).toBe('aborted');
  });

  it.each([
    ['before the lock', 'begin'],
    ['before the update', 'pg_try_advisory_xact_lock'],
  ])('writes nothing when its connection was replaced %s', async (_when, last) => {
    const { moveId } = await plantMove(env);
    const pooled = connect(loadDbEnv('migrator', env).platformUrl);
    onTestFinished(() => pooled.end({ timeout: 5 }));
    const { query } = platformRunner(pooled);
    const [own] = await query('select pg_backend_pid() as backend');
    let cuts = 0;
    const cut: SqlRunner = {
      async query<R extends Row = Row>(text: string, params?: readonly unknown[]) {
        const rows = await query<R>(text, params);
        if (text.includes(last)) {
          cuts += 1;
          await platform.query('select pg_terminate_backend($1::int, 5000)', [own?.backend]);
          // The driver sees the end of the connection at its next statement or before it.
          await query('select 1').catch(() => {});
        }
        return rows;
      },
    };
    await expect(setState(cut, moveId, 'scheduled', 'copying')).rejects.toThrow();
    expect(cuts).toBe(1);
    expect((await load(moveId)).state).toBe('scheduled');
  });

  it.each<[MoveState, MoveState]>([
    ['ready', 'read_only'],
    ['verifying', 'switching'],
  ])('%s to %s is refused once abort_requested is stored', async (from, to) => {
    const { moveId } = await plantMove(env, from);
    await requestAbort(moveId);
    await expect(setState(platform, moveId, from, to)).rejects.toMatchObject({
      code: 'abort_requested',
      found: from,
    });
    expect((await load(moveId)).state).toBe(from);
    // Any other state is open to it: the move has to be put back.
    await setState(platform, moveId, from, 'aborted');
    expect(await load(moveId)).toMatchObject({
      state: 'aborted',
      cursor: { abort_requested: true },
    });
  });

  /** What `moves.reschedule` of the staff API writes, as far as the window goes. */
  const windowTo = (id: string, to: string): Promise<unknown> =>
    sql.unsafe(`update platform.tenant_moves set window_at = ${to} where id = $1::uuid`, [id]);

  it('with a window: refused once staff gave the move a later one, and nothing is written', async () => {
    const { moveId } = await plantMove(env, 'ready');
    const { windowAt } = await load(moveId);
    await windowTo(moveId, `window_at + interval '1 hour'`);
    const open = () =>
      setState(platform, moveId, 'ready', 'read_only', { error: null }, undefined, { windowAt });
    await expect(open()).rejects.toMatchObject({ code: 'window_changed', found: 'ready' });
    expect(await load(moveId)).toMatchObject({
      state: 'ready',
      windowAt: new Date(windowAt.getTime() + 60 * 60_000),
    });
    // That the move is to stop is said first.
    await requestAbort(moveId);
    await expect(open()).rejects.toMatchObject({ code: 'abort_requested', found: 'ready' });
    expect((await load(moveId)).state).toBe('ready');
  });

  it.each([
    ['with microseconds, which the row as it is read has not', `'2031-03-04T05:06:07.123999Z'`],
    ['a whole second', `'2031-03-04T05:06:07Z'`],
  ])('with a window: its own is none that is later, %s', async (_what, stored) => {
    const { moveId } = await plantMove(env, 'ready');
    await windowTo(moveId, stored);
    const { windowAt } = await load(moveId);
    await setState(platform, moveId, 'ready', 'read_only', {}, undefined, { windowAt });
    expect((await load(moveId)).state).toBe('read_only');
  });

  it('with a window: an earlier one opens too, and another state is said as before', async () => {
    const { moveId } = await plantMove(env, 'ready');
    const { windowAt } = await load(moveId);
    await windowTo(moveId, `window_at - interval '1 hour'`);
    await expect(
      setState(platform, moveId, 'copying', 'read_only', {}, undefined, { windowAt }),
    ).rejects.toMatchObject({ code: 'move_state_changed', found: 'ready' });
    await setState(platform, moveId, 'ready', 'read_only', {}, undefined, { windowAt });
    expect((await load(moveId)).state).toBe('read_only');
  });
});
