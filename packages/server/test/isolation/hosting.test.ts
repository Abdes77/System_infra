// K1, the hosting check and the registry through the client API (TS6AS10; the attack cases of
// docs/design/part-30.md 5.1). The SQL-level cases live in packages/db/test/hosting (enter,
// transaction, retry), packages/db/test/registry (functions, seal, no-leak, placement) and
// packages/db/test/migrate/identity.test.ts; this file attacks through real procedures of
// `testApp()` and, as the suite's attacker does (client-functions.test.ts), through SQL run as
// `erp_client`. Each title starts `hosting: <n>.` with the number of the case in 5.1.
//
// Two light tenants of this file's own (`seedTenant`, `signInAs`), never the shared world of
// world.ts: A is attacked, B is the other tenant whose data must never appear. The hosting rows
// of A and B are set with `hosting.set_state` as the migrator, for these two tenants only, and put
// back to `active` after every case; the one registry row of case 7 is retired (it takes no
// tenant and is not listed) and removed after the case. Case 2 routes A to a scratch copy of the
// run's template whose own id is another one, through the environment of this worker only, and
// drops the copy afterwards. `hosting.settings` of the shared databases is never touched.
import './faults.ts';
import { AUDIT_LOG_SOURCE, DatabaseMismatchError, OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { type SqlRunner, tenantDatabases, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { endTenantPools } from '../../../db/src/tenant-db.ts';
import {
  createScratch,
  dropScratch,
  mainTenantAt,
  SCRATCH_TIMEOUT_MS,
} from '../../../db/test/registry/scratch.ts';
import {
  seedTenant,
  signInAs,
  type TestApp,
  type TestSession,
  testApp,
} from '../../src/testing.ts';
import {
  allProcedures,
  type ContractProcedure,
  seedPlan,
  unique,
} from '../request-path/support.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);

type State = 'active' | 'read_only' | 'incoming' | 'moved' | 'restored';

interface Side {
  tenantId: string;
  host: string;
  userId: string;
  session: TestSession;
  /** The id of the one notification of the tenant's owner: a row only this tenant may see. */
  notification: string;
}

/** Where a `moved` tenant went (a database id no registry row has). */
const ELSEWHERE = 'elsewhere';

/**
 * The procedures a tenant's host serves: every procedure of the tenant contract but the two
 * kinds of `app` scope, which answer only on the app host and never reach a tenant's database.
 */
const TENANT_PROCEDURES = allProcedures.filter((p) => p.meta.scope !== 'app');
/**
 * The same procedures in slices, one test case each: the contract grows with every track, and one
 * case over all of it came near the runner's time limit. Together the slices are the whole list
 * (checked below), so every case still attacks every procedure.
 */
const SLICE = 64;
const SLICES = Array.from({ length: Math.ceil(TENANT_PROCEDURES.length / SLICE) }, (_, n) => ({
  part: `${n + 1}`,
  procedures: TENANT_PROCEDURES.slice(n * SLICE, (n + 1) * SLICE),
}));
const isRead = (p: ContractProcedure): boolean => p.meta.effect === 'read';
/** Every feature key a procedure names: the plan of A and B has them all. */
const FEATURES = [...new Set(allProcedures.map((p) => p.meta.feature))];
/** The refusals a procedure gives before it writes anything (input, grant, a missing row). */
const REFUSED_BEFORE_WRITE = new Set(['BAD_REQUEST', 'VALIDATION', 'FORBIDDEN', 'NOT_FOUND']);

let a: Side;
let b: Side;
const app: TestApp = testApp();

interface Answer {
  status: number;
  code: string | undefined;
  retryAfter: string | null;
  text: string;
}

async function call(
  side: Side,
  procedure: string,
  input: unknown = {},
  on: TestApp = app,
): Promise<Answer> {
  const res = await on.fetch(
    new Request(`https://${side.host}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: `https://${side.host}`,
        cookie: side.session.cookie,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  let code: string | undefined;
  if (res.status >= 300 && text) {
    code = (JSON.parse(text) as { json?: { code?: string } }).json?.code;
  }
  return { status: res.status, code, retryAfter: res.headers.get('retry-after'), text };
}

/**
 * The inputs of the procedures that refuse `{}` before they reach the tenant's database: a poll of
 * the change feed loads the member's access only once its input is valid (`meta.access: 'lazy'`).
 */
const INPUTS: Record<string, unknown> = { 'changes.since': { cursor: null } };

/** Calls every procedure of `list` once as `side`, at most eight at a time; in order. */
async function callEach(side: Side, list: readonly ContractProcedure[]): Promise<Answer[]> {
  const answers: Answer[] = [];
  for (let i = 0; i < list.length; i += 8) {
    const some = list.slice(i, i + 8);
    answers.push(...(await Promise.all(some.map((p) => call(side, p.name, INPUTS[p.name])))));
  }
  // Eight at a time must never be turned away by a limit (`RATE_LIMITED`, `TENANT_BUSY`): a 429
  // would stand in for what the procedure itself answers, in the baseline and in the case alike.
  for (const [i, answer] of answers.entries()) {
    expect({ procedure: list[i]?.name, status: answer.status }).not.toEqual({
      procedure: list[i]?.name,
      status: 429,
    });
  }
  return answers;
}

/** Runs `fn` as `role` on the shared tenant database with the tenant set; rolled back. */
async function inTenant<T>(
  role: 'migrator' | 'client',
  tenantId: string,
  fn: (c: SqlRunner) => Promise<T>,
): Promise<T> {
  return withConn(role, 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query("select set_config('app.tenant_id', $1, true)", [tenantId]);
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });
}

/** Sets (null: removes) the hosting row of one tenant, as the move tools do. */
async function setState(tenantId: string, state: State | null): Promise<void> {
  await withConn('migrator', 'tenant', (c) =>
    c.query('select hosting.set_state($1::uuid, $2::text, $3::text)', [
      tenantId,
      state,
      state === 'moved' ? ELSEWHERE : null,
    ]),
  );
}

/** The hosting row of one tenant (state, moved_to, changed_at), or null. */
async function rowOf(tenantId: string): Promise<Record<string, unknown> | null> {
  const [row] = await inTenant('migrator', tenantId, (c) =>
    c.query(
      `select state, moved_to, changed_at::text as changed_at
         from hosting.tenants where tenant_id = $1::uuid`,
      [tenantId],
    ),
  );
  return row ?? null;
}

/**
 * What a tenant has written: its audit rows and outbox entries (in the old and the dated tables,
 * whichever the flag of part 11 names) and unread notifications.
 */
async function writtenBy(tenantId: string): Promise<Record<string, string>> {
  const [row] = await inTenant('migrator', tenantId, (c) =>
    c.query(
      `select (select count(*) from ${AUDIT_LOG_SOURCE} l where l.tenant_id = $1::uuid)::text as audit,
              (select count(*) from ${OUTBOX_SOURCE} o where o.tenant_id = $1::uuid)::text as outbox,
              (select count(*) from tenant.notifications
                where tenant_id = $1::uuid and read_at is null)::text as unread`,
      [tenantId],
    ),
  );
  return row as Record<string, string>;
}

/** Every string of B that must never reach an answer to A. */
const traces = (side: Side): string[] => [side.tenantId, side.host, side.userId, side.notification];

function expectNothingOf(side: Side, answers: Answer[]): void {
  for (const answer of answers) {
    for (const trace of traces(side)) expect(answer.text).not.toContain(trace);
  }
}

function expectMoving(answer: Answer, procedure: string): void {
  expect({ procedure, status: answer.status, code: answer.code, retry: answer.retryAfter }).toEqual(
    { procedure, status: 503, code: 'TENANT_MOVING', retry: '30' },
  );
}

async function seedSide(plan: string): Promise<Side> {
  const email = `${unique('hosting')}@example.test`;
  const tenant = await seedTenant({ subdomain: unique('hs'), plan, users: [email] });
  const session = await signInAs(email, tenant.host);
  const notification = newId();
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query("select set_config('app.tenant_id', $1, true)", [tenant.tenantId]);
    await c.query(
      `insert into tenant.notifications (tenant_id, id, user_id, kind)
       values ($1::uuid, $2::uuid, $3::uuid, 'system.test')`,
      [tenant.tenantId, notification, session.userId],
    );
    await c.query('commit');
  });
  return {
    tenantId: tenant.tenantId,
    host: tenant.host,
    userId: session.userId,
    session,
    notification,
  };
}

beforeAll(async () => {
  const plan = await seedPlan(FEATURES);
  [a, b] = await Promise.all([seedSide(plan), seedSide(plan)]);
}, 60_000);

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await setState(a.tenantId, 'active');
  await setState(b.tenantId, 'active');
});

