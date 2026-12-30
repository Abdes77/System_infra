// K1, a tenant that moves to another database (TS6DS12; the attack cases of docs/design/part-30.md
// 5.4). The cases of the copy engine itself, by SQL, are in packages/db/test/copy; here the same
// attacks run through real procedures of `testApp()` and the app's own roles, on real moves. Each title
// starts `hosting: move <n>.` with the number of the case in 5.4; case 7 is `hosting.notice: …` and
// case 9 `tenant job hostingNoticeSweep: …`. Case 10 is the staff matrix's (packages/server-admin).
//
// A is moved. The canaries never are: B lives in the source `main`, C in the target `b`, each with a
// row in every table of schema `tenant`, and B with a generated table too. The databases are this
// file's own: a move in a working state in the shared ones makes the tools of other test files refuse.
//
// A goes there and back in one story, and the cases build on each other: a first move is held in its
// window (3, 4) and given up (6), a second one switches (1, 5) and is cleaned up (6), a third brings A
// back (6). The caches of the app follow a clock that stands still, so an app that served A before a
// switch still has the old database in mind after it.
import './faults.ts';
import { isDeepStrictEqual } from 'node:util';
import { commitChange, type OutboxHandler, processOutbox, type Row } from '@erp/db';
import { newId } from '@erp/db/id';
import { reportingStandInEnv, withConn } from '@erp/db/testing';
import { rebuildPointers } from '@erp/jobs';
import { closeJobsHarness } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  abortMove,
  type CopySide,
  emptyTenant,
  type MoveRun,
  MoveSafetyError,
  type OpenCopySide,
  openCopySide,
  readHosting,
  runMove,
  type TableName,
  writeTenant,
} from '../../../db/src/copy/index.ts';
import { ABORT } from '../../../db/src/copy/rows.ts';
import { tenantSums } from '../../../db/src/copy/verify.ts';
import type { MovePoint } from '../../../db/src/copy/window.ts';
import type { Env } from '../../../db/src/env.ts';
import { applyGeneratedMigrations } from '../../../db/src/generated/apply.ts';
import { fieldColumn, type TypeTablePlan } from '../../../db/src/generated/plan.ts';
import {
  databaseIdOf,
  endReportingPools,
  endTenantPools,
  tenantDbFor,
} from '../../../db/src/tenant-db.ts';
import {
  addRows,
  COPIED_TABLES,
  newRow,
  rowsByTable,
  rowsOf,
  SKIPPED_TENANT_TABLES,
  secondTenantDatabase,
  seedEveryTable,
} from '../../../db/test/copy/kit.ts';
import {
  SCRATCH_TIMEOUT_MS,
  type ScratchDb,
  scratchDatabases,
} from '../../../db/test/dated/scratch.ts';
import { seedPlanned } from '../../../db/test/generated/support.ts';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { setMockFixtures } from '../../src/adapters/model.ts';
import { outboxHandlers } from '../../src/cron.ts';
import { rowsCache, setSourceRows } from '../../src/datasources/index.ts';
import {
  HOSTING_MOVE_SCHEDULED,
  hostingNoticeMemory,
  hostingNoticeSweepJob,
} from '../../src/hosting/notice-sweep.ts';
import { forgetNetworkPolicy } from '../../src/network-policy.ts';
import { type TestApp, testApp } from '../../src/testing.ts';
import { type OutsideServer, startServer } from '../datasources/support.ts';
import { sourceObject, sourceWorkspace } from '../datasources/workspace.ts';
import { crmWorkspace, DEAL, NAME, STAGE, type Workspace } from '../procedures/support.ts';
import { allProcedures, type ContractProcedure, seedPlan } from '../request-path/support.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);

type Db = 'main' | 'b';
const HOOK_MS = 120_000;
const HOUR = 60 * 60_000;
const actor = { userId: null, staffId: null, requestId: 'k1-hosting-move' };
/** Every table of schema `tenant` that is there for every tenant. */
const TABLES: readonly TableName[] = [...COPIED_TABLES, ...SKIPPED_TENANT_TABLES];

// ---------- the world ----------

const scratch = scratchDatabases('erp_ts6d_isomove_');
const second = secondTenantDatabase('isomoveb');
const files = {} as Record<Db, ScratchDb>;
const sides = {} as Record<Db, OpenCopySide>;
const env = (): Env => process.env as Env;

/** Two data sources of A: the rows of the first are kept in memory, those of the second are not. */
const KEPT = newId();
const UNKEPT = newId();
let out: OutsideServer;
let a: Workspace;
let b: Workspace;
let c: Workspace;
/** The app that serves all of them, its clock standing still. */
let app: TestApp;
let clock = 0;
/** The generated table of B in `main`. */
let tableOfB: TableName = 'tenant.none';

const onPlatform = <T extends Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> => withConn('migrator', 'platform', (q) => q.query<T>(text, params));
const setRoute = (tenantId: string, to: Db) =>
  onPlatform('update platform.tenants set database_id = $2 where id = $1::uuid', [tenantId, to]);

