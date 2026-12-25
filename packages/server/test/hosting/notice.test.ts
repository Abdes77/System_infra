// `hosting.notice` (docs/design/part-30.md 2.22, 4.4): the announced move of the caller's own
// workspace, from 24 hours before its window until the switch.
import type { MoveState } from '@erp/db';
import { afterEach, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import type { Member, Workspace } from '../procedures/support.ts';
import {
  HOUR,
  hostingWorld,
  MINUTE,
  onPlatform,
  plantMove,
  removeMoves,
  setHosting,
} from './support.ts';

const world = hostingWorld('notice');

afterEach(async () => {
  await removeMoves();
});

const ask = (ws: Workspace, member: Member = ws.members.viewer) =>
  testApp().as(member.session, ws.host).call('hosting.notice');
const setState = (id: string, state: MoveState) =>
  onPlatform((c) =>
    c.query('update platform.tenant_moves set state = $2 where id = $1::uuid', [id, state]),
  );

describe('hosting.notice', () => {
  it('is null without a move, and for a window more than 24 hours away', async () => {
    expect(await ask(world.a)).toEqual({ status: 200, data: null });
    await plantMove(world.a.tenantId, 24 * HOUR + 5 * MINUTE);
    expect(await ask(world.a)).toEqual({ status: 200, data: null });
  });

  it('answers window, minutes and state from 24 hours before, and nothing else of the move', async () => {
    const move = await plantMove(world.a.tenantId, 24 * HOUR - MINUTE, { minutes: 12 });
    const data = { windowAt: move.windowAt.toISOString(), expectedMinutes: 12, state: 'scheduled' };
    // Every member: no grant is asked for.
    for (const member of [world.a.members.viewer, world.a.members.limited, world.a.members.admin]) {
      expect(await ask(world.a, member)).toEqual({ status: 200, data });
    }
  });

  it('answers null minutes for a move that nobody measured', async () => {
    await plantMove(world.a.tenantId, HOUR, { minutes: null });
    expect((await ask(world.a)).data).toMatchObject({ expectedMinutes: null, state: 'scheduled' });
  });

  it('names each state before the switch, also after the window began, and is null from then on', async () => {
    const move = await plantMove(world.a.tenantId, -MINUTE);
    for (const state of ['scheduled', 'copying', 'ready', 'read_only', 'verifying', 'switching']) {
      await setState(move.id, state as MoveState);
      expect((await ask(world.a)).data, state).toEqual({
        windowAt: move.windowAt.toISOString(),
        expectedMinutes: 5,
        state,
      });
    }
    for (const state of ['switched', 'cleaning', 'done', 'aborted', 'failed']) {
      await setState(move.id, state as MoveState);
      expect(await ask(world.a), state).toEqual({ status: 200, data: null });
    }
  });

  it('answers while the database of the workspace refuses its writes', async () => {
    await plantMove(world.a.tenantId, -MINUTE, { state: 'read_only' });
    await setHosting(world.a.tenantId, 'read_only');
    try {
      expect(await ask(world.a)).toMatchObject({ status: 200, data: { state: 'read_only' } });
    } finally {
      await setHosting(world.a.tenantId, null);
    }
  });

  it("answers the caller's own workspace only", async () => {
    const own = await plantMove(world.b.tenantId, HOUR, { minutes: 7 });
    expect(await ask(world.a)).toEqual({ status: 200, data: null });
    expect((await ask(world.b)).data).toMatchObject({ windowAt: own.windowAt.toISOString() });
    // A member of A on B's host, and an input that names B, learn nothing of B's move.
    const app = testApp();
    const { session } = world.a.members.admin;
    const crossed = await app.as(session, world.b.host).call('hosting.notice');
    expect(crossed.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(crossed.data)).not.toContain(own.windowAt.toISOString());
    const named = await app
      .as(session, world.a.host)
      .call('hosting.notice', { tenantId: world.b.tenantId });
    expect(JSON.stringify(named.data ?? null)).not.toContain(own.windowAt.toISOString());
  });

  it('refuses a call without a session', async () => {
    await plantMove(world.a.tenantId, HOUR);
    expect((await testApp().as(null, world.a.host).call('hosting.notice')).status).toBe(401);
  });
});
