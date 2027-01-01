// What people using the app notice while their workspace moves (TS6DS10d; docs/design/part-30.md
// 2.22 and section 7; Q30.56, Q30.61): saving pauses for the window, the lists load again once, and
// nothing else. One move of a workspace from `main` to `b`, by the engine, in one run from its schedule
// to the switch: it is held twice, while it copies and in its window. The cases build on each other.
//
// The databases are this file's own (`main`, which is the platform too, and `b`): a move in a working
// state in the shared ones makes the owner tools of other test files refuse. The caches of the app
// follow a clock that stands still until a case moves it on, so the app that served the workspace
// before the switch still has the old database in mind right after it, however slow the machine is.
import type { ConfigObject } from '@erp/config';
import { commitChange, getTenantDb, type MoveState } from '@erp/db';
import { newId } from '@erp/db/id';
import { endReportingPools, reportingStandInEnv, withConn } from '@erp/db/testing';
import { defineJob, type JobContext, onEvent, rebuildPointers } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { TotalsResult } from '@erp/records';
import { storedRollups } from '@erp/records/rollup-maintenance';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type MoveRun, runMove } from '../../../db/src/copy/index.ts';
import { endTenantPools } from '../../../db/src/tenant-db.ts';
import { secondTenantDatabase } from '../../../db/test/copy/kit.ts';
import { SCRATCH_TIMEOUT_MS, scratchDatabases } from '../../../db/test/dated/scratch.ts';
import { rollupsOf } from '../../../records/src/store/rollup/directory.ts';
import { definition, startRollup } from '../../../records/test/rollup/support.ts';
import { accessFor } from '../../src/context.ts';
import { syncTotals } from '../../src/jobs/totals-sync.ts';
import { signInAs, type TestApp, type TestSession, testApp } from '../../src/testing.ts';
import { SIGNATURE_HEADER, signWebhookBody } from '../../src/workflows/hook-signature.ts';
import { createHook } from '../../src/workflows/hooks.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  PROBABILITY,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

const FEATURES = {
  'changes.feed': true,
  'totals.rollups': true,
  'workflows.core': true,
  'workflows.incoming': true,
};
const actor = { userId: null, staffId: null, requestId: 'app-during-move' };
/** Longer than any cache of the app. */
const LATER = 5 * 60_000;
/** Another test file's open transaction holds the horizon of the whole server back for a while. */
const HORIZON = { timeout: 60_000, interval: 50 };
const HOOK_MS = 120_000;

// ---------- the world ----------

const WORKFLOW = newId();
const STEP = newId();
const workflow = {
  id: WORKFLOW,
  kind: 'workflow',
  key: 'x_wf_incoming',
  rev: 1,
  body: {
    name: { en: 'Incoming' },
    enabled: true,
    start: STEP,
    trigger: { kind: 'webhook', inputs: [{ name: 'title', type: 'text' }] },
    runAs: { kind: 'role', roleId: ROLE_IDS.sales },
    steps: [{ id: STEP, type: 'condition', when: { formula: '1 = 1' } }],
  },
} as ConfigObject;

const scratch = scratchDatabases('erp_ts6d_appmove_');
const second = secondTenantDatabase('appmoveb');
let mainName = '';
let bName = '';
let clock = 0;
let app: TestApp;
let ws: Workspace;
let other: Workspace;
let admin: Member;
let hook: Awaited<ReturnType<typeof createHook>>;
let rollupId = '';

/** The events of new records a job has seen, with the database it worked in. */
const seen: { id: string; event: string; database: string }[] = [];
const seenOf = (id: string) => seen.filter((s) => s.id === id);
const drain = () => runJobsUntilIdle({ tenantIds: [ws.tenantId] });

