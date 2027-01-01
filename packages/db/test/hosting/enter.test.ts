// hosting.enter and hosting.set_state (migration 3001; docs/design/part-30.md 2.4, 3.2 and the
// attack cases of 5.1; TS6AS05, KDB2). The cases set, change and remove the database's own id
// (`hosting.settings`), which in a shared tenant database would refuse the transactions other
// files run at the same time, so the file works in a tenant database of its own: a copy of the
// run's scratch template (`createScratch` of ../registry/scratch.ts), created in `beforeAll` and
// dropped in `afterAll`. Every wait is observed in `pg_locks`, never slept; every lock wait has a
// short `lock_timeout`.
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { LOCAL_SUPERUSER, newTenantId } from '../../src/testing.ts';
import {
  createScratch,
  dropScratch,
  platformUrlFor,
  SCRATCH_TIMEOUT_MS,
} from '../registry/scratch.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const SCRATCH_PREFIX = 'erp_ts6a_hosting_';
/** The own id this file gives its database. */
const OWN = 'here';
/** Where a `moved` tenant went. */
const ELSEWHERE = 'there';

type Sql = ReturnType<typeof postgres>;
type Who = 'client' | 'admin' | 'migrator' | 'superuser';
type AppRole = 'client' | 'admin';
type State = 'none' | 'active' | 'read_only' | 'incoming' | 'moved' | 'restored';
type Mode = 'read' | 'write';

const APP_ROLES: AppRole[] = ['client', 'admin'];
const MODES: Mode[] = ['read', 'write'];
const STATES: State[] = ['none', 'active', 'read_only', 'incoming', 'moved', 'restored'];

/** The outcome of design 2.4 for each state and mode, the own id given. */
const TABLE: Record<State, Record<Mode, string>> = {
  none: { read: 'ok', write: 'ok' },
  active: { read: 'ok', write: 'ok' },
  read_only: { read: 'ok', write: 'TENANT_MOVING' },
  incoming: { read: 'TENANT_NOT_HOSTED', write: 'TENANT_NOT_HOSTED' },
  moved: { read: `TENANT_MOVED (${ELSEWHERE})`, write: `TENANT_MOVED (${ELSEWHERE})` },
  restored: { read: 'TENANT_NOT_HOSTED', write: 'TENANT_NOT_HOSTED' },
};

class Rollback extends Error {}

let scratch = '';
const conns: Sql[] = [];
const shared: Partial<Record<Who, Sql>> = {};

/** A new connection to the scratch database as `who`; the file ends it in `afterAll`. */
function connect(who: Who): Sql {
  const url =
    who === 'superuser'
      ? platformUrlFor('migrator', scratch, LOCAL_SUPERUSER)
      : platformUrlFor(who, scratch);
  const sql = postgres(url.toString(), { max: 1, onnotice: () => {} });
  conns.push(sql);
  return sql;
}
/** The file's one connection as `who`. */
const on = (who: Who): Sql => {
  shared[who] ??= connect(who);
  return shared[who];
};

/** An error as the cases compare it: a P0001 code with its detail in brackets, else the SQLSTATE. */
function describeError(error: unknown): string {
  const e = error as { code?: string; message?: string; detail?: string };
  if (e.code === 'P0001') return e.detail ? `${e.message} (${e.detail})` : String(e.message);
  return String(e.code ?? error);
}

/** Runs `statements` in one transaction; 'ok' or the error. Rolled back unless `keep`. */
async function run(sql: Sql, statements: [string, unknown[]][], keep = false): Promise<string> {
  try {
    await sql.begin(async (tx) => {
      for (const [text, params] of statements) await tx.unsafe(text, params as never[]);
      if (!keep) throw new Rollback();
    });
    return 'ok';
  } catch (error) {
    if (error instanceof Rollback) return 'ok';
    return describeError(error);
  }
}

const ENTER = 'select hosting.enter($1::uuid, $2::text, $3::boolean)';
const enterCall = (tenant: string, databaseId: string | null, mode: Mode): [string, unknown[]] => [
  ENTER,
  [tenant, databaseId, mode === 'write'],
];

/** One call of `enter` as an app role in its own transaction, rolled back unless `keep`. */
const enter = (
  role: AppRole,
  tenant: string,
  databaseId: string | null,
  mode: Mode,
  keep = false,
): Promise<string> => run(on(role), [enterCall(tenant, databaseId, mode)], keep);

