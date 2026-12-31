// Two databases for a test of the copy engine: `copyPair(name)`, called once at the top level of a
// test file, makes a source and a target from the run's scratch template before the file's tests
// and drops both after them. For a test of a whole move there is `plantMove`, a tenant with its move
// row, on target `multi` (`multiEnv()`), or, when the case changes the registry, `hosting.settings`
// or the connections of a database, on the three databases of `scratchMulti(name)`. A test of another
// package takes `secondTenantDatabase(name)`. The grants the engine needs belong to the whole cluster
// and come from `pnpm db:setup`: no test changes one.
import { connect as connectSocket, createServer, type Socket } from 'node:net';
import postgres from 'postgres';
import { afterAll, beforeAll, expect, onTestFinished } from 'vitest';
import type { Change, MoveState, Row, SqlRunner } from '../../src/contract.ts';
import type { Throttle } from '../../src/copy/bulk.ts';
import { readHorizon } from '../../src/copy/catchup.ts';
import { type HostingState, readHosting, setHosting } from '../../src/copy/hosting.ts';
import { MOVE_POLICIES, type TableName } from '../../src/copy/policies.ts';
import { loadMove, type MoveRow } from '../../src/copy/rows.ts';
import { type CopySide, readTenant, writeTenant } from '../../src/copy/session.ts';
import type { MovePoint } from '../../src/copy/window.ts';
import { commandEnv, type Env, loadDbEnv, localDbEnv } from '../../src/env.ts';
import { newId } from '../../src/id.ts';
import { JSON_TYPES } from '../../src/json-types.ts';
import { quoteIdent } from '../../src/migrate.ts';
import { servingRegion } from '../../src/regions.ts';
import { resetRegistryCaches } from '../../src/registry.ts';
import { tenantDbFor } from '../../src/tenant-db.ts';
import { LOCAL_SUPERUSER, pollUntil, withConn } from '../../src/testing.ts';
import { commitChange } from '../../src/write-path.ts';
import {
  SCRATCH_TIMEOUT_MS,
  type ScratchDb,
  type ScratchRole,
  scratchDatabases,
} from '../dated/scratch.ts';
import { createMultiTenant } from '../multi.ts';
import { tenantRows } from '../tenant-rows.ts';

const LANES = 4;

/** One dedicated connection as a lane. A JSON value travels as text: `$1::text::jsonb`. */
function laneOn(sql: postgres.Sql): SqlRunner {
  return {
    async query<R extends Row = Row>(text: string, params: readonly unknown[] = []) {
      const rows = await sql.unsafe(text, params as never[]);
      return rows.map((row) => ({ ...row })) as unknown as R[];
    },
  };
}

export interface TestSide extends CopySide {
  readonly db: ScratchDb;
  /** The first of its four lanes, each a connection of `erp_migrator`. */
  readonly lane: SqlRunner;
  /** The same database with one new lane of another role. */
  as(role: ScratchRole): CopySide;
}

/** Filled before the first test of the file. */
export interface CopyPair {
  source: TestSide;
  target: TestSide;
}

/** The databases `source` and `target` of one test file; `name`: lower-case letters and digits. */
export function copyPair(name: string): CopyPair {
  const scratch = scratchDatabases(`erp_ts6d_${name}_`);
  const pair = {} as CopyPair;
  const side = async (databaseId: string): Promise<TestSide> => {
    const db = await scratch.createMigrated();
    const lanes = Array.from({ length: LANES }, () => laneOn(db.connect('migrator')));
    return {
      databaseId,
      lanes,
      db,
      lane: lanes[0] as SqlRunner,
      as: (role) => ({ databaseId, lanes: [laneOn(db.connect(role))] }),
    };
  };
  beforeAll(async () => {
    pair.source = await side('source');
    pair.target = await side('target');
  }, SCRATCH_TIMEOUT_MS);
  return pair;
}

/** A platform database and the tenant databases `main` and `b`; filled before the first test. */
export interface ScratchMulti {
  /** The URLs of the client, the admin and the migrator, named as those of target `multi`. */
  env: Env;
  platform: ScratchDb;
  main: ScratchDb;
  b: ScratchDb;
}

/**
 * Three databases of one test file, laid out like target `multi`: `b` is registered beside `main`,
 * and each tenant database knows its own id. `name`: lower-case letters and digits.
 */
