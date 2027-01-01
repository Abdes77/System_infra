// One database of a move fails while the move is in each state of the table of TS6DS07b (TS6DS14): the
// source, the target or the platform. The tenant is never open on both sides, a run that can do so goes
// on by itself once the database is back, and no tenant stays shut when the run has ended. Then a
// switch-over to the standby during a window: the saved place of the copy means nothing on another
// server. On three databases of this file, as switch.test.ts.
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { main as feedReset } from '../../../../tools/db/feed-reset.mjs';
import type { MoveState } from '../../src/contract.ts';
import type { HostingState } from '../../src/copy/hosting.ts';
import { type MoveDeps, type MoveLimits, type MoveRun, runMove } from '../../src/copy/move.ts';
import type { MovePoint } from '../../src/copy/window.ts';
import type { Env } from '../../src/env.ts';
import { endTenantPools } from '../../src/tenant-db.ts';
import { withConn } from '../../src/testing.ts';
import {
  addRows,
  clientRoles,
  clientWrite,
  FAST,
  hostedAt,
  moveOf,
  newRow,
  openOnBothSides,
  plantReady,
  scratchMulti,
  setHosted,
  setMove,
} from './kit.ts';

const multi = scratchMulti('away');
const openTwice = openOnBothSides(multi);
const MAIN = 'MIGRATOR_TENANT_DATABASE_URL';
const B = 'MIGRATOR_TENANT_DATABASE_URL_B';
const PLATFORM = 'MIGRATOR_PLATFORM_DATABASE_URL';
const NOWHERE = 'postgres://nobody@127.0.0.1:1/none';

let lines: string[] = [];
/** Whether the tenant was `active` on both sides at once, at any point or pause of a run. */
let twice = false;
beforeEach(() => {
  lines = [];
  twice = false;
});
afterEach(() => {
  expect(twice).toBe(false);
  expect(lines.join('\n')).not.toMatch(/postgres(ql)?:|_local/);
});
afterAll(endTenantPools);

const turn = (
  moveId: string,
  tenantId: string,
  deps: MoveDeps = {},
  limits: MoveLimits = {},
): Promise<MoveRun> =>
  runMove(
    moveId,
    {
      env: multi.env,
      wait: false,
      throttle: FAST,
      log: (line) => lines.push(line),
      rebuildPointers: async () => {},
      ...deps,
      async sleep(ms) {
        twice ||= await openTwice(tenantId);
        await deps.sleep?.(ms);
      },
    },
    {
      windowLock: { lockMs: 100, pauseMs: 50, totalMs: 600 },
      async at(point) {
        twice ||= await openTwice(tenantId);
        await limits.at?.(point);
      },
    },
  );

/** A move in a state, with the hosting rows it has there and one row that no round has copied. */
async function planted(
  state: MoveState,
): Promise<{ moveId: string; tenantId: string; role: string }> {
  const { moveId, tenantId } = await plantReady(multi.env, state);
  const role = await clientWrite(multi.env, tenantId);
  const shut = state !== 'copying' && state !== 'ready';
  if (!shut) return { moveId, tenantId, role };
  if (state === 'read_only' || state === 'verifying') {
    await setHosted(multi.env, tenantId, 'read_only');
    return { moveId, tenantId, role };
  }
  // Everything was compared before `switching`: the row is on both sides by now.
  await addRows(
    { databaseId: 'b', lanes: [{ query: (text, params) => onB(text, params) }] },
    'tenant.user_roles',
    [{ ...newRow('tenant.user_roles', tenantId), role_id: role }],
  );
  if (state === 'switching') {
    await setHosted(multi.env, tenantId, 'read_only');
    return { moveId, tenantId, role };
  }
  // Switched, and ended before the source was told.
  await setHosted(multi.env, tenantId, 'read_only', 'active');
  await setMove(multi.env, moveId, `cleanup_after = now() + interval '1 day'`);
  multi.platform.psql(`update platform.tenants set database_id = 'b' where id = '${tenantId}'`);
  return { moveId, tenantId, role };
}
/** Kept for the file: `addRows` sends a transaction, which must stay on one connection. */
let connectionToB: ReturnType<typeof multi.b.connect> | undefined;
async function onB(text: string, params: readonly unknown[] = []) {
  connectionToB ??= multi.b.connect();
  const rows = await connectionToB.unsafe(text, params as never[]);
  return rows.map((row) => ({ ...row })) as never;
}