describe('hosting: the hosting check through the client API (design part 30, 5.1)', () => {
  it('the slices of the cases below are every procedure of the tenant contract, each once', () => {
    expect(SLICES.flatMap((s) => s.procedures.map((p) => p.name))).toEqual(
      allProcedures.filter((p) => p.meta.scope !== 'app').map((p) => p.name),
    );
    expect(TENANT_PROCEDURES.length).toBeGreaterThan(0);
  });

  it.each(SLICES)(
    'hosting: 1. a moved tenant is refused for every read and write procedure (TENANT_MOVING, 503), and nothing of tenant B is in any answer (part $part)',
    async ({ procedures }) => {
      // Served, each sees its own notification and not the other's.
      const ownA = await call(a, 'notifications.list');
      expect(ownA.status, ownA.text).toBe(200);
      expect(ownA.text).toContain(a.notification);
      expectNothingOf(b, [ownA]);
      const ownB = await call(b, 'notifications.list');
      expect(ownB.text).toContain(b.notification);
      expectNothingOf(a, [ownB]);

      await setState(a.tenantId, 'moved');
      const before = await writtenBy(a.tenantId);
      const bRow = await rowOf(b.tenantId);
      const answers = await callEach(a, procedures);
      for (const [i, p] of procedures.entries()) expectMoving(answers[i] as Answer, p.name);
      // A real read and a real write with a valid input.
      answers.push(await call(a, 'notifications.list'));
      answers.push(await call(a, 'notifications.markRead', { all: true, read: true }));
      for (const answer of answers.slice(-2)) expectMoving(answer, 'notifications');
      expectNothingOf(b, answers);
      expectNothingOf(a, answers.slice(procedures.length));
      expect(await writtenBy(a.tenantId)).toEqual(before);
      expect(await rowOf(a.tenantId)).toMatchObject({ state: 'moved', moved_to: ELSEWHERE });

      // B is served as before and its row is untouched.
      const still = await call(b, 'notifications.list');
      expect(still.status).toBe(200);
      expect(still.text).toContain(b.notification);
      expectNothingOf(a, [still]);
      expect(await rowOf(b.tenantId)).toEqual(bRow);
    },
  );

  it.each(
    (['incoming', 'restored'] as const).flatMap((state) => SLICES.map((s) => ({ state, ...s }))),
  )(
    'hosting: 3. $state refuses every procedure of the tenant and writes nothing (part $part)',
    async ({ state, procedures }) => {
      await setState(a.tenantId, state);
      const before = await writtenBy(a.tenantId);
      const answers = await callEach(a, procedures);
      for (const [i, p] of procedures.entries()) expectMoving(answers[i] as Answer, p.name);
      expectNothingOf(b, answers);
      expect(await writtenBy(a.tenantId)).toEqual(before);
      expect(await rowOf(a.tenantId)).toMatchObject({ state, moved_to: null });
      // The refusal is the row's: once active, the same tenant is served.
      await setState(a.tenantId, 'active');
      expect((await call(a, 'me.get')).status).toBe(200);
    },
  );

  it.each(SLICES)(
    'hosting: 4. read_only refuses every change procedure and serves every read procedure as an active tenant is served (part $part)',
    async ({ procedures }) => {
      // What each read answers while A is active (inputs are `{}`: a read may refuse its input).
      const reads = procedures.filter(isRead);
      const whenActive = await callEach(a, reads);
      const served = new Map(reads.map((p, i) => [p.name, whenActive[i]?.status]));
      await setState(a.tenantId, 'read_only');
      const before = await writtenBy(a.tenantId);
      const answers = await callEach(a, procedures);
      for (const [i, p] of procedures.entries()) {
        const answer = answers[i] as Answer;
        expectNothingOf(b, [answer]);
        if (isRead(p)) {
          expect({ procedure: p.name, status: answer.status }).toEqual({
            procedure: p.name,
            status: served.get(p.name),
          });
          expect(answer.code).not.toBe('TENANT_MOVING');
          continue;
        }
        // A change either reaches its write and is refused there, or is refused before it.
        expect(answer.status, `${p.name}: ${answer.text}`).toBeGreaterThanOrEqual(400);
        if (answer.code === 'TENANT_MOVING') {
          expectMoving(answer, p.name);
        } else {
          expect(REFUSED_BEFORE_WRITE.has(answer.code ?? ''), `${p.name}: ${answer.text}`).toBe(
            true,
          );
        }
      }
      expect(await writtenBy(a.tenantId)).toEqual(before);
      expect(await rowOf(a.tenantId)).toMatchObject({ state: 'read_only' });
    },
  );

  it('hosting: 4. read_only refuses a change with a valid input at its write, serves the change feed, and the same changes are written once active', async () => {
    await setState(a.tenantId, 'read_only');
    const before = await writtenBy(a.tenantId);
    const [feed] = await callEach(
      a,
      TENANT_PROCEDURES.filter((p) => p.name === 'changes.since'),
    );
    expect(feed?.status).toBe(200);
    expectMoving(await call(a, 'notifications.prefsSet', {}), 'notifications.prefsSet');
    const markRead = await call(a, 'notifications.markRead', { all: true, read: true });
    expectMoving(markRead, 'notifications.markRead');
    expect(await writtenBy(a.tenantId)).toEqual(before);
    expect(await rowOf(a.tenantId)).toMatchObject({ state: 'read_only' });

    // The refusals are the row's: once active, the same changes are written.
    await setState(a.tenantId, 'active');
    expect((await call(a, 'notifications.prefsSet', {})).status).toBe(200);
    expect((await call(a, 'notifications.markRead', { all: true, read: true })).status).toBe(200);
    expect((await writtenBy(a.tenantId)).unread).toBe('0');
  });

  it('hosting: 5. no read procedure inserts a row for a tenant without one; the first change inserts active', async () => {
    await setState(a.tenantId, null);
    const reads = TENANT_PROCEDURES.filter(isRead);
    const answers = await callEach(a, reads);
    for (const [i, p] of reads.entries()) {
      const answer = answers[i] as Answer;
      expect(answer.code, p.name).not.toBe('TENANT_MOVING');
      expectNothingOf(b, [answer]);
    }
    expect(await rowOf(a.tenantId)).toBeNull();
    const bRow = await rowOf(b.tenantId);

    expect((await call(a, 'notifications.prefsSet', {})).status).toBe(200);
    expect(await rowOf(a.tenantId)).toMatchObject({ state: 'active', moved_to: null });
    // Over an existing row nothing is inserted or changed, for A or for B.
    const aRow = await rowOf(a.tenantId);
    expect((await call(a, 'notifications.prefsSet', {})).status).toBe(200);
    expect(await rowOf(a.tenantId)).toEqual(aRow);
    expect(await rowOf(b.tenantId)).toEqual(bRow);
  });
});

