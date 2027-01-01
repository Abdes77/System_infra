// The touch (TS6CS06, docs/design/part-30.md 2.15 and 3.4): after a committed write on a dedicated
// tenant database the platform notes it, at most once a minute per process and database, beside the
// write and never at its cost. The platform is a database of this file's own (a copy of the scratch
// template) with one shared and three dedicated databases, which are all the tenant side of that
// same copy: it is left without an id of its own (`hosting.settings`), so it serves each of them.
// Every write is a real `commitChange`; the calls `databases_list` and `database_touch` go through a
// module mock of platform-api.ts that counts them and, where a case says so, fails or never answers.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Change, DbRole } from '../../src/contract.ts';
import type { Env } from '../../src/env.ts';
import { newId } from '../../src/id.ts';
import { platformApi } from '../../src/platform-api.ts';
import {
  listDatabases,
  REGISTRY_LIST_TTL_MS,
  resetRegistryCaches,
  setRegistryClock,
} from '../../src/registry.ts';
import { endTenantPools, tenantDbFor } from '../../src/tenant-db.ts';
import { LOCAL_SUPERUSER } from '../../src/testing.ts';
import {
  noteWrite,
  resetTouches,
  setTouchClock,
  touchDatabase,
  touchesEnded,
  withoutTouch,
} from '../../src/touch.ts';
import { commitChange } from '../../src/write-path.ts';
import {
  createScratch,
  dropScratch,
  envFor,
  platformUrlFor,
  SCRATCH_TIMEOUT_MS,
} from './scratch.ts';

type Touch = (databaseId: string, real: () => Promise<void>) => Promise<void>;

const seam = vi.hoisted(() => ({
  lists: 0,
  touches: [] as string[],
  touch: undefined as Touch | undefined,
  /** Runs before each `tenant_runtime` is asked. */
  beforeLookup: undefined as (() => Promise<void>) | undefined,
}));

vi.mock('../../src/platform-api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/platform-api.ts')>();
  return {
    ...actual,
    platformApi: (...args: Parameters<typeof actual.platformApi>) => {
      const api = actual.platformApi(...args);
      return {
        ...api,
        tenant_runtime: async (tenantId: string) => {
          await seam.beforeLookup?.();
          return api.tenant_runtime(tenantId);
        },
        databases_list: () => {
          seam.lists += 1;
          return api.databases_list();
        },
        database_touch: (databaseId: string) => {
          seam.touches.push(databaseId);
          const real = () => api.database_touch(databaseId);
          return seam.touch ? seam.touch(databaseId, real) : real();
        },
      };
    },
  };
});

const run = `t${randomBytes(4).toString('hex')}`;
const SH = `${run}sh`;
const D1 = `${run}d1`;
const D2 = `${run}d2`;
const D3 = `${run}d3`;
const CONTEXT = Symbol.for('@vercel/request-context');

let scratch = '';
let env: Env = {};
let migrator: ReturnType<typeof postgres>;
const tenants: Record<string, string> = {};
/** The clock of the touch, moved by the cases. */
let now = 0;
let warned: string[] = [];

function change(apply: () => Promise<string> = async () => 'written'): Change<string> {
  const request = newId();
  return {
    actor: { userId: null, staffId: null, requestId: request },
    action: 'test.touch',
    object: { kind: 'test', id: request },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({ request }),
    events: () => [{ topic: 'test.touch', payload: { request } }],
  };
}

const dbOf = (databaseId: string, role: DbRole = 'client') =>
  tenantDbFor(tenants[databaseId] as string, role, env);
const write = (databaseId: string, role?: DbRole): Promise<string> =>
  commitChange(dbOf(databaseId, role), change());

/** The whole registry row of a database, as text. */
async function rowOf(databaseId: string): Promise<Record<string, unknown>> {
  const [row] = await migrator.unsafe(
    'select to_jsonb(d) as row from platform.databases d where id = $1',
    [databaseId],
  );
  return row?.row as Record<string, unknown>;
}