beforeAll(async () => {
  const main = await scratch.createMigrated();
  mainName = main.name;
  const stub = (env: Record<string, string>) => {
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  };
  stub(main.env);
  const { b, env } = await second();
  bName = b.name;
  stub(env);
  // Each database is its own reporting copy, under a name of its own.
  for (const id of ['main', 'b']) stub(reportingStandInEnv(id, 'erp_rep_appmove'));

  ws = await crmWorkspace('standard', [workflow]);
  other = await crmWorkspace();
  admin = ws.members.admin;
  await overrideFeatures(ws.tenantId, FEATURES);
  hook = await createHook(ws.db, actor, { id: newId(), workflowId: WORKFLOW });
  app = testApp({ now: () => clock });
  resetJobs();
  onEvent(
    'record.created',
    defineJob({
      name: 'appmove.seen',
      queue: 'interactive',
      feature: 'core',
      handler: async ({ db, event }) => {
        if (!event) throw new Error('the job runs for events only');
        const { id } = event.payload as { id: string };
        seen.push({ id, event: event.id, database: await databaseOf(db) });
      },
    }),
  );

  for (const [stage, probability] of [
    ['lead', 10],
    ['lead', 20],
    ['won', 30],
    ['lost', 50],
  ] as const) {
    await create(stage, probability);
  }
  const { schema } = await accessOf(ws.db);
  const type = schema.types.find((t) => t.id === DEAL);
  if (!type) throw new Error('no deal type');
  rollupId = await startRollup(ws.db, definition(type, { dims: [STAGE], measures: [PROBABILITY] }));
  await syncUntilLive();
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  // A case that failed may have left the run waiting.
  stop.abort();
  for (const { go } of [copying, window]) go();
  await run?.catch(() => {});
  await closeJobsHarness();
  resetJobs();
  await endReportingPools();
  await endTenantPools();
}, HOOK_MS);

// ---------- requests ----------

interface Told<T> {
  status: number;
  retryAfter: string | null;
  data: T;
}
type Row = { id: string; version: number; values: Record<string, unknown> };
type Poll = { cursor: string; reset: boolean; all: boolean; types: { ids: string[] }[] };

async function told<T>(res: Response): Promise<Told<T>> {
  const text = await res.text();
  const data = (text ? (JSON.parse(text) as { json?: T }).json : undefined) as T;
  return { status: res.status, retryAfter: res.headers.get('retry-after'), data };
}
async function ask<T>(
  procedure: string,
  input?: unknown,
  { of = ws, session = admin.session }: AskOptions = {},
): Promise<Told<T>> {
  const headers = {
    origin: `https://${of.host}`,
    cookie: session.cookie,
    'content-type': 'application/json',
  };
  const url = `https://${of.host}/api/rpc/${procedure.replace('.', '/')}`;
  const body = JSON.stringify({ json: input });
  return told<T>(await app.fetch(new Request(url, { method: 'POST', headers, body })));
}
interface AskOptions {
  of?: Workspace;
  session?: TestSession;
}
async function ok<T>(...args: Parameters<typeof ask>): Promise<T> {
  const answer = await ask<T>(...args);
  expect(answer.status, `${args[0]} ${JSON.stringify(answer.data)}`).toBe(200);
  return answer.data;
}
const moving = {
  status: 503,
  retryAfter: '30',
  data: { code: 'TENANT_MOVING', data: { retryAfterSeconds: 30 } },
};

const deal = (stage: string, probability: number) => ({
  typeId: DEAL,
  values: { [NAME]: `deal ${newId()}`, [STAGE]: stage, [PROBABILITY]: probability },
});
const create = (stage: string, probability: number) =>
  ok<Row>('records.create', deal(stage, probability));
const rename = ({ id, version }: Row, name: string) => ({
  typeId: DEAL,
  id,
  expectedVersion: version,
  values: { [NAME]: name },
});
const list = () =>
  ok<{ rows: Row[] }>('records.list', { typeId: DEAL, sort: [{ field: NAME, dir: 'asc' }] });
const get = (id: string) => ok<Row>('records.get', { typeId: DEAL, id });
const poll = (cursor: string | null) => ok<Poll>('changes.since', { cursor });

const BY_STAGE = {
  typeId: DEAL,
  groupBy: { field: STAGE },
  measures: [{ fn: 'count' }, { fn: 'sum', field: PROBABILITY }],
};
const totals = () => ok<TotalsResult>('records.totals', BY_STAGE);

const incomingCall = () => {
  const body = '{"title":"from outside"}';
  const headers = { [SIGNATURE_HEADER]: signWebhookBody(hook.secret, body, new Date()) };
  const url = `https://${ws.host}/api/hooks/${hook.id}`;
  return app.fetch(new Request(url, { method: 'POST', headers, body }));
};

// ---------- what is asked beside the API ----------

const databaseOf = (db: Workspace['db']): Promise<string> =>
  db.read(async (tx) => {
    const [row] = await tx.query<{ name: string }>('select current_database() as name');
    return String(row?.name);
  });
const accessOf = (db: Workspace['db']) =>
  accessFor({
    tenantId: ws.tenantId,
    user: { id: admin.userId },
    features: ['core', ...Object.keys(FEATURES)],
    db,
    actor,
  });

