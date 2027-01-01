// The hooks of a move and the region rule (`copy/hooks.ts`, `move-rules.ts`, TS6DS09, TS6DS14). On
// three databases of this file, where `b` is in a region that another deployment serves than the one of
// `main`. A case in which the tenant's files decide sets two regions of one deployment (`inRegions`).
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import { type MoveHook, moveHooks, registerMoveHook } from '../../src/copy/index.ts';
import { type MoveDeps, type MoveLimits, type MoveRun, runMove } from '../../src/copy/move.ts';
import { writeTenant } from '../../src/copy/session.ts';
import type { MovePoint } from '../../src/copy/window.ts';
import { crossRegionRefusal, filesDecideMove, tenantHasFiles } from '../../src/index.ts';
import { endTenantPools, tenantDbFor } from '../../src/tenant-db.ts';
import { withConn } from '../../src/testing.ts';
import {
  FAST,
  hostedAt,
  inRegions,
  insertRow,
  moveOf,
  newRow,
  plantMove,
  plantReady,
  scratchMulti,
  setHosted,
  setRegions,
} from './kit.ts';

const multi = scratchMulti('hooks');
/** The region of `b` in this file. */
const OTHER_REGION = 'ca';

beforeAll(() => {
  multi.platform.psql(
    `set session_replication_role = replica;
     update platform.databases set region = '${OTHER_REGION}' where id = 'b'`,
  );
});
const names = (): string[] => moveHooks().map(({ name }) => name);
// No case leaves a hook behind: each starts with the built-in one alone, and so ends the file.
const onlyBuiltIn = (): void => {
  expect(names()).toEqual(['region']);
};
beforeEach(onlyBuiltIn);
afterAll(onlyBuiltIn);
afterAll(endTenantPools);

/** Registered until the case ends. */
function register(hook: MoveHook): () => void {
  const remove = registerMoveHook(hook);
  onTestFinished(remove);
  return remove;
}

const run = (
  moveId: string,
  limits: MoveLimits = {},
  deps: Pick<MoveDeps, 'hooks'> = {},
): Promise<MoveRun> =>
  runMove(
    moveId,
    {
      env: multi.env,
      wait: false,
      throttle: FAST,
      log: () => {},
      rebuildPointers: async () => {},
      sleep: async () => {},
      ...deps,
    },
    { windowLock: { lockMs: 100, pauseMs: 50, totalMs: 600 }, ...limits },
  );

const giveFile = (tenantId: string, table: 'tenant.files' | 'tenant.file_objects') =>
  withConn(
    'migrator',
    'tenant',
    (c) => writeTenant(c, tenantId, (tx) => insertRow(tx, table, newRow(table, tenantId))),
    multi.env,
  );

/** The route and the region of the tenant in the platform database. */
const routeOf = (tenantId: string): string =>
  multi.platform.psql(
    `select database_id || ' ' || region from platform.tenants where id = '${tenantId}'`,
  );
const regionOfMain = (): string =>
  multi.platform.psql(`select region from platform.databases where id = 'main'`);

const refused = { code: 'cross_region', detail: ['region'] };

describe('the list of hooks', () => {
  it('answers them in the order registered, after the region rule, without a removed one', () => {
    const removeFirst = register({ name: 'first' });
    register({ name: 'second' });
    register({ name: 'third' });
    expect(names()).toEqual(['region', 'first', 'second', 'third']);
    removeFirst();
    expect(names()).toEqual(['region', 'second', 'third']);
    register({ name: 'first' });
    // The old remover does not take the new hook of its name.
    removeFirst();
    expect(names()).toEqual(['region', 'second', 'third', 'first']);
  });

  it('refuses a second hook of a name, the built-in one too', () => {
    register({ name: 'files' });
    expect(() => registerMoveHook({ name: 'files' })).toThrow(TypeError);
    expect(() => registerMoveHook({ name: 'region', crossRegion: true })).toThrow(TypeError);
    expect(names()).toEqual(['region', 'files']);
  });
});

