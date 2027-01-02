// What `tenantRestore.preview`, `start` and `cancel` leave over because a request opens no tenant database
// (T12HS09b): the entry a run begins with in its tenant's log and the rest of a cancel, here in a database that
// only `erp_ops` reaches. A pass writes each once, under the lease or the mark of the run, and the request answers
// what came of it as if it had written the entry itself. What a run does then is not run here:
// `procedures.test.ts` and `state-b.test.ts` have whole restores.
import { OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { on } from '../../../db/test/ops-role/support.ts';
import { setRestoreRuntime, TENANT_RESTORE_JOB } from '../../src/jobs/tenant-restore.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { procedures } from '../../src/procedures/index.ts';
import { advanceRun, enterRun, requestRun } from '../../src/restore/engine.ts';
import { type RestoreSource, RestoreSourceError } from '../../src/restore/source.ts';
import { startStaffTaskLoop } from '../../src/staff-tasks/index.ts';
import { passHere, startPassesBy } from '../../src/staff-tasks/start.ts';
import { gate, lines, makeTasks, type Tasks, type Told, WORLD_MS } from '../staff-tasks/tasks.ts';

const CASE_MS = 60_000;
/** How long a request waits for its pass at most. */
const WAIT_MS = 8_000;
const REASON = 'The import of Tuesday went wrong';
let t: Tasks;
let owner = '';
let call: ReturnType<Tasks['app']>;
let said: () => string;
/** The runs whose snapshot was closed. */
const closed: string[] = [];

/** A source with a window; no run here opens a snapshot. */
const nowhere = () =>
  Promise.reject(new RestoreSourceError('source_unavailable', 'not in this test'));
const source: RestoreSource = {
  kind: 'fake',
  window: async () => new Date(0),
  open: nowhere,
  reopen: nowhere,
  close: async (ref) => void closed.push(ref.runId),
  sweep: async () => 0,
};

beforeAll(async () => {
  t = await makeTasks('B');
  owner = await t.staff();
  call = t.app({ router: procedures });
  await t.sql(
    `insert into platform.features (key) values ('tenant_restore') on conflict do nothing`,
  );
  setRestoreRuntime({ source });
}, WORLD_MS);
beforeEach(async () => {
  said = lines();
  closed.length = 0;
  await t.clear();
  await t.sql('delete from platform.tenant_restore_runs');
  await t.sql('delete from platform.tenant_operations');
  startPassesBy(passHere);
  t.be(true);
});
afterAll(async () => {
  startPassesBy(passHere);
  setRestoreRuntime({});
  await t?.drop();
}, WORLD_MS);

/** A tenant of `b` with the feature on, made an hour ago. */
async function tenant(): Promise<string> {
  const tenantId = await t.tenant('b');
  await t.sql(
    `update platform.tenants set created_at = now() - interval '1 hour' where id = $1::uuid`,
    [tenantId],
  );
  await t.sql(
    `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, '{"tenant_restore": true}')
     on conflict (tenant_id) do update set features = excluded.features`,
    [tenantId],
  );
  t.be(true);
  return tenantId;
}
const at = () => new Date(Date.now() - 10 * 60_000).toISOString();
const ask = (procedure: string, input: object) => call(owner, procedure, input as never);
const preview = (tenantId: string) =>
  ask('tenantRestore.preview', { tenantId, at: at(), reason: REASON });
const subdomainOf = async (tenantId: string) =>
  String(
    (await t.sql('select subdomain from platform.tenants where id = $1::uuid', [tenantId]))[0]
      ?.subdomain,
  );
/** A finished preview of five minutes ago, and the call that starts from it. */
async function previewed(tenantId: string) {
  const previewRunId = newId();
  await t.sql(
    `insert into platform.tenant_restore_runs
       (id, tenant_id, at, dry_run, reason, requested_by, via, state, report,
        created_at, finished_at)
     values ($1::uuid, $2::uuid, now() - interval '10 minutes', true, $3, $4::uuid, 'api', 'done',
             '{"deleted": {"total": 0}}', now() - interval '5 minutes', now() - interval '4 minutes')`,
    [previewRunId, tenantId, REASON, owner],
  );
  const confirmSubdomain = await subdomainOf(tenantId);
  return {
    previewRunId,
    start: () => ask('tenantRestore.start', { previewRunId, confirmSubdomain }),
  };
}
const runs = (tenantId: string) =>
  t.sql(
    `select id::text as id, state, error_code as code, phase_cursor as cursor, dry_run as dry,
            lease_owner::text as lease
       from platform.tenant_restore_runs where tenant_id = $1::uuid order by created_at, id`,
    [tenantId],
  );
const openRun = async (tenantId: string) => {
  const found = (await runs(tenantId)).filter((r) => r.state !== 'done');
  expect(found).toHaveLength(1);
  return found[0] as Record<string, unknown> & { id: string };
};
/** The entries of the tenant's log about its restores: what, by whom, with which detail. */
const entries = async (tenantId: string) =>
  (await t.log(tenantId)).filter((r) => String(r.action).startsWith('tenant.restore.'));
const actions = async (tenantId: string) => (await entries(tenantId)).map((r) => r.action);
/** The runs the events of the staff job name. */
const jobs = async (tenantId: string) =>
  (
    await t.world.owner(
      'b',
      `select o.payload->>'runId' as run from ${OUTBOX_SOURCE} o
        where o.tenant_id = $1::uuid and o.topic = $2 order by o.id`,
      [tenantId, `job.${TENANT_RESTORE_JOB}`],
      tenantId,
    )
  ).map((r) => r.run);
const finished = (runId: string) =>
  t.sql(
    `select detail->>'state' as state, detail->>'code' as code from platform.staff_audit
      where action = 'tenantRestore.finished' and detail->>'runId' = $1`,
    [runId],
  );
const conflict = (reason: string) => ({
  status: 409,
  data: { code: 'CONFLICT', data: { reason } },
});
const refused = (code: string) => ({
  status: 422,
  data: { code: 'VALIDATION', data: { issues: [{ path: 'previewRunId', code }] } },
});
const mark = (requestId = 'the-request') => JSON.stringify({ entryDue: { job: true, requestId } });
/** A run as a request leaves it, or in a later state. */
async function planted(tenantId: string, state = 'requested', cursor = mark()): Promise<string> {
  const id = newId();
  await t.sql(
    `insert into platform.tenant_restore_runs
       (id, tenant_id, at, dry_run, reason, requested_by, via, state, phase_cursor, source_kind, source_ref)
     values ($1::uuid, $2::uuid, now() - interval '10 minutes', true, $3, $4::uuid, 'api', $5,
             $6::jsonb, 'fake', $7::jsonb)`,
    [id, tenantId, REASON, owner, state, cursor, JSON.stringify({ kind: 'fake', runId: id })],
  );
  return id;
}
/** Work of the owner of `b` in an open transaction, until the returned function commits it. */
async function held(...statements: string[]): Promise<() => Promise<void>> {
  let commit = (): void => {};
  const until = new Promise<void>((done) => {
    commit = done;
  });
  let begun = (): void => {};
  const there = new Promise<void>((done) => {
    begun = done;
  });
  const over = on(t.world.address('MIGRATOR', 'b'), (sql) =>
    sql.begin(async (tx) => {
      for (const statement of statements) await tx.unsafe(statement);
      begun();
      await until;
    }),
  );
  await there;
  return async () => {
    commit();
    await over;
  };
}
/** Resolves once `n` sessions of `b` wait for a lock; no vacuum, which has no name. */
const waiting = (n = 1) =>
  vi.waitFor(async () => {
    const [row] = await t.world.owner(
      'b',
      `select count(*)::int as n from pg_locks
        where not granted and locktype <> 'virtualxid'
          and pid in (select a.pid from pg_stat_activity a where a.datname = current_database()
                         and a.usename is not null)`,
    );
    expect(row?.n).toBe(n);
  }, 10_000);

describe('the entry of a request', () => {
  it(
    'is written by the pass, with who asked and the event of the job; the request opens nothing',
    async () => {
      const tenantId = await tenant();
      const res = await preview(tenantId);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const run = await openRun(tenantId);
      expect(res.data).toEqual({ runId: run.id });
      // The mark is gone and the job finds the run free.
      expect(run).toMatchObject({ state: 'requested', cursor: {}, lease: null });
      expect(await entries(tenantId)).toEqual([
        {
          action: 'tenant.restore.requested',
          staff: owner,
          detail: { runId: run.id, at: expect.any(String), dryRun: true },
        },
      ]);
      expect(await jobs(tenantId)).toEqual([run.id]);
      expect(
        (await t.audits(`tenant:${tenantId}`)).filter((r) => r.action === 'tenantRestore.preview'),
      ).toHaveLength(1);
    },
    CASE_MS,
  );

  it(
    'that nobody writes in time: the request answers its run, and the next pass writes it',
    async () => {
      const tenantId = await tenant();
      const { start } = await previewed(tenantId);
      startPassesBy(() => {});
      const from = performance.now();
      const res = await start();
      expect(performance.now() - from).toBeGreaterThan(WAIT_MS - 500);
      const run = await openRun(tenantId);
      expect(res).toMatchObject({ status: 200, data: { runId: run.id } });
      expect(run.cursor).toMatchObject({ entryDue: { job: true } });
      expect(await actions(tenantId)).toEqual([]);

      // A host that does not reach the database leaves it.
      t.be(false);
      expect(await t.pass()).toEqual({ tasks: {}, errors: {}, unreached: ['b'] });
      t.be(true);
      expect((await t.pass()).restores).toEqual({ entered: 1, refused: 0, cancelled: 0 });
      expect(await actions(tenantId)).toEqual(['tenant.restore.requested']);
      expect(await jobs(tenantId)).toEqual([run.id]);
    },
    CASE_MS,
  );

  it(
    'is there once after a crash between it and the platform row, and after two passes of one owner',
    async () => {
      const tenantId = await tenant();
      const run = await planted(tenantId);
      // Both wait before they look whether the run is still theirs: the second took the first one's claim.
      const open = await held(
        `select pg_advisory_xact_lock(hashtextextended('tenant_restore.entry:${run}', 0))`,
      );
      const leaseOwner = newId();
      const first = enterRun(run, { leaseOwner, source });
      await waiting(1);
      const second = enterRun(run, { leaseOwner, source });
      await waiting(2);
      await open();
      expect(await Promise.all([first, second])).toEqual(['held', 'entered']);
      expect(await actions(tenantId)).toEqual(['tenant.restore.requested']);

      // As a process leaves it that died right after the entry.
      await t.sql(
        `update platform.tenant_restore_runs
            set phase_cursor = $2::jsonb, lease_owner = $3::uuid, lease_until = now() + interval '5 seconds'
          where id = $1::uuid`,
        [run, mark(), newId()],
      );
      expect(await t.pass()).toEqual({ tasks: {}, errors: {} });
      await t.sql(
        'update platform.tenant_restore_runs set lease_until = now() where id = $1::uuid',
        [run],
      );
      expect((await t.pass()).restores).toMatchObject({ entered: 1 });
      expect(await actions(tenantId)).toEqual(['tenant.restore.requested']);
      expect(await jobs(tenantId)).toEqual([run]);
      expect(await openRun(tenantId)).toMatchObject({ cursor: {}, lease: null });
    },
    CASE_MS,
  );

  it(
    'does not wait for a slice of an export that takes long, in a pass and in the worker',
    async () => {
      const busy = await tenant();
      await createOperation(busy, 'export', { requestedBy: owner });
      const slice = gate();
      const runners = {
        export: {
          run: () => slice.passed.then(() => ({ done: {} })),
          cleanup: async () => {},
        },
      };
      const passes: Promise<unknown>[] = [];
      startPassesBy(() => void passes.push(t.pass({ asked: { runners } })));
      const tenantId = await tenant();
      const from = performance.now();
      expect((await preview(tenantId)).status).toBe(200);
      expect(performance.now() - from).toBeLessThan(WAIT_MS - 2_000);
      expect(await actions(tenantId)).toEqual(['tenant.restore.requested']);
      slice.open();
      await Promise.all(passes);

      const other = await tenant();
      await planted(other);
      const loop = startStaffTaskLoop({ everyMs: 50 });
      try {
        await vi.waitFor(async () => expect(await actions(other)).toHaveLength(1), 10_000);
      } finally {
        await loop.stop();
      }
    },
    CASE_MS,
  );

  it(
    'whoever works on the run first writes it first, the command too, which is no admin process',
    async () => {
      const tenantId = await tenant();
      const run = await planted(tenantId);
      const { setDbRole } = await import('@erp/db');
      setDbRole('client');
      try {
        // It goes on with the run: its source gives no snapshot.
        expect(await advanceRun(run, { leaseOwner: newId(), source })).toEqual({
          state: 'failed',
          done: true,
        });
      } finally {
        setDbRole('admin');
      }
      expect(await actions(tenantId)).toEqual([
        'tenant.restore.requested',
        'tenant.restore.failed',
      ]);
      expect(await jobs(tenantId)).toEqual([run]);
      expect(await openRunCode(run)).toBe('source_unavailable');
    },
    CASE_MS,
  );

  it(
    'that cannot be written ends the run in both logs, and the request answers why',
    async () => {
      const tenantId = await tenant();
      const told: Told[] = [];
      await t.world.owner(
        'b',
        `create function public.no_entry() returns trigger language plpgsql as $$ begin
           if new.action = 'tenant.restore.requested' then raise exception 'no entry'; end if;
           return new; end $$;`,
      );
      for (const table of ['audit_log', 'audit_log_v2']) {
        await t.world.owner(
          'b',
          `create trigger no_entry before insert on tenant.${table}
             for each row execute function public.no_entry()`,
        );
      }
      startPassesBy(() => void t.pass({}, told));
      try {
        expect((await preview(tenantId)).status).toBe(500);
      } finally {
        await t.world.owner('b', 'drop function public.no_entry() cascade');
      }
      const [run] = (await runs(tenantId)) as { id: string }[];
      expect(run).toMatchObject({ state: 'failed', code: 'internal', lease: null });
      expect((await entries(tenantId)).map((r) => [r.action, r.staff, r.detail])).toEqual([
        ['tenant.restore.failed', owner, { runId: run?.id, code: 'internal' }],
      ]);
      expect(await finished(String(run?.id))).toEqual([{ state: 'failed', code: 'internal' }]);
      // Once, by the pass, and nowhere with a word of the error.
      expect(told).toHaveLength(1);
      expect(said()).not.toContain('no entry');
      // The failed run holds up no other.
      startPassesBy(passHere);
      expect((await preview(tenantId)).status).toBe(200);
    },
    CASE_MS,
  );

  it(
    'a database that takes no change: deletion_begun after a deletion, else try again later',
    async () => {
      const tenantId = await tenant();
      const close = (state: string) =>
        t.world.owner('b', 'select hosting.set_state($1::uuid, $2, null)', [tenantId, state]);
      await close('read_only');
      const moving = await preview(tenantId);
      expect([moving.status, moving.headers.get('retry-after')]).toEqual([503, '30']);
      await t.sql(
        `insert into platform.tenant_operations (id, tenant_id, kind, state, cursor)
         values ($1::uuid, $2::uuid, 'delete', 'failed', '{"phase": "purge"}')`,
        [newId(), tenantId],
      );
      expect(await preview(tenantId)).toMatchObject(conflict('deletion_begun'));
      expect((await runs(tenantId)).map((r) => [r.state, r.code])).toEqual([
        ['failed', 'internal'],
        ['failed', 'deletion_begun'],
      ]);
      const [, last] = (await runs(tenantId)) as { id: string }[];
      expect(await finished(String(last?.id))).toEqual([
        { state: 'failed', code: 'deletion_begun' },
      ]);
    },
    CASE_MS,
  );

  it.each([['the pass of the request'], ['the pass of another host']])(
    'a start from a preview that was applied meanwhile is preview_used, by %s',
    async (who) => {
      const tenantId = await tenant();
      const { start, previewRunId } = await previewed(tenantId);
      // Applied, as the tenant's own log has it, once the request looked at the platform.
      const apply = () =>
        t.world.owner(
          'b',
          `insert into tenant.audit_log_v2
             (tenant_id, id, at, action, object_kind, object_id, request_id, detail)
           values ($1::uuid, $2::uuid, now(), 'tenant.restore.applied', 'tenant_restore_run', $3, 'r', '{}')`,
          [tenantId, newId(), previewRunId],
          tenantId,
        );
      const other = who.includes('another');
      startPassesBy(() => void apply().then(() => (other ? undefined : t.pass())));
      const answer = start();
      if (other) {
        await vi.waitFor(async () => expect(await actions(tenantId)).toHaveLength(1), 5_000);
        expect((await t.pass()).restores).toMatchObject({ refused: 1 });
      }
      expect(await answer).toMatchObject(refused('preview_used'));
      const run = (await runs(tenantId)).filter((r) => !r.dry);
      expect(run).toMatchObject([{ state: 'failed', code: 'preview_used' }]);
      expect(await actions(tenantId)).toEqual(['tenant.restore.applied', 'tenant.restore.failed']);
      expect(await jobs(tenantId)).toEqual([]);
      expect(await finished(String(run[0]?.id))).toEqual([
        { state: 'failed', code: 'preview_used' },
      ]);
      // A refusal is no failure of the platform.
      expect(said()).not.toContain('staff task:');
    },
    CASE_MS,
  );
});

const openRunCode = async (runId: string) =>
  (
    await t.sql('select error_code as code from platform.tenant_restore_runs where id = $1::uuid', [
      runId,
    ])
  )[0]?.code;

describe('a cancel', () => {
  it.each(['requested, its entry due', 'requested', 'snapshot', 'checking', 'counting', 'staging'])(
    'of a run that is %s: one entry, its snapshot closed, its row in the staff log',
    async (name) => {
      const tenantId = await tenant();
      const [state = '', due] = name.split(', ');
      const run = await planted(tenantId, state, due ? mark() : '{"after": [1]}');
      const res = await ask('tenantRestore.cancel', { runId: run });
      expect(res, JSON.stringify(res.data)).toMatchObject({
        status: 200,
        data: { state: 'cancelled' },
      });
      // An entry of the request that was still due went with its mark.
      expect((await entries(tenantId)).map((r) => [r.action, r.staff])).toEqual([
        ['tenant.restore.cancelled', owner],
      ]);
      expect(closed).toEqual([run]);
      expect(await finished(run)).toEqual([{ state: 'cancelled', code: 'cancelled' }]);
      const [row] = await runs(tenantId);
      expect(row).toMatchObject({ state: 'cancelled' });
      expect(Object.keys(row?.cursor as object).sort()).toEqual([
        'cancelRequestId',
        'cancelledBy',
        'staffAuditId',
      ]);
      // Asked again it is as it was.
      expect(await ask('tenantRestore.cancel', { runId: run })).toMatchObject({ status: 200 });
      expect(await actions(tenantId)).toEqual(['tenant.restore.cancelled']);
      expect(await finished(run)).toHaveLength(1);
    },
    CASE_MS,
  );

  it(
    'while the entry is being written: before the look at the claim it is not, after it both stand in order',
    async () => {
      for (const [lock, expected] of [
        ['entry', ['tenant.restore.cancelled']],
        ['log', ['tenant.restore.requested', 'tenant.restore.cancelled']],
      ] as const) {
        const tenantId = await tenant();
        const run = await planted(tenantId);
        const open = await held(
          ...(lock === 'entry'
            ? [`select pg_advisory_xact_lock(hashtextextended('tenant_restore.entry:${run}', 0))`]
            : ['lock table tenant.audit_log, tenant.audit_log_v2 in share mode']),
        );
        const entering = enterRun(run, { leaseOwner: newId(), source });
        await waiting(1);
        startPassesBy(() => {});
        const cancel = ask('tenantRestore.cancel', { runId: run });
        await vi.waitFor(
          async () => expect((await runs(tenantId))[0]?.state).toBe('cancelled'),
          5_000,
        );
        const pass = t.pass();
        await waiting(2);
        await open();
        expect(await entering).toBe('held');
        expect((await pass).restores).toEqual({ entered: 0, refused: 0, cancelled: 1 });
        expect(await cancel).toMatchObject({ status: 200, data: { state: 'cancelled' } });
        expect(await actions(tenantId), lock).toEqual(expected);
        expect((await runs(tenantId))[0]).toMatchObject({ state: 'cancelled', lease: null });
      }
    },
    CASE_MS,
  );

  it(
    'is taken by one pass at a time, and by the next one a minute after a holder that died',
    async () => {
      const tenantId = await tenant();
      const taken = (seconds: number) =>
        JSON.stringify({
          cancelDue: true,
          cancelledBy: owner,
          cancelTaken: { by: newId(), at: new Date(Date.now() - seconds * 1000).toISOString() },
        });
      const run = await planted(tenantId, 'cancelled', taken(30));
      expect(await t.pass()).toEqual({ tasks: {}, errors: {} });
      await t.sql(
        'update platform.tenant_restore_runs set phase_cursor = $2::jsonb where id = $1::uuid',
        [run, taken(61)],
      );
      const both = await Promise.all([t.pass(), t.pass()]);
      expect(both.map((p) => p.restores?.cancelled ?? 0).sort()).toEqual([0, 1]);
      expect(await actions(tenantId)).toEqual(['tenant.restore.cancelled']);
      expect((await runs(tenantId))[0]?.cursor).not.toHaveProperty('cancelDue');
    },
    CASE_MS,
  );

  it(
    'of a workspace that is being moved waits for it, and nobody is alarmed',
    async () => {
      const tenantId = await tenant();
      const run = await planted(tenantId, 'staging', '{}');
      const move = (state: string) =>
        t.world.owner('b', 'select hosting.set_state($1::uuid, $2, null)', [tenantId, state]);
      await move('read_only');
      const told: Told[] = [];
      const pass = vi.fn(() => void t.pass({}, told));
      startPassesBy(pass);
      expect(await ask('tenantRestore.cancel', { runId: run })).toMatchObject({ status: 200 });
      expect(pass).toHaveBeenCalledOnce();
      expect([told, said().includes('staff task:')]).toEqual([[], false]);
      expect((await runs(tenantId))[0]?.cursor).toMatchObject({ cancelDue: true });
      await move('active');
      await t.sql(
        `update platform.tenant_restore_runs set phase_cursor = phase_cursor - 'cancelTaken'
          where id = $1::uuid`,
        [run],
      );
      expect((await t.pass()).restores).toMatchObject({ cancelled: 1 });
      expect(await actions(tenantId)).toEqual(['tenant.restore.cancelled']);
    },
    CASE_MS,
  );

  it(
    'whose tenant a deletion closed for good ends on the staff side alone, and is not tried for ever',
    async () => {
      const tenantId = await tenant();
      const run = await planted(tenantId, 'staging', '{}');
      await t.world.owner('b', `select hosting.set_state($1::uuid, 'read_only', null)`, [tenantId]);
      await t.sql(
        `insert into platform.tenant_operations (id, tenant_id, kind, state, cursor)
         values ($1::uuid, $2::uuid, 'delete', 'failed', '{"phase": "purge"}')`,
        [newId(), tenantId],
      );
      expect(await ask('tenantRestore.cancel', { runId: run })).toMatchObject({ status: 200 });
      expect(await actions(tenantId)).toEqual([]);
      expect(await finished(run)).toHaveLength(1);
      expect((await runs(tenantId))[0]?.cursor).not.toHaveProperty('cancelDue');
    },
    CASE_MS,
  );
});

it(
  'no host reaches the database: background_off for each of the three, and nothing is written',
  async () => {
    const tenantId = await tenant();
    const { start } = await previewed(tenantId);
    const run = await planted(tenantId, 'counting', '{"after": [1]}');
    const before = await runs(tenantId);
    t.be(false);
    await t.sql('delete from platform.staff_reach_use');
    expect(await ask('tenantRestore.cancel', { runId: run })).toMatchObject(
      conflict('background_off'),
    );
    // Whatever else refuses the request is said first.
    expect(await ask('tenantRestore.preview', { tenantId, at: 'x', reason: REASON })).toMatchObject(
      { status: 422 },
    );
    expect(await preview(tenantId)).toMatchObject(conflict('background_off'));
    expect(await start()).toMatchObject(conflict('background_off'));
    expect(await runs(tenantId)).toEqual(before);
    expect(await entries(tenantId)).toEqual([]);
    expect(await t.taskIds()).toEqual([]);
  },
  CASE_MS,
);

it(
  'a request of the engine itself needs no pass: its entry is there when it answers',
  async () => {
    const tenantId = await tenant();
    startPassesBy(() => {});
    const { runId } = await requestRun(
      { tenantId, at: at(), reason: REASON },
      { staffId: owner, requestId: newId(), via: 'command' },
      { source },
    );
    expect(await actions(tenantId)).toEqual(['tenant.restore.requested']);
    expect(await openRun(tenantId)).toMatchObject({ id: runId, cursor: {} });
  },
  CASE_MS,
);