/** One statement in a rolled-back transaction: 'ok' or the SQLSTATE (P0001: the message). */
async function attempt(c: SqlRunner, text: string, params: unknown[] = []): Promise<string> {
  await c.query('begin');
  try {
    await c.query(text, params);
    return 'ok';
  } catch (error) {
    const e = error as { code?: string; message?: string };
    return e.code === 'P0001' ? String(e.message) : String(e.code ?? error);
  } finally {
    await c.query('rollback');
  }
}

describe('hosting: what SQL as an app role reaches of the hosting check and the registry', () => {
  it('hosting: 6. erp_client and erp_admin get 42501 on every verb of hosting.tenants and hosting.settings and on hosting.set_state, in every tenant database', async () => {
    const statements = [
      'select * from hosting.tenants',
      `insert into hosting.tenants (tenant_id, state) values ('${b.tenantId}', 'active')`,
      `update hosting.tenants set state = 'moved', moved_to = 'x' where tenant_id = '${b.tenantId}'`,
      `delete from hosting.tenants where tenant_id = '${b.tenantId}'`,
      'select * from hosting.settings',
      `insert into hosting.settings (key, value) values ('database_id', 'x')`,
      `update hosting.settings set value = 'x'`,
      'delete from hosting.settings',
      `select hosting.set_state('${b.tenantId}'::uuid, 'moved', 'x')`,
      `select hosting.set_state('${b.tenantId}'::uuid, null, null)`,
    ];
    const bRow = await rowOf(b.tenantId);
    for (const db of tenantDatabases()) {
      for (const role of ['client', 'admin'] as const) {
        const got = await withConn(role, db.target, async (c) => {
          const out: Record<string, string> = {};
          for (const text of statements) out[text] = await attempt(c, text);
          return out;
        });
        expect({ db: db.id, role, got }).toEqual({
          db: db.id,
          role,
          got: Object.fromEntries(statements.map((s) => [s, '42501'])),
        });
      }
    }
    expect(await rowOf(b.tenantId)).toEqual(bRow);
  });

  it("hosting: 6. hosting.enter called with tenant B's id from A's session changes nothing B can see", async () => {
    const enter = (tenant: string, databaseId: string, write: boolean) =>
      inTenant('client', a.tenantId, (c) =>
        attempt(c, 'select hosting.enter($1::uuid, $2::text, $3::boolean)', [
          tenant,
          databaseId,
          write,
        ]),
      );
    // B without a row: a read inserts none; a write with a wrong database id is refused first.
    await setState(b.tenantId, null);
    expect(await enter(b.tenantId, 'main', false)).toBe('ok');
    expect(await rowOf(b.tenantId)).toBeNull();
    expect(await enter(b.tenantId, ELSEWHERE, true)).toBe('DATABASE_MISMATCH');
    expect(await enter(b.tenantId, ELSEWHERE, false)).toBe('DATABASE_MISMATCH');
    expect(await rowOf(b.tenantId)).toBeNull();
    // Committed, not only rolled back: as erp_client in autocommit, the same.
    await withConn('client', 'tenant', (c) =>
      c.query('select hosting.enter($1::uuid, $2::text, false)', [b.tenantId, 'main']),
    );
    expect(await rowOf(b.tenantId)).toBeNull();
    // B with a row of each refusing state: no call of A's changes it, whatever the flag.
    const refusals: Record<string, string> = {
      read_only: 'TENANT_MOVING',
      incoming: 'TENANT_NOT_HOSTED',
      moved: 'TENANT_MOVED',
      restored: 'TENANT_NOT_HOSTED',
    };
    for (const state of ['read_only', 'incoming', 'moved', 'restored'] as const) {
      await setState(b.tenantId, state);
      const row = await rowOf(b.tenantId);
      expect(await enter(b.tenantId, 'main', true)).toBe(refusals[state]);
      expect(await enter(b.tenantId, ELSEWHERE, true)).toBe('DATABASE_MISMATCH');
      expect(await rowOf(b.tenantId)).toEqual(row);
    }
    // B as it was: served.
    await setState(b.tenantId, 'active');
    expect((await call(b, 'notifications.list')).status).toBe(200);
  });

  it('hosting: 7. database_endpoint gives erp_client its own row only and erp_admin its own; neither reads platform.database_credentials', async () => {
    // A retired database of this case with a sealed row of each role, written as erp_migrator
    // and removed at the end (a retired row takes no tenant and is not listed).
    const db = `hs${newId().replaceAll('-', '').slice(-16)}`;
    const sealed = {
      client: `v1.hs.client.${newId()}`,
      admin: `v1.hs.admin.${newId()}`,
      migrator: `v1.hs.migrator.${newId()}`,
    };
    await withConn('migrator', 'platform', async (c) => {
      await c.query(
        "insert into platform.databases (id, region, state, accepts_new) values ($1, 'eu', 'retired', false)",
        [db],
      );
      await c.query(
        `insert into platform.database_credentials (database_id, role, sealed, key_id)
         values ($1, 'client', $2, 'hs'), ($1, 'admin', $3, 'hs'), ($1, 'migrator', $4, 'hs')`,
        [db, sealed.client, sealed.admin, sealed.migrator],
      );
    });
    try {
      const statements = [
        'select * from platform.database_credentials',
        `insert into platform.database_credentials (database_id, role, sealed, key_id)
         values ('${db}', 'client', 'x', 'k1')`,
        `update platform.database_credentials set sealed = 'x' where database_id = '${db}'`,
        `delete from platform.database_credentials where database_id = '${db}'`,
      ];
      for (const role of ['client', 'admin'] as const) {
        const got = await withConn(role, 'platform', async (c) => {
          const [own] = await c.query<{ sealed: string | null }>(
            'select platform_api.database_endpoint($1::text) as sealed',
            [db],
          );
          const [other] = await c.query<{ sealed: string | null }>(
            'select platform_api.database_endpoint($1::text) as sealed',
            [`${db}x`],
          );
          const refused: Record<string, string> = {};
          for (const text of statements) refused[text] = await attempt(c, text);
          return { own: own?.sealed, other: other?.sealed, refused };
        });
        expect(got).toEqual({
          own: sealed[role],
          other: null,
          refused: Object.fromEntries(statements.map((s) => [s, '42501'])),
        });
      }
      // The rows are as written.
      const rows = await withConn('migrator', 'platform', (c) =>
        c.query(
          'select role, sealed from platform.database_credentials where database_id = $1 order by role',
          [db],
        ),
      );
      expect(rows).toEqual([
        { role: 'admin', sealed: sealed.admin },
        { role: 'client', sealed: sealed.client },
        { role: 'migrator', sealed: sealed.migrator },
      ]);
    } finally {
      await withConn('migrator', 'platform', async (c) => {
        await c.query('delete from platform.database_credentials where database_id = $1', [db]);
        await c.query('delete from platform.databases where id = $1', [db]);
      });
    }
  });
});

