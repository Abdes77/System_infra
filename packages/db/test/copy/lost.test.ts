// The end of a move whose database is lost for good (`copy/lost.ts`, `pnpm db:move end-lost`, finding
// TS6D-F5; migration 3033). In every case of the command the lost database is `disabled` and its
// address leads nowhere, as far as the command goes, or it is given up although it answers; the cases
// look into it themselves. What must
// hold: nothing of it is emptied, the tenant works on the other side, it is never open in two databases
// of which both may serve it, and the lost one never comes back into service, whoever asks for that. On
// databases of this file, as switch.test.ts, with a third one, `c`, for a second move.
import { type AddressInfo, createServer } from 'node:net';
import type postgres from 'postgres';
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
import { LOST_ACTION, type LostMoveError } from '../../src/copy/lost.ts';
import {
  endLostMove,
  type MoveDeps,
  type MoveLimits,
  type MoveRun,
  runMove,
} from '../../src/copy/move.ts';
import type { CopySide } from '../../src/copy/session.ts';
import { type MovePoint, SWITCH_POINTS } from '../../src/copy/window.ts';
import type { Env } from '../../src/env.ts';
import { newId } from '../../src/id.ts';
import { platformRunner } from '../../src/move-guard.ts';
import { scheduleTenantMove } from '../../src/move-schedule.ts';
import { runOnline } from '../../src/online.ts';
import { setDatabase } from '../../src/registry-write.ts';
import { endTenantPools } from '../../src/tenant-db.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from '../dated/scratch.ts';
import {
  addRows,
  clientRoles,
  clientWrite,
  dyingAt,
  FAST,
  hostedAt,
  moveOf,
  newRow,
  openOnBothSides,
  plantReady,
  scratchMulti,
  seeWorker,
  setHosted,
  setMove,
  tenantOfMove,
} from './kit.ts';

const multi = scratchMulti('lost');
const openTwice = openOnBothSides(multi);
type Db = 'main' | 'b';
const NOWHERE = 'postgres://nobody@127.0.0.1:1/none';
const ADDRESS: Record<Db, string> = {
  main: 'MIGRATOR_TENANT_DATABASE_URL',
  b: 'MIGRATOR_TENANT_DATABASE_URL_B',
};

const third = scratchDatabases('erp_ts6d_lostc_');
let c: ScratchDb;
/** The environment of `multi` with the database `c` in it. */
let env: Env;
beforeAll(async () => {
  c = await third.createMigrated();
  c.psql(
    `insert into hosting.settings (key, value) values ('database_id', 'c')
     on conflict (key) do update set value = excluded.value`,
  );
  multi.platform.psql(
    `insert into platform.databases (id, region)
       select 'c', region from platform.databases where id = 'main'`,
  );
  env = { ...multi.env };
  for (const role of ['CLIENT', 'ADMIN', 'MIGRATOR']) {
    env[`${role}_TENANT_DATABASE_URL_C`] = c.env[`${role}_TENANT_DATABASE_URL`];
  }
}, SCRATCH_TIMEOUT_MS);
afterAll(endTenantPools);

let lines: string[] = [];
beforeEach(() => {
  lines = [];
});
afterEach(() => {
  expect(lines.join('\n')).not.toMatch(/postgres(ql)?:|_local/);
  // Past the triggers: for the product there is no way back.
  multi.platform.psql(
    `set session_replication_role = replica;
     update platform.databases
        set state = 'active', lost_at = null, accepts_new = true, provider_ref = '{}'`,
  );
});

/** The same few connections to the platform database for every case. */
const connections = new Map<string, postgres.Sql>();
const sqlOf = (role: 'migrator' | 'admin'): postgres.Sql => {
  const sql = connections.get(role) ?? multi.platform.connect(role);
  connections.set(role, sql);
  return sql;
};
const sides: Partial<Record<Db, CopySide>> = {};
/** One connection of the test itself to a database, kept for the file. */
function side(id: Db): CopySide {
  sides[id] ??= { databaseId: id, lanes: [platformRunner(multi[id].connect())] };
  return sides[id];
}

const move = (moveId: string) => moveOf(env, moveId);
const hosted = (tenantId: string) => hostedAt(env, tenantId);
const write = (tenantId: string) => clientWrite(env, tenantId);
const routeOf = (tenantId: string): string =>
  multi.platform.psql(`select database_id from platform.tenants where id = '${tenantId}'`);
const registered = (id: Db): string =>
  multi.platform.psql(
    `select state || case when lost_at is null then '' else ', lost' end
       from platform.databases where id = '${id}'`,
  );