/** The same totals as a report reads them, and where that read ran. */
async function report() {
  const db = getTenantDb(ws.tenantId, 'client', { copy: 'reporting' });
  const { groups } = await (await accessOf(db)).store.totals(BY_STAGE as never);
  return { groups, from: await db.read(async (tx) => tx.source), database: await databaseOf(db) };
}

/** Runs `totals.sync` until the rollup is live and nothing waits to be brought into it. */
async function syncUntilLive(): Promise<void> {
  const { tenantId, db } = ws;
  const ctx: JobContext = {
    job: 'totals.sync',
    tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db,
    actor,
    idempotencyKey: `totals.sync:${tenantId}:test`,
    commit: (change) => commitChange(db, change),
  };
  await vi.waitFor(async () => {
    await syncTotals(ctx);
    const { rollups } = await db.read((tx) => rollupsOf(tx, DEAL));
    const states = (await db.read((tx) => storedRollups(tx))).map((r) => r.state);
    expect(rollups).toMatchObject([{ pending: false, trusted: true }]);
    expect(states.filter((s) => s === 'live' || s === 'building')).toEqual(['live']);
  }, HORIZON);
}

const stateOf = async (): Promise<MoveState | undefined> => {
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query<{ state: MoveState }>('select state from platform.tenant_moves'),
  );
  return row?.state;
};

// ---------- the move ----------

/** A place where the run waits until the test lets it go on. */
function place() {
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
}
const copying = place();
const window = place();
const stop = new AbortController();
let run: Promise<MoveRun> | undefined;