describe('hosting: a route to a database that is not the one it names', () => {
  /** A copy of the run's template whose own id is `ELSEWHERE`, not `main`. */
  let scratch = '';
  /** Routes `main` of the app roles and the migrator to the copy, in this worker only. */
  const routeToScratch = () => {
    for (const [name, value] of Object.entries(mainTenantAt(scratch))) vi.stubEnv(name, value);
  };

  beforeAll(async () => {
    scratch = await createScratch('erp_ts6a_isolation_');
    routeToScratch();
    try {
      await withConn('migrator', 'tenant', (c) =>
        c.query(
          `insert into hosting.settings (key, value) values ('database_id', $1)
           on conflict (key) do update set value = excluded.value`,
          [ELSEWHERE],
        ),
      );
    } finally {
      vi.unstubAllEnvs();
    }
  }, SCRATCH_TIMEOUT_MS);

  afterAll(async () => {
    vi.unstubAllEnvs();
    await endTenantPools();
    dropScratch(scratch);
  }, SCRATCH_TIMEOUT_MS);

  it("hosting: 2. a routed id that is not the database's own answers the internal error, reported, logs db.mismatch with ids only and writes nothing", async () => {
    const reported: unknown[] = [];
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const mine = testApp({ reportError: (error) => void reported.push(error) });
    // The URL of `main` points at the other database (a wrong URL in the registry).
    routeToScratch();

    const answers: Answer[] = [];
    for (const [procedure, input] of [
      ['notifications.list', {}],
      ['notifications.markRead', { all: true, read: true }],
      ['notifications.prefsSet', {}],
    ] as const) {
      log.mockClear();
      const answer = await call(a, procedure, input, mine);
      expect({ procedure, status: answer.status, retry: answer.retryAfter }).toEqual({
        procedure,
        status: 500,
        retry: null,
      });
      const lines = log.mock.calls.map((c) => c.join(' ')).filter((l) => l.startsWith('db.'));
      expect(lines).toEqual([`db.mismatch {"routed":"main","own":"${ELSEWHERE}"}`]);
      answers.push(answer);
    }
    expect(reported).toHaveLength(3);
    for (const error of reported) expect(error).toBeInstanceOf(DatabaseMismatchError);
    for (const answer of answers) {
      expect(answer.text).not.toMatch(/postgres(ql)?:\/\//);
      expect(answer.text).not.toContain(scratch);
      expect(answer.text).not.toContain(ELSEWHERE);
      expectNothingOf(a, [answer]);
      expectNothingOf(b, [answer]);
    }

    // Nothing was written in the database the route reached wrongly: no hosting row, no audit.
    const [own] = await withConn('migrator', 'tenant', (c) =>
      c.query(
        "select current_database() as db, value from hosting.settings where key = 'database_id'",
      ),
    );
    expect(own).toEqual({ db: scratch, value: ELSEWHERE });
    const [counts] = await inTenant('migrator', a.tenantId, (c) =>
      c.query(
        `select (select count(*) from hosting.tenants)::int as hosting,
                (select count(*) from ${AUDIT_LOG_SOURCE} l where l.tenant_id = $1::uuid)::int as audit,
                (select count(*) from ${OUTBOX_SOURCE} o where o.tenant_id = $1::uuid)::int as outbox`,
        [a.tenantId],
      ),
    );
    expect(counts).toEqual({ hosting: 0, audit: 0, outbox: 0 });

    // The right route serves A again.
    vi.unstubAllEnvs();
    const back = await call(a, 'notifications.list', {}, mine);
    expect(back.status, back.text).toBe(200);
    expect(back.text).toContain(a.notification);
  });
});