const failures = (): string[] => warned.filter((line) => line.startsWith('db.touch_failed'));
const never = (): Promise<void> => new Promise(() => {});

beforeAll(async () => {
  scratch = await createScratch('erp_ts6a_touch_');
  env = envFor(scratch);
  for (const role of ['client', 'admin', 'ops', 'migrator'] as const) {
    for (const id of [SH, D1, D2, D3]) {
      env[`${role.toUpperCase()}_TENANT_DATABASE_URL_${id.toUpperCase()}`] = platformUrlFor(
        role,
        scratch,
      ).toString();
    }
  }
  migrator = postgres(platformUrlFor('migrator', scratch).toString(), {
    max: 1,
    onnotice: () => {},
  });
  await migrator.unsafe(`delete from hosting.settings where key = 'database_id'`);
  await migrator.unsafe(
    `insert into platform.plans (key, name) values ('testing', 'Testing') on conflict (key) do nothing`,
  );
  for (const id of [SH, D1, D2, D3]) {
    await migrator.unsafe(
      `insert into platform.databases (id, region, kind, host) values ($1, 'eu', $2, 'local')`,
      [id, id === SH ? 'shared' : 'dedicated'],
    );
    const tenantId = newId();
    const [placed] = await migrator.unsafe(
      `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
       values ($1::uuid, 'Touch', $2, 'active', 'eu', $3, 'testing') returning database_id`,
      [tenantId, `t${tenantId.replaceAll('-', '').slice(-20)}`, id],
    );
    expect(placed?.database_id).toBe(id);
    tenants[id] = tenantId;
  }
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await endTenantPools();
  await migrator?.end({ timeout: 5 });
  dropScratch(scratch);
}, SCRATCH_TIMEOUT_MS);

beforeEach(() => {
  now = 1_000_000;
  setTouchClock(() => now);
  resetRegistryCaches();
  seam.lists = 0;
  seam.touches = [];
  warned = [];
  vi.spyOn(console, 'warn').mockImplementation((line: unknown) => {
    warned.push(String(line));
  });
});

afterEach(() => {
  vi.useRealTimers();
  seam.touch = undefined;
  seam.beforeLookup = undefined;
  resetTouches();
  setTouchClock();
  setRegistryClock();
  Reflect.deleteProperty(globalThis, CONTEXT);
  vi.restoreAllMocks();
});