describe('a database that is away when a run finds the move', () => {
  type Side = readonly [side: string, name: string];
  const SOURCE: Side = ['the source', MAIN];
  const TARGET: Side = ['the target', B];
  const back: [HostingState, HostingState] = ['active', 'incoming'];
  const over: [HostingState, HostingState] = ['moved', 'active'];
  it.each<[MoveState, Side, MoveState, string | null, [HostingState, HostingState]]>([
    ['copying', SOURCE, 'ready', null, back],
    ['copying', TARGET, 'ready', null, back],
    ['ready', SOURCE, 'switched', null, over],
    ['ready', TARGET, 'switched', null, over],
    // The tenant waits: with the source away nothing can be done for it but to try on.
    ['read_only', SOURCE, 'switched', null, over],
    ['verifying', SOURCE, 'switched', null, over],
    // The target is not open yet, so the tenant need not wait for it.
    ['read_only', TARGET, 'ready', 'connection_lost', back],
    ['verifying', TARGET, 'ready', 'connection_lost', back],
    ['switching', SOURCE, 'switched', null, over],
    // Nor here: the platform has no mark that the target was asked to open. With it: switch.test.ts.
    ['switching', TARGET, 'ready', 'connection_lost', back],
    ['switched', SOURCE, 'switched', null, over],
    ['switched', TARGET, 'switched', null, over],
  ])('%s, %j away: ends %s, error %s', async (state, [, name], after, error, sides) => {
    const { moveId, tenantId, role } = await planted(state);
    const env: Env = { ...multi.env, [name]: NOWHERE };
    const found = await hostedAt(multi.env, tenantId);
    let pauses = 0;
    const sleep = async (): Promise<void> => {
      pauses += 1;
      expect(await hostedAt(multi.env, tenantId)).toEqual(found);
      if (pauses === 2) env[name] = multi.env[name];
    };
    const run = await turn(moveId, tenantId, { env, sleep });
    expect(run).toMatchObject({ state: after, error });
    expect(await hostedAt(multi.env, tenantId)).toEqual(sides);
    // Whoever serves it now takes writes and has every row.
    env[name] = multi.env[name];
    const next = await clientWrite(multi.env, tenantId);
    expect((await clientRoles(multi.env, tenantId)).sort()).toEqual([role, next].sort());
    if (after !== 'switched') {
      const again = after === 'ready' ? await turn(moveId, tenantId) : run;
      expect(again).toMatchObject({ state: 'switched', error: null });
      expect((await clientRoles(multi.env, tenantId)).sort()).toEqual([role, next].sort());
    }
  });

  it.each<MovePoint>([
    'source read_only',
    'final round',
    'verification',
    'state switching',
    'sequences',
    'target active',
    'source moved',
    'mark sourceMoved',
    'mark queueRebuilt',
  ])(
    'the platform, before "%s": the same run opens another connection and ends the move',
    async (point) => {
      const { moveId, tenantId, role } = await planted('ready');
      const env: Env = { ...multi.env };
      let cut = false;
      let pauses = 0;
      const run = await turn(
        moveId,
        tenantId,
        {
          env,
          async sleep() {
            pauses += 1;
            if (pauses === 2) env[PLATFORM] = multi.env[PLATFORM];
          },
        },
        {
          async at(now) {
            if (cut || now !== point) return;
            cut = true;
            env[PLATFORM] = NOWHERE;
            multi.platform.psql(
              `select pg_terminate_backend(pid, 5000) from pg_stat_activity
              where datname = current_database() and usename = 'erp_migrator'`,
            );
          },
        },
      );
      expect(cut).toBe(true);
      expect(pauses).toBeGreaterThanOrEqual(2);
      // One that had to give the window up opens it again at the next turn.
      const last = run.state === 'ready' ? await turn(moveId, tenantId) : run;
      expect(last).toMatchObject({ state: 'switched', error: null });
      expect(await hostedAt(multi.env, tenantId)).toEqual(over);
      expect(await clientRoles(multi.env, tenantId)).toEqual([role]);
    },
  );
});

describe('a switch to the standby while a tenant is in its window', () => {
  const epochs = (tenantId: string) =>
    [multi.main, multi.b].map((db) =>
      db.psql(`select epoch from tenant.change_feed_epoch where tenant_id = '${tenantId}'`),
    );

  it.each([
    ['above', 1_000_000_000n],
    ['below', -1n],
  ])(
    'the saved place is %s the numbers of this server: the move ends, and so does feed:reset',
    async (where, by) => {
      const { moveId, tenantId, role } = await planted('ready');
      // Copied before, and gone from the source since: no round can tell from numbers of another server.
      await addRows(
        { databaseId: 'b', lanes: [{ query: (text, params) => onB(text, params) }] },
        'tenant.user_roles',
        [newRow('tenant.user_roles', tenantId)],
      );
      const { cursor } = await moveOf(multi.env, moveId);
      const copy = cursor.copy as { from: string };
      const from = where === 'below' ? 3n : BigInt(copy.from) + by;
      const saved = JSON.stringify({ copy: { ...copy, from: String(from) } });
      await setMove(multi.env, moveId, `state = 'read_only', cursor = '${saved}'`);
      await setHosted(multi.env, tenantId, 'read_only');

      // Stage `after` of the switch: this tenant is refused, so the switch stops there.
      const reset = async () => {
        const said: string[] = [];
        const io = { out: (l: string) => said.push(l), err: (l: string) => said.push(l) };
        return { code: await feedReset(['--', '--all'], io, multi.env), said: said.join('\n') };
      };
      const refused = await reset();
      expect(refused.code).toBe(1);
      expect(refused.said).toContain(`tenant ${tenantId}: refused: its move ${moveId} is in state`);
      expect(epochs(tenantId)).toEqual(['', '']);

      // The operator ends the move.
      expect(await turn(moveId, tenantId)).toMatchObject({ state: 'switched', error: null });
      expect(await hostedAt(multi.env, tenantId)).toEqual(['moved', 'active']);
      expect(epochs(tenantId)[1]).toBe('2');
      expect(await clientRoles(multi.env, tenantId)).toEqual([role]);
      const rows = await Promise.all(
        (['tenant', 'tenant:b'] as const).map((db) =>
          withConn(
            'migrator',
            db,
            async (c) => {
              await c.query('begin');
              await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
              const found = await c.query('select * from tenant.user_roles where tenant_id = $1', [
                tenantId,
              ]);
              await c.query('commit');
              return found;
            },
            multi.env,
          ),
        ),
      );
      expect(rows[1]).toEqual(rows[0]);
      // And goes on: every epoch is raised, this one again.
      const done = await reset();
      expect(done.code, done.said).toBe(0);
      expect(epochs(tenantId)[1]).toBe('3');
    },
  );
});