beforeAll(async () => {
  const stub = (vars: Record<string, string>) => {
    for (const [name, value] of Object.entries(vars)) vi.stubEnv(name, value);
  };
  files.main = await scratch.createMigrated();
  stub(files.main.env);
  const made = await second();
  files.b = made.b;
  stub(made.env);
  for (const id of ['main', 'b']) stub(reportingStandInEnv(id, 'erp_rep_isomove'));
  vi.stubEnv('ANTHROPIC_API_KEY', '');
  // The way back asks for a worker in `main`, as the way there does in `b`.
  files.main.psql(
    `insert into jobs.workers (id, kind, queues, started_at, seen_at)
       values ('${newId()}', 'worker', '{}', now(), now())`,
  );
  sides.main = await openCopySide('main', env());
  sides.b = await openCopySide('b', env());

  setMockFixtures([]);
  setSourceRows(rowsCache());
  out = await startServer();
  out.json({ items: [{ number: 'A-1' }] });
  const source = await sourceWorkspace([
    sourceObject(KEPT, { cacheSeconds: 3_600 }),
    sourceObject(UNKEPT, { cacheSeconds: 0 }),
  ]);
  a = source.ws;
  await source.connect();
  b = await crmWorkspace();
  // New tenants go to `b` for a moment: C is made there as any other.
  await onPlatform(`update platform.databases set accepts_new = (id = 'b')`);
  c = await crmWorkspace();
  await onPlatform('update platform.databases set accepts_new = true');
  // The helper that made C notes the layout of its records in `main` whatever the tenant's database.
  await writeTenant(laneOf(sides.main), c.tenantId, (tx) =>
    tx.query('delete from tenant.storage_state where tenant_id = $1::uuid', [c.tenantId]),
  );
  // Its account at the payment provider, so that a call that ends its use has something to change.
  await onPlatform(
    `insert into platform.payment_accounts (account_id, tenant_id, provider, state, checked_at)
     values ('acct_k1move', $1::uuid, 'stripe', 'ready', now())`,
    [a.tenantId],
  );
  // Every feature a procedure names, and no limit that would turn one away.
  const plan = await seedPlan([...new Set(allProcedures.map((p) => p.meta.feature))]);
  await onPlatform('update platform.tenants set plan_key = $1', [plan]);
  app = testApp({ now: () => clock });

  // A tenant with a row in a table that no move copies is not moved: its records are being copied.
  await seedEveryTable(laneOf(sides.main), a.tenantId);
  await seedEveryTable(laneOf(sides.main), b.tenantId, TABLES);
  await seedEveryTable(laneOf(sides.b), c.tenantId, TABLES);
  // Among the rows is a list of networks. It holds from now on, not from whenever a cache ends.
  for (const { tenantId } of [a, b, c]) forgetNetworkPolicy(tenantId);
  tableOfB = await generatedTable(b.tenantId);
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  // A case that failed may have left a run waiting.
  stop.abort();
  window.go();
  await first?.catch(() => {});
  await out?.close();
  await Promise.all(Object.values(sides).map((side) => side.close()));
  await closeJobsHarness();
  await endReportingPools();
  await endTenantPools();
}, HOOK_MS);

function laneOf({ lanes: [lane] }: CopySide) {
  if (!lane) throw new Error('the side has no lane');
  return lane;
}

/** A table of its own for a record type of the tenant in `main`, with three rows. */
async function generatedTable(tenantId: string): Promise<TableName> {
  const plan: TypeTablePlan = {
    v: 1,
    typeId: newId(),
    columns: [{ fieldId: newId(), kind: 'numeric', text: false, indexed: false }],
  };
  const table: TableName = `tenant.${await seedPlanned(tenantId, plan, 'tenant', env())}`;
  const made = await applyGeneratedMigrations({
    env: env(),
    tenantIds: [tenantId],
    log: () => {},
    retryPauseMs: 50,
  });
  expect(made.failed).toEqual([]);
  await addRows(
    sides.main,
    table,
    [1, 2, 3].map((value) => ({
      ...newRow('tenant.records_v2', tenantId),
      type_id: plan.typeId,
      ...Object.fromEntries(plan.columns.map((column) => [fieldColumn(column.fieldId), value])),
    })),
  );
  // With what the server knows of it now, reading all of such a small table is the cheapest way.
  files.main.psql(`analyze ${table}`);
  return table;
}

// ---------- what a tenant has in a database ----------

/** Everything of the tenant there: each row of every table, and its hosting row. */
async function holds(db: Db, tenantId: string, tables: readonly TableName[] = TABLES) {
  return {
    rows: await rowsByTable(sides[db], tenantId, tables),
    hosting: await readHosting(laneOf(sides[db]), tenantId),
  };
}
type Held = Awaited<ReturnType<typeof holds>>;
const countOf = ({ rows }: Held): number => Object.values(rows).flat().length;
/** The tables with a row of the tenant there. */
const tablesOf = ({ rows }: Held): string[] =>
  Object.entries(rows).flatMap(([name, of]) => (of.length > 0 ? [name] : []));

/**
 * What must not change of the canaries: every row of B and C, with the generated table of B, and
 * that neither has anything in the other database. The two databases are read at once.
 */
async function canaries() {
  const [inMain, inB] = await Promise.all(
    [
      { db: 'main', own: b.tenantId, tables: [...TABLES, tableOfB], other: c.tenantId },
      { db: 'b', own: c.tenantId, tables: TABLES, other: b.tenantId },
    ].map(async ({ db, own, tables, other }) => ({
      held: await holds(db as Db, own, tables),
      sums: await tenantSums(sides[db as Db], own),
      other: tablesOf(await holds(db as Db, other)),
    })),
  );
  if (!inMain || !inB) throw new Error('two databases were read');
  return {
    b: inMain.held,
    bSums: inMain.sums,
    bElsewhere: inB.other,
    c: inB.held,
    cSums: inB.sums,
    cElsewhere: inMain.other,
  };
}