describe('the region rule', () => {
  it.each([
    // The same region, and two that one deployment serves: only stored files stay behind.
    ['eu', 'eu', false, false],
    ['na', 'na', false, false],
    ['na', 'ca', false, true],
    ['ca', 'na', false, true],
    // Another deployment: nobody hands the workspace over to it.
    ['eu', 'na', true, true],
    ['eu', 'ca', true, true],
    ['na', 'eu', true, true],
    ['ca', 'eu', true, true],
    // A region the code does not know serves itself.
    ['eu', 'elsewhere', true, true],
  ])('from %s to %s: refused without files %s, with files %s', (from, to, without, withFiles) => {
    const answer = (hasFiles: boolean, handled = false) =>
      crossRegionRefusal({ from, to, hasFiles, handled })?.code ?? null;
    expect(answer(false)).toBe(without ? 'cross_region' : null);
    expect(answer(true)).toBe(withFiles ? 'cross_region' : null);
    expect([answer(false, true), answer(true, true)]).toEqual([null, null]);
    expect(filesDecideMove(from, to)).toBe(without !== withFiles);
  });

  it.each(['na', 'ca'])(
    'refuses a tenant without files on its way to %s, before anything is written there',
    async (region) => {
      inRegions(multi, { main: 'eu', b: region });
      const { moveId, tenantId } = await plantMove(multi.env);
      expect(await run(moveId)).toMatchObject({
        state: 'failed',
        error: 'cross_region',
        refusals: [refused],
      });
      expect(await hostedAt(multi.env, tenantId)).toEqual([null, null]);
      expect(routeOf(tenantId)).toBe('main eu');
    },
  );

  it.each(['copying', 'ready'] as const)(
    'a move from before the rule, found %s, copies and switches nothing',
    async (state) => {
      const { moveId, tenantId } = await plantReady(multi.env, state);
      const before = await moveOf(multi.env, moveId);
      const points: MovePoint[] = [];
      const at = async (point: MovePoint) => void points.push(point);
      expect(await run(moveId, { at })).toMatchObject({
        state,
        error: 'cross_region',
        refusals: [refused],
      });
      expect(points).toEqual([]);
      expect((await moveOf(multi.env, moveId)).cursor).toEqual(before.cursor);
      expect(await hostedAt(multi.env, tenantId)).toEqual([null, 'incoming']);
      expect(routeOf(tenantId)).toBe(`main ${regionOfMain()}`);
    },
  );

  it('one found in its window is given up, and the tenant works on its source', async () => {
    const { moveId, tenantId } = await plantReady(multi.env, 'read_only');
    await setHosted(multi.env, tenantId, 'read_only');
    expect(await run(moveId)).toMatchObject({ error: 'cross_region', refusals: [refused] });
    expect(await moveOf(multi.env, moveId)).toMatchObject({ state: 'ready', switchedAt: null });
    expect(await hostedAt(multi.env, tenantId)).toEqual(['active', 'incoming']);
    expect(routeOf(tenantId)).toBe(`main ${regionOfMain()}`);
  });

  // Who gives a run its own hooks adds to the rule, and does not take its place.
  it('is asked also of a run that was given its own hooks: at the start and in the window', async () => {
    const called: string[] = [];
    const own: MoveHook = { name: 'own', preflight: () => void called.push('own') };
    for (const hooks of [[], [own], [...moveHooks(), own]]) {
      const { moveId, tenantId } = await plantMove(multi.env);
      expect(await run(moveId, {}, { hooks })).toMatchObject({
        state: 'failed',
        error: 'cross_region',
        refusals: [refused],
      });
      expect(await hostedAt(multi.env, tenantId)).toEqual([null, null]);
    }
    // The rule stands before them.
    expect(called).toEqual([]);
    const left = await plantReady(multi.env, 'read_only');
    await setHosted(multi.env, left.tenantId, 'read_only');
    expect(await run(left.moveId, {}, { hooks: [] })).toMatchObject({ error: 'cross_region' });
    expect(await hostedAt(multi.env, left.tenantId)).toEqual(['active', 'incoming']);
    // One that takes care of the other region lifts it, given as well as registered.
    const { moveId } = await plantReady(multi.env);
    const hooks = [{ ...own, crossRegion: true }];
    expect(await run(moveId, {}, { hooks })).toMatchObject({ state: 'switched', error: null });
    expect(called.length).toBeGreaterThan(0);
  });

  it('gives up the window when the target is another deployment’s by then', async () => {
    inRegions(multi, { main: 'eu', b: 'eu' });
    const { moveId, tenantId } = await plantReady(multi.env);
    const points: MovePoint[] = [];
    const target: unknown[] = [];
    const result = await run(moveId, {
      async at(point) {
        points.push(point);
        target.push((await hostedAt(multi.env, tenantId))[1]);
        if (point === 'source read_only') setRegions(multi, { main: 'eu', b: 'na' });
      },
    });
    expect(points).toContain('hooks beforeSwitch');
    expect(points).not.toContain('state switching');
    expect(new Set(target)).toEqual(new Set(['incoming']));
    expect(result).toMatchObject({ error: 'cross_region', refusals: [refused] });
    expect(await moveOf(multi.env, moveId)).toMatchObject({ state: 'ready', switchedAt: null });
    expect(await hostedAt(multi.env, tenantId)).toEqual(['active', 'incoming']);
    expect(routeOf(tenantId)).toBe('main eu');
  });

  it.each(['tenant.file_objects', 'tenant.files'] as const)(
    'refuses the move of a tenant with a row in %s',
    async (table) => {
      inRegions(multi, { main: 'na', b: 'ca' });
      const { moveId, tenantId } = await plantMove(multi.env);
      const hasFiles = () => tenantDbFor(tenantId, 'admin', multi.env).read(tenantHasFiles);
      expect(await hasFiles()).toBe(false);
      await giveFile(tenantId, table);
      expect(await hasFiles()).toBe(true);
      expect(await run(moveId)).toMatchObject({
        state: 'failed',
        error: 'cross_region',
        refusals: [refused],
      });
      expect(routeOf(tenantId)).toBe(`main ${regionOfMain()}`);
    },
  );

  it('gives up the window for a file that arrived after the preflight', async () => {
    inRegions(multi, { main: 'na', b: 'ca' });
    const { moveId, tenantId } = await plantReady(multi.env);
    const points: MovePoint[] = [];
    const result = await run(moveId, {
      async at(point) {
        points.push(point);
        if (point === 'source read_only') await giveFile(tenantId, 'tenant.file_objects');
      },
    });
    expect(points).toContain('hooks beforeSwitch');
    expect(points).not.toContain('state switching');
    expect(result).toMatchObject({ error: 'cross_region', refusals: [refused] });
    expect(await moveOf(multi.env, moveId)).toMatchObject({ state: 'ready', switchedAt: null });
    expect(await hostedAt(multi.env, tenantId)).toEqual(['active', 'incoming']);
    expect(routeOf(tenantId)).toBe(`main ${regionOfMain()}`);
  });

  it('lets a tenant with files move to another deployment when a hook takes care of it', async () => {
    const called: string[] = [];
    register({
      name: 'files',
      crossRegion: true,
      preflight: ({ from, to }) => void called.push(`preflight ${from.id} ${to.region}`),
      beforeSwitch: () => void called.push('beforeSwitch'),
      afterSwitch: () => void called.push('afterSwitch'),
    });
    const { moveId, tenantId } = await plantReady(multi.env);
    await giveFile(tenantId, 'tenant.files');
    expect(await run(moveId)).toMatchObject({ state: 'switched', error: null });
    expect(called).toContain(`preflight main ${OTHER_REGION}`);
    expect(called.slice(-2)).toEqual(['beforeSwitch', 'afterSwitch']);
    expect(routeOf(tenantId)).toBe(`b ${OTHER_REGION}`);
  });

  it('moves a tenant without files, whose region becomes the target’s, calling the hooks in order', async () => {
    inRegions(multi, { main: 'na', b: 'ca' });
    const called: string[] = [];
    for (const name of ['one', 'two']) {
      register({ name, beforeSwitch: () => void called.push(name) });
    }
    const { moveId, tenantId } = await plantReady(multi.env);
    expect(routeOf(tenantId)).toBe('main na');
    expect(await run(moveId)).toMatchObject({ state: 'switched', error: null });
    expect(called).toEqual(['one', 'two']);
    expect(routeOf(tenantId)).toBe('b ca');
  });
});