export function scratchMulti(name: string): ScratchMulti {
  const scratch = scratchDatabases(`erp_ts6d_${name}_`);
  const multi = {} as ScratchMulti;
  beforeAll(async () => {
    const platform = await scratch.createMigrated();
    const main = await scratch.createMigrated();
    const b = await scratch.createMigrated();
    platform.psql(
      `insert into platform.databases (id, region)
         select 'b', region from platform.databases where id = 'main' on conflict do nothing`,
    );
    for (const [id, db] of Object.entries({ main, b })) {
      db.psql(
        `insert into hosting.settings (key, value) values ('database_id', '${id}')
         on conflict (key) do update set value = excluded.value`,
      );
    }
    const env: Env = {};
    for (const role of ['CLIENT', 'ADMIN', 'MIGRATOR']) {
      env[`${role}_PLATFORM_DATABASE_URL`] = platform.env[`${role}_PLATFORM_DATABASE_URL`];
      env[`${role}_TENANT_DATABASE_URL`] = main.env[`${role}_TENANT_DATABASE_URL`];
      env[`${role}_TENANT_DATABASE_URL_B`] = b.env[`${role}_TENANT_DATABASE_URL`];
    }
    Object.assign(multi, { env, platform, main, b });
  }, SCRATCH_TIMEOUT_MS);
  return multi;
}

/** The region of each database of a test. */
export type Regions = Record<'main' | 'b', string>;

/**
 * Sets the regions of `main` and `b` past the trigger that fixes them, and drops what this process
 * remembers of them, which it keeps for good.
 */
export function setRegions({ platform }: ScratchMulti, { main, b }: Regions): void {
  platform.psql(
    `set session_replication_role = replica;
     update platform.databases set region = case id when 'main' then '${main}' else '${b}' end
      where id in ('main', 'b')`,
  );
  resetRegistryCaches();
}

/**
 * Until the running test ends, `main` and `b` are in these regions and the process of `multi.env` is
 * the deployment that serves `main`: a client opens no database of another deployment's region.
 */
export function inRegions(multi: ScratchMulti, regions: Regions): void {
  const { env, platform } = multi;
  const region = (id: keyof Regions): string =>
    platform.psql(`select region from platform.databases where id = '${id}'`);
  const before = { main: region('main'), b: region('b') };
  const appRegion = env.APP_REGION;
  onTestFinished(() => {
    if (appRegion === undefined) delete env.APP_REGION;
    else env.APP_REGION = appRegion;
    setRegions(multi, before);
  });
  env.APP_REGION = servingRegion(regions.main);
  setRegions(multi, regions);
}

/** The tenant database `b` beside the databases the environment names. */
export interface SecondTenantDatabase {
  b: ScratchDb;
  /**
   * The variables that route id `b` to it for every role, one `vi.stubEnv` each: a test of another
   * package may not name them (`pnpm check`, db-access). The dispatcher's `main` is among them, set to
   * the `main` of the environment: `ScratchDb.env` leaves that role out.
   */
  env: Record<string, string>;
}

/**
 * For a move in a test of another package: called once at the top level of the file, it answers what
 * makes the database, which is dropped after the file. That one is called in a `beforeAll`, once the
 * environment names the file's own platform database and `main` (`vi.stubEnv`): it registers `b` there
 * and never in the shared one, where a move in a working state makes the owner tools of other test
 * files refuse. A worker was seen in `b` when it is made; a move asks for one within 5 minutes.
 * `name`: lower-case letters and digits.
 */