/** One statement as the superuser, who sees the rows of every tenant. */
const listed = <T>(db: Db, sql: string): T[] => JSON.parse(files[db].psql(sql) || '[]') as T[];
/** The tenants that have a record in the database. */
const tenantsIn = (db: Db): string[] =>
  listed(
    db,
    `select json_agg(distinct tenant_id order by tenant_id) from (
       select tenant_id from tenant.records union all select tenant_id from tenant.records_v2) r`,
  );
/** How many rows of a table of `main` anybody read while `fn` ran, by the server's own count. */
async function rowsReadOf(table: TableName, fn: () => Promise<void>): Promise<number> {
  const count = async (): Promise<number> => {
    // What this file's own lane has read so far is counted before, not during, `fn`.
    await laneOf(sides.main).query('select pg_stat_force_next_flush()');
    return Number(
      files.main.psql(
        `select seq_tup_read + coalesce(idx_tup_fetch, 0) from pg_stat_user_tables
          where relid = '${table}'::regclass`,
      ),
    );
  };
  const backends = (): string[] =>
    files.main
      .psql(
        `select pid from pg_stat_activity
          where datname = current_database() and usename = 'erp_migrator'`,
      )
      .split('\n');
  const mine = new Set(backends());
  const before = await count();
  await fn();
  // The connections of a run have ended; each hands in its count as it goes.
  await vi.waitFor(() => expect(backends().filter((pid) => !mine.has(pid))).toEqual([]), 3_000);
  return (await count()) - before;
}
type Notice = { tenantId: string; payload: Record<string, unknown> };
const noticesIn = (db: Db): Notice[] =>
  listed(
    db,
    `select json_agg(json_build_object('tenantId', tenant_id, 'payload', payload) order by tenant_id)
       from (select tenant_id, topic, payload from tenant.outbox
             union all select tenant_id, topic, payload from tenant.outbox_v2) o
      where topic = '${HOSTING_MOVE_SCHEDULED}'`,
  );
const auditsIn = (db: Db): Notice[] =>
  listed(
    db,
    `select json_agg(json_build_object('tenantId', tenant_id, 'payload', detail) order by tenant_id)
       from (select tenant_id, action, detail from tenant.audit_log
             union all select tenant_id, action, detail from tenant.audit_log_v2) l
      where action = '${HOSTING_MOVE_SCHEDULED}'`,
  );

// ---------- the roles of the app in a database ----------

/**
 * Runs `fn` as another process of the app would: what this process remembers of a tenant's route it
 * keeps by the address of the platform database, and each `name` has an address of its own.
 */
async function asProcess(name: string, fn: () => Promise<void>): Promise<void> {
  const urls = Object.entries(files.main.env).filter(([url]) => url.includes('_PLATFORM_'));
  for (const [url, value] of urls) vi.stubEnv(url, `${value}?application_name=k1-${name}`);
  try {
    await fn();
  } finally {
    for (const [url, value] of urls) vi.stubEnv(url, value);
  }
}

type Role = 'client' | 'admin';
interface Access {
  read: string;
  write: string;
}
const NOT_HOSTED = 'TENANT_NOT_HOSTED';
const MOVED = 'TENANT_MOVED';

const either = (going: Promise<string>): Promise<string> =>
  going.catch((error: { code?: string; message?: string }) =>
    error.code === 'P0001' ? String(error.message) : String(error.code ?? error.message),
  );
/** Where the role reads and writes A by the route it has: the database's name, or the refusal. */
async function accessOf(role: Role): Promise<Access> {
  const db = tenantDbFor(a.tenantId, role);
  const name = 'select current_database() as name';
  return {
    read: await either(db.read(async (tx) => String((await tx.query(name))[0]?.name))),
    write: await either(
      commitChange(db, {
        actor,
        action: 'test.k1_move',
        object: { kind: 'test', id: a.tenantId },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => String((await tx.query(name))[0]?.name),
        audit: () => ({}),
        events: () => [{ topic: 'test.k1_move', payload: {} }],
      }),
    ),
  };
}
/** What `hosting.enter`, the first statement of every transaction, says to the role about A there. */
const entering = (db: Db, role: Role): Promise<Access> =>
  withConn(role, db === 'main' ? 'tenant' : 'tenant:b', async (q) => {
    const enter = (write: boolean) =>
      either(
        q
          .query('select hosting.enter($1::uuid, $2::text, $3::boolean)', [a.tenantId, db, write])
          .then(() => 'entered'),
      );
    return { read: await enter(false), write: await enter(true) };
  });

// ---------- requests ----------

interface Answer {
  status: number;
  code: string | undefined;
  retryAfter: string | null;
  text: string;
  data: unknown;
}
interface AskOptions {
  on?: TestApp;
  query?: string;
  headers?: Record<string, string>;
}

