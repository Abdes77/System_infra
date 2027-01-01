// Placement of a new tenant and the two guards of the registry (TS6AS02, migration 3002,
// docs/design/part-30.md 2.6, 3.1 and 5.1 case 9): the trigger `platform.tenants_place` picks the
// database of every new tenant row whatever path inserts it, `platform.databases_state_guard`
// keeps a database that serves a tenant from being disabled, retired or set back to `preparing`, and
// `platform.tenants_route_guard` keeps a tenant from being repointed at a database that may not
// hold it.
//
// The cases change `state` and `accepts_new` of databases, which in the shared test platform
// database would move or refuse the tenants other files create at the same time. So the file has
// one platform database of its own, copied once from the run's scratch template in `beforeAll` and
// dropped in `afterAll`. Each case uses database ids and a region of its own (`<run><case>`), so
// no case sees another's databases and `main` stays the only database of region `eu` that
// accepts, until the last case. Races use two connections: the first holds its transaction open
// until `pg_locks` shows the second waiting (never a sleep); every waiting connection has a
// `lock_timeout` of a few seconds and every case an explicit timeout.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PlatformApiError } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { platformApi } from '../../src/platform-api.ts';
import { createTestTenant, withConn } from '../../src/testing.ts';
import {
  createScratch,
  dropScratch,
  envFor,
  platformUrlFor,
  SCRATCH_TIMEOUT_MS,
} from './scratch.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const SCRATCH_PREFIX = 'erp_ts6a_place_';
const CASE_TIMEOUT_MS = 30_000;
/** How long a connection that must wait for a lock may wait before the case fails. */
const LOCK_TIMEOUT = '5s';
const PLAN = 'testing';
/** A run's unique part of every database id and region this file writes. */
const run = `p${randomBytes(4).toString('hex')}`;

type Sql = ReturnType<typeof postgres>;

let scratch = '';
let migrator: Sql | undefined;
const opened: Sql[] = [];

/** The pooled migrator connection to the scratch database (the table owner). */
const owner = (): Sql => {
  if (!migrator) throw new Error('the scratch database is not ready');
  return migrator;
};

/** A connection of its own to the scratch database, for one side of a race. */
async function connect(lockTimeout?: string): Promise<{ sql: Sql; pid: number }> {
  const sql = postgres(platformUrlFor('migrator', scratch).toString(), {
    max: 1,
    onnotice: () => {},
  });
  opened.push(sql);
  if (lockTimeout) await sql.unsafe(`set lock_timeout = '${lockTimeout}'`);
  const [row] = await sql.unsafe('select pg_backend_pid() as pid');
  return { sql, pid: Number(row?.pid) };
}

/** A database id or a region of this run. */
const id = (suffix: string): string => `${run}${suffix}`;

interface DatabaseRow {
  id: string;
  region: string;
  kind?: 'shared' | 'dedicated' | 'restore';
  state?: 'preparing' | 'active' | 'draining' | 'disabled' | 'retired';
  acceptsNew?: boolean;
}

async function addDatabases(rows: DatabaseRow[]): Promise<void> {
  for (const r of rows) {
    await owner().unsafe(
      `insert into platform.databases (id, region, kind, state, accepts_new, note)
       values ($1, $2, $3, $4, $5, 'placement test')`,
      [r.id, r.region, r.kind ?? 'shared', r.state ?? 'active', r.acceptsNew ?? true],
    );
  }
}

interface Placed {
  id: string;
  database_id: string;
  region: string;
}

/**
 * Inserts a tenant row naming `database` (and `region`, null by default: the trigger then takes
 * the region of the named database) and returns where it landed.
 */
async function place(
  sql: Sql,
  database: string,
  opts: { region?: string | null; status?: 'active' | 'closed' } = {},
): Promise<Placed> {
  const tenantId = newId();
  const status = opts.status ?? 'active';
  const [row] = await sql.unsafe(
    `insert into platform.tenants
       (id, name, subdomain, status, region, database_id, plan_key, created_at, closed_at)
     values ($1::uuid, 'Placement', $2, $3, $4, $5, $6, now(),
             case when $3 = 'closed' then now() end)
     returning id::text as id, database_id, region`,
    [
      tenantId,
      `p${tenantId.replaceAll('-', '').slice(-20)}`,
      status,
      opts.region ?? null,
      database,
      PLAN,
    ],
  );
  return {
    id: String(row?.id),
    database_id: String(row?.database_id),
    region: String(row?.region),
  };
}