/** Sets (or, with null, removes) the database's own id, as the migration runner would. */
async function setOwn(id: string | null): Promise<void> {
  const m = on('migrator');
  await m.unsafe(`delete from hosting.settings where key = 'database_id'`);
  if (id !== null) {
    await m.unsafe(`insert into hosting.settings (key, value) values ('database_id', $1)`, [id]);
  }
}

/** Sets a tenant's state as the move and restore tools do (null deletes the row). */
async function setState(tenant: string, state: string | null, movedTo: string | null = null) {
  await on('migrator').unsafe('select hosting.set_state($1::uuid, $2::text, $3::text)', [
    tenant,
    state,
    movedTo,
  ]);
}

interface HostingRow {
  state: string;
  moved_to: string | null;
  changed_at: string;
}

/** The tenant's row of hosting.tenants, read past row-level security; null when there is none. */
async function rowOf(tenant: string): Promise<HostingRow | null> {
  const rows = await on('superuser').unsafe<HostingRow[]>(
    `select state, moved_to, changed_at::text as changed_at from hosting.tenants
      where tenant_id = $1::uuid`,
    [tenant],
  );
  return rows[0] ? { ...rows[0] } : null;
}

/** The backend pid of a connection. */
async function pidOf(sql: Sql): Promise<number> {
  const [row] = await sql.unsafe<{ pid: number }[]>('select pg_backend_pid() as pid');
  if (!row) throw new Error('no backend pid');
  return row.pid;
}

/**
 * Waits until `pid` holds (`granted`) or waits for (not `granted`) a lock of type `locktype`,
 * asking `pg_locks` again after each answer; fails after five seconds.
 */
async function lockSeen(pid: number, locktype: string, granted: boolean): Promise<void> {
  const deadline = Date.now() + 5_000;
  for (;;) {
    const [row] = await on('superuser').unsafe<{ n: number }[]>(
      `select count(*)::int as n from pg_locks
        where pid = $1 and locktype = $2 and granted = $3`,
      [pid, locktype, granted],
    );
    if ((row?.n ?? 0) > 0) return;
    if (Date.now() > deadline) {
      throw new Error(`no ${granted ? 'granted' : 'waiting'} ${locktype} lock of pid ${pid}`);
    }
  }
}

/** A promise with its resolve, for holding a transaction open. */
function gate(): { wait: Promise<void>; open: () => void } {
  let open = (): void => {};
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}

const LOCK_KEY = `pg_catalog.hashtextextended('erp:hosting:' || $1::uuid::text, 0)`;

/** One tenant per state, set in `beforeAll` and only read by the cases. */
const byState = {} as Record<State, string>;

beforeAll(async () => {
  scratch = await createScratch(SCRATCH_PREFIX);
  await setOwn(OWN);
  for (const state of STATES) {
    byState[state] = newTenantId();
    if (state !== 'none') {
      await setState(byState[state], state, state === 'moved' ? ELSEWHERE : null);
    }
  }
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await Promise.all(conns.map((c) => c.end({ timeout: 5 })));
  dropScratch(scratch);
}, SCRATCH_TIMEOUT_MS);

describe('hosting.enter: the table of design 2.4, the own id given', () => {
  const cases = STATES.flatMap((state) =>
    APP_ROLES.flatMap((role) =>
      MODES.map((mode) => ({ state, role, mode, expected: TABLE[state][mode] })),
    ),
  );
  it.each(cases)('$state, erp_$role, $mode: $expected', async ({ state, role, mode, expected }) => {
    await setOwn(OWN);
    expect(await enter(role, byState[state], OWN, mode)).toBe(expected);
  });
});