/** An address of the network that every tenant's list of `tenant-rows.ts` allows. */
const ALLOWED_ADDRESS = '203.0.113.7';
/** A request of the workspace's admin: a call of a procedure, or (`GET …`) of a route. */
async function ask(
  ws: Workspace,
  what: string,
  input: unknown = {},
  { on = app, query = '', headers = {} }: AskOptions = {},
): Promise<Answer> {
  const [path, init] = what.startsWith('GET ')
    ? [what.slice(4), {}]
    : [
        `/api/rpc/${what.replaceAll('.', '/')}${query}`,
        { method: 'POST', body: JSON.stringify({ json: input }) },
      ];
  const res = await on.fetch(
    new Request(`https://${ws.host}${path}`, {
      ...init,
      headers: {
        origin: `https://${ws.host}`,
        cookie: ws.members.admin.session.cookie,
        'content-type': 'application/json',
        'x-forwarded-for': ALLOWED_ADDRESS,
        ...headers,
      },
    }),
  );
  const text = await res.text();
  let data: unknown;
  try {
    data = (JSON.parse(text) as { json?: unknown }).json;
  } catch {
    // A file, or an answer without a body.
  }
  const code = res.status >= 300 ? (data as { code?: string } | undefined)?.code : undefined;
  return { status: res.status, code, retryAfter: res.headers.get('retry-after'), text, data };
}
const told = (what: string, { status, code, retryAfter }: Answer) => ({
  what,
  status,
  code,
  retryAfter,
});
const moving = (what: string) => ({
  what,
  status: 503,
  code: 'TENANT_MOVING',
  retryAfter: '30',
});

const newDeal = (name = `deal ${newId()}`) => ({
  typeId: DEAL,
  values: { [NAME]: name, [STAGE]: 'lead' },
});
async function createDeal(ws: Workspace, on = app): Promise<string> {
  const made = await ask(ws, 'records.create', newDeal(), { on });
  expect(made.status, made.text).toBe(200);
  return (made.data as { id: string }).id;
}

/** The inputs of the procedures that refuse `{}` before they reach the database (hosting.test.ts). */
const INPUTS: Record<string, unknown> = { 'changes.since': { cursor: null } };
/** The refusals a procedure gives before it writes anything (input, grant, a missing row). */
const REFUSED_BEFORE_WRITE = new Set(['BAD_REQUEST', 'VALIDATION', 'FORBIDDEN', 'NOT_FOUND']);
/** Every procedure a tenant's host serves, in slices, one case each, as in hosting.test.ts. */
const SERVED = allProcedures.filter((p) => p.meta.scope !== 'app');
const isRead = (p: ContractProcedure): boolean => p.meta.effect === 'read';
const SLICE = 64;
const SLICES = Array.from({ length: Math.ceil(SERVED.length / SLICE) }, (_, n) => ({
  part: n + 1,
  procedures: SERVED.slice(n * SLICE, (n + 1) * SLICE),
}));

/** Calls each procedure once, at most eight at a time; none is turned away by a limit. */
async function askEach(ws: Workspace, list: readonly ContractProcedure[]): Promise<Answer[]> {
  const answers: Answer[] = [];
  for (let i = 0; i < list.length; i += 8) {
    const some = list.slice(i, i + 8);
    answers.push(...(await Promise.all(some.map((p) => ask(ws, p.name, INPUTS[p.name])))));
  }
  for (const [i, { status }] of answers.entries()) expect(status, list[i]?.name).not.toBe(429);
  return answers;
}

// ---------- moves ----------

/** A place where the first run waits until the test lets it go on. */
const window = (() => {
  let arrive = (): void => {};
  let go = (): void => {};
  const reached = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  const left = new Promise<void>((resolve) => {
    go = resolve;
  });
  const hold = (): Promise<void> => {
    arrive();
    return left;
  };
  return { reached, go, hold };
})();
const stop = new AbortController();
let first: Promise<MoveRun> | undefined;

/** The row of a move, as staff schedule it. */
async function plantMove(
  tenantId: string,
  from: string,
  to: string,
  { windowIn = HOUR, noticeHours = 0 } = {},
): Promise<{ id: string; windowAt: Date }> {
  const id = newId();
  const windowAt = new Date(Date.now() + windowIn);
  await onPlatform(
    `insert into platform.tenant_moves
       (id, tenant_id, from_database_id, to_database_id, window_at, notice_hours, expected_minutes,
        reason)
     values ($1::uuid, $2::uuid, $3, $4, $5::timestamptz, $6::int, 3, 'a test')`,
    [id, tenantId, from, to, windowAt.toISOString(), noticeHours],
  );
  return { id, windowAt };
}

const deps = () => ({
  now: true,
  rebuildPointers,
  signal: stop.signal,
  log: () => {},
  throttle: { rowsPerSecond: Number.POSITIVE_INFINITY, maxActive: Number.POSITIVE_INFINITY },
});
/** One run of the runner, from where the move is until something stops it. */
const run = (moveId: string, at?: (point: MovePoint) => Promise<void> | undefined) =>
  runMove(moveId, deps(), at ? { at } : {});

// ---------- the first move: its window, and giving it up ----------

