// The evidence that the look at every tenant database leaves (T12HS04b): the rows of
// `platform.staff_reach_use` that the command which revokes the rights of `erp_admin` goes by, and what
// each host keeps about itself in `reach.host.<name>`.
//
// Two scratch databases (`packages/db/test/ops-role/world.ts`): `main`, which holds the platform, in
// state A, and `b`, which has no tenant at all, in the state a case needs.
import { hostname } from 'node:os';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { on } from '../../../db/test/ops-role/support.ts';
import { makeWorld, WORLD_MS, type World } from '../../../db/test/ops-role/world.ts';
import { lookAtDatabases, reachCounts, workerHostName } from '../../src/ops/look.ts';
import { startDatabaseLooks } from '../../src/ops/loop.ts';
import { type Looks, looksOf, MINUTE, newProcess } from './looks.ts';

let world: World;
let t: Looks;
let logged: string[] = [];

beforeAll(async () => {
  world = await makeWorld('B');
  t = looksOf(world);
}, WORLD_MS);

beforeEach(async () => {
  logged = [];
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => {
      logged.push(args.map(String).join(' '));
    });
  }
  await t.clear();
});

afterAll(async () => {
  vi.restoreAllMocks();
  await world?.drop();
}, WORLD_MS);

const refused = async (url: string, statement: string): Promise<string> => {
  try {
    await on(url, (sql) => sql.unsafe(statement));
    return 'allowed';
  } catch (error) {
    return String((error as { code?: string }).code);
  }
};