describe('hosting.enter: the attack cases of design 5.1 in SQL', () => {
  it('hosting: 1. a moved tenant is refused for erp_client and erp_admin, read and write, moved_to as the detail', async () => {
    await setOwn(OWN);
    for (const role of APP_ROLES) {
      for (const mode of MODES) {
        expect(await enter(role, byState.moved, OWN, mode), `${role} ${mode}`).toBe(
          `TENANT_MOVED (${ELSEWHERE})`,
        );
      }
    }
  });

  it('hosting: 2. a database id that is not the own one is refused (DATABASE_MISMATCH, the own id as the detail) whatever the row', async () => {
    await setOwn(OWN);
    for (const role of APP_ROLES) {
      for (const mode of MODES) {
        for (const state of STATES) {
          for (const given of ['main', ELSEWHERE, '', null]) {
            expect(
              await enter(role, byState[state], given, mode),
              `${role} ${mode} ${state} ${String(given)}`,
            ).toBe(`DATABASE_MISMATCH (${OWN})`);
          }
        }
      }
    }
  });

  it('hosting: 2. DATABASE_MISMATCH comes before any row of hosting.tenants is read and before the write lock', async () => {
    await setOwn(OWN);
    const tenant = byState.active;
    // The owner holds hosting.tenants exclusively: a call that reads it waits; a mismatch does not.
    const holder = connect('migrator');
    const held = gate();
    const locked = gate();
    const holding = holder.begin(async (tx) => {
      await tx.unsafe('lock table hosting.tenants in access exclusive mode');
      locked.open();
      await held.wait;
    });
    await locked.wait;
    try {
      for (const role of APP_ROLES) {
        for (const mode of MODES) {
          const set = (ms: number): [string, unknown[]] => [
            `set local lock_timeout = '${ms}ms'`,
            [],
          ];
          // Proof that the lock bites: with the own id the row is read, and the read waits.
          expect(await run(on(role), [set(100), enterCall(tenant, OWN, mode)])).toBe('55P03');
          expect(await run(on(role), [set(2_000), enterCall(tenant, 'main', mode)])).toBe(
            `DATABASE_MISMATCH (${OWN})`,
          );
        }
      }
    } finally {
      held.open();
      await holding;
    }
    // A mover holds the tenant's lock exclusively: a write with a wrong id is refused at once.
    const mover = connect('migrator');
    await mover.unsafe(`select pg_catalog.pg_advisory_lock(${LOCK_KEY})`, [tenant]);
    try {
      for (const role of APP_ROLES) {
        expect(
          await run(on(role), [
            [`set local lock_timeout = '2000ms'`, []],
            enterCall(tenant, 'main', 'write'),
          ]),
        ).toBe(`DATABASE_MISMATCH (${OWN})`);
      }
    } finally {
      await mover.unsafe(`select pg_catalog.pg_advisory_unlock(${LOCK_KEY})`, [tenant]);
    }
    // And no lazy row: a refused write of a tenant without a row leaves none, even kept.
    const fresh = newTenantId();
    expect(await enter('client', fresh, 'main', 'write', true)).toBe(`DATABASE_MISMATCH (${OWN})`);
    expect(await rowOf(fresh)).toBeNull();
  });

  it('hosting: 3. incoming and restored refuse every app-role transaction', async () => {
    await setOwn(OWN);
    for (const state of ['incoming', 'restored'] as const) {
      for (const role of APP_ROLES) {
        for (const mode of MODES) {
          expect(await enter(role, byState[state], OWN, mode), `${state} ${role} ${mode}`).toBe(
            'TENANT_NOT_HOSTED',
          );
        }
      }
    }
  });

  it('hosting: 4. read_only refuses every write and allows every read', async () => {
    await setOwn(OWN);
    for (const role of APP_ROLES) {
      expect(await enter(role, byState.read_only, OWN, 'read'), role).toBe('ok');
      expect(await enter(role, byState.read_only, OWN, 'write'), role).toBe('TENANT_MOVING');
    }
  });

  it("hosting: 4. a write that began before the flip ends before the mover's exclusive lock is granted; a write that waited reads the flip", async () => {
    await setOwn(OWN);
    const tenant = newTenantId();
    await setState(tenant, 'active');
    // The writer enters and holds its transaction open.
    const writer = connect('client');
    const writerPid = await pidOf(writer);
    const entered = gate();
    const finish = gate();
    const writing = writer.begin(async (tx) => {
      await tx.unsafe(...enterCall(tenant, OWN, 'write'));
      entered.open();
      await finish.wait;
    });
    await entered.wait;
    await lockSeen(writerPid, 'advisory', true);
    // The mover asks for the exclusive lock of the tenant and waits for the writer.
    const mover = connect('migrator');
    const moverPid = await pidOf(mover);
    await mover.unsafe(`set lock_timeout = '5s'`);
    let granted = false;
    const moving = mover
      .unsafe(`select pg_catalog.pg_advisory_lock(${LOCK_KEY})`, [tenant])
      .then(() => {
        granted = true;
      });
    await lockSeen(moverPid, 'advisory', false);
    expect(granted).toBe(false);
    // The write ends; only then is the mover's lock granted.
    finish.open();
    await writing;
    await moving;
    expect(granted).toBe(true);
    await lockSeen(moverPid, 'advisory', true);
    // A second write asks while the mover holds the lock: it waits, the mover flips the state and
    // lets go, and the waiting write reads the state committed while it waited.
    const late = connect('client');
    const latePid = await pidOf(late);
    const lateWrite = run(late, [
      [`set local lock_timeout = '5s'`, []],
      enterCall(tenant, OWN, 'write'),
    ]);
    await lockSeen(latePid, 'advisory', false);
    await setState(tenant, 'read_only');
    await mover.unsafe(`select pg_catalog.pg_advisory_unlock(${LOCK_KEY})`, [tenant]);
    expect(await lateWrite).toBe('TENANT_MOVING');
    // A read never takes the lock: it passes while the mover holds it.
    await mover.unsafe(`select pg_catalog.pg_advisory_lock(${LOCK_KEY})`, [tenant]);
    try {
      expect(
        await run(on('admin'), [
          [`set local lock_timeout = '100ms'`, []],
          enterCall(tenant, OWN, 'read'),
        ]),
      ).toBe('ok');
    } finally {
      await mover.unsafe(`select pg_catalog.pg_advisory_unlock(${LOCK_KEY})`, [tenant]);
    }
  }, 15_000);

  it('hosting: 5. no row is inserted by a read, nor while the own id is unknown, nor over an existing row', async () => {
    // A read, kept, with the own id known.
    await setOwn(OWN);
    const read = newTenantId();
    for (const role of APP_ROLES) expect(await enter(role, read, OWN, 'read', true)).toBe('ok');
    expect(await rowOf(read)).toBeNull();
    // A write, kept, with no own id: served, and nothing is written.
    await setOwn(null);
    const unknown = newTenantId();
    for (const role of APP_ROLES) {
      for (const given of [OWN, 'main', null]) {
        expect(await enter(role, unknown, given, 'write', true)).toBe('ok');
      }
    }
    expect(await rowOf(unknown)).toBeNull();
    // A write over an existing row changes nothing of it.
    await setOwn(OWN);
    for (const state of ['active', 'read_only'] as const) {
      const before = await rowOf(byState[state]);
      for (const role of APP_ROLES) await enter(role, byState[state], OWN, 'write', true);
      expect(await rowOf(byState[state]), state).toEqual(before);
    }
  });

  it('hosting: 6. erp_client and erp_admin get 42501 on select, insert, update, delete of both tables and on set_state', async () => {
    const tenant = newTenantId();
    const statements: [string, unknown[]][] = [
      ['select * from hosting.tenants', []],
      [`insert into hosting.tenants (tenant_id, state) values ($1::uuid, 'active')`, [tenant]],
      [`update hosting.tenants set state = 'active'`, []],
      ['delete from hosting.tenants', []],
      ['select * from hosting.settings', []],
      [`insert into hosting.settings (key, value) values ('database_id', 'main')`, []],
      [`update hosting.settings set value = 'main'`, []],
      ['delete from hosting.settings', []],
      [`select hosting.set_state($1::uuid, 'active', null)`, [tenant]],
      [`select hosting.set_state($1::uuid, null, null)`, [tenant]],
    ];
    for (const role of APP_ROLES) {
      for (const [text, params] of statements) {
        // With the tenant set, as inside a tenant transaction.
        expect(
          await run(on(role), [
            [`select set_config('app.tenant_id', $1, true)`, [tenant]],
            [text, params],
          ]),
          `${role}: ${text}`,
        ).toBe('42501');
      }
    }
  });
});