describe('hosting: move, while the workspace is read-only', () => {
  let moveId = '';
  /** What each read answered while A was served as usual. */
  let served: Map<string, number>;
  let before: Awaited<ReturnType<typeof canaries>>;
  let dealOfA: { id: string; version: number };
  let conversationId = '';

  beforeAll(async () => {
    const id = await createDeal(a);
    dealOfA = (await ask(a, 'records.get', { typeId: DEAL, id })).data as typeof dealOfA;
    expect((await ask(a, 'dataSources.rows', { dataSourceId: KEPT })).status).toBe(200);
    const talk = await ask(a, 'ai.converse', {
      conversationId: null,
      messageId: newId(),
      text: 'Hello',
    });
    expect(talk.status, talk.text).toBe(200);
    conversationId = (talk.data as { conversationId: string }).conversationId;
    const reads = SERVED.filter(isRead);
    const answers = await askEach(a, reads);
    served = new Map(reads.map((p, i) => [p.name, answers[i]?.status as number]));
    before = await canaries();
    moveId = (await plantMove(a.tenantId, 'main', 'b')).id;
    first = run(moveId, (point) => (point === 'verification' ? window.hold() : undefined));
    await Promise.race([
      window.reached,
      first.then((ended) => {
        throw new Error(`the move ended: ${JSON.stringify(ended)}`);
      }),
    ]);
  }, HOOK_MS);

  it.each(SLICES)(
    'hosting: move 3. in read_only every procedure of A that writes is refused, and every read answers as before (part $part)',
    async ({ procedures }) => {
      const was = await holds('main', a.tenantId);
      expect(was.hosting?.state).toBe('read_only');
      const answers = await askEach(a, procedures);
      const wrong: unknown[] = [];
      for (const [i, { name, meta }] of procedures.entries()) {
        const answer = answers[i] as Answer;
        for (const id of [b.tenantId, c.tenantId]) {
          if (answer.text.includes(id)) wrong.push(`${name} names ${id}`);
        }
        const refused = REFUSED_BEFORE_WRITE.has(answer.code ?? '');
        const right =
          meta.effect === 'read'
            ? answer.status === served.get(name)
            : refused || isDeepStrictEqual(told(name, answer), moving(name));
        if (!right) wrong.push({ ...told(name, answer), before: served.get(name) });
      }
      expect(wrong).toEqual([]);
      expect(await holds('main', a.tenantId)).toEqual(was);
    },
  );

  it('hosting: move 3. in read_only real changes of A are refused, its reads answer, and B saves in the same database', async () => {
    const was = await holds('main', a.tenantId);
    const { id, version } = dealOfA;
    const changes: [string, unknown][] = [
      ['records.create', newDeal()],
      [
        'records.update',
        { typeId: DEAL, id, expectedVersion: version, values: { [NAME]: 'not now' } },
      ],
      ['notifications.prefsSet', {}],
      ['payments.account.disconnect', {}],
    ];
    for (const [what, input] of changes) {
      expect(told(what, await ask(a, what, input))).toEqual(moving(what));
    }
    expect((await ask(a, 'records.get', { typeId: DEAL, id })).data).toEqual(dealOfA);
    const list = await ask(a, 'records.list', { typeId: DEAL });
    expect(list.status, list.text).toBe(200);
    expect(list.text).toContain(id);
    expect(await holds('main', a.tenantId)).toEqual(was);

    const saved = await createDeal(b);
    const read = await ask(b, 'records.get', { typeId: DEAL, id: saved });
    expect(read.data).toMatchObject({ id: saved });
    const { version: of } = read.data as { version: number };
    const renamed = await ask(b, 'records.update', {
      typeId: DEAL,
      id: saved,
      expectedVersion: of,
      values: { [NAME]: 'B saves' },
    });
    expect(renamed.status, renamed.text).toBe(200);
    expect((await ask(b, 'notifications.prefsSet', {})).status).toBe(200);
  });

  it('hosting: move 3. in read_only the reads of A that also write answer as decided: refused with nothing done outside, or answered with nothing written', async () => {
    const was = await holds('main', a.tenantId);
    const question = (text: string) => ({ conversationId: null, messageId: newId(), text });
    const asked = out.requests.length;
    const audit = 'GET /api/audit/export?from=2026-01-01&to=2026-12-31';
    for (const [what, input] of [
      ['records.exportCsv', { typeId: DEAL }],
      [audit, undefined],
      ['dataSources.rows', { dataSourceId: UNKEPT }],
      ['ai.converse', question('And now?')],
    ] as const) {
      expect(told(what, await ask(a, what, input))).toEqual(moving(what));
    }
    const kept = await ask(a, 'dataSources.rows', { dataSourceId: KEPT });
    expect(kept.data).toMatchObject({ rows: [['A-1']], cached: true });
    const talk = await ask(a, 'ai.conversationGet', { id: conversationId });
    expect(talk.data).toMatchObject({ closed: false });
    const talks = await ask(a, 'ai.conversationList', {});
    expect(talks.text).toContain(conversationId);
    const answered = await ask(a, 'ai.ask', { messages: [{ role: 'user', content: 'Hello' }] });
    expect(answered.status, answered.text).toBe(200);
    expect(out.requests).toHaveLength(asked);
    expect(await holds('main', a.tenantId)).toEqual(was);
  });

  it('hosting: move 4. before the switch an app that a forged route sends to the target is refused there, as client and as admin, reading and writing', async () => {
    const [here, there] = [await holds('main', a.tenantId), await holds('b', a.tenantId)];
    // The copy is whole: only its hosting row keeps the app out.
    expect(there.hosting?.state).toBe('incoming');
    expect(tablesOf(there)).toEqual(expect.arrayContaining(['tenant.records_v2']));
    await setRoute(a.tenantId, 'b');
    try {
      await asProcess('forged', async () => {
        const fresh = testApp({ now: () => 0 });
        for (const [what, input] of [
          ['records.list', { typeId: DEAL }],
          ['records.get', { typeId: DEAL, id: dealOfA.id }],
          ['records.create', newDeal()],
          ['notifications.prefsSet', {}],
        ] as const) {
          expect(told(what, await ask(a, what, input, { on: fresh }))).toEqual(moving(what));
        }
        for (const role of ['client', 'admin'] as const) {
          expect(await databaseIdOf(a.tenantId, role), role).toBe('b');
          expect(await accessOf(role)).toEqual({ read: NOT_HOSTED, write: NOT_HOSTED });
        }
      });
    } finally {
      await setRoute(a.tenantId, 'main');
    }
    for (const role of ['client', 'admin'] as const) {
      expect(await entering('b', role), role).toEqual({ read: NOT_HOSTED, write: NOT_HOSTED });
    }
    expect(await holds('b', a.tenantId)).toEqual(there);
    expect(await holds('main', a.tenantId)).toEqual(here);
  });

  describe('given up', () => {
    beforeAll(async () => {
      expect(countOf(await holds('b', a.tenantId))).toBeGreaterThan(0);
      const aborting = abortMove(moveId, deps());
      // The run goes on only once it can see that the move is given up: else it would switch.
      await vi.waitFor(async () => {
        const [move] = await onPlatform<{ asked: boolean }>(
          `select cursor ? '${ABORT}' as asked from platform.tenant_moves where id = $1::uuid`,
          [moveId],
        );
        expect(move?.asked).toBe(true);
      }, 10_000);
      window.go();
      expect(await aborting).toMatchObject({ state: 'aborted', next: null, error: null });
      await first;
    }, HOOK_MS);

    it('hosting: move 6. after an abort no row of A is in the target, C is untouched, and A saves in the source', async () => {
      const left = await holds('b', a.tenantId);
      expect(tablesOf(left)).toEqual([]);
      expect(left.hosting).toBeNull();
      const now = await canaries();
      expect(now.c).toEqual(before.c);
      expect(now.cSums).toEqual(before.cSums);
      expect([now.bElsewhere, now.cElsewhere]).toEqual([[], []]);
      expect((await readHosting(laneOf(sides.main), a.tenantId))?.state).toBe('active');
      const saved = await createDeal(a);
      expect((await ask(a, 'records.get', { typeId: DEAL, id: saved })).data).toMatchObject({
        id: saved,
      });
    });
  });
});