/** Starts the move; the rows of the deals are copied when it waits for the first time. */
async function startMove(): Promise<void> {
  const id = newId();
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_moves
         (id, tenant_id, from_database_id, to_database_id, window_at, notice_hours, expected_minutes,
          reason)
       values ($1::uuid, $2::uuid, 'main', 'b', now() + interval '1 hour', 0, 3, 'a test')`,
      [id, ws.tenantId],
    ),
  );
  let copied = false;
  run = runMove(
    id,
    {
      now: true,
      rebuildPointers,
      signal: stop.signal,
      log: (line) => {
        copied ||= /^db\.move_table .*"table":"tenant\.records(_v2)?","rows":[1-9]/.test(line);
      },
      // It pauses after each batch.
      throttle: {
        rowsPerSecond: 1,
        maxActive: Number.POSITIVE_INFINITY,
        sleep: async () => (copied ? copying.hold() : undefined),
      },
    },
    { at: (point) => (point === 'verification' ? window.hold() : undefined) },
  );
  await arrival(copying.reached);
}

/** Waits for a place of the run; a run that ends before it says why. */
const arrival = (reached: Promise<void>): Promise<void> =>
  Promise.race([
    reached,
    (run as Promise<MoveRun>).then((ended) => {
      throw new Error(`the move ended: ${JSON.stringify(ended)}`);
    }),
  ]);

// ---------- the cases ----------

/** A cursor of a screen that was open before the move. */
let cursor = '';
/** A deal saved while the workspace was copied: its event waits for a worker. */
let late: Row;
let before: Awaited<ReturnType<typeof look>>;

/** What a member sees of the deals. */
const look = async () => {
  const { rows } = await list();
  return { rows, record: await get(late.id), groups: (await totals()).groups };
};

describe('while it copies', () => {
  beforeAll(async () => {
    cursor = (await poll(null)).cursor;
    await startMove();
  }, HOOK_MS);

  it('saving and reading work', async () => {
    late = await create('won', 40);
    const saved = await ok<Row>('records.update', rename(late, 'saved while it copies'));
    expect(await get(late.id)).toMatchObject({ values: { [NAME]: 'saved while it copies' } });
    expect((await list()).rows).toHaveLength(5);
    expect(saved.version).toBe(late.version + 1);
    late = saved;
    expect((await incomingCall()).status).toBe(202);
    expect(await stateOf()).toBe('copying');
    expect(await databaseOf(ws.db)).toBe(mainName);
  });
});

describe('in the window', () => {
  let reportBefore: Awaited<ReturnType<typeof report>>;
  beforeAll(async () => {
    await syncUntilLive();
    before = await look();
    reportBefore = await report();
    copying.go();
    await arrival(window.reached);
  }, HOOK_MS);

  it('a save answers TENANT_MOVING with Retry-After', async () => {
    expect(await ask('records.create', deal('lead', 60))).toMatchObject(moving);
    expect(await ask('records.update', rename(late, 'not now'))).toMatchObject(moving);
    expect(await stateOf()).toBe('verifying');
  });

  it('a list, a record, totals, a report and the notice answer', async () => {
    expect(await look()).toEqual(before);
    expect((await totals()).computedAt).toBeDefined();
    expect(await report()).toEqual(reportBefore);
    expect(reportBefore).toEqual({ groups: before.groups, from: 'reporting', database: mainName });
    expect(await ok('hosting.notice')).toEqual({
      windowAt: expect.any(String),
      expectedMinutes: 3,
      state: 'verifying',
    });
  });

  it('a member signs in', async () => {
    const { viewer } = ws.members;
    const session = await signInAs(viewer.email, ws.host, app);
    expect(session.cookie).not.toBe(viewer.session.cookie);
    expect(await ok('records.get', { typeId: DEAL, id: late.id }, { session })).not.toBeNull();
  });

  it('an incoming call of another system gets 503, so its sender tries again', async () => {
    expect(await told(await incomingCall())).toMatchObject(moving);
  });

  it('another workspace saves', async () => {
    const options = { of: other, session: other.members.admin.session };
    const saved = await ok<Row>('records.create', deal('lead', 10), options);
    expect(await ok('records.get', { typeId: DEAL, id: saved.id }, options)).toMatchObject({
      id: saved.id,
    });
  });
});

describe('after the switch', () => {
  beforeAll(async () => {
    expect(seen).toEqual([]);
    window.go();
    expect(await run).toMatchObject({ state: 'switched', next: null, error: null, refusals: [] });
  }, HOOK_MS);

  it('the old cursor answers reset, once, and the next poll works', async () => {
    const reset = await poll(cursor);
    expect(reset).toMatchObject({ reset: true, all: false, types: [] });
    // The app has forgotten the old database by now.
    clock += LATER;
    const next = await poll(reset.cursor);
    expect(next).toMatchObject({ reset: false, all: false });
    cursor = next.cursor;
  });

  it('the same list gives the same rows, and the totals are the same, computed live', async () => {
    expect(await look()).toEqual(before);
    expect(await totals()).not.toHaveProperty('computedAt');
    // The definition came along with the epoch of before, and none of its data.
    const [copied] = await ws.db.read((tx) => storedRollups(tx));
    expect(copied).toMatchObject({ id: rollupId, state: 'live', epoch: 1 });
    const kept = await ws.db.read((tx) =>
      tx.query('select 1 from tenant.totals_rollup_rows where tenant_id = $1::uuid', [ws.tenantId]),
    );
    expect(kept).toEqual([]);
  });

  it('a report gives the same totals, from the copy of the new database', async () => {
    expect(await report()).toEqual({ groups: before.groups, from: 'reporting', database: bName });
  });

  it('the session is still signed in, and nothing is announced any more', async () => {
    expect(await ok('me.get')).toMatchObject({ user: { id: admin.userId } });
    expect(await ok('hosting.notice')).toBeNull();
  });

  it('saving works, in the new database', async () => {
    late = await ok<Row>('records.update', rename(late, 'saved after the move'));
    expect(await get(late.id)).toMatchObject({ values: { [NAME]: 'saved after the move' } });
    expect((await incomingCall()).status).toBe(202);
    expect(await databaseOf(ws.db)).toBe(bName);
  });

  it('an event written before the window has run once', async () => {
    const ran = await drain();
    expect(seenOf(late.id)).toMatchObject([{ database: bName }]);
    // The queues of both databases had it: the second run found it done.
    const [{ event } = { event: '' }] = seenOf(late.id);
    const outcomes = ran.filter((r) => r.ref === event).map((r) => r.outcome);
    expect(outcomes.sort()).toEqual(['done', 'skipped']);
    await drain();
    expect(seenOf(late.id)).toHaveLength(1);
  });

  describe('once the feed is past the save and totals.sync has run', () => {
    let next: Poll;
    beforeAll(async () => {
      await vi.waitFor(async () => {
        next = await poll(cursor);
        expect(next.types).not.toEqual([]);
      }, HORIZON);
      await syncUntilLive();
    }, HOOK_MS);

    it('the next poll names what was saved', () => {
      expect(next).toMatchObject({ reset: false, all: false, types: [{ ids: [late.id] }] });
    });

    it('the totals are the same and come from the stored ones', async () => {
      const { computedAt, groups } = await totals();
      expect(computedAt).toBeDefined();
      expect(groups).toEqual(before.groups);
      const live = (await ws.db.read((tx) => storedRollups(tx))).filter((r) => r.state === 'live');
      expect(live).toMatchObject([{ epoch: 2 }]);
      expect(live[0]?.id).not.toBe(rollupId);
    });
  });
});