export function secondTenantDatabase(name: string): () => Promise<SecondTenantDatabase> {
  const scratch = scratchDatabases(`erp_ts6d_${name}_`);
  return async () => {
    const { platformUrl, tenantUrls } = loadDbEnv('migrator', commandEnv(undefined));
    const nameOf = (url: string): string => new URL(url).pathname.slice(1);
    const shared = [localDbEnv('test'), localDbEnv('split')].map((env) =>
      nameOf(env.MIGRATOR_PLATFORM_DATABASE_URL as string),
    );
    if (shared.includes(nameOf(platformUrl))) {
      throw new Error('secondTenantDatabase: the file needs a platform database of its own');
    }
    const b = await scratch.createMigrated();
    b.psql(
      `insert into hosting.settings (key, value) values ('database_id', 'b')
         on conflict (key) do update set value = excluded.value;
       insert into jobs.workers (id, kind, queues, started_at, seen_at)
         values ('${newId()}', 'worker', '{}', now(), now())`,
    );
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.databases (id, region)
           select 'b', region from platform.databases where id = 'main'`,
      ),
    );
    const dispatchTo = (database: string): string => {
      const url = new URL(localDbEnv('test').DISPATCH_TENANT_DATABASE_URL as string);
      url.pathname = `/${database}`;
      return url.toString();
    };
    const env: Record<string, string> = {
      DISPATCH_TENANT_DATABASE_URL: dispatchTo(nameOf(tenantUrls.main as string)),
      DISPATCH_TENANT_DATABASE_URL_B: dispatchTo(b.name),
    };
    for (const role of ['CLIENT', 'ADMIN', 'MIGRATOR']) {
      env[`${role}_TENANT_DATABASE_URL_B`] = b.env[`${role}_TENANT_DATABASE_URL`] as string;
    }
    return { b, env };
  };
}

/**
 * A tenant in `main` with a move to `b`, or the other way with `back`, and a worker that the target saw
 * just now (a move to a database nobody serves is refused). Called inside a running test, which removes all of it when it ends.
 */
export async function plantMove(
  env: Env,
  state: MoveState = 'scheduled',
  back = false,
): Promise<{ moveId: string; tenantId: string }> {
  const { tenantId } = await createMultiTenant(env, back ? 'b' : 'main');
  return { moveId: await addMove(env, tenantId, state, back), tenantId };
}

/** Another move of a tenant, from `main` to `b` or `back`, and a worker in its target. */
export async function addMove(
  env: Env,
  tenantId: string,
  state: MoveState = 'scheduled',
  back = false,
): Promise<string> {
  const [from, to] = back ? ['b', 'main'] : ['main', 'b'];
  const moveId = newId();
  await withConn(
    'migrator',
    'platform',
    (c) =>
      c.query(
        `insert into platform.tenant_moves
           (id, tenant_id, from_database_id, to_database_id, state, window_at, reason)
         values ($1::uuid, $2::uuid, $4, $5, $3, now() + interval '3 days', 'a test')`,
        [moveId, tenantId, state, from, to],
      ),
    env,
  );
  await seeWorker(env, back ? 'tenant' : 'tenant:b');
  return moveId;
}

/** A worker that the database saw just now, until the end of the running test. */
export async function seeWorker(env: Env, target: 'tenant' | 'tenant:b'): Promise<void> {
  const workerId = newId();
  const onTarget = (text: string) =>
    withConn('migrator', target, (c) => c.query(text, [workerId]), env);
  onTestFinished(async () => {
    await onTarget('delete from jobs.workers where id = $1::uuid');
  });
  await onTarget(
    `insert into jobs.workers (id, kind, queues, started_at, seen_at)
     values ($1::uuid, 'worker', '{}', now(), now())`,
  );
}

/** The row of a move that exists. */
export async function moveOf(env: Env, moveId: string): Promise<MoveRow> {
  const move = await withConn('migrator', 'platform', (c) => loadMove(c, moveId), env);
  if (!move) throw new Error(`there is no move ${moveId}`);
  return move;
}

const tenantOf = new Map<string, string>();
/** The tenant of a move, which never changes: read once. */
export async function tenantOfMove(env: Env, moveId: string): Promise<string> {
  const known = tenantOf.get(moveId) ?? (await moveOf(env, moveId)).tenantId;
  tenantOf.set(moveId, known);
  return known;
}

/**
 * Ends the backend that holds the lock of a move's runner, before it returns: from then on the run
 * can store nothing, as if its process had been killed at this moment.
 */
export function cutRunner(platform: ScratchDb, moveId: string): void {
  const ended = platform.psql(
    `select pg_terminate_backend(l.pid, 5000) from pg_locks l
       join pg_database d on d.oid = l.database and d.datname = current_database()
      where l.locktype = 'advisory' and l.objsubid = 1 and l.granted
        and (l.classid::bigint << 32) | l.objid::bigint
            = hashtextextended('erp:move:${moveId}', 0)`,
  );
  if (ended !== 't') throw new Error('cutRunner: no runner holds the move');
}

// ---------- the window of a move ----------

/** The hosting states of a tenant of `plantMove`: in `main`, its source, and in `b`. */
export async function hostedAt(
  env: Env,
  tenantId: string,
): Promise<[HostingState | null, HostingState | null]> {
  const at = (db: 'tenant' | 'tenant:b') =>
    withConn('migrator', db, async (c) => (await readHosting(c, tenantId))?.state ?? null, env);
  return [await at('tenant'), await at('tenant:b')];
}

/**
 * Whether the tenant of a move is `active` in `main` and in `b` at once, which a case asks at every
 * point of a run. Called once at the top level of a file: it keeps one connection to each of the two,
 * of the local superuser, so that no case counts, ends or waits for them with those of the runs.
 */
export function openOnBothSides(multi: ScratchMulti): (tenantId: string) => Promise<boolean> {
  let watching: postgres.Sql[] | undefined;
  const connectTo = ({ env }: ScratchDb): postgres.Sql => {
    const url = new URL(env.MIGRATOR_TENANT_DATABASE_URL as string);
    url.username = LOCAL_SUPERUSER.name;
    url.password = LOCAL_SUPERUSER.password;
    return postgres(url.toString(), { max: 1, onnotice: () => {}, types: JSON_TYPES });
  };
  afterAll(async () => {
    await Promise.all((watching ?? []).map((sql) => sql.end({ timeout: 2 })));
  });
  return async (tenantId) => {
    watching ??= [multi.main, multi.b].map(connectTo);
    const open = await Promise.all(
      watching.map((sql) =>
        sql.unsafe(
          `select 1 from hosting.tenants where tenant_id = $1::uuid and state = 'active'`,
          [tenantId],
        ),
      ),
    );
    return open.every((rows) => rows.length === 1);
  };
}

/** Sets them; a state left out stays as it is. */
export async function setHosted(
  env: Env,
  tenantId: string,
  source?: HostingState | null,
  target?: HostingState | null,
): Promise<void> {
  const set = (db: 'tenant' | 'tenant:b', state: HostingState | null, other: string) =>
    withConn(
      'migrator',
      db,
      (c) => setHosting(c, tenantId, state, state === 'moved' ? other : null),
      env,
    );
  if (source !== undefined) await set('tenant', source, 'b');
  if (target !== undefined) await set('tenant:b', target, 'main');
}

/**
 * A move whose copy is done and whose window, which nobody had to be told of, is due now. The tenant
 * has no row yet: what a test gives it after this is copied by the last round or the check.
 */
export async function plantReady(
  env: Env,
  state: MoveState = 'ready',
  back = false,
): Promise<{ moveId: string; tenantId: string }> {
  const planted = await plantMove(env, state, back);
  if (back) await setHosted(env, planted.tenantId, 'incoming');
  else await setHosted(env, planted.tenantId, undefined, 'incoming');
  const from = String(
    await withConn('migrator', back ? 'tenant:b' : 'tenant', readHorizon, env),
  );
  const copy = { from, fromAt: Date.now(), epoch: 1, copied: true, caughtUp: true };
  await setMove(
    env,
    planted.moveId,
    `notice_hours = 0, window_at = now(), cursor = '${JSON.stringify({ copy })}'`,
  );
  return planted;
}

/** Changes columns of a move's row, as staff would; `set` is SQL. */
export const setMove = (env: Env, moveId: string, set: string): Promise<unknown> =>
  withConn(
    'migrator',
    'platform',
    (c) => c.query(`update platform.tenant_moves set ${set} where id = $1::uuid`, [moveId]),
    env,
  );

/** What a client's request writes; answers the role id of its row in `tenant.user_roles`. */
export function clientWrite(
  env: Env,
  tenantId: string,
  hold: () => Promise<void> = async () => {},
): Promise<string> {
  const id = newId();
  const change: Change<string> = {
    actor: { userId: null, staffId: null, requestId: id },
    action: 'test.write',
    object: { kind: 'test', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(
        `insert into tenant.user_roles (tenant_id, user_id, role_id)
         values ($1::uuid, $2::uuid, $3::uuid)`,
        [tenantId, newId(), id],
      );
      await hold();
      return id;
    },
    audit: () => ({ id }),
    events: () => [{ topic: 'test.write', payload: { id } }],
  };
  return commitChange(tenantDbFor(tenantId, 'client', env), change);
}

/** The role ids of the tenant that a client's read answers. */
export const clientRoles = (env: Env, tenantId: string): Promise<string[]> =>
  tenantDbFor(tenantId, 'client', env).read(async (tx) => {
    const rows = await tx.query<{ id: string }>(
      'select role_id::text as id from tenant.user_roles where tenant_id = $1::uuid',
      [tenantId],
    );
    return rows.map(({ id }) => id);
  });

/**
 * A run that dies at one point, as if its process had been killed there: `env` and `limits` are for
 * that run. Its platform connection ends at the point and it gets no other, so it can store nothing
 * more; what it does then to the databases of the tenant is what the test looks at.
 */
export function dyingAt(env: Env, moveId: string, point: MovePoint) {
  const own: Env = { ...env };
  const stop = new AbortController();
  let died = false;
  const at = async (now: MovePoint): Promise<void> => {
    if (died || now !== point) return;
    died = true;
    own.MIGRATOR_PLATFORM_DATABASE_URL = 'postgres://nobody@127.0.0.1:1/none';
    stop.abort();
    await withConn(
      'migrator',
      'platform',
      (c) =>
        c.query(
          `select pg_terminate_backend(l.pid, 5000) from pg_locks l
             join pg_database d on d.oid = l.database and d.datname = current_database()
            where l.locktype = 'advisory' and l.objsubid = 1 and l.granted
              and (l.classid::bigint << 32) | l.objid::bigint
                  = hashtextextended('erp:move:' || $1::text, 0)`,
          [moveId],
        ),
      env,
    );
  };
  return { env: own, signal: stop.signal, at, died: () => died };
}

/**
 * A way to the platform database that is cut once, around the commit of the switch: `before` the
 * server gets it, or `after` it was committed and before the client hears of it. After the cut every
 * new connection is refused until `mend`.
 */
export async function cutAtSwitch(env: Env, when: 'before' | 'after') {
  const url = new URL(env.MIGRATOR_PLATFORM_DATABASE_URL as string);
  const [host, port] = [url.hostname, Number(url.port || 5432)];
  const sockets = new Set<Socket>();
  let cut = false;
  const server = createServer((client) => {
    const upstream = connectSocket(port, host);
    const end = (): void => {
      client.destroy();
      upstream.destroy();
    };
    for (const socket of [client, upstream]) {
      sockets.add(socket);
      // Without it each short statement waits 40 ms for the acknowledgement of the one before.
      socket.setNoDelay(true);
      socket.on('error', end).on('close', end);
    }
    let switching = false;
    let committing = false;
    client.on('data', (data) => {
      const text = data.toString('latin1');
      switching ||= text.includes('update platform.tenants t set database_id');
      if (switching && !cut && text.includes('commit')) {
        cut = true;
        // Nobody listens there from now on; the open connections stay.
        server.close();
        if (when === 'before') {
          end();
          return;
        }
        committing = true;
      }
      upstream.write(data);
    });
    upstream.on('data', (data) => {
      if (committing) end();
      else client.write(data);
    });
  });
  const listen = (at: number): Promise<number> =>
    new Promise((resolve) => {
      server.listen(at, '127.0.0.1', () => resolve((server.address() as { port: number }).port));
    });
  const own = await listen(0);
  onTestFinished(async () => {
    for (const socket of sockets) socket.destroy();
    if (server.listening) await new Promise((resolve) => server.close(resolve));
  });
  url.hostname = '127.0.0.1';
  url.port = String(own);
  return {
    env: { ...env, MIGRATOR_PLATFORM_DATABASE_URL: url.toString() } as Env,
    wasCut: () => cut,
    mend: () => listen(own),
  };
}

/** The backends of this connection's database that hold the tool lock of a tenant, with its mode. */
export const toolLocks = (
  platform: SqlRunner,
  tenantId: string,
): Promise<{ pid: number; mode: string }[]> =>
  platform.query<{ pid: number; mode: string }>(
    `select l.pid, l.mode from pg_locks l
       join pg_database d on d.oid = l.database and d.datname = current_database()
      where l.locktype = 'advisory' and l.objsubid = 1 and l.granted
        and (l.classid::bigint << 32) | l.objid::bigint
            = hashtextextended('erp:tenant-tools:' || $1::text, 0)
      order by l.pid`,
    [tenantId],
  );

/**
 * The side with a catalog that is read once, for a case that starts a copy or a round again and
 * again; with `tables`, that catalog has only those.
 */
export function withOneCatalog(side: CopySide, tables?: readonly TableName[]): CopySide {
  let catalog: Promise<Row[]> | undefined;
  const lanes = side.lanes.map(
    (lane): SqlRunner => ({
      query(text, params) {
        if (!text.includes('"uniqueIndexes"')) return lane.query(text, params);
        catalog ??= lane
          .query<{ name: TableName }>(text, params)
          .then((all) => all.filter(({ name }) => !tables || tables.includes(name)));
        return catalog as never;
      },
    }),
  );
  return { ...side, lanes };
}

/** Gives a tenant its platform row in the side's database, so that `tenantDbFor` finds it there. */
export function registerTenant(side: TestSide, tenantId: string): void {
  side.db.psql(
    `insert into platform.plans (key, name) values ('testing', 'Testing') on conflict do nothing;
     insert into platform.tenants (id, name, subdomain, region, database_id, plan_key)
       select '${tenantId}', 'Test', 't${tenantId.replaceAll('-', '').slice(-14)}', region, id, 'testing'
         from platform.databases where id = 'main'`,
  );
}

/** The migrator's URL of a side, as the replay of generated migrations takes it. */
export const migratorUrl = (side: TestSide): string =>
  side.db.env.MIGRATOR_TENANT_DATABASE_URL as string;

/** The side, with the text of every statement its lanes run added to `texts`. */
export const recording = (side: CopySide, texts: string[]): CopySide => ({
  ...side,
  lanes: side.lanes.map(
    (lane): SqlRunner => ({
      query(text, params) {
        texts.push(text);
        return lane.query(text, params);
      },
    }),
  ),
});

/**
 * Resolves once every transaction that has a number now has ended, so a round names all that was
 * committed before the call. The horizon belongs to the whole cluster: another test file's open
 * transaction holds it back, so a test waits here, at most `timeoutMs`.
 */
export async function horizonPassed(lane: SqlRunner, timeoutMs = 20_000): Promise<void> {
  const [row] = await lane.query<{ next: string }>(
    'select pg_snapshot_xmax(pg_current_snapshot())::text as next',
  );
  const next = BigInt(row?.next as string);
  await pollUntil(async () => (await readHorizon(lane)) >= next, timeoutMs);
}

/** Every table a move copies, in name order. */
export const COPIED_TABLES = (Object.keys(MOVE_POLICIES) as TableName[])
  .filter((name) => MOVE_POLICIES[name]?.policy !== 'skip')
  .sort();

/**
 * Every table a move copies, in `parts` runs of names of about the same length: for cases that share
 * a whole move of every table between them, whose time grows with each table that is added.
 */
export function sharesOfTables(parts: number): TableName[][] {
  const from = (part: number): number => Math.round((part * COPIED_TABLES.length) / parts);
  const shares = Array.from({ length: parts }, (_, i) => COPIED_TABLES.slice(from(i), from(i + 1)));
  expect(shares.flat()).toEqual(COPIED_TABLES);
  expect(shares.every((tables) => tables.length > 0)).toBe(true);
  return shares;
}

/** The tables of schema `tenant` a move does not copy. */
export const SKIPPED_TENANT_TABLES = (Object.keys(MOVE_POLICIES) as TableName[]).filter(
  (name) => name.startsWith('tenant.') && MOVE_POLICIES[name]?.policy === 'skip',
);

/** Inserts one row given as JSON (`tenant-rows.ts`); a row whose key exists already stays. */
export async function insertRow(tx: SqlRunner, table: TableName, row: Row): Promise<void> {
  const into = table.split('.').map(quoteIdent).join('.');
  const columns = Object.keys(row).map(quoteIdent).join(', ');
  await tx.query(
    `insert into ${into} (${columns})
     select ${columns} from jsonb_populate_record(null::${into}, $1::text::jsonb)
     on conflict do nothing`,
    [JSON.stringify(row)],
  );
}

/** The throttle of a test: no waiting. */
export const FAST: Throttle = { rowsPerSecond: Number.POSITIVE_INFINITY };

/** A new row of a table, from `tenantRows`, without the rows it depends on. */
export function newRow(table: TableName, tenantId: string): Row {
  const factory = tenantRows[table.slice('tenant.'.length)];
  if (!factory) throw new Error(`${table} has no row in tenant-rows.ts`);
  return factory(tenantId).row;
}

/** Inserts rows of one tenant that all have the same columns, in one statement. */
export async function addRows(
  side: CopySide,
  table: TableName,
  rows: readonly Row[],
): Promise<void> {
  const [first] = rows;
  if (!first) return;
  const columns = Object.keys(first).map(quoteIdent).join(', ');
  await writeTenant(side.lanes[0] as SqlRunner, first.tenant_id as string, (tx) =>
    tx.query(
      `insert into ${table} (${columns})
       select ${columns} from jsonb_populate_recordset(null::${table}, $1::text::jsonb)`,
      [JSON.stringify(rows)],
    ),
  );
}

/**
 * Gives the tenant at least one row in every copied table, or in each of `tables` (and those these
 * depend on), from `tenantRows`, in one transaction. Called again it adds rows, except where the
 * table holds one row per tenant.
 */
export async function seedEveryTable(
  lane: SqlRunner,
  tenantId: string,
  tables: readonly TableName[] = COPIED_TABLES,
): Promise<void> {
  await writeTenant(lane, tenantId, async (tx) => {
    for (const table of tables) {
      const factory = tenantRows[table.slice('tenant.'.length)];
      if (!table.startsWith('tenant.') || !factory) {
        throw new Error(`seedEveryTable: ${table} has no row in tenant-rows.ts`);
      }
      const { row, parents = [] } = factory(tenantId);
      for (const parent of parents) await insertRow(tx, `tenant.${parent.table}`, parent.row);
      await insertRow(tx, table, row);
    }
  });
}

/**
 * The tenant's rows per table, each as one text of every column in name order (generated ones
 * too), sorted. A JSON null and an SQL null differ in it.
 */
export async function rowsByTable(
  side: CopySide,
  tenantId: string,
  tables: readonly TableName[] = COPIED_TABLES,
): Promise<Record<TableName, string[]>> {
  const found = await readTenant(side.lanes[0] as SqlRunner, tenantId, async (tx) => {
    const selects = await tx.query<{ text: string }>(
      `select format('select %L as name, row(%s)::text as row from %s where tenant_id = $1::uuid',
                     t.name, string_agg(format('%I', a.attname), ', ' order by a.attname),
                     t.name::regclass) as text
         from json_array_elements_text($1::text::json) as t(name)
         join pg_attribute a on a.attrelid = t.name::regclass and a.attnum > 0 and not a.attisdropped
        group by t.name`,
      [JSON.stringify(tables)],
    );
    return tx.query<{ name: TableName; row: string }>(
      selects.map(({ text }) => text).join(' union all '),
      [tenantId],
    );
  });
  const rows = Object.fromEntries(tables.map((name) => [name, [] as string[]]));
  for (const { name, row } of found) rows[name]?.push(row);
  for (const name of tables) rows[name]?.sort();
  return rows;
}

/** `rowsByTable` of one table. */
export const rowsOf = async (
  side: CopySide,
  tenantId: string,
  table: TableName,
): Promise<string[]> => (await rowsByTable(side, tenantId, [table]))[table] ?? [];

/** Expects the tenant's rows of a table to be the same on both sides, and answers how many. */
export async function sameRows(
  source: CopySide,
  target: CopySide,
  tenantId: string,
  table: TableName,
): Promise<number> {
  const rows = await rowsOf(source, tenantId, table);
  expect(await rowsOf(target, tenantId, table), table).toEqual(rows);
  return rows.length;
}

/** `sameRows` of every copied table at once; answers how many rows each has. */
export async function sameTenant(
  source: CopySide,
  target: CopySide,
  tenantId: string,
): Promise<Record<TableName, number>> {
  const rows = await rowsByTable(source, tenantId);
  expect(await rowsByTable(target, tenantId)).toEqual(rows);
  return Object.fromEntries(Object.entries(rows).map(([name, of]) => [name, of.length]));
}