// ---------- a forged batch ----------

describe('hosting: move, a forged batch', () => {
  /** One batch of the move of A, in replica mode, as the engine writes it. */
  const writeBatch = (db: Db, table: TableName, rows: readonly Row[]) =>
    writeTenant(laneOf(sides[db]), a.tenantId, (tx) => {
      const columns = Object.keys(rows[0] as Row).join(', ');
      return tx.query(
        `insert into ${table} (${columns})
         select ${columns} from jsonb_populate_recordset(null::${table}, $1::text::jsonb)`,
        [JSON.stringify(rows)],
      );
    });

  it('hosting: move 2. a batch of A with one row of B is refused with 42501 in every table, in the target and in the source, and nothing is written', async () => {
    const before = await canaries();
    const ofA = await holds('main', a.tenantId);
    // Whether the row of B is the first of the batch or comes after one that is A's own.
    for (const [db, forge] of [
      ['main', (own: Row, foreign: Row) => [foreign, own]],
      ['b', (own: Row, foreign: Row) => [own, foreign]],
    ] as const) {
      const codes: Record<string, unknown> = {};
      for (const table of COPIED_TABLES) {
        const batch = forge(newRow(table, a.tenantId), newRow(table, b.tenantId));
        codes[table] = await writeBatch(db, table, batch).then(
          () => 'written',
          (error: { code?: unknown }) => error.code,
        );
      }
      expect(Object.entries(codes).filter(([, code]) => code !== '42501')).toEqual([]);
    }
    expect(await canaries()).toEqual(before);
    expect(await holds('main', a.tenantId)).toEqual(ofA);
    expect(tablesOf(await holds('b', a.tenantId))).toEqual([]);
    // The same batch without the row of B is taken, so it is that row that is refused.
    await writeBatch('b', 'tenant.user_roles', [newRow('tenant.user_roles', a.tenantId)]);
    expect(await rowsOf(sides.b, a.tenantId, 'tenant.user_roles')).toHaveLength(1);
    await writeTenant(laneOf(sides.b), a.tenantId, (tx) =>
      tx.query('delete from tenant.user_roles where tenant_id = $1::uuid', [a.tenantId]),
    );
  });
});

// ---------- the second move: the switch and the cleaning ----------