/** The message a statement is refused with (`P0001` carries the code), or 'accepted'. */
async function refusal(work: Promise<unknown>): Promise<string> {
  try {
    await work;
    return 'accepted';
  } catch (error) {
    const e = error as { code?: unknown; message?: unknown };
    return e.code === 'P0001' ? String(e.message) : `${String(e.code)} ${String(e.message)}`;
  }
}

/** Settles a promise into a value at once, so a refusal is never an unhandled rejection. */
const settle = <T>(work: Promise<T>): Promise<{ ok: T } | { error: string }> =>
  work.then(
    (ok) => ({ ok }),
    (error: { code?: unknown; message?: unknown }) => ({
      error:
        error.code === 'P0001'
          ? String(error.message)
          : `${String(error.code)} ${String(error.message)}`,
    }),
  );

/** Polls `pg_locks` until the backend `pid` waits for a lock that is not granted. */
async function waitUntilWaiting(pid: number, limitMs = 10_000): Promise<void> {
  const until = Date.now() + limitMs;
  for (;;) {
    const [row] = await owner().unsafe(
      'select count(*)::int as n from pg_catalog.pg_locks where pid = $1 and not granted',
      [pid],
    );
    if (Number(row?.n) > 0) return;
    if (Date.now() > until) throw new Error(`backend ${pid} was not seen waiting for a lock`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function stateOf(database: string): Promise<string> {
  const [row] = await owner().unsafe('select state from platform.databases where id = $1', [
    database,
  ]);
  return String(row?.state);
}

async function tenantsOn(database: string): Promise<number> {
  const [row] = await owner().unsafe(
    'select count(*)::int as n from platform.tenants where database_id = $1',
    [database],
  );
  return Number(row?.n);
}

const setState = (sql: Sql, database: string, state: string) =>
  sql.unsafe('update platform.databases set state = $2 where id = $1', [database, state]);

const repoint = (sql: Sql, tenant: string, database: string) =>
  sql.unsafe('update platform.tenants set database_id = $2 where id = $1::uuid', [
    tenant,
    database,
  ]);

beforeAll(async () => {
  scratch = await createScratch(SCRATCH_PREFIX);
  migrator = postgres(platformUrlFor('migrator', scratch).toString(), {
    max: 2,
    onnotice: () => {},
  });
  await owner().unsafe(
    `insert into platform.plans (key, name) values ($1, 'Testing') on conflict (key) do nothing`,
    [PLAN],
  );
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await Promise.all([...opened, ...(migrator ? [migrator] : [])].map((c) => c.end({ timeout: 5 })));
  dropScratch(scratch);
}, SCRATCH_TIMEOUT_MS);

describe('platform.tenants_place (migration 3002)', () => {
  it(
    'hosting: 9. a draining, disabled, full or other-region database never gets a new tenant',
    async () => {
      const r = id('a');
      const other = id('az');
      await addDatabases([
        { id: id('adrain'), region: r, state: 'draining' },
        { id: id('adis'), region: r, state: 'disabled' },
        { id: id('aprep'), region: r, state: 'preparing' },
        { id: id('aret'), region: r, state: 'retired' },
        { id: id('afull'), region: r, acceptsNew: false },
        { id: id('adeddrain'), region: r, kind: 'dedicated', state: 'draining' },
        { id: id('arestore'), region: r, kind: 'restore' },
        { id: id('aother'), region: other },
        { id: id('aok'), region: r },
      ]);
      const home = { database_id: id('aok'), region: r };
      for (const named of ['adrain', 'adis', 'aprep', 'aret', 'afull', 'adeddrain', 'arestore']) {
        expect(await place(owner(), id(named)), named).toMatchObject(home);
        expect(await place(owner(), id(named), { region: r }), named).toMatchObject(home);
      }
      // A database of another region named for a tenant of region r: the tenant stays in r.
      expect(await place(owner(), id('aother'), { region: r })).toMatchObject(home);
      // And the other way round: the region given wins over the database named.
      expect(await place(owner(), id('aok'), { region: other })).toMatchObject({
        database_id: id('aother'),
        region: other,
      });
      for (const named of ['adrain', 'adis', 'aprep', 'aret', 'afull', 'adeddrain', 'arestore']) {
        expect(await tenantsOn(id(named)), named).toBe(0);
      }
    },
    CASE_TIMEOUT_MS,
  );

  it(
    'keeps an accepting shared database that is named, with its region',
    async () => {
      const r = id('k');
      await addDatabases([
        { id: id('k1'), region: r },
        { id: id('k2'), region: r },
      ]);
      // k1 already has a tenant, k2 none: the named database is kept all the same (rule 1).
      expect(await place(owner(), id('k1'))).toMatchObject({ database_id: id('k1'), region: r });
      expect(await place(owner(), id('k1'), { region: r })).toMatchObject({
        database_id: id('k1'),
        region: r,
      });
      expect(await tenantsOn(id('k2'))).toBe(0);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    'the fewest active tenants wins, ties by id; closed tenants do not count',
    async () => {
      const r = id('f');
      await addDatabases([
        { id: id('fx'), region: r, acceptsNew: false },
        { id: id('f2'), region: r },
        { id: id('f1'), region: r },
      ]);
      const via = async () => (await place(owner(), id('fx'))).database_id;
      expect(await via()).toBe(id('f1')); // 0 and 0: the lower id
      expect(await via()).toBe(id('f2')); // 1 and 0
      // Two closed tenants on f2 (named, so kept): f2 still counts one active tenant.
      for (let i = 0; i < 2; i += 1) {
        expect((await place(owner(), id('f2'), { status: 'closed' })).database_id).toBe(id('f2'));
      }
      expect(await via()).toBe(id('f1')); // 1 and 1: the lower id
      expect(await via()).toBe(id('f2')); // 2 and 1
      expect(await via()).toBe(id('f1')); // 2 and 2
    },
    CASE_TIMEOUT_MS,
  );

  it(
    'hosting: 9. a dedicated database gets one tenant only, whatever the status of the first',
    async () => {
      const r = id('d');
      await addDatabases([
        { id: id('dded1'), region: r, kind: 'dedicated' },
        { id: id('dded2'), region: r, kind: 'dedicated' },
        { id: id('dded3'), region: id('dz'), kind: 'dedicated' },
        { id: id('dded4'), region: r, kind: 'dedicated', acceptsNew: false },
        { id: id('ds'), region: r },
      ]);
      expect(await place(owner(), id('dded1'))).toMatchObject({
        database_id: id('dded1'),
        region: r,
      });
      expect(await place(owner(), id('dded1'))).toMatchObject({ database_id: id('ds'), region: r });
      // A closed tenant holds its dedicated database too.
      expect((await place(owner(), id('dded2'), { status: 'closed' })).database_id).toBe(
        id('dded2'),
      );
      expect((await place(owner(), id('dded2'))).database_id).toBe(id('ds'));
      // A dedicated database of another region is not kept for a tenant of region r.
      expect(await place(owner(), id('dded3'), { region: r })).toMatchObject({
        database_id: id('ds'),
        region: r,
      });
      // A dedicated database is named for one tenant; `accepts_new` is about shared ones.
      expect((await place(owner(), id('dded4'))).database_id).toBe(id('dded4'));
      for (const named of ['dded1', 'dded2', 'dded4']) expect(await tenantsOn(id(named))).toBe(1);
      expect(await tenantsOn(id('dded3'))).toBe(0);
    },
    CASE_TIMEOUT_MS,
  );

  for (const elsewhere of [true, false]) {
    it(
      `hosting: 9. two concurrent inserts naming one empty dedicated database: one keeps it, the other is ${
        elsewhere ? 'placed elsewhere' : 'refused (NO_DATABASE)'
      }`,
      async () => {
        const r = id(elsewhere ? 'ce' : 'cn');
        const dedicated = id(elsewhere ? 'cede' : 'cnde');
        await addDatabases([
          { id: dedicated, region: r, kind: 'dedicated' },
          ...(elsewhere ? [{ id: id('ces'), region: r }] : []),
        ]);
        const first = await connect();
        const second = await connect(LOCK_TIMEOUT);
        await first.sql.unsafe('begin');
        expect((await place(first.sql, dedicated)).database_id).toBe(dedicated);
        await second.sql.unsafe('begin');
        const pending = settle(place(second.sql, dedicated));
        await waitUntilWaiting(second.pid);
        await first.sql.unsafe('commit');
        const result = await pending;
        if (elsewhere) {
          expect(result).toEqual({
            ok: expect.objectContaining({ database_id: id('ces'), region: r }),
          });
          await second.sql.unsafe('commit');
        } else {
          expect(result).toEqual({ error: 'NO_DATABASE' });
          await second.sql.unsafe('rollback');
        }
        expect(await tenantsOn(dedicated)).toBe(1);
      },
      CASE_TIMEOUT_MS,
    );
  }

  it(
    'two concurrent inserts on a shared database do not wait on each other',
    async () => {
      const r = id('s');
      await addDatabases([
        { id: id('s1'), region: r },
        { id: id('sx'), region: r, acceptsNew: false },
      ]);
      const first = await connect();
      // A wait of the second insert would end in 55P03 after a second instead of an answer.
      const second = await connect('1s');
      await first.sql.unsafe('begin');
      await second.sql.unsafe('begin');
      expect((await place(first.sql, id('s1'))).database_id).toBe(id('s1'));
      expect((await place(first.sql, id('sx'))).database_id).toBe(id('s1'));
      // The first transaction is still open: the second inserts (rule 1 and rule 3) all the same.
      expect((await place(second.sql, id('s1'))).database_id).toBe(id('s1'));
      expect((await place(second.sql, id('sx'))).database_id).toBe(id('s1'));
      await second.sql.unsafe('commit');
      await first.sql.unsafe('commit');
      expect(await tenantsOn(id('s1'))).toBe(4);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    'hosting: 9. an insert racing a state change to disabled: the insert first, the change is refused',
    async () => {
      const r = id('i');
      await addDatabases([{ id: id('i1'), region: r }]);
      const inserting = await connect();
      const changing = await connect(LOCK_TIMEOUT);
      await inserting.sql.unsafe('begin');
      expect((await place(inserting.sql, id('i1'))).database_id).toBe(id('i1'));
      const pending = settle(setState(changing.sql, id('i1'), 'disabled'));
      await waitUntilWaiting(changing.pid);
      await inserting.sql.unsafe('commit');
      expect(await pending).toEqual({ error: 'DATABASE_IN_USE' });
      expect(await stateOf(id('i1'))).toBe('active');
      expect(await tenantsOn(id('i1'))).toBe(1);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    'hosting: 9. an insert racing a state change to disabled: the change first, the tenant goes elsewhere',
    async () => {
      const r = id('j');
      await addDatabases([
        { id: id('j1'), region: r },
        { id: id('j2'), region: r },
      ]);
      const inserting = await connect(LOCK_TIMEOUT);
      const changing = await connect();
      await changing.sql.unsafe('begin');
      await setState(changing.sql, id('j1'), 'disabled');
      const pending = settle(place(inserting.sql, id('j1')));
      await waitUntilWaiting(inserting.pid);
      await changing.sql.unsafe('commit');
      expect(await pending).toEqual({
        ok: expect.objectContaining({ database_id: id('j2'), region: r }),
      });
      expect(await stateOf(id('j1'))).toBe('disabled');
      expect(await tenantsOn(id('j1'))).toBe(0);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    'NO_DATABASE when no shared database of the region is active and accepting',
    async () => {
      const r = id('n');
      await addDatabases([
        { id: id('ndrain'), region: r, state: 'draining' },
        { id: id('nfull'), region: r, acceptsNew: false },
        { id: id('nded'), region: r, kind: 'dedicated', state: 'preparing' },
      ]);
      for (const named of ['ndrain', 'nfull', 'nded']) {
        expect(await refusal(place(owner(), id(named))), named).toBe('NO_DATABASE');
      }
      // `main` named for a region that has no database.
      expect(await refusal(place(owner(), 'main', { region: id('nnone') }))).toBe('NO_DATABASE');
    },
    CASE_TIMEOUT_MS,
  );
});

describe('platform.databases_state_guard (migrations 3002 and 3012)', () => {
  it(
    'hosting: 9. DATABASE_IN_USE for disabled, retired and preparing while a tenant row points at it',
    async () => {
      const r = id('g');
      await addDatabases([
        { id: id('g1'), region: r },
        { id: id('g2'), region: r },
      ]);
      // A closed tenant still points at its database.
      expect((await place(owner(), id('g1'), { status: 'closed' })).database_id).toBe(id('g1'));
      // `preparing` too: such a row is no database yet for a release and its gate.
      for (const state of ['disabled', 'retired', 'preparing']) {
        expect(await refusal(setState(owner(), id('g1'), state)), state).toBe('DATABASE_IN_USE');
      }
      expect(await stateOf(id('g1'))).toBe('active');
      // Draining serves its tenants and takes no new one; other columns change freely.
      for (const state of ['draining', 'active']) {
        expect(await refusal(setState(owner(), id('g1'), state)), state).toBe('accepted');
      }
      expect(
        await refusal(
          owner().unsafe('update platform.databases set accepts_new = false where id = $1', [
            id('g1'),
          ]),
        ),
      ).toBe('accepted');
      // An empty database may be disabled and retired.
      for (const state of ['disabled', 'retired', 'preparing']) {
        expect(await refusal(setState(owner(), id('g2'), state)), state).toBe('accepted');
      }
    },
    CASE_TIMEOUT_MS,
  );

  it(
    'DATABASE_REMOVING for every state but retired once the removal of the database has begun, typed by hand',
    async () => {
      await addDatabases([{ id: id('gm'), region: id('gm'), state: 'retired', acceptsNew: false }]);
      await owner().unsafe(
        `update platform.databases set provider_ref = '{"projectId": "p", "removing": "true"}'
          where id = $1`,
        [id('gm')],
      );
      for (const state of ['active', 'draining', 'disabled', 'preparing']) {
        expect(await refusal(setState(owner(), id('gm'), state)), state).toBe('DATABASE_REMOVING');
        // Not in one statement with the mark either.
        const both = owner().unsafe(
          `update platform.databases set state = $2, provider_ref = '{}' where id = $1`,
          [id('gm'), state],
        );
        expect(await refusal(both), state).toBe('DATABASE_REMOVING');
      }
      expect(await stateOf(id('gm'))).toBe('retired');
      expect(await refusal(setState(owner(), id('gm'), 'retired'))).toBe('accepted');
      // The end of the removal writes the reference and no state.
      await owner().unsafe(`update platform.databases set provider_ref = '{}' where id = $1`, [
        id('gm'),
      ]);
    },
    CASE_TIMEOUT_MS,
  );
});

describe('the note of a finished removal (migration 3016)', () => {
  it(
    'DATABASE_REMOVED for every state but retired, typed by hand, and 42501 for each write of erp_admin',
    async () => {
      const db = id('rm');
      await addDatabases([{ id: db, region: db, state: 'retired', acceptsNew: false }]);
      await owner().unsafe(
        `update platform.databases set removed_ref = '{"projectId": "p"}' where id = $1`,
        [db],
      );
      for (const state of ['active', 'draining', 'disabled', 'preparing']) {
        expect(await refusal(setState(owner(), db, state)), state).toBe('DATABASE_REMOVED');
        // Not in one statement with the note either.
        const both = owner().unsafe(
          'update platform.databases set state = $2, removed_ref = null where id = $1',
          [db, state],
        );
        expect(await refusal(both), state).toBe('DATABASE_REMOVED');
      }
      expect(await refusal(setState(owner(), db, 'retired'))).toBe('accepted');
      const admin = postgres(platformUrlFor('admin', scratch).toString(), { max: 1 });
      opened.push(admin);
      for (const text of [
        `update platform.databases set removed_ref = null where id = '${db}'`,
        `update platform.databases set removed_ref = '{}' where id = '${id('rx')}'`,
        `insert into platform.databases (id, region, state, removed_ref) values ('${id('rx')}', 'eu', 'retired', '{}')`,
      ]) {
        expect((await refusal(admin.unsafe(text))).split(' ')[0], text).toBe('42501');
      }
      const list = owner().unsafe(
        `update platform.databases set removed_ref = '[]' where id = $1`,
        [db],
      );
      expect(await refusal(list)).toMatch(/^23514/);
    },
    CASE_TIMEOUT_MS,
  );
});

describe('what erp_admin may do with platform.databases (migrations 3011 to 3014)', () => {
  const admin = (() => {
    let sql: Sql | undefined;
    return () => {
      if (!sql) {
        sql = postgres(platformUrlFor('admin', scratch).toString(), { max: 1, onnotice: () => {} });
        opened.push(sql);
      }
      return sql;
    };
  })();
  const check = (database: string) =>
    owner().unsafe('insert into platform.database_checks (database_id) values ($1)', [database]);
  const code = async (work: Promise<unknown>): Promise<string> =>
    (await refusal(work)).split(' ')[0] as string;

  it(
    'gets 42501 on the reference, the host and the kind, and opens no database with an insert',
    async () => {
      await addDatabases([{ id: id('ad'), region: id('ad') }]);
      for (const change of [
        `provider_ref = '{"removing": "true", "projectId": "other"}'`,
        `host = 'neon'`,
        `kind = 'restore'`,
        `created_at = now()`,
      ]) {
        const update = admin().unsafe(`update platform.databases set ${change} where id = $1`, [
          id('ad'),
        ]);
        expect(await code(update), change).toBe('42501');
      }
      for (const text of [
        `insert into platform.databases (id, region, provider_ref) values ('${id('ax')}', 'eu', '{}')`,
        `delete from platform.databases where id = '${id('ad')}'`,
        `truncate platform.databases`,
        `insert into platform.database_checks (database_id) values ('${id('ad')}')`,
        `update platform.database_checks set checked_at = now()`,
        `delete from platform.database_checks`,
        `truncate platform.database_checks`,
      ]) {
        expect(await code(admin().unsafe(text)), text).toBe('42501');
      }
      // A row of its own is never in service, as the defaults of the columns would have it.
      for (const [columns, values] of [
        ['', ''],
        [', state', `, 'draining'`],
        [', state, accepts_new', `, 'preparing', true`],
        [', state, accepts_new', `, 'active', false`],
      ]) {
        const insert = admin().unsafe(
          `insert into platform.databases (id, region${columns}) values ('${id('ax')}', 'eu'${values})`,
        );
        expect(await refusal(insert), columns).toBe('DATABASE_NOT_CHECKED');
      }
      // What the staff server and its tick write.
      const allowed = admin().unsafe(
        `update platform.databases set max_tenants = 3, max_bytes = 4, note = 'n', size_bytes = 5,
                size_measured_at = now(), touched_at = now(), updated_at = now() where id = $1`,
        [id('ad')],
      );
      expect(await refusal(allowed)).toBe('accepted');
      expect(
        await admin().unsafe('select 1 from platform.databases where id = $1 for update', [
          id('ad'),
        ]),
      ).toHaveLength(1);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    'DATABASE_NOT_CHECKED: opens no database without a passed gate by SQL of its own, and closes any',
    async () => {
      const db = id('ag');
      await addDatabases([{ id: db, region: id('ag'), state: 'disabled', acceptsNew: false }]);
      const change = (set: string) =>
        refusal(admin().unsafe(`update platform.databases set ${set} where id = $1`, [db]));
      const as = (state: string, accepts = false) =>
        owner().unsafe('update platform.databases set state = $2, accepts_new = $3 where id = $1', [
          db,
          state,
          accepts,
        ]);
      const NOT = 'DATABASE_NOT_CHECKED';
      for (const from of ['preparing', 'disabled', 'retired']) {
        await as(from);
        for (const set of [`state = 'active'`, `state = 'draining'`, 'accepts_new = true']) {
          expect(await change(set), `${from}: ${set}`).toBe(NOT);
        }
      }
      await as('draining');
      expect(await change(`state = 'active'`)).toBe(NOT);
      expect(await change('accepts_new = true')).toBe(NOT);
      // Out of service without one.
      await as('active', true);
      for (const set of ['accepts_new = false', `state = 'draining'`, `state = 'disabled'`]) {
        expect(await change(set), set).toBe('accepted');
      }
      // With one it opens what the owner's gate opened before.
      await check(db);
      for (const set of [`state = 'active'`, 'accepts_new = true']) {
        expect(await change(set), set).toBe('accepted');
      }
      // It ends with `preparing` and `retired`; what erp_admin, which may not write there, sets to one
      // of them does not come back by its hand either.
      for (const state of ['preparing', 'retired']) {
        const checks = () =>
          owner().unsafe('select 1 from platform.database_checks where database_id = $1', [db]);
        await as('disabled');
        if ((await checks()).length === 0) await check(db);
        expect(await change(`state = '${state}'`)).toBe('accepted');
        for (const set of [`state = 'active'`, `state = 'draining'`, 'accepts_new = true']) {
          expect(await change(set), `${state}: ${set}`).toBe(NOT);
        }
        await as('disabled');
        expect(await checks()).toHaveLength(0);
        await check(db);
        await as(state);
        expect(await checks()).toHaveLength(0);
      }
    },
    CASE_TIMEOUT_MS,
  );

  it(
    'DATABASE_NOT_CHECKED also after erp_admin itself set the database to preparing or retired and to disabled',
    async () => {
      const db = id('ar');
      await addDatabases([{ id: db, region: id('ar'), state: 'disabled', acceptsNew: false }]);
      const change = (set: string) =>
        refusal(admin().unsafe(`update platform.databases set ${set} where id = $1`, [db]));
      const opening = [`state = 'active'`, `state = 'draining'`, 'accepts_new = true'];
      for (const state of ['preparing', 'retired']) {
        await check(db);
        // Between the two states the operator may have removed the database at its host.
        expect(await change(`state = '${state}'`), state).toBe('accepted');
        for (const set of [`state = 'disabled'`, ...opening]) {
          expect(await change(set), `${state}: ${set}`).toBe('DATABASE_NOT_CHECKED');
        }
        // The owner takes it out, and what the gate left ends with that.
        expect(await refusal(setState(owner(), db, 'disabled')), state).toBe('accepted');
        for (const set of opening) {
          expect(await change(set), `${state}, disabled: ${set}`).toBe('DATABASE_NOT_CHECKED');
        }
        // One that never had it is given up as ever.
        await setState(owner(), db, state);
        expect(await change(`state = 'disabled'`), state).toBe('accepted');
      }
    },
    CASE_TIMEOUT_MS,
  );

  it(
    'the migration takes the databases in use as checked, and no other',
    async () => {
      const text = readFileSync(
        new URL('../../migrations/platform/3011_database_checks.sql', import.meta.url),
        'utf8',
      );
      const states = ['preparing', 'active', 'draining', 'disabled', 'retired'] as const;
      await addDatabases(states.map((state) => ({ id: id(`m${state}`), region: id('m'), state })));
      const { sql } = await connect();
      const undone = new Error('undone');
      const seen: string[] = [];
      const run = sql.begin(async (tx) => {
        await tx.unsafe('drop table platform.database_checks');
        await tx.unsafe(text).simple();
        const rows = await tx.unsafe('select database_id from platform.database_checks');
        seen.push(...rows.map((r) => String(r.database_id)));
        throw undone;
      });
      await expect(run).rejects.toBe(undone);
      expect(seen.filter((d) => d === 'main' || d.startsWith(id('m'))).sort()).toEqual(
        ['main', id('mactive'), id('mdraining')].sort(),
      );
    },
    CASE_TIMEOUT_MS,
  );
});

describe('platform.tenants_route_guard (migration 3002)', () => {
  it(
    'hosting: 9. refuses repointing a tenant at a draining, disabled or occupied dedicated database and allows an active shared one',
    async () => {
      const r = id('r');
      await addDatabases([
        { id: id('rhome'), region: r },
        { id: id('rdrain'), region: r, state: 'draining' },
        { id: id('rdis'), region: r, state: 'disabled' },
        { id: id('rprep'), region: r, state: 'preparing' },
        { id: id('rded'), region: r, kind: 'dedicated' },
        { id: id('rdedempty'), region: r, kind: 'dedicated' },
        { id: id('rok'), region: r, acceptsNew: false },
      ]);
      const tenant = (await place(owner(), id('rhome'))).id;
      const holder = (await place(owner(), id('rded'))).id;
      expect(await tenantsOn(id('rded'))).toBe(1);
      for (const target of ['rdrain', 'rdis', 'rprep']) {
        expect(await refusal(repoint(owner(), tenant, id(target))), target).toBe(
          'DATABASE_NOT_ACTIVE',
        );
      }
      expect(await refusal(repoint(owner(), tenant, id('rded')))).toBe('DATABASE_IN_USE');
      // An active shared database (accepting or not: a move is not a new tenant).
      expect(await refusal(repoint(owner(), tenant, id('rok')))).toBe('accepted');
      // An empty dedicated database takes the tenant; the holder of one may stay on it.
      expect(await refusal(repoint(owner(), tenant, id('rdedempty')))).toBe('accepted');
      expect(await refusal(repoint(owner(), holder, id('rded')))).toBe('accepted');
      // An update that leaves the database as it is passes, whatever its state now is.
      await setState(owner(), id('rok'), 'draining');
      expect(
        await refusal(
          owner().unsafe(
            'update platform.tenants set database_id = database_id where id = $1::uuid',
            [tenant],
          ),
        ),
      ).toBe('accepted');
      const [row] = await owner().unsafe(
        'select database_id from platform.tenants where id = $1::uuid',
        [tenant],
      );
      expect(row?.database_id).toBe(id('rdedempty'));
    },
    CASE_TIMEOUT_MS,
  );

  it(
    'hosting: 9. repointing racing a state change to disabled never leaves a tenant on a disabled database',
    async () => {
      const r = id('q');
      await addDatabases([
        { id: id('qhome'), region: r },
        { id: id('qt1'), region: r },
        { id: id('qt2'), region: r },
      ]);
      const tenant = (await place(owner(), id('qhome'))).id;

      // The repoint first: the state change waits for it and is then refused.
      const moving = await connect();
      const changing = await connect(LOCK_TIMEOUT);
      await moving.sql.unsafe('begin');
      await repoint(moving.sql, tenant, id('qt1'));
      const change = settle(setState(changing.sql, id('qt1'), 'disabled'));
      await waitUntilWaiting(changing.pid);
      await moving.sql.unsafe('commit');
      expect(await change).toEqual({ error: 'DATABASE_IN_USE' });
      expect(await stateOf(id('qt1'))).toBe('active');

      // The state change first: the repoint waits for it and is then refused.
      const moving2 = await connect(LOCK_TIMEOUT);
      const changing2 = await connect();
      await changing2.sql.unsafe('begin');
      await setState(changing2.sql, id('qt2'), 'disabled');
      const move = settle(repoint(moving2.sql, tenant, id('qt2')));
      await waitUntilWaiting(moving2.pid);
      await changing2.sql.unsafe('commit');
      expect(await move).toEqual({ error: 'DATABASE_NOT_ACTIVE' });
      expect(await tenantsOn(id('qt1'))).toBe(1);
      expect(await tenantsOn(id('qt2'))).toBe(0);
    },
    CASE_TIMEOUT_MS,
  );
});

describe('with only main accepting (migration 3002)', () => {
  it(
    'createTestTenant lands on main with the region of main',
    async () => {
      const { tenantId, databaseId } = await createTestTenant();
      expect(databaseId).toBe('main');
      const [row] = await withConn('migrator', 'platform', (c) =>
        c.query<{ database_id: string; region: string; main_region: string }>(
          `select t.database_id, t.region, d.region as main_region
           from platform.tenants t, platform.databases d
          where t.id = $1::uuid and d.id = 'main'`,
          [tenantId],
        ),
      );
      expect(row?.database_id).toBe('main');
      expect(row?.region).toBe(row?.main_region);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    'provision_tenant lands on main; with main draining on the next shared database of its region, else NO_DATABASE',
    async () => {
      const api = platformApi('admin', envFor(scratch));
      const provision = async () => {
        const subdomain = `p${randomBytes(6).toString('hex')}`;
        const signup = await api.signup_mark_paid(
          (
            await api.signup_create({
              id: newId(),
              email: `owner-${run}@example.test`,
              userId: newId(),
              companyName: `Placement ${run}`,
              subdomain,
              planKey: PLAN,
              seats: 1,
            })
          ).id,
        );
        const tenantId = newId();
        await api.provision_tenant(signup.id, tenantId, newId(), `${subdomain}.erp.test`);
        const [row] = await owner().unsafe(
          `select t.database_id, t.region from platform.tenants t where t.id = $1::uuid`,
          [tenantId],
        );
        return { database_id: String(row?.database_id), region: String(row?.region) };
      };
      const [main] = await owner().unsafe(
        `select region from platform.databases where id = 'main'`,
      );
      const mainRegion = String(main?.region);
      const accepting = await owner().unsafe(
        `select id from platform.databases
          where kind = 'shared' and state = 'active' and accepts_new and region = $1`,
        [mainRegion],
      );
      expect(accepting.map((d) => d.id)).toEqual(['main']);
      expect(await provision()).toEqual({ database_id: 'main', region: mainRegion });

      try {
        await setState(owner(), 'main', 'draining');
        const refused = await provision().then(
          () => 'accepted',
          (error: unknown) => (error instanceof PlatformApiError ? error.code : String(error)),
        );
        expect(refused).toBe('NO_DATABASE');
        await addDatabases([{ id: id('main2'), region: mainRegion }]);
        expect(await provision()).toEqual({ database_id: id('main2'), region: mainRegion });
      } finally {
        await setState(owner(), 'main', 'active');
        await owner().unsafe(`update platform.databases set accepts_new = false where id = $1`, [
          id('main2'),
        ]);
      }
    },
    CASE_TIMEOUT_MS,
  );

  it(
    'no tenant of the scratch database is on a disabled or retired database, or in another region',
    async () => {
      const rows = await owner().unsafe(
        `select t.id::text as id, t.database_id, t.region, d.region as database_region, d.state
         from platform.tenants t join platform.databases d on d.id = t.database_id
        where d.state in ('disabled', 'retired') or t.region <> d.region`,
      );
      expect(rows).toEqual([]);
    },
    CASE_TIMEOUT_MS,
  );
});