describe('which writes touch', () => {
  it('touch-shared: writes on a shared database never touch, and read the list once in all', async () => {
    let registryNow = 0;
    setRegistryClock(() => registryNow);
    await write(SH);
    await touchesEnded();
    expect([seam.lists, seam.touches]).toEqual([1, []]);
    // Past the minute of the touch and of the cached list: a kind never changes.
    now += 120_000;
    registryNow += 120_000;
    await write(SH);
    await touchesEnded();
    expect([seam.lists, seam.touches]).toEqual([1, []]);
    expect((await rowOf(SH)).touched_at).toBeNull();
    expect(failures()).toEqual([]);
  });

  // The region guard (track TS7B) reads a database's region from the list, once: after this it is known.
  const knowRegions = async (): Promise<void> => {
    await listDatabases({ role: 'client', env });
    seam.lists = 0;
  };

  it('touch-read: a read of a dedicated database calls nothing', async () => {
    // The region guard reads the list once, for a database this process does not know yet.
    await dbOf(D1).read((tx) => tx.query('select 1'));
    await dbOf(D1).read((tx) => tx.query('select 1'));
    await touchesEnded();
    expect([seam.lists, seam.touches]).toEqual([1, []]);
    // Of one whose region a list has told, nothing is read.
    await knowRegions();
    await dbOf(D1).read((tx) => tx.query('select 1'));
    await touchesEnded();
    expect([seam.lists, seam.touches]).toEqual([0, []]);
    // Staff reads have no region guard.
    resetRegistryCaches();
    seam.lists = 0;
    await dbOf(D1, 'admin').read((tx) => tx.query('select 1'));
    await touchesEnded();
    expect([seam.lists, seam.touches]).toEqual([0, []]);
  });

  it('touch-rollback: a write that rolled back calls nothing', async () => {
    const refused = change(async () => {
      throw new Error('nobody there');
    });
    await expect(commitChange(dbOf(D1, 'admin'), refused)).rejects.toThrow('nobody there');
    await touchesEnded();
    expect([seam.lists, seam.touches]).toEqual([0, []]);
    // As the client the list is read once, by the region guard, and nothing is touched either.
    await expect(commitChange(dbOf(D1), refused)).rejects.toThrow('nobody there');
    await touchesEnded();
    expect([seam.lists, seam.touches]).toEqual([1, []]);
  });

  it.each(['client', 'admin', 'ops', 'migrator'] as const)(
    'touch-once: two writes of %s within 60 s call once, and only the time changes',
    async (role) => {
      const before = await rowOf(D1);
      await write(D1, role);
      await touchesEnded();
      now += 59_999;
      await write(D1, role);
      await touchesEnded();
      expect(seam.touches).toEqual([D1]);
      const after = await rowOf(D1);
      expect(after.touched_at).not.toBe(before.touched_at);
      expect({ ...after, touched_at: null }).toEqual({ ...before, touched_at: null });
    },
  );

  it('touch-once: writes at the same moment call once, each database for itself', async () => {
    await Promise.all([write(D1), write(D1), write(D2), write(D1)]);
    await touchesEnded();
    expect([...seam.touches].sort()).toEqual([D1, D2]);
  });

  it('touch-after-60: one more call after 60 s', async () => {
    await write(D1);
    await touchesEnded();
    now += 60_000;
    await write(D1);
    await write(D1);
    await touchesEnded();
    expect(seam.touches).toEqual([D1, D1]);
    // The list named the kind once; no write asked for it again.
    expect(seam.lists).toBe(1);
    // A clock that was set back does not silence the touch.
    now -= 3_600_000;
    await write(D1);
    await touchesEnded();
    expect(seam.touches).toHaveLength(3);
  });

  it('touches the database the write really ran on after the one retry on another', async () => {
    const tenantId = tenants[D3] as string;
    // The id D3 is cached; then the tenant is moved to a database of its own.
    await dbOf(D3).read(async () => {});
    const moved = `${run}d4`;
    env[`CLIENT_TENANT_DATABASE_URL_${moved.toUpperCase()}`] = platformUrlFor(
      'client',
      scratch,
    ).toString();
    await migrator.unsafe(
      `insert into platform.databases (id, region, kind, host) values ($1, 'eu', 'dedicated', 'local')`,
      [moved],
    );
    await migrator.unsafe('update platform.tenants set database_id = $1 where id = $2::uuid', [
      moved,
      tenantId,
    ]);
    // Both ids are the same database here, so the refusal is lifted when the tenant is looked up.
    await migrator.unsafe(`select hosting.set_state($1::uuid, 'moved', $2)`, [tenantId, moved]);
    seam.beforeLookup = async () => {
      await migrator.unsafe('select hosting.set_state($1::uuid, null, null)', [tenantId]);
    };
    expect(await write(D3)).toBe('written');
    await touchesEnded();
    expect(seam.touches).toEqual([moved]);
  });
});