describe('hosting: move, after the switch', () => {
  let moveId = '';
  let before: Awaited<ReturnType<typeof canaries>>;
  let ofA: Held;
  /** An app of a process that learns the route before the switch and hears nothing of it. */
  let old: TestApp;
  /** How many rows of the generated table of B were read during the move and during its cleaning. */
  let readOfB = 0;

  beforeAll(async () => {
    before = await canaries();
    moveId = (await plantMove(a.tenantId, 'main', 'b')).id;
    ofA = await holds('main', a.tenantId);
    readOfB = await rowsReadOf(tableOfB, async () => {
      const ended = await run(moveId, (point) => (point === 'route' ? learnRoute() : undefined));
      expect(ended).toMatchObject({ state: 'switched', next: null, error: null });
    });
  }, HOOK_MS);

  /** The other process asks right before the route changes, so what it remembers is still young. */
  const learnRoute = () =>
    asProcess('old', async () => {
      old = testApp({ now: () => 0 });
      expect((await ask(a, 'me.get', {}, { on: old })).status).toBe(200);
      for (const role of ['client', 'admin'] as const) {
        expect((await accessOf(role)).read).toBe(files.main.name);
      }
    });

  it('hosting: move 1. B and C have the same rows, counts and sums per table as before, and nothing in the other database', async () => {
    // Each has a row in every table, so a table that was read or written wrongly shows.
    expect(tablesOf(before.b)).toHaveLength(TABLES.length + 1);
    expect(tablesOf(before.c)).toHaveLength(TABLES.length);
    expect(before.bSums[tableOfB]).toMatchObject({ rows: 3 });
    expect(readOfB).toBe(0);
    const now = await canaries();
    expect([now.bElsewhere, now.cElsewhere]).toEqual([[], []]);
    expect(now).toEqual(before);
    // It is a real move that left them alone: A is in the target, whole, and nobody else came along.
    const moved = await holds('b', a.tenantId, COPIED_TABLES);
    const changed = COPIED_TABLES.filter((t) => !isDeepStrictEqual(moved.rows[t], ofA.rows[t]));
    // The switch counts the epoch on, and notes that it wrote the queue again.
    expect(
      changed.filter((t) => !/^tenant\.(change_feed_epoch|(audit_log|outbox)(_v2)?)$/.test(t)),
    ).toEqual([]);
    for (const table of changed.filter((t) => t !== 'tenant.change_feed_epoch')) {
      expect(moved.rows[table]).toEqual(expect.arrayContaining(ofA.rows[table] as string[]));
    }
    expect(tenantsIn('b')).toEqual([a.tenantId, c.tenantId].sort());
  });

  it('hosting: move 5. client and admin are refused for A in the source, reading and writing, and a process with the old route reaches the target by itself', async () => {
    const left = await holds('main', a.tenantId);
    expect(left.hosting).toEqual({ state: 'moved', movedTo: 'b' });
    for (const role of ['client', 'admin'] as const) {
      expect(await entering('main', role), role).toEqual({ read: MOVED, write: MOVED });
    }
    let saved = '';
    await asProcess('old', async () => {
      for (const role of ['client', 'admin'] as const) {
        // It still has the source in mind; the refusal there sends it on.
        expect(await databaseIdOf(a.tenantId, role), role).toBe('main');
        expect(await accessOf(role), role).toEqual({ read: files.b.name, write: files.b.name });
      }
      saved = await createDeal(a, old);
      const read = await ask(a, 'records.get', { typeId: DEAL, id: saved }, { on: old });
      expect(read.data).toMatchObject({ id: saved });
    });
    expect(JSON.stringify(await rowsOf(sides.b, a.tenantId, 'tenant.records_v2'))).toContain(saved);
    expect(await holds('main', a.tenantId)).toEqual(left);
  });

  describe('cleaned up', () => {
    let live: Held;
    let read = -1;
    beforeAll(async () => {
      live = await holds('b', a.tenantId);
      expect(countOf(await holds('main', a.tenantId))).toBeGreaterThan(0);
      await onPlatform(
        'update platform.tenant_moves set cleanup_after = now() where id = $1::uuid',
        [moveId],
      );
      read = await rowsReadOf(tableOfB, async () => {
        expect(await run(moveId)).toMatchObject({ state: 'done', next: null, error: null });
      });
    }, HOOK_MS);

    it('hosting: move 6. the cleaning removes A from the source only and keeps its moved row; the live copy, B and C stay, and no row of the generated table of B is read', async () => {
      const left = await holds('main', a.tenantId);
      expect(tablesOf(left)).toEqual([]);
      expect(left.hosting).toEqual({ state: 'moved', movedTo: 'b' });
      expect(read).toBe(0);
      // A connection of its own that reads the three rows is counted, so 0 says something.
      const counted = await rowsReadOf(tableOfB, () =>
        withConn('migrator', 'tenant', async (q) => {
          await q.query("select set_config('app.tenant_id', $1, false)", [b.tenantId]);
          expect(await q.query(`select * from ${tableOfB}`)).toHaveLength(3);
        }),
      );
      expect(counted).toBe(3);
      expect(await holds('b', a.tenantId)).toEqual(live);
      expect(await canaries()).toEqual(before);
    });
  });

  describe('moved back', () => {
    beforeAll(async () => {
      const back = await plantMove(a.tenantId, 'b', 'main');
      expect(await run(back.id)).toMatchObject({ state: 'switched', next: null, error: null });
    }, HOOK_MS);

    it('hosting: move 6. once A has moved back, emptying the source of the first move deletes nothing and throws', async () => {
      const live = await holds('main', a.tenantId);
      expect(countOf(live)).toBeGreaterThan(0);
      for (const expected of ['moved', 'incoming'] as const) {
        const emptied = emptyTenant({
          databaseId: 'main',
          tenantId: a.tenantId,
          expect: expected,
          env: env(),
        });
        await expect(emptied).rejects.toBeInstanceOf(MoveSafetyError);
        await expect(emptied).rejects.toMatchObject({ code: 'lives_here' });
      }
      // Neither does the runner of that move, called again.
      expect(await run(moveId)).toMatchObject({ state: 'done', next: null });
      expect(await holds('main', a.tenantId)).toEqual(live);
      expect(await canaries()).toEqual(before);
      // Once the app has forgotten the database of before, A is served where it lives.
      clock += HOUR;
      expect((await ask(a, 'records.list', { typeId: DEAL })).status).toBe(200);
    });
  });
});

// ---------- the announcement ----------