describe('hosting.enter: the tenant it checks is the tenant it sets', () => {
  it('sets app.tenant_id to the tenant it is given, whatever the caller set before', async () => {
    await setOwn(OWN);
    const mine = newTenantId();
    const [row] = await on('client').begin(async (tx) => {
      await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [byState.moved]);
      await tx.unsafe(...enterCall(mine, OWN, 'read'));
      return tx.unsafe<{ tenant: string }[]>(`select current_setting('app.tenant_id') as tenant`);
    });
    expect(row?.tenant).toBe(mine);
  });

  it("cannot touch another tenant's row: the caller's tenant does not change which row is checked or written", async () => {
    await setOwn(OWN);
    const before = await rowOf(byState.moved);
    // The caller set the moved tenant; enter of a tenant without a row passes and writes that row.
    const mine = newTenantId();
    for (const role of APP_ROLES) {
      expect(
        await run(
          on(role),
          [
            [`select set_config('app.tenant_id', $1, true)`, [byState.moved]],
            enterCall(mine, OWN, 'write'),
          ],
          true,
        ),
      ).toBe('ok');
    }
    expect(await rowOf(mine)).toMatchObject({ state: 'active', moved_to: null });
    expect(await rowOf(byState.moved)).toEqual(before);
    // The caller set an active tenant; enter of the moved one is refused for the moved one.
    for (const role of APP_ROLES) {
      expect(
        await run(on(role), [
          [`select set_config('app.tenant_id', $1, true)`, [byState.active]],
          enterCall(byState.moved, OWN, 'read'),
        ]),
      ).toBe(`TENANT_MOVED (${ELSEWHERE})`);
    }
  });

  it('refuses a null tenant or a null write flag (invalid_argument)', async () => {
    await setOwn(OWN);
    for (const role of APP_ROLES) {
      expect(await run(on(role), [[ENTER, [null, OWN, true]]])).toBe('invalid_argument');
      expect(await run(on(role), [[ENTER, [byState.active, OWN, null]]])).toBe('invalid_argument');
    }
  });
});