const rowsIn = (id: Db, tenantId: string): string =>
  multi[id].psql(
    `select coalesce(string_agg(role_id::text, ' ' order by role_id::text), '')
       from tenant.user_roles where tenant_id = '${tenantId}'`,
  );
/** The staff audit of a move, in its order. */
const audited = (moveId: string): { target: string; staff: null; detail: object }[] =>
  JSON.parse(
    multi.platform.psql(
      `select coalesce(json_agg(json_build_object('target', target, 'staff', staff_id, 'detail', detail)
                                order by at, id), '[]')
         from platform.staff_audit
        where action = '${LOST_ACTION}'
          and (target = 'move:${moveId}' or detail ->> 'move' = '${moveId}')`,
    ),
  );
/** Changes the platform past its triggers, as nobody of the product can. */
const force = (text: string): string =>
  multi.platform.psql(`set session_replication_role = replica; ${text}`);

/** Staff disable it, as the runbook asks first, and it does not answer any more. */
async function lose(id: Db): Promise<Env> {
  await sqlOf('migrator').unsafe(`update platform.databases set state = 'disabled' where id = $1`, [
    id,
  ]);
  return { ...env, [ADDRESS[id]]: NOWHERE };
}

const LOCK = { windowLock: { lockMs: 100, pauseMs: 50, totalMs: 600 } };
/** At each point: a tenant that is open on both sides is so only beside a database that is lost. */
const watched = (moveId: string, limits: MoveLimits = {}): MoveLimits => ({
  ...LOCK,
  ...limits,
  async at(point) {
    if (await openTwice(await tenantOfMove(env, moveId))) {
      expect([registered('main'), registered('b')], point).toContain('disabled, lost');
    }
    await limits.at?.(point);
  },
});
const turn = (moveId: string, deps: MoveDeps = {}, limits: MoveLimits = {}): Promise<MoveRun> =>
  runMove(
    moveId,
    {
      env,
      wait: false,
      throttle: FAST,
      log: (line) => lines.push(line),
      rebuildPointers: async () => {},
      sleep: async () => {},
      ...deps,
    },
    watched(moveId, limits),
  );
type LostDeps = NonNullable<Parameters<typeof endLostMove>[2]>;
/** For a case in which the lost database answers and the question whether it does is not the matter. */
const ANYWAY: LostDeps = { althoughItAnswers: true };
const endLost = (
  moveId: string,
  databaseId: string,
  deps: LostDeps = {},
  limits: MoveLimits = {},
): Promise<MoveRun> =>
  endLostMove(
    moveId,
    databaseId,
    { env, log: (line) => lines.push(line), rebuildPointers: async () => {}, ...deps },
    watched(moveId, limits),
  );
/** Does something at one point, the first time only. */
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

const aborted = { state: 'aborted', next: null, error: null, refusals: [], ended: null };
const done = { state: 'done', next: null, error: null, refusals: [], ended: null };
/** What `pnpm db:move abort` has stored. */
const GIVEN_UP = `cursor = cursor || '{"abort_requested": true}'`;

/** A move in a state before its switch that is given up, with one row of the tenant on both sides. */
async function plantGivenUp(state: MoveState) {
  const planted = await plantReady(env, state);
  const { moveId, tenantId } = planted;
  const row = newRow('tenant.user_roles', tenantId);
  await addRows(side('main'), 'tenant.user_roles', [row]);
  await addRows(side('b'), 'tenant.user_roles', [row]);
  const inWindow = state === 'read_only' || state === 'verifying';
  if (inWindow) await setHosted(env, tenantId, 'read_only');
  const since = inWindow ? ', read_only_started_at = now()' : '';
  await setMove(env, moveId, `${GIVEN_UP}, error = 'connection_lost'${since}`);
  return { ...planted, role: String(row.role_id) };
}

/** A move whose run was killed before `point` of its switch, with one row of the tenant. */
async function plantKilled(point: MovePoint) {
  const planted = await plantReady(env);
  const { moveId, tenantId } = planted;
  const row = newRow('tenant.user_roles', tenantId);
  await addRows(side('main'), 'tenant.user_roles', [row]);
  const dying = dyingAt(env, moveId, point);
  await turn(moveId, { env: dying.env, signal: dying.signal }, { at: dying.at });
  expect(dying.died(), point).toBe(true);
  return { ...planted, role: String(row.role_id) };
}

