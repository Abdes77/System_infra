// The row of a move (`copy/rows.ts`, TS6DS06b): each update writes its own keys only, and a change
// of state only happens from the expected state. On target `multi`.
import type postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { MoveState, Row, SqlRunner } from '../../src/contract.ts';
import { loadMove, saveCursor, saveStats, setState } from '../../src/copy/rows.ts';
import { type Env, loadDbEnv } from '../../src/env.ts';
import { newId } from '../../src/id.ts';
import { connect } from '../../src/migrate.ts';
import { platformRunner } from '../../src/move-guard.ts';
import { withConn } from '../../src/testing.ts';
import { multiEnv } from '../multi.ts';
import { plantMove } from './kit.ts';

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
});
