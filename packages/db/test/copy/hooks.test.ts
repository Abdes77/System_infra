// The hooks of a move and the region rule (`copy/hooks.ts`, `move-rules.ts`, TS6DS09). On three
// databases of this file, where `b` is in another region than `main`.
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import { type MoveHook, moveHooks, registerMoveHook } from '../../src/copy/index.ts';
import { type MoveLimits, type MoveRun, runMove } from '../../src/copy/move.ts';
import { writeTenant } from '../../src/copy/session.ts';
import type { MovePoint } from '../../src/copy/window.ts';
import { crossRegionRefusal, tenantHasFiles } from '../../src/index.ts';
import { endTenantPools, tenantDbFor } from '../../src/tenant-db.ts';
import { withConn } from '../../src/testing.ts';
import {
  FAST,
  hostedAt,
  insertRow,
  moveOf,
  newRow,
  plantMove,
  plantReady,
  scratchMulti,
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

const run = (moveId: string, limits: MoveLimits = {}): Promise<MoveRun> =>
  runMove(
    moveId,
    {
      env: multi.env,
      wait: false,
      throttle: FAST,
      log: () => {},
      rebuildPointers: async () => {},
      sleep: async () => {},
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
  it('refuses only stored files that would stay behind', () => {
    const input = { from: 'eu', to: 'ca', hasFiles: true, handled: false };
    expect(crossRegionRefusal(input)).toMatchObject({ code: 'cross_region' });
    expect(crossRegionRefusal({ ...input, to: 'eu' })).toBeNull();
    expect(crossRegionRefusal({ ...input, hasFiles: false })).toBeNull();
    expect(crossRegionRefusal({ ...input, handled: true })).toBeNull();
  });

  it.each(['tenant.file_objects', 'tenant.files'] as const)(
    'refuses the move of a tenant with a row in %s',
    async (table) => {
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

  it('lets a tenant with files move when a hook takes them along', async () => {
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
    const called: string[] = [];
    for (const name of ['one', 'two']) {
      register({ name, beforeSwitch: () => void called.push(name) });
    }
    const { moveId, tenantId } = await plantReady(multi.env);
    expect(regionOfMain()).not.toBe(OTHER_REGION);
    expect(await run(moveId)).toMatchObject({ state: 'switched', error: null });
    expect(called).toEqual(['one', 'two']);
    expect(routeOf(tenantId)).toBe(`b ${OTHER_REGION}`);
  });
});