describe('a touch never costs the write', () => {
  it('touch-failed: the write succeeds, one line without a URL is logged, and a write after 5 s tries again', async () => {
    const url = platformUrlFor('client', scratch).toString();
    seam.touch = async () => {
      throw Object.assign(new Error(`connect ECONNREFUSED ${url}`), { code: 'ECONNREFUSED' });
    };
    expect(await write(D1)).toBe('written');
    await touchesEnded();
    expect(failures()).toEqual([
      `db.touch_failed ${JSON.stringify({ databaseId: D1, code: 'ECONNREFUSED' })}`,
    ]);
    expect(warned.join('\n')).not.toMatch(/postgres(ql)?:/);
    now += 4_999;
    await write(D1);
    await touchesEnded();
    expect(seam.touches).toEqual([D1]);
    // An error code that is no code is not repeated in the log.
    seam.touch = async () => {
      throw Object.assign(new Error('x'), { code: url });
    };
    now += 1;
    await write(D1);
    await touchesEnded();
    expect(seam.touches).toEqual([D1, D1]);
    expect(failures().at(-1)).toBe(
      `db.touch_failed ${JSON.stringify({ databaseId: D1, code: 'UNKNOWN' })}`,
    );
    // Answered this time: it counts for the whole minute again.
    seam.touch = undefined;
    now += 5_000;
    await write(D1);
    await touchesEnded();
    now += 5_000;
    await write(D1);
    await touchesEnded();
    expect(seam.touches).toHaveLength(3);
  });

  it('touch-failed: a list that cannot be read counts as a failed touch', async () => {
    // D1 is written while the platform's list is refused; the role has not been told its kind. As
    // staff: the client's region guard refuses a database no list has named, before any write.
    await write(D1, 'admin');
    await touchesEnded();
    resetRegistryCaches();
    resetTouches();
    seam.touches = [];
    await migrator.unsafe(
      'revoke execute on function platform_api.databases_list() from erp_admin',
    );
    try {
      expect(await write(D1, 'admin')).toBe('written');
      await touchesEnded();
    } finally {
      await migrator.unsafe('grant execute on function platform_api.databases_list() to erp_admin');
    }
    expect(seam.touches).toEqual([]);
    expect(failures()).toEqual([
      `db.touch_failed ${JSON.stringify({ databaseId: D1, code: '42501' })}`,
    ]);
    now += 5_000;
    await write(D1, 'admin');
    await touchesEnded();
    expect(seam.touches).toEqual([D1]);
  });

  it('touch-failed: a client that knows its database writes and touches while the expired list cannot be read', async () => {
    // As every request: the region and the kind are remembered past the 60 seconds of the list, so
    // neither the region guard nor the touch asks for one.
    let registryNow = 0;
    setRegistryClock(() => registryNow);
    expect(await write(D1)).toBe('written');
    await touchesEnded();
    expect(seam.touches).toEqual([D1]);
    registryNow += REGISTRY_LIST_TTL_MS;
    now += 60_000;
    await migrator.unsafe(
      'revoke execute on function platform_api.databases_list() from erp_client',
    );
    try {
      // It has expired, and no new one can be read.
      await expect(listDatabases({ role: 'client', env })).rejects.toMatchObject({ code: '42501' });
      const lists = seam.lists;
      expect(await write(D1)).toBe('written');
      await touchesEnded();
      expect(seam.lists).toBe(lists);
    } finally {
      await migrator.unsafe(
        'grant execute on function platform_api.databases_list() to erp_client',
      );
    }
    expect(seam.touches).toEqual([D1, D1]);
    expect(failures()).toEqual([]);
  });

  it('touch-not-waited: the write resolves while the call hangs, before the call is even made', async () => {
    await write(D1);
    await touchesEnded();
    seam.touches = [];
    seam.touch = never;
    now += 60_000;
    expect(await write(D1)).toBe('written');
    expect(seam.touches).toEqual([]);
    await vi.waitFor(() => expect(seam.touches).toEqual([D1]), { interval: 5 });
    // One in flight at a time: a later write waits for nothing and sends no second one.
    now += 4_999;
    expect(await write(D1)).toBe('written');
    await new Promise((resolve) => setImmediate(resolve));
    expect(seam.touches).toEqual([D1]);
  });

  it('touch-hangs: a write 5 s after a call without an answer gives it up and sends the next', async () => {
    seam.touch = never;
    await write(D1);
    await vi.waitFor(() => expect(seam.touches).toEqual([D1]), { interval: 5 });
    seam.touch = undefined;
    now += 5_000;
    await write(D1);
    await touchesEnded();
    expect(seam.touches).toEqual([D1, D1]);
    expect(failures()).toEqual([
      `db.touch_failed ${JSON.stringify({ databaseId: D1, code: 'TIMEOUT' })}`,
    ]);
  });

  it('touch-hangs: a locked row holds the call 5 s; then its statement is cancelled and its connection free', async () => {
    await write(D1);
    await touchesEnded();
    seam.touches = [];
    // The superuser: other roles do not see the text of the client's statements.
    const superuserUrl = platformUrlFor('migrator', scratch, LOCAL_SUPERUSER).toString();
    const [locker, watcher] = [
      postgres(superuserUrl, { max: 1 }),
      postgres(superuserUrl, { max: 1 }),
    ];
    const waiting = async (): Promise<number> => {
      const [row] = await watcher.unsafe(
        `select count(*)::int as n from pg_stat_activity
          where datname = current_database() and state = 'active' and query like '%database_touch%'
            and pid <> pg_backend_pid()`,
      );
      return Number(row?.n);
    };
    try {
      await locker.begin(async (tx) => {
        await tx.unsafe('select 1 from platform.databases where id = $1 for update', [D1]);
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        now += 60_000;
        await write(D1);
        while ((await waiting()) === 0) await new Promise((resolve) => setImmediate(resolve));
        vi.advanceTimersByTime(4_999);
        expect(failures()).toEqual([]);
        vi.advanceTimersByTime(1);
        expect(failures()).toEqual([
          `db.touch_failed ${JSON.stringify({ databaseId: D1, code: 'TIMEOUT' })}`,
        ]);
        while ((await waiting()) > 0) await new Promise((resolve) => setImmediate(resolve));
      });
    } finally {
      vi.useRealTimers();
      await Promise.all([locker.end({ timeout: 5 }), watcher.end({ timeout: 5 })]);
    }
    now += 5_000;
    await write(D1);
    await touchesEnded();
    expect(seam.touches).toEqual([D1, D1]);
    expect(failures()).toHaveLength(1);
  });

  it('holds two platform connections at most, however many databases are touched at once', async () => {
    let running = 0;
    let most = 0;
    seam.touch = async (_id, real) => {
      running += 1;
      most = Math.max(most, running);
      await real();
      running -= 1;
    };
    const ids = Array.from({ length: 12 }, (_, i) => `${run}n${i}`);
    await Promise.all(ids.map((id) => touchDatabase(id, { env })));
    expect([...seam.touches].sort()).toEqual([...ids].sort());
    expect(most).toBe(2);
    expect(failures()).toEqual([]);
  });

  it('noteWrite never throws, whatever is missing', async () => {
    expect(() =>
      noteWrite(D1, 'client', { PLATFORM_DATABASE_URL: 'postgres://x@y/z' }),
    ).not.toThrow();
    await touchesEnded();
    expect(seam.touches).toEqual([]);
    expect(failures()).toHaveLength(1);
  });
});