describe('the lazy row and hosting.set_state', () => {
  it('a write with the own id known inserts active; set_state replaces that row; a null state deletes it', async () => {
    await setOwn(OWN);
    const tenant = newTenantId();
    expect(await enter('client', tenant, OWN, 'write', true)).toBe('ok');
    const lazy = await rowOf(tenant);
    expect(lazy).toMatchObject({ state: 'active', moved_to: null });
    // A second write finds the row and leaves it as it is.
    expect(await enter('admin', tenant, OWN, 'write', true)).toBe('ok');
    expect(await rowOf(tenant)).toEqual(lazy);
    await setState(tenant, 'moved', ELSEWHERE);
    const moved = await rowOf(tenant);
    expect(moved).toMatchObject({ state: 'moved', moved_to: ELSEWHERE });
    expect(Date.parse(moved?.changed_at ?? '')).toBeGreaterThanOrEqual(
      Date.parse(lazy?.changed_at ?? ''),
    );
    expect(await enter('client', tenant, OWN, 'read')).toBe(`TENANT_MOVED (${ELSEWHERE})`);
    await setState(tenant, 'active');
    expect(await rowOf(tenant)).toMatchObject({ state: 'active', moved_to: null });
    await setState(tenant, null);
    expect(await rowOf(tenant)).toBeNull();
  });

  it('set_state keeps the checks: an unknown state, moved without moved_to, moved_to without moved (23514)', async () => {
    const tenant = newTenantId();
    const m = on('migrator');
    const call = 'select hosting.set_state($1::uuid, $2::text, $3::text)';
    expect(await run(m, [[call, [tenant, 'gone', null]]])).toBe('23514');
    expect(await run(m, [[call, [tenant, 'moved', null]]])).toBe('23514');
    expect(await run(m, [[call, [tenant, 'active', ELSEWHERE]]])).toBe('23514');
    expect(await run(m, [[call, [null, 'active', null]]])).toBe('invalid_argument');
  });

  it('set_state touches only its tenant and puts the caller app.tenant_id back', async () => {
    const tenant = newTenantId();
    const before = await rowOf(byState.read_only);
    const [row] = await on('migrator').begin(async (tx) => {
      await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [byState.read_only]);
      await tx.unsafe('select hosting.set_state($1::uuid, $2::text, null)', [tenant, 'incoming']);
      return tx.unsafe<{ tenant: string }[]>(`select current_setting('app.tenant_id') as tenant`);
    });
    expect(row?.tenant).toBe(byState.read_only);
    expect(await rowOf(tenant)).toMatchObject({ state: 'incoming' });
    expect(await rowOf(byState.read_only)).toEqual(before);
    await setState(tenant, null);
  });

  it('tenant_fn.purge_tenant leaves the hosting row: a moved row outlives the purge of the old copy', async () => {
    const tenant = newTenantId();
    await setState(tenant, 'moved', ELSEWHERE);
    // The owner, as a move's own tools: the admin role empties only what a deletion closed.
    await expect(
      on('admin').unsafe('select tenant_fn.purge_tenant($1::uuid)', [tenant]),
    ).rejects.toMatchObject({ code: 'P0001', message: 'not_closed_for_deletion' });
    await on('migrator').unsafe('select tenant_fn.purge_tenant($1::uuid)', [tenant]);
    expect(await rowOf(tenant)).toMatchObject({ state: 'moved', moved_to: ELSEWHERE });
    await setOwn(OWN);
    expect(await enter('client', tenant, OWN, 'write')).toBe(`TENANT_MOVED (${ELSEWHERE})`);
  });
});