/** The tenant works on `home`, and what it saves reaches no other database. */
async function worksOn(home: Db, tenantId: string, role: string): Promise<void> {
  expect(routeOf(tenantId)).toBe(home);
  const other = home === 'main' ? 'b' : 'main';
  const left = rowsIn(other, tenantId);
  const id = await write(tenantId);
  expect((await clientRoles(env, tenantId)).sort()).toEqual([role, id].sort());
  expect(rowsIn(other, tenantId)).toBe(left);
}

/** The address of a server that answers every connection with the error `code`, and ends it. */
async function refusingServer(code: string): Promise<string> {
  const fields = Buffer.from(`SFATAL\0VFATAL\0C${code}\0Mno\0\0`);
  const head = Buffer.alloc(5, 'E');
  head.writeInt32BE(fields.length + 4, 1);
  const server = createServer((socket) => {
    socket.on('error', () => {});
    socket.once('data', () => socket.end(Buffer.concat([head, fields])));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  onTestFinished(() => void server.close());
  const { port } = server.address() as AddressInfo;
  // The driver tries a server that is full again for as long as it waits for a connection.
  return `postgres://nobody@127.0.0.1:${port}/none?connect_timeout=0.3`;
}

/** The message of the refusal, or `accepted`. */
const answer = (going: Promise<unknown>): Promise<string> =>
  going.then(
    () => 'accepted',
    (error: Error) => error.message,
  );
/** The code of a refusal of the command; any other error is thrown on. */
const refusal = (going: Promise<unknown>): Promise<string> =>
  going.then(
    () => 'accepted',
    (error: LostMoveError) => {
      if (error.name !== 'LostMoveError') throw error;
      return error.code;
    },
  );

/** Nobody brings it back: not the operator, not staff, not SQL, and no tenant is sent there. */
async function staysLost(id: Db, tenantId: string): Promise<void> {
  expect(registered(id)).toBe('disabled, lost');
  for (const role of ['migrator', 'admin'] as const) {
    const set = (text: string): Promise<string> =>
      answer(sqlOf(role).unsafe(`update platform.databases set ${text} where id = $1`, [id]));
    for (const state of ['active', 'draining', 'preparing']) {
      expect(await set(`state = '${state}'`), `${role} ${state}`).toBe('DATABASE_LOST');
    }
  }
  const changes = [{ state: 'active' }, { state: 'draining' }, { acceptsNew: true }] as const;
  for (const change of changes) {
    await expect(setDatabase(sqlOf('migrator'), { id, ...change })).rejects.toThrow(
      `database ${id} was lost for good while a tenant moved (pnpm db:move end-lost), so it never ` +
        'comes back into service; it can only be set to retired, and then removed',
    );
  }
  expect(registered(id)).toBe('disabled, lost');
  const home = routeOf(tenantId);
  const sent = sqlOf('migrator').unsafe(
    'update platform.tenants set database_id = $2 where id = $1::uuid',
    [tenantId, id],
  );
  expect(await answer(sent)).toBe('DATABASE_NOT_ACTIVE');
  expect(routeOf(tenantId)).toBe(home);
}

// ---------- before the switch ----------

describe('a target that is lost before the switch', () => {
  it.each<MoveState>(['copying', 'ready', 'read_only', 'verifying'])(
    'of a move that is given up in %s: aborted, and nothing of it is emptied',
    async (state) => {
      const { moveId, tenantId, role } = await plantGivenUp(state);
      const away = await lose('b');
      expect(await endLost(moveId, 'b', { env: away })).toMatchObject(aborted);
      const [source, target] = await hosted(tenantId);
      expect(source).toBe(state === 'copying' || state === 'ready' ? null : 'active');
      expect([target, rowsIn('b', tenantId)]).toEqual(['incoming', role]);
      await worksOn('main', tenantId, role);
      await staysLost('b', tenantId);
      const row = await move(moveId);
      expect(row.switchedAt).toBeNull();
      expect(row.readOnlyEndedAt === null).toBe(row.readOnlyStartedAt === null);
      expect(audited(moveId)).toEqual([
        { target: 'database:b', staff: null, detail: { move: moveId, state } },
        {
          target: `move:${moveId}`,
          staff: null,
          detail: { tenantId, from: 'main', to: 'b', lost: 'b', before: state, after: 'aborted' },
        },
      ]);
    },
  );

  it('a source that was shut, but by no window of this move, stays shut', async () => {
    const { moveId, tenantId } = await plantGivenUp('ready');
    await setHosted(env, tenantId, 'read_only');
    const away = await lose('b');
    expect(await endLost(moveId, 'b', { env: away })).toMatchObject(aborted);
    expect(await hosted(tenantId)).toEqual(['read_only', 'incoming']);
  });

  it('pnpm db:online runs again after it, and the database can be retired', async () => {
    const { moveId } = await plantGivenUp('ready');
    const steps = [{ id: `9999_${newId()}`, run: async () => {} }];
    const online = () => runOnline({ env, steps, log: () => {} });
    const away = await lose('b');
    await expect(online()).rejects.toThrow(`1 move(s) of a tenant in progress: ${moveId}`);
    const retire = () => setDatabase(sqlOf('migrator'), { id: 'b', state: 'retired' });
    await expect(retire()).rejects.toThrow('an open move of a tenant names database b');
    await endLost(moveId, 'b', { env: away });
    expect((await online()).ran).toEqual([steps[0]?.id]);
    await retire();
    expect(registered('b')).toBe('retired, lost');
    // And from there nowhere else.
    for (const state of ['active', 'draining', 'disabled', 'preparing'] as const) {
      const set = sqlOf('migrator').unsafe(
        `update platform.databases set state = $1 where id = 'b'`,
        [state],
      );
      expect(await answer(set), state).toBe('DATABASE_LOST');
    }
  });
});

// ---------- in the switch ----------

describe('a target that is lost in the switch', () => {
  const BEFORE_ROUTE = SWITCH_POINTS.slice(0, SWITCH_POINTS.indexOf('route') + 1);

  it.each(BEFORE_ROUTE)(
    'whose run was killed before "%s": the tenant works on its source, and the target never serves it',
    async (point) => {
      const { moveId, tenantId, role } = await plantKilled(point);
      const open = point === 'route';
      expect(await move(moveId)).toMatchObject({ state: 'switching' });
      expect(await hosted(tenantId)).toEqual(['read_only', open ? 'active' : 'incoming']);
      const away = await lose('b');
      expect(await endLost(moveId, 'b', { env: away })).toMatchObject(aborted);
      // As it was found: nobody could tell it anything.
      expect(await hosted(tenantId)).toEqual(['active', open ? 'active' : 'incoming']);
      await worksOn('main', tenantId, role);
      await staysLost('b', tenantId);

      // It answers again, and a run finds the move: nothing is changed.
      const before = await move(moveId);
      expect(await turn(moveId)).toMatchObject({ state: 'aborted', next: null, error: null });
      expect(await move(moveId)).toEqual(before);
      expect(await hosted(tenantId)).toEqual(['active', open ? 'active' : 'incoming']);
      const left = rowsIn('b', tenantId);
      await write(tenantId);
      expect([routeOf(tenantId), rowsIn('b', tenantId)]).toEqual(['main', left]);
    },
  );

  it.each<MovePoint>(['database lost', 'source active', 'state aborted'])(
    'and the command itself is killed before "%s": the next one goes on',
    async (point) => {
      const { moveId, tenantId, role } = await plantKilled('route');
      const away = await lose('b');
      const dying = dyingAt(away, moveId, point);
      const first = await endLost(moveId, 'b', { env: dying.env }, { at: dying.at });
      expect(dying.died()).toBe(true);
      expect(first).toMatchObject({ state: null, ended: 'lock_lost' });
      expect((await move(moveId)).state).toBe('switching');
      const marked = point !== 'database lost';
      expect(registered('b')).toBe(marked ? 'disabled, lost' : 'disabled');
      expect((await hosted(tenantId))[0]).toBe(point === 'state aborted' ? 'active' : 'read_only');
      expect(audited(moveId).map(({ target }) => target)).toEqual(marked ? ['database:b'] : []);

      expect(await endLost(moveId, 'b', { env: away })).toMatchObject(aborted);
      await worksOn('main', tenantId, role);
      await staysLost('b', tenantId);
      // Each is told once.
      const told = audited(moveId).map(({ target }) => target);
      expect(told).toEqual(['database:b', `move:${moveId}`]);
    },
  );

  it('a run that takes the move after the mark cannot send the tenant to the target any more', async () => {
    const { moveId, tenantId, role } = await plantKilled('route');
    const away = await lose('b');
    const dying = dyingAt(away, moveId, 'source active');
    await endLost(moveId, 'b', { env: dying.env }, { at: dying.at });
    // The target answers again: shut first, then the source opens.
    const run = await turn(moveId);
    expect(run).toMatchObject({ state: 'ready', error: 'database_not_active' });
    expect(await hosted(tenantId)).toEqual(['active', 'incoming']);
    await worksOn('main', tenantId, role);
    await staysLost('b', tenantId);
  });

  it('a target that comes back as it was before the window is compared again before the tenant goes there', async () => {
    const { moveId, tenantId, role } = await plantKilled('route');
    expect(await hosted(tenantId)).toEqual(['read_only', 'active']);
    expect(rowsIn('b', tenantId)).toBe(role);
    // As a restore to a moment before the window leaves it: not open yet, and without the last rows.
    await setHosted(env, tenantId, undefined, 'incoming');
    multi.b.psql(`delete from tenant.user_roles where tenant_id = '${tenantId}'`);
    const run = await turn(moveId);
    // The window is given up, or the switch is made with every row: never a switch without them.
    if (run.state === 'switched') expect(rowsIn('b', tenantId)).toBe(role);
    else {
      expect(run).toMatchObject({ state: 'ready' });
      expect(await hosted(tenantId)).toEqual(['active', 'incoming']);
      expect(routeOf(tenantId)).toBe('main');
    }
    expect(rowsIn('main', tenantId)).toBe(role);
  });

  it('a target that comes back open, as in an earlier stay of the workspace there, is compared again too', async () => {
    const { moveId, tenantId, role } = await plantKilled('route');
    expect(await hosted(tenantId)).toEqual(['read_only', 'active']);
    // As a restore to a moment when the workspace lived there leaves it: open, with the rows of then.
    multi.b.psql(`delete from tenant.user_roles where tenant_id = '${tenantId}'`);
    await addRows(side('b'), 'tenant.user_roles', [newRow('tenant.user_roles', tenantId)]);
    const run = await turn(moveId);
    // The window is given up, or the switch is made with the rows of now: never with those of then.
    if (run.state === 'switched') expect(rowsIn('b', tenantId)).toBe(role);
    else {
      expect(run).toMatchObject({ state: 'ready' });
      expect(await hosted(tenantId)).toEqual(['active', 'incoming']);
      expect(routeOf(tenantId)).toBe('main');
    }
    expect(rowsIn('main', tenantId)).toBe(role);
  });

  it('a target that comes back as it was before the copy: the tenant works on its source, and a later window takes every row', async () => {
    const { moveId, tenantId, role } = await plantKilled('route');
    await setHosted(env, tenantId, undefined, null);
    multi.b.psql(`delete from tenant.user_roles where tenant_id = '${tenantId}'`);
    const run = await turn(moveId);
    expect(run).toMatchObject({ state: 'ready', next: 'window', error: 'target_restored' });
    expect(await hosted(tenantId)).toEqual(['active', 'incoming']);
    await worksOn('main', tenantId, role);
    const rows = rowsIn('main', tenantId);
    expect(rows.split(' ')).toHaveLength(2);
    expect(rowsIn('b', tenantId)).toBe('');
    expect(await turn(moveId)).toMatchObject({ state: 'switched', error: null });
    expect([rowsIn('b', tenantId), routeOf(tenantId)]).toEqual([rows, 'b']);
  });
});

// ---------- after the switch ----------

describe('a source that is lost after the switch', () => {
  const AFTER_ROUTE = SWITCH_POINTS.slice(SWITCH_POINTS.indexOf('source moved'));

  it.each(AFTER_ROUTE)(
    'whose run was killed before "%s": done, and the queue is rebuilt when it was not',
    async (point) => {
      const { moveId, tenantId, role } = await plantKilled(point);
      const [source] = await hosted(tenantId);
      const away = await lose('main');
      const rebuilt: string[] = [];
      const rebuildPointers: MoveDeps['rebuildPointers'] = async (options) =>
        rebuilt.push(options.role);
      const run = await endLost(moveId, 'main', { env: away, rebuildPointers });
      expect(run).toMatchObject(done);
      expect(rebuilt).toEqual(point === 'hooks afterSwitch' ? [] : ['client', 'admin']);
      expect(await hosted(tenantId)).toEqual([source, 'active']);
      // The old copy is where it was.
      expect(rowsIn('main', tenantId)).toBe(role);
      await worksOn('b', tenantId, role);
      await staysLost('main', tenantId);
      expect(audited(moveId)).toMatchObject([
        { target: 'database:main', detail: { move: moveId, state: 'switched' } },
        { target: `move:${moveId}`, detail: { lost: 'main', before: 'switched', after: 'done' } },
      ]);
    },
  );

  it('in the middle of the cleaning: done', async () => {
    const { moveId, tenantId, role } = await plantKilled('hooks afterSwitch');
    await setMove(env, moveId, `state = 'cleaning', error = 'connection_lost'`);
    const away = await lose('main');
    expect(await endLost(moveId, 'main', { env: away })).toMatchObject(done);
    await worksOn('b', tenantId, role);
    await staysLost('main', tenantId);
  });

  it('whose queue cannot be rebuilt: the move stays, and nothing is given up as lost', async () => {
    const { moveId } = await plantKilled('source moved');
    const away = await lose('main');
    const rebuildPointers = async (): Promise<void> => {
      throw Object.assign(new Error('no'), { code: '42501' });
    };
    const run = await endLost(moveId, 'main', { env: away, rebuildPointers });
    expect(run).toMatchObject({ state: 'switched', error: 'rebuild_failed' });
    expect(run.refusals).toMatchObject([{ code: 'rebuild_failed' }]);
    expect(registered('main')).toBe('disabled');
    expect(audited(moveId)).toEqual([]);
    expect(await endLost(moveId, 'main', { env: away })).toMatchObject(done);
  });

  it('beside a target that does not serve the tenant: refused, the old copy may be the only one', async () => {
    const { moveId, tenantId } = await plantKilled('hooks afterSwitch');
    await setHosted(env, tenantId, undefined, 'incoming');
    const away = await lose('main');
    expect(await refusal(endLost(moveId, 'main', { env: away }))).toBe('not_hosted');
    expect(registered('main')).toBe('disabled');
    expect((await move(moveId)).state).toBe('switched');
  });
});

// ---------- what is refused ----------

describe('is refused, and nothing is changed', () => {
  /** Calls it, and compares everything it could have written. */
  async function refused(moveId: string, databaseId: string, deps = ANYWAY): Promise<string> {
    const tenantId = await tenantOfMove(env, moveId);
    const everything = async () => [
      await move(moveId),
      await hosted(tenantId),
      multi.platform.psql(`select json_agg(d order by id) from platform.databases d`),
      audited(moveId),
    ];
    const before = await everything();
    const code = await refusal(endLost(moveId, databaseId, deps));
    expect(await everything()).toEqual(before);
    return code;
  }

  it.each(['active', 'draining'])('a database that is %s', async (state) => {
    const { moveId } = await plantGivenUp('ready');
    force(`update platform.databases set state = '${state}' where id = 'b'`);
    expect(await refused(moveId, 'b')).toBe('not_disabled');
  });

  it.each<MoveState>(['scheduled', 'copying', 'ready', 'read_only', 'verifying'])(
    'a move in %s that nobody has given up',
    async (state) => {
      const { moveId } = await plantReady(env, state);
      await lose('b');
      expect(await refused(moveId, 'b')).toBe('not_given_up');
    },
  );

  it.each<MoveState>(['done', 'aborted', 'failed'])('a move that is %s', async (state) => {
    const { moveId } = await plantReady(env, state);
    await lose('b');
    expect(await refused(moveId, 'b')).toBe('move_over');
  });

  it('the database the tenant lives in, before the switch and after it, and any other', async () => {
    const before = await plantGivenUp('ready');
    force(`update platform.databases set state = 'disabled'`);
    expect(await refused(before.moveId, 'main')).toBe('wrong_database');
    expect(await refused(before.moveId, 'c')).toBe('wrong_database');
    force(`update platform.databases set state = 'active'`);
    const after = await plantKilled('hooks afterSwitch');
    force(`update platform.databases set state = 'disabled'`);
    expect(await refused(after.moveId, 'b')).toBe('wrong_database');
    expect(await refused(after.moveId, 'c')).toBe('wrong_database');
  });

  it('in the switch, when the route names the target already', async () => {
    const { moveId, tenantId } = await plantKilled('route');
    force(
      `update platform.tenants set database_id = 'b' where id = '${tenantId}';
       update platform.databases set state = 'disabled' where id = 'b'`,
    );
    expect(await refused(moveId, 'b')).toBe('route_differs');
    // By the look, which says what is the matter: the statement after it would refuse it without a reason.
    await expect(endLost(moveId, 'b', ANYWAY)).rejects.toThrow(
      'the workspace is sent to b, not to main',
    );
    expect((await hosted(tenantId))[0]).toBe('read_only');
  });

  it('a source that has sent the tenant away', async () => {
    const { moveId, tenantId } = await plantKilled('target active');
    await setHosted(env, tenantId, 'moved');
    await lose('b');
    expect(await refused(moveId, 'b')).toBe('not_hosted');
  });

  it('a source that does not answer', async () => {
    const { moveId, tenantId } = await plantKilled('route');
    const away = { ...(await lose('b')), [ADDRESS.main]: NOWHERE };
    await expect(endLost(moveId, 'b', { env: away })).rejects.toThrow();
    expect(registered('b')).toBe('disabled');
    expect(await hosted(tenantId)).toEqual(['read_only', 'active']);
    expect((await move(moveId)).state).toBe('switching');
  });

  it.each<[Db, MovePoint]>([
    ['b', 'route'],
    ['main', 'hooks afterSwitch'],
  ])('%s, when it answers or cannot be asked, unless told to', async (id, point) => {
    const { moveId, tenantId, role } = await plantKilled(point);
    await lose(id);
    expect(await refused(moveId, id, {})).toBe('answers');
    // Whoever has no address of it, or is answered by an error, does not know that it is lost.
    const { [ADDRESS[id]]: address = '', ...without } = env;
    const other = new URL(address);
    other.pathname = '/erp_none_of_that_name';
    const elsewhere = { env: { ...env, [ADDRESS[id]]: other.href } };
    expect(await refused(moveId, id, elsewhere)).toBe('not_asked');
    if (id === 'b') expect(await refused(moveId, id, { env: without })).toBe('not_asked');

    expect(await endLost(moveId, id, ANYWAY)).toMatchObject(id === 'b' ? aborted : done);
    await worksOn(id === 'b' ? 'main' : 'b', tenantId, role);
    await staysLost(id, tenantId);
  });

  /** They end a connection as well, but a server says them: it is full, it stops, or it starts. */
  it.each(['53300', '57P01', '57P03'])('a database whose server answers %s', async (code) => {
    const { moveId } = await plantKilled('route');
    await lose('b');
    const away = { ...env, [ADDRESS.b]: await refusingServer(code) };
    expect(await refused(moveId, 'b', { env: away })).toBe('not_asked');
  });

  it('but a database that is marked already is asked nothing: a call that was cut off is ended', async () => {
    const { moveId } = await plantKilled('route');
    const away = await lose('b');
    const dying = dyingAt(away, moveId, 'state aborted');
    await endLost(moveId, 'b', { env: dying.env }, { at: dying.at });
    expect(registered('b')).toBe('disabled, lost');
    // It answers by now.
    expect(await endLost(moveId, 'b')).toMatchObject(aborted);
  });

  /** Between the look and the statement that writes: the proof stands in the statement. */
  it.each([
    ['the database is enabled', `update platform.databases set state = 'active' where id = 'b'`],
    ['the tenant is sent there', `update platform.tenants set database_id = 'b' where id = '$'`],
    [
      'the move is switched',
      `update platform.tenant_moves set state = 'switched' where tenant_id = '$'`,
    ],
    [
      'the move is given up and ended',
      `update platform.tenant_moves set state = 'aborted', cursor = cursor || '{"abort_requested": true}'
        where tenant_id = '$'`,
    ],
  ])('when %s in the last moment', async (_, text) => {
    const { moveId, tenantId } = await plantKilled('route');
    await lose('b');
    const act = () => force(text.replace('$', tenantId));
    const going = endLost(moveId, 'b', ANYWAY, once('database lost', act));
    expect(await refusal(going)).toBe('route_differs');
    expect(registered('b')).not.toContain('lost');
    expect(await hosted(tenantId)).toEqual(['read_only', 'active']);
    expect(audited(moveId)).toEqual([]);
  });

  it('the last statement too, when the tenant was sent there by hand since the mark', async () => {
    const { moveId, tenantId } = await plantKilled('route');
    await lose('b');
    const act = () =>
      force(`update platform.tenants set database_id = 'b' where id = '${tenantId}'`);
    const going = endLost(moveId, 'b', ANYWAY, once('state aborted', act));
    expect(await refusal(going)).toBe('route_differs');
    expect((await move(moveId)).state).toBe('switching');
    expect(audited(moveId).map(({ target }) => target)).toEqual(['database:b']);
  });
});

// ---------- two at once ----------

describe('beside another runner', () => {
  it('a run that waits for the target in its switch: busy, and nothing is changed', async () => {
    const { moveId, tenantId } = await plantKilled('route');
    const away = await lose('b');
    const answers: MoveRun[] = [];
    const stop = new AbortController();
    const run = await turn(moveId, {
      env: away,
      signal: stop.signal,
      async sleep() {
        if (answers.length > 0) return;
        answers.push(await endLost(moveId, 'b', { env: away }));
        expect(registered('b')).toBe('disabled');
        expect(await hosted(tenantId)).toEqual(['read_only', 'active']);
        // The operator stops it, as the command says.
        stop.abort();
      },
    });
    expect(answers).toMatchObject([{ state: null, ended: 'busy' }]);
    expect(run).toMatchObject({ state: 'switching', ended: 'stopped' });
    expect(await endLost(moveId, 'b', { env: away })).toMatchObject(aborted);
  });

  it('a second command: busy while the first is at work, and the move is over after it', async () => {
    const { moveId } = await plantKilled('route');
    const away = await lose('b');
    const answers: MoveRun[] = [];
    const limits: MoveLimits = {
      async at(point) {
        if (point === 'database lost' || point === 'source active' || point === 'state aborted') {
          answers.push(await endLostMove(moveId, 'b', { env: away, log: () => {} }, LOCK));
        }
      },
    };
    expect(await endLost(moveId, 'b', { env: away }, limits)).toMatchObject(aborted);
    expect(answers.map(({ ended }) => ended)).toEqual(['busy', 'busy', 'busy']);
    expect(await refusal(endLost(moveId, 'b', { env: away }))).toBe('move_over');
    expect(audited(moveId)).toHaveLength(2);
  });
});

// ---------- the next move ----------

describe('a second move of the same tenant', () => {
  const schedule = (platform: SqlRunner, tenantId: string, toDatabaseId: string) =>
    scheduleTenantMove(
      platform,
      {
        tenantId,
        toDatabaseId,
        windowAt: new Date(Date.now() + 49 * 60 * 60_000),
        reason: 'a test',
      },
      { hasFiles: false },
    );

  it('goes to another database, and never to the lost one', async () => {
    const { moveId, tenantId, role } = await plantKilled('route');
    const away = await lose('b');
    await endLost(moveId, 'b', { env: away });
    const platform = platformRunner(sqlOf('migrator'));
    expect(await schedule(platform, tenantId, 'b')).toMatchObject({
      problems: [{ code: 'target_not_active' }],
    });
    const second = (await schedule(platform, tenantId, 'c')) as { id: string };
    expect(second).toHaveProperty('id');
    await setMove(env, second.id, 'notice_hours = 0, window_at = now()');
    await seeWorker(env, 'tenant:c');
    const run = await turn(second.id, { env: away, wait: true });
    expect(run).toMatchObject({ state: 'switched', error: null });
    expect(routeOf(tenantId)).toBe('c');
    expect(await clientRoles(env, tenantId)).toEqual([role]);
    // What the lost database says of the tenant is what it said when it was lost.
    expect(await hosted(tenantId)).toEqual(['moved', 'active']);
    expect((await move(moveId)).state).toBe('aborted');
  }, 30_000);
});

// ---------- the mark in the registry ----------

describe('platform.databases_lost_guard (migration 3033)', () => {
  const set = (role: 'migrator' | 'admin', text: string): Promise<string> =>
    answer(sqlOf(role).unsafe(`update platform.databases set ${text} where id = 'b'`));

  it('takes the mark for a database that is disabled already, and only the migrator sets it', async () => {
    for (const state of ['active', 'draining', 'retired', 'preparing']) {
      force(`update platform.databases set state = '${state}' where id = 'b'`);
      expect(await set('migrator', 'lost_at = now()'), state).toBe('DATABASE_NOT_DISABLED');
      const both = await set('migrator', `lost_at = now(), state = 'disabled'`);
      expect(both, state).toBe('DATABASE_NOT_DISABLED');
    }
    force(`update platform.databases set state = 'disabled' where id = 'b'`);
    const opened = await set('migrator', `lost_at = now(), state = 'active'`);
    expect(opened).toBe('DATABASE_NOT_DISABLED');
    expect(await set('admin', 'lost_at = now()')).toMatch(/permission denied/);
    expect(await set('migrator', 'lost_at = now()')).toBe('accepted');
  });

  it('keeps the mark and what follows from it, and lets the rest of the row change', async () => {
    force(
      `update platform.databases set state = 'disabled', accepts_new = false, lost_at = now()
        where id = 'b'`,
    );
    for (const text of [
      'lost_at = null',
      `lost_at = now() + interval '1 day'`,
      `lost_at = null, state = 'active'`,
      'accepts_new = true',
      `state = 'preparing'`,
    ]) {
      expect(await set('migrator', text), text).toBe('DATABASE_LOST');
    }
    expect(await set('admin', 'accepts_new = true')).toBe('DATABASE_LOST');
    expect(await set('admin', `note = 'a test', size_bytes = 1`)).toBe('accepted');
    // As a removal writes it.
    expect(await set('migrator', `provider_ref = '{"projectId": "p"}'`)).toBe('accepted');
    expect(await set('migrator', `state = 'retired'`)).toBe('accepted');
  });
});