describe('a touch is really sent', () => {
  it('touch-wait-until: with a request context the promise is handed to its waitUntil; without one nothing changes', async () => {
    const handed: Promise<unknown>[] = [];
    (globalThis as Record<symbol, unknown>)[CONTEXT] = {
      get: () => ({ waitUntil: (promise: Promise<unknown>) => handed.push(promise) }),
    };
    let answered = false;
    seam.touch = async (_id, real) => {
      await real();
      answered = true;
    };
    await write(D1);
    expect(handed).toHaveLength(1);
    expect(answered).toBe(false);
    await handed[0];
    expect(answered).toBe(true);
    // A write that sends no touch hands nothing over; a failed touch does not reject the promise.
    await write(D1);
    expect(handed).toHaveLength(1);
    seam.touch = async () => {
      throw new Error('refused');
    };
    now += 60_000;
    await write(D1);
    expect(handed).toHaveLength(2);
    await expect(handed[1]).resolves.toBeUndefined();

    Reflect.deleteProperty(globalThis, CONTEXT);
    seam.touch = undefined;
    now += 60_000;
    expect(await write(D1)).toBe('written');
    await touchesEnded();
    expect(handed).toHaveLength(2);
    expect(seam.touches).toHaveLength(3);
  });

  it('endTenantPools waits for the touch in flight', async () => {
    let answered = false;
    seam.touch = async (_id, real) => {
      await real();
      answered = true;
    };
    await write(D1);
    expect(answered).toBe(false);
    await endTenantPools();
    expect(answered).toBe(true);
  });

  it('`pnpm jobs:rebuild` ends only after its write has touched the dedicated database', async () => {
    // An event nobody has processed, so the command has a pointer to write.
    await withoutTouch(D2, () => write(D2));
    await touchesEnded();
    await migrator.unsafe('update platform.databases set touched_at = null where id = $1', [D2]);
    const child = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'tools/jobs/rebuild.ts', '--tenant', tenants[D2] as string],
      {
        cwd: fileURLToPath(new URL('../../../../', import.meta.url)),
        encoding: 'utf8',
        env: env as NodeJS.ProcessEnv,
      },
    );
    expect(child.stderr).toBe('');
    expect(child.stdout).toContain(
      `jobs:rebuild ok tenant=${tenants[D2]} (client): 1 tenant(s), 2 pointer(s)`,
    );
    expect(child.status).toBe(0);
    expect((await rowOf(D2)).touched_at).not.toBeNull();
  });
});