describe('hosting: move, the announcement', () => {
  const started = Date.now();
  /** The open move of each, with a window of its own. */
  const moves = {} as Record<'a' | 'b' | 'c', { id: string; windowAt: Date }>;
  /** A tenant of a region that another deployment serves, with a due move and no address. */
  let far: { tenantId: string; moveId: string };

  beforeAll(async () => {
    // The move back has ended: a tenant has one open move at most.
    await onPlatform(`update platform.tenant_moves set state = 'done' where state = 'switched'`);
    const hours = { noticeHours: 48 };
    moves.a = await plantMove(a.tenantId, 'main', 'b', { windowIn: 20 * HOUR, ...hours });
    moves.b = await plantMove(b.tenantId, 'main', 'b', { windowIn: 21 * HOUR, ...hours });
    moves.c = await plantMove(c.tenantId, 'b', 'main', { windowIn: 22 * HOUR, ...hours });
    const tenantId = newId();
    await onPlatform(`insert into platform.databases (id, region) values ('na1', 'na')`);
    await onPlatform(
      `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
       select $1::uuid, 'Far', 'k1movefar', 'active', 'na', 'na1', plan_key
         from platform.tenants where id = $2::uuid`,
      [tenantId, a.tenantId],
    );
    // The nearest window of all.
    far = { tenantId, moveId: (await plantMove(tenantId, 'na1', 'main', { ...hours })).id };
  });

  it("hosting.notice: answers the move of the caller's tenant; the ids of another tenant beside the call change nothing", async () => {
    const own = (of: 'a' | 'b' | 'c') => ({
      windowAt: moves[of].windowAt.toISOString(),
      expectedMinutes: 3,
      state: 'scheduled',
    });
    expect((await ask(a, 'hosting.notice', undefined)).data).toEqual(own('a'));
    expect((await ask(b, 'hosting.notice', undefined)).data).toEqual(own('b'));
    expect((await ask(c, 'hosting.notice', undefined)).data).toEqual(own('c'));
    for (const [other, move] of [
      [b, moves.b],
      [c, moves.c],
    ] as const) {
      const { tenantId, host } = other;
      const beside = { tenantId, tenant_id: tenantId, id: move.id, moveId: move.id, host };
      for (const [input, options] of [
        [beside, {}],
        [undefined, { query: `?${new URLSearchParams(beside)}` }],
        [undefined, { headers: { 'x-tenant-id': tenantId, 'x-forwarded-host': host } }],
      ] as const) {
        const answer = await ask(a, 'hosting.notice', input, options);
        expect(answer.data, answer.text).toEqual(own('a'));
      }
      // Nor does the session of A on the host of the other tenant.
      const crossed = await ask(
        { ...other, members: a.members } as Workspace,
        'hosting.notice',
        undefined,
      );
      expect(crossed.status).toBeGreaterThanOrEqual(400);
      expect(crossed.text).not.toContain(move.windowAt.toISOString());
    }
  });

  it("tenant job hostingNoticeSweep: writes each notice into its own move's tenant and into no other, and passes a tenant of another region by without a word", async () => {
    const lines: string[] = [];
    await hostingNoticeSweepJob({
      memory: hostingNoticeMemory(),
      log: (line) => void lines.push(line),
    }).run(b.tenantId, { remainingMs: () => 50_000, expired: () => false });
    expect(lines).toEqual([]);
    const notice = (of: 'a' | 'b' | 'c', { tenantId }: Workspace) => ({
      tenantId,
      payload: {
        moveId: moves[of].id,
        windowAt: moves[of].windowAt.toISOString(),
        expectedMinutes: 3,
      },
    });
    const byTenant = (x: { tenantId: string }, y: { tenantId: string }) =>
      x.tenantId < y.tenantId ? -1 : 1;
    // Every event and every audit row of a notice there is, whoever's it is.
    for (const what of [noticesIn, auditsIn]) {
      expect(what('main')).toEqual([notice('a', a), notice('b', b)].sort(byTenant));
      expect(what('b')).toEqual([notice('c', c)]);
    }
    const marked = await onPlatform<{ id: string; sent: boolean }>(
      `select id::text as id, notice_sent_at is not null as sent from platform.tenant_moves
        where id = any($1::uuid[])`,
      [[moves.a.id, moves.b.id, moves.c.id, far.moveId]],
    );
    expect(Object.fromEntries(marked.map(({ id, sent }) => [id, sent]))).toEqual({
      [moves.a.id]: true,
      [moves.b.id]: true,
      [moves.c.id]: true,
      [far.moveId]: false,
    });
  });

  it('hosting: move 8. tenant job on.hosting.move_scheduled: the mail goes to the admins of A and names the window of A only, while B and C have moves of their own', async () => {
    const topic = HOSTING_MOVE_SCHEDULED;
    const handlers = { [topic]: outboxHandlers[topic] as OutboxHandler };
    const done = await processOutbox({ handlers, tenantId: a.tenantId });
    expect(done.failed).toBe(0);
    const saysAt = ({ windowAt }: { windowAt: Date }) =>
      `${windowAt.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
    const about = async (address: string) =>
      (await readFakeInboxSince(address, started)).filter(({ text }) => text.includes('read-only'));
    const [mail, ...more] = await about(a.members.admin.email);
    expect(more).toEqual([]);
    const all = `${mail?.subject}\n${mail?.html}\n${mail?.text}`;
    expect(mail?.subject).toContain(saysAt(moves.a));
    for (const [other, move] of [
      [b, moves.b],
      [c, moves.c],
    ] as const) {
      expect(all).not.toContain(saysAt(move));
      expect(all).not.toContain(other.host);
      expect(all).not.toContain(other.tenantId);
      expect(all).not.toContain(move.id);
      for (const { email } of [...Object.values(other.members), other.mover]) {
        expect(await about(email), email).toEqual([]);
      }
    }
    for (const member of ['sales', 'viewer', 'limited'] as const) {
      expect(await about(a.members[member].email), member).toEqual([]);
    }
  });
});