describe('the evidence', () => {
  it('a worker alone, its other loops turned off: the row of a database without any tenant appears', async () => {
    await world.bInState('B');
    world.host(true);
    newProcess();
    // The worker starts this loop whatever FLEET_TICKS and LIFECYCLE_TICKS say (missing.test.ts).
    vi.stubEnv('FLEET_TICKS', 'off');
    vi.stubEnv('LIFECYCLE_TICKS', 'off');
    const loop = startDatabaseLooks({ host: 'worker-1', everyMs: 20 });
    await vi.waitFor(async () => expect(await t.uses('b')).toEqual(['erp_ops']), 10_000);
    await loop.stop();
    expect(await t.sql(`select id from platform.tenants where database_id = 'b'`)).toEqual([]);
    expect(await t.uses('main')).toEqual(['erp_ops']);
    expect(reachCounts()).toEqual({ A: 1, B: 1, unknown: 0 });
    // One line for each database, however many passes there were.
    expect(logged.filter((l) => l.startsWith('staff.reach ')).sort()).toEqual([
      'staff.reach {"databaseId":"b","role":"ops","state":"B"}',
      'staff.reach {"databaseId":"main","role":"ops","state":"A"}',
    ]);
  });

  it('is written at most once a minute by a process', async () => {
    await world.bInState('A');
    const from = Date.now();
    await t.pass(true, 'one', from);
    await t.age('erp_ops', 5, 5);
    const at = async (ms: number) => {
      await lookAtDatabases({ host: 'one', now: () => from + ms });
      const [row] = await t.sql(
        `select last_at > now() - interval '1 minute' as new from platform.staff_reach_use
          where database_id = 'b' and role = 'erp_ops'`,
      );
      return row?.new;
    };
    expect(await at(59_000)).toBe(false);
    expect(await at(60_000)).toBe(true);
  });

  it('two hosts in state A, one without addresses: both rows live, each host is named with its reason', async () => {
    await world.bInState('A');
    vi.stubEnv('BUILD_ID', 'build-7');
    const ready = await t.pass(true, 'worker-1');
    vi.stubEnv('BUILD_ID', 'build-6');
    const behind = await t.pass(false, 'cron');
    expect(ready.b).toMatchObject({ role: 'ops', state: 'A', noted: true });
    expect(behind.b).toMatchObject({ role: 'admin', why: 'no credential', state: 'A' });
    expect(await t.uses('b')).toEqual(['erp_admin', 'erp_ops']);
    expect(await t.hosts()).toMatchObject({
      'worker-1': { build: 'build-7', databases: { b: { role: 'ops', state: 'A' } } },
      cron: {
        build: 'build-6',
        databases: { b: { role: 'admin', why: 'no credential', state: 'A' } },
      },
    });

    // A row that no host has written for a day goes with the next pass of another one.
    await t.sql(
      `update platform.job_cursors set updated_at = now() - interval '25 hours'
        where name = 'reach.host.cron'`,
    );
    await t.pass(true, 'worker-1', Date.now() + 2 * MINUTE);
    expect(Object.keys(await t.hosts())).toEqual(['worker-1']);
  });

  it('state B without addresses, and an address that leads to another database: no row', async () => {
    await world.bInState('B');
    expect((await t.pass(false, 'cron')).b).toMatchObject({
      role: 'off',
      why: 'no credential',
      state: 'B',
      noted: false,
    });
    expect(await t.uses('b')).toEqual([]);

    // Its only address of `b` leads to `main`.
    const stray = async () => {
      world.host('main alone');
      newProcess();
      for (const side of ['platform', 'main'] as const)
        world.lead('OPS', side, world.address('OPS', side));
      world.lead('OPS', 'b', world.address('OPS', 'main'));
      const looks = await lookAtDatabases({ host: 'stray' });
      return looks.find((look) => look.databaseId === 'b');
    };
    for (const state of ['A', 'B'] as const) {
      await world.bInState(state);
      expect(await stray()).toMatchObject({
        role: 'off',
        why: 'other database',
        state: 'unknown',
        noted: false,
      });
      expect(await t.uses('b')).toEqual([]);
    }
    expect(await t.uses('main')).toContain('erp_ops');
  });

  it('nobody claims a row of a role it does not sign in as', async () => {
    const seen = `select platform_api.staff_reach_seen('b')`;
    const url = (role: 'CLIENT' | 'ADMIN') => world.address(role, 'platform');
    expect(await refused(url('CLIENT'), seen)).toBe('42501');
    expect(await refused(url('ADMIN'), seen)).toBe('allowed');
    expect(await t.uses('b')).toEqual(['erp_admin']);
    for (const statement of [
      `insert into platform.staff_reach_use (database_id, role) values ('b', 'erp_ops')`,
      `update platform.staff_reach_use set role = 'erp_ops'`,
      `delete from platform.staff_reach_use`,
      `set role erp_ops`,
    ]) {
      expect(await refused(url('ADMIN'), statement), statement).toBe('42501');
    }
  });

  it('no line, row or alert holds an address, a password or the message of an error', async () => {
    await world.bInState('A');
    const PLANTED = 'planted-Zx81';
    const planted = (of: string, change: (url: URL) => void): string => {
      const url = new URL(of);
      url.password = PLANTED;
      change(url);
      return url.toString();
    };
    const address = world.address('OPS', 'b');
    const hostOf = new URL(address).host;
    for (const [reason, change] of [
      ['no credential', () => {}],
      [
        'no answer',
        (url: URL) => {
          url.port = '1';
        },
      ],
    ] as const) {
      world.host(true);
      newProcess();
      world.lead('OPS', 'b', planted(address, change));
      const looks = await lookAtDatabases({ host: 'planted' });
      expect(looks.find((l) => l.databaseId === 'b')?.why).toBe(reason);
      await t.evaluate();
    }
    const kept = JSON.stringify([
      logged,
      await t.sql(`select * from platform.job_cursors where name like 'reach.%'`),
      await t.sql(`select * from platform.staff_reach_use`),
      await t.sql(`select * from platform.alerts`),
    ]);
    expect(kept).toContain('staff.reach');
    expect(kept).toContain('staff_rights_held');
    for (const secret of [PLANTED, 'postgres://', hostOf, '127.0.0.1', '_local', world.names.b]) {
      expect(kept, secret).not.toContain(secret);
    }
  });
});

it('the name of a worker is that of its machine, and never one of the two of the staff API', () => {
  expect(workerHostName()).toBe(workerHostName(hostname()));
  expect(workerHostName('srv-1.example')).toBe('srv-1.example');
  expect(workerHostName('a b/c"')).toBe('a-b-c-');
  expect(['cron', 'api', ''].map(workerHostName)).toEqual(['worker-cron', 'worker-api', 'worker']);
});