describe('the exports for the worker', () => {
  it('touch-without: a write inside withoutTouch calls nothing for its database, one for another database; touchDatabase calls at once', async () => {
    await withoutTouch(D1, async () => {
      await write(D1);
      await write(D2);
      // The scope of an outer call still holds in an inner one.
      await withoutTouch(D2, () => write(D1));
    });
    await touchesEnded();
    expect(seam.touches).toEqual([D2]);
    // Outside again, the same database touches; a second later one that is asked for is sent too.
    await write(D1);
    await touchesEnded();
    const first = (await rowOf(D1)).touched_at;
    now += 1_000;
    await touchDatabase(D1, { env });
    expect(seam.touches).toEqual([D2, D1, D1]);
    expect((await rowOf(D1)).touched_at).not.toBe(first);
    // Asked for inside the scope it is still sent: the scope is about writes.
    await withoutTouch(D1, () => touchDatabase(D1, { env }));
    expect(seam.touches).toHaveLength(4);
    // A shared database gets none.
    await touchDatabase(SH, { env });
    expect(seam.touches).toHaveLength(4);
  });

  it('touch-without: touchDatabase follows a touch in flight, once for all who ask meanwhile, and never rejects', async () => {
    let release = (): void => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    seam.touch = (_id, real) => gate.then(real);
    await write(D1);
    await vi.waitFor(() => expect(seam.touches).toEqual([D1]), { interval: 5 });
    const asked = [touchDatabase(D1, { env }), touchDatabase(D1, { env })];
    release();
    await Promise.all(asked);
    expect(seam.touches).toEqual([D1, D1]);

    seam.touch = async () => {
      throw new Error('refused');
    };
    await expect(touchDatabase(D1, { env })).resolves.toBeUndefined();
    expect(failures()).toHaveLength(1);
  });

  it('platformApi().database_touch changes a dedicated row only and answers nothing', async () => {
    const [shared, dedicated] = [await rowOf(SH), await rowOf(D2)];
    expect(await platformApi('client', env).database_touch(SH)).toBeUndefined();
    expect(await platformApi('admin', env).database_touch(`${run}none`)).toBeUndefined();
    expect(await rowOf(SH)).toEqual(shared);
    expect(await platformApi('admin', env).database_touch(D2)).toBeUndefined();
    expect((await rowOf(D2)).touched_at).not.toBe(dedicated.touched_at);
  });
});
