// T11FS13: the whole data lifecycle the way the product runs it (Q11.75 to Q11.83, docs/design/
// part-11.md 2.9 to 2.17), once for each way the product runs its ticks:
//   without a worker   only the admin cron route (`/api/internal/cron`, opened by CRON_SECRET, with
//                      its drain, its look at the parts and its fleet tick) runs the lifecycle tick;
//   with a worker      `runLifecycleTick` also runs on the staff worker's timer
//                      (`startFleetTicks` as apps/admin/server/worker.ts starts it, more often), beside
//                      the cron route, so two ticks meet on the same rows.
// Each way, on a scratch database of its own (packages/db/test/dated/scratch.ts) with its own
// folders for files and ops, the real runners and the real parts of the tick:
//   A  active: exported by staff through the staff API from a branch of the Neon stand-in, the file
//      downloaded through `lifecycle.exportLink` and the local route, gone after 7 days;
//   B  closed, with BULK audit rows: deleted by staff; the request answers `deleted: false` and
//      several ticks (shortened to SHORT_TICK_MS meanwhile) finish it, with its certificate;
//   C  closed 83 days ago: deleted by itself at day 90, after exactly one notice;
// and the audit month that ended 13 months ago is copied by the ticks; the owner's
// `finishArchiveRuns` waits while the deletion of C is open and drops the month after it.
// Afterwards nothing is left that should be gone, and the retained files and certificates are there.
//
// A slow test: it runs only with ERP_SLOW_TESTS=1. The time of the ticks is the real one plus an
// offset the test moves forward (days, never slept). It starts at the real time, not in a year of
// its own: which months are old is compared with the parts the owner run makes from the database's
// time, and no other file reads the scratch database. The owner run gets the moved time as well: in
// the last days of a month the moved ticks copy the next month too, which the real time would refuse
// (`too_recent`). The one seam in the staff API's way: the
// deletion and the export get INLINE_MS in the pass of their request.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { readFakeInboxSince } from '@erp/server/adapters';
import { findOrCreateUser } from '@erp/server/auth';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type NeonMock, startNeonMock } from '../../../../tools/neon-mock/server.mjs';
import { type StripeMock, startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import { finishArchiveRuns } from '../../../db/src/archive-drop.ts';
import { maintainDatedPartsOn } from '../../../db/src/dated-parts.ts';
import { idAt } from '../../../db/test/dated/parts-support.ts';
import {
  SCRATCH_TIMEOUT_MS,
  type ScratchDb,
  scratchDatabases,
} from '../../../db/test/dated/scratch.ts';
import {
  onlyDatabaseEnv,
  plantEveryTable,
  rowCounts,
  tenantTables,
} from '../../../db/test/lifecycle/support.ts';
import { type FleetTickSummary, runFleetTick, startFleetTicks } from '../../src/fleet/tick.ts';
import { archiveLook } from '../../src/lifecycle/archive-look.ts';
import { EXPORT_BRANCH_PREFIX } from '../../src/lifecycle/branch.ts';
import { EXPORT_ENTRY_ROWS } from '../../src/lifecycle/export.ts';
import { LIFECYCLE_HOURLY } from '../../src/lifecycle/index.ts';
import {
  LIFECYCLE_WORKER_BUDGET_MS,
  type LifecycleTickSummary,
  runLifecycleTick,
} from '../../src/lifecycle/tick.ts';
import { ADMIN_TEST_HOST, type AdminTestApp } from '../../src/testing.ts';
import { adminTestApp } from '../staff-tasks/beside.ts';
import {
  auditLog,
  inTenant,
  newTenant,
  operationRow,
  registered,
  retainedLines,
  setAutoDelete,
  settlePlantedCharge,
  settlePlantedRefund,
  stubStores,
  unique,
  useFakeInbox,
} from './delete-support.ts';
import { checkTables, exportedCounts, readArchive } from './export-support.ts';

const { INLINE_MS } = vi.hoisted(() => ({ INLINE_MS: 2_100 }));
// The seam of the pass a request starts: only `runAskedOperations` gets less time, it stays the real one.
vi.mock('../../src/lifecycle/tick.ts', async (original) => {
  const real = await original<typeof import('../../src/lifecycle/tick.ts')>();
  const runAskedOperations: typeof real.runAskedOperations = (options) =>
    real.runAskedOperations({ ...options, budgetMs: Math.min(options.budgetMs, INLINE_MS) });
  return { ...real, runAskedOperations };
});

useFakeInbox();

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Audit rows of tenant B: many more pages than one tick of SHORT_TICK_MS leaves time for. */
const BULK = 250_000;
/**
 * The most a tick gets while B is deleted, so its deletion takes several ticks. Three quarters of it
 * are the slice's, which settles advertising money only with 8 s (`FUNDS_FAIR_MS`). INLINE_MS is
 * less than that, so the request itself never gets past the money.
 */
const SHORT_TICK_MS = 12_000;
const SECRET = unique('t11f-stack-secret-');
const PROJECT = 't11f-stack-project';
/** The staff worker's timer here (the product's is LIFECYCLE_WORKER_EVERY_MS, 30 s). */
const WORKER_EVERY_MS = 250;
const SETTLE_MS = 90_000;

const dbs = scratchDatabases('erp_t11f_stack_');

type Tenant = { tenantId: string; subdomain: string };
type LifecycleRun = { by: 'cron' | 'worker'; hour: string; summary: LifecycleTickSummary };

const sql = <T extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<T>(text, params));

/** What a finished export by staff writes into the tenant's own log and among its events (T12HS13). */
const TOLD = { audit_log: 'action', outbox: 'topic' } as const;
const toldIn = async (tenantId: string, table: keyof typeof TOLD): Promise<number> => {
  const [row] = await inTenant(tenantId, (q) =>
    q(`select count(*)::int as n from tenant.${table} where ${TOLD[table]} = 'tenant.exported'`),
  );
  return Number(row?.n);
};

const filesUnder = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => relative(dir, join(e.parentPath, e.name)))
        .sort()
    : [];

const hourOf = (t: Date) => t.toISOString().slice(0, 13);

// The product's admin host can ask Stripe, and a part of a tick that asks it may leave its turn to a host
// that can. One stand-in for both ways: the process keeps the client it made first (`stripeClient`).
let stripe: StripeMock;
beforeAll(async () => {
  stripe = await startStripeMock({ port: 0 });
});
afterAll(() => stripe?.close());

describe.each([
  { way: 'without a worker: only the cron route', label: 'cron', worker: false },
  { way: 'with a worker: its timer beside the cron route', label: 'worker', worker: true },
])('the data lifecycle as the product runs it, $way (T11FS13)', ({ label, worker }) => {
  let db: ScratchDb;
  let stores: ReturnType<typeof stubStores>;
  let mock: NeonMock;
  let app: AdminTestApp;
  let ticks: ReturnType<typeof startFleetTicks> | null = null;
  let part: string;
  let month: string;
  let a: Tenant;
  let b: Tenant;
  let c: Tenant;
  let cEmail: string;
  let cClosedAt: Date;
  /** The rows of the old month and the whole audit log of each tenant, as the database held them. */
  const oldMonth = new Map<string, Record<string, unknown>[]>();
  const audit = new Map<string, Map<string, unknown>>();
  const since = Date.now();
  const prefix = unique(`t11f_stack_${label}_`);
  const staffId = newId();
  const runs: LifecycleRun[] = [];
  const fleetErrors: string[] = [];
  /** True once the daily reading from Stripe ran on a cron call. */
  let askedStripe = false;
  let offset = 0;
  /** The most a tick gets; the product's own budget unless a case shortens it. */
  let tickMs = Number.POSITIVE_INFINITY;
  const clock = () => new Date(Date.now() + offset);

  const tickBy =
    (by: LifecycleRun['by']) =>
    async (options: { budgetMs: number }): Promise<LifecycleTickSummary> => {
      const now = clock();
      const summary = await runLifecycleTick({
        budgetMs: Math.min(options.budgetMs, tickMs),
        now,
        // The database's time moves with the test's.
        seams: { cursorPrefix: prefix, databaseNow: async () => clock() },
      });
      runs.push({ by, hour: hourOf(now), summary });
      return summary;
    };

  /** One call of the cron route with the secret. */
  async function cron(): Promise<void> {
    const res = await app.fetch(
      new Request(`https://${ADMIN_TEST_HOST}/api/internal/cron`, {
        method: 'POST',
        headers: { authorization: `Bearer ${SECRET}` },
      }),
    );
    expect(res.status).toBe(200);
    const answer = (await res.json()) as { drain: { failed: number }; fleet: FleetTickSummary };
    expect(answer.drain.failed).toBe(0);
    fleetErrors.push(...answer.fleet.errors);
    askedStripe ||= answer.fleet.parts.revenue?.ran === true;
  }

  /** Calls the cron route again and again (the worker's timer runs beside it) until `done`. */
  async function until(what: string, done: () => boolean | Promise<boolean>): Promise<void> {
    const end = Date.now() + SETTLE_MS;
    do {
      if (Date.now() > end) {
        throw new Error(`${what}: not reached; last ${JSON.stringify(runs.slice(-3))}`);
      }
      await cron();
    } while (!(await done()));
  }

  /** Moves the ticks' time to `to` and waits until every hourly part ran in that hour or later. */
  async function moveTo(to: Date): Promise<void> {
    offset = to.getTime() - Date.now();
    const hour = hourOf(to);
    await until(`the hourly parts at ${hour}`, () =>
      Object.keys(LIFECYCLE_HOURLY).every((name) =>
        runs.some((r) => r.hour >= hour && r.summary.hourly[name]?.ran === true),
      ),
    );
  }

  const call = async <T>(procedure: string, input: unknown, status = 200): Promise<T> => {
    const res = await app.call(procedure, input);
    expect(res.status, `${procedure} ${JSON.stringify(res.data)}`).toBe(status);
    return res.data as T;
  };
  const stateOf = async (id: string) => (await operationRow(id))?.state;
  const branches = async (): Promise<string[]> => {
    const res = await fetch(`${mock.url}/_mock/branches`);
    return ((await res.json()) as { branches: { name: string }[] }).branches.map((x) => x.name);
  };
  const automatic = async () =>
    (
      await sql<{ id: string; state: string; not_before: Date; created_at: Date }>(
        `select id::text as id, state, not_before, created_at from platform.tenant_operations
          where tenant_id = $1::uuid and kind = 'delete' and reason = 'automatic'`,
        [c.tenantId],
      )
    ).map((r) => ({ ...r, not_before: new Date(r.not_before) }));
  const runRow = async () =>
    (
      await sql<{ state: string; error_code: string | null; expected: Record<string, number> }>(
        'select state, error_code, expected from platform.archive_runs where part = $1',
        [part],
      )
    )[0];

  /** `count` audit rows of the tenant at `at` in the dated audit table. */
  const plantAuditAt = (tenantId: string, at: Date, count: number) =>
    inTenant(tenantId, (q) =>
      q(
        `insert into tenant.audit_log_v2 (tenant_id, id, at, action, object_kind, object_id, detail)
         select $1::uuid, ${idAt('$2::timestamptz')}, $2::timestamptz, 'test.plant', 'test', g::text,
                jsonb_build_object('n', g, 'of', $1::text)
           from generate_series(1, $3::int) g`,
        [tenantId, at.toISOString(), count],
      ),
    );

  /** A stored file of the tenant in the object store with its row. */
  async function plantObject(tenantId: string): Promise<void> {
    const fileId = newId();
    await inTenant(tenantId, (q) =>
      q(
        `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status)
         values ($1, $2, 'attachment', 'f.txt', 'text/plain', 4, 'clean')`,
        [tenantId, fileId],
      ),
    );
    await stores.objects.write({
      tenantId,
      fileId,
      contentType: 'text/plain',
      bytes: new Uint8Array(Buffer.from(`object of ${tenantId}`)),
    });
  }

  beforeAll(async () => {
    db = await dbs.createMigrated();
    // Every database of this way is the scratch one, the queue's as well.
    for (const [key, value] of Object.entries(onlyDatabaseEnv(db.env))) vi.stubEnv(key, value);
    vi.stubEnv('ALERT_EMAILS', '');
    vi.stubEnv('CRON_SECRET', SECRET);
    stores = stubStores();
    mock = await startNeonMock({ port: 0, readyAfter: 3 });
    vi.stubEnv('NEON_API_KEY', 'neon-stand-in-key');
    vi.stubEnv('NEON_API_URL', mock.apiUrl);
    vi.stubEnv('NEON_PROJECT_ID', PROJECT);
    vi.stubEnv('STRIPE_SECRET_KEY', '');
    vi.stubEnv('STRIPE_MOCK_URL', stripe.url);

    const mig = db.connect('migrator');
    const [row] = await mig.unsafe('select now() as now');
    const now = new Date(row?.now as string | Date);
    const old = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 14, 1));
    month = old.toISOString().slice(0, 7);
    part = `tenant_time.audit_log_v2_y${month.replace('-', 'm')}`;
    await maintainDatedPartsOn(mig, { from: old });

    await sql(
      `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing`,
    );
    a = await newTenant('sta', 'active');
    b = await newTenant('stb');
    c = await newTenant('stc');
    cClosedAt = new Date(Date.now() - 83 * DAY);
    cEmail = `${unique('t11f-stack-')}@example.test`;
    const billingUser = await findOrCreateUser(cEmail);
    await sql('update platform.tenants set closed_at = $2::timestamptz where id = $1::uuid', [
      c.tenantId,
      cClosedAt.toISOString(),
    ]);
    await sql(
      `insert into platform.tenant_billing (tenant_id, billing_user_id) values ($1::uuid, $2::uuid)
       on conflict (tenant_id) do update set billing_user_id = excluded.billing_user_id`,
      [c.tenantId, billingUser],
    );
    await setAutoDelete(c.tenantId);
    const inOldMonth = new Date(old.getTime() + 9 * DAY);
    for (const [t, rows] of [
      [a, 7],
      [b, 5],
      [c, 3],
    ] as const) {
      await plantEveryTable('tenant', t.tenantId);
      await plantObject(t.tenantId);
      await plantAuditAt(t.tenantId, inOldMonth, rows);
    }
    // An open refund would hold their deletions (refunds.test.ts shows that one waits).
    for (const t of [b, c]) {
      await settlePlantedCharge(t.tenantId);
      await settlePlantedRefund(t.tenantId);
    }
    await plantAuditAt(b.tenantId, new Date(now.getTime() - 2 * HOUR), BULK);
    for (const t of [a, b, c]) {
      const log = await auditLog(t.tenantId);
      audit.set(t.tenantId, log);
      oldMonth.set(
        t.tenantId,
        JSON.parse(
          db.psql(
            `set timezone = 'UTC'; select coalesce(jsonb_agg(to_jsonb(p) order by p.id), '[]')
               from ${part} p where tenant_id = '${t.tenantId}'`,
          ),
        ),
      );
    }

    app = adminTestApp({
      session: { staffId, roleKey: 'owner', secondFactor: true },
      fleetTick: (budgetMs) => runFleetTick({ budgetMs, now: clock() }),
      lifecycleTick: (budgetMs) => tickBy('cron')({ budgetMs }),
    });
  }, SCRATCH_TIMEOUT_MS);

  afterAll(async () => {
    await ticks?.stop();
    await mock?.close();
    vi.unstubAllEnvs();
    for (const dir of [stores?.objectsDir, stores?.opsDir]) {
      if (dir) rmSync(dir, { recursive: true, force: true });
    }
  });

  it('runs on its scratch database only', () => {
    expect(db.psql('select count(*) from platform.tenants')).toBe('3');
    expect(db.psql('select count(*) from platform.databases')).toBe('1');
    expect(oldMonth.get(a.tenantId)).toHaveLength(7);
    if (worker) {
      ticks = startFleetTicks({
        everyMs: WORKER_EVERY_MS,
        budgetMs: LIFECYCLE_WORKER_BUDGET_MS,
        tick: tickBy('worker'),
      });
    }
  });

  it('exports A from a branch and gives its file through the link', async () => {
    const { operationId } = await call<{ operationId: string }>('tenants.export', {
      tenantId: a.tenantId,
    });
    await until('the export of A', async () => (await stateOf(operationId)) === 'done');
    // Before the link, which adds its own row to the tenant's audit log.
    const held = await exportedCounts(a.tenantId);
    // And without the row and the event that the export itself writes once its file is whole.
    for (const table of ['audit_log', 'outbox'] as const) {
      expect(await toldIn(a.tenantId, table), table).toBe(1);
      held[table] = (held[table] ?? 0) - 1;
    }
    const link = await call<{ url: string; bytes: number; fileName: string }>(
      'lifecycle.exportLink',
      { operationId },
    );
    expect(link.fileName).toBe(`tenant-${a.subdomain}.tar.gz`);
    // No session on the link: the signed token is the permission.
    const res = await adminTestApp({ session: null, lifecycleTick: false, fleetTick: false }).get(
      link.url,
    );
    expect(res.status).toBe(200);
    const bytes = Buffer.from(await res.arrayBuffer());
    expect(bytes.byteLength).toBe(link.bytes);
    const row = await operationRow(operationId);
    expect(row?.result?.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
    const archive = readArchive(bytes);
    const counts = await checkTables(archive, a.tenantId, EXPORT_ENTRY_ROWS, 'branch', held);
    expect(Object.values(counts).filter((n) => n > 0).length).toBeGreaterThan(20);
    expect(archive.entries.size).toBeGreaterThan(20);

    const calls = (await (await fetch(`${mock.url}/_mock/calls`)).json()) as { calls: string[] };
    const made = calls.calls.filter((x) => x.startsWith('POST ') && x.endsWith('/branches'));
    expect(made).toHaveLength(1);
    expect(await branches()).toEqual(['main']);
  }, 120_000);

  it('deletes B, too large for the request, in the ticks, with its certificate', async () => {
    tickMs = SHORT_TICK_MS;
    const answer = await call<{ deleted: boolean; operationId: string }>('tenants.delete', {
      tenantId: b.tenantId,
      confirmSubdomain: b.subdomain,
    });
    expect(answer.deleted).toBe(false);
    await until('the deletion of B', async () => (await stateOf(answer.operationId)) === 'done');
    tickMs = Number.POSITIVE_INFINITY;
    const slices = runs.filter((r) => r.summary.operation?.kind === 'delete');
    expect(slices.length).toBeGreaterThan(1);
    const certificate = await call<{
      operationId: string;
      subdomain: string;
      rows: Record<string, number>;
      filesRemoved: number;
      retained: { key: string; rows: number; bytes: number; sha256: string }[];
    }>('lifecycle.certificate', { tenantId: b.tenantId });
    expect(certificate).toMatchObject({
      operationId: answer.operationId,
      subdomain: b.subdomain,
    });
    expect(certificate.rows.audit_log_v2).toBeGreaterThanOrEqual(BULK + 5);
    expect(certificate.filesRemoved).toBeGreaterThanOrEqual(1);
    await checkRetained(b, certificate.retained);
  }, 120_000);

  /** The deletion's files hold the tenant's audit log exactly once, as the certificate names them. */
  async function checkRetained(
    t: Tenant,
    named: { key: string; rows: number; bytes: number; sha256: string }[],
  ): Promise<void> {
    const files = (await registered(t.tenantId)).filter((f) => f.source === 'deletion');
    expect(
      named.map((f) => [f.key, f.rows, f.bytes, f.sha256]).sort(),
      'the certificate names the registered files',
    ).toEqual(files.map((f) => [f.object_key, Number(f.rows), Number(f.bytes), f.sha256]).sort());
    const kept = new Map<string, unknown>();
    let lines = 0;
    for (const f of files.filter((x) => x.kind === 'audit')) {
      for (const line of await retainedLines(f.object_key)) {
        kept.set(String(line.id), line);
        lines += 1;
      }
    }
    expect(lines).toBe(kept.size);
    expect(kept).toEqual(audit.get(t.tenantId));
  }

  it('copies the old month and tells the billing user of C once; the owner drop waits for C', async () => {
    await until('the copy of the old month', async () => (await runRow())?.state === 'copied');
    expect((await runRow())?.expected).toMatchObject({ [a.tenantId]: 7, [c.tenantId]: 3 });
    await until('the notice of C', async () => (await automatic()).length === 1);
    const [op] = await automatic();
    expect(op?.state).toBe('queued');
    const wait = (op?.not_before.getTime() ?? 0) - cClosedAt.getTime();
    expect(wait).toBeGreaterThanOrEqual(90 * DAY);
    expect(wait).toBeLessThan(90 * DAY + HOUR);

    expect(await finishArchiveRuns({ env: db.env, now: clock(), look: archiveLook() })).toEqual([
      { databaseId: 'main', part, outcome: 'waits', for: 'deletion' },
    ]);

    for (const days of [1, 3, 6]) {
      await moveTo(new Date(cClosedAt.getTime() + (83 + days) * DAY));
      const mails = await readFakeInboxSince(cEmail, since);
      expect(mails, `notices ${days} days later`).toHaveLength(1);
      expect(JSON.stringify(mails[0])).toContain(op?.not_before.toISOString().slice(0, 10));
    }
    expect(await runRow()).toMatchObject({ state: 'copied', error_code: null });
  }, 120_000);

  it('keeps C and the export of A until the last hour of the 7 days, then removes both', async () => {
    const [op] = await automatic();
    if (!op) throw new Error('no automatic deletion of C');
    const [exported] = await sql<{ id: string }>(
      `select id::text as id from platform.tenant_operations
        where tenant_id = $1::uuid and kind = 'export'`,
      [a.tenantId],
    );
    const exportId = String(exported?.id);
    await moveTo(new Date(op.not_before.getTime() - HOUR));
    expect((await automatic()).map((x) => [x.id, x.state])).toEqual([[op.id, 'queued']]);
    expect(db.psql(`select status from platform.tenants where id = '${c.tenantId}'`)).toBe(
      'closed',
    );
    await call('lifecycle.exportLink', { operationId: exportId });

    await moveTo(new Date(op.not_before.getTime() + HOUR));
    await until('the deletion of C', async () => (await stateOf(op.id)) === 'done');
    expect((await automatic()).map((x) => x.id)).toEqual([op.id]);
    expect(await readFakeInboxSince(cEmail, since)).toHaveLength(1);
    const certificate = await call<{
      operationId: string;
      closedAt: string;
      retained: { key: string; rows: number; bytes: number; sha256: string }[];
    }>('lifecycle.certificate', { tenantId: c.tenantId });
    expect(certificate).toMatchObject({
      operationId: op.id,
      closedAt: cClosedAt.toISOString(),
    });
    await checkRetained(c, certificate.retained);
    const gone = await call<{ message: string }>(
      'lifecycle.exportLink',
      { operationId: exportId },
      404,
    );
    expect(gone.message).toBe('export_expired');
  }, 120_000);

  it('drops the old month with finishArchiveRuns once C is gone', async () => {
    // The month after the old one holds no row; the moved time makes it due when 13 months have
    // passed since its end.
    const [y, m] = month.split('-').map(Number) as [number, number];
    const next = new Date(Date.UTC(y, m, 1));
    const nextPart = `tenant_time.audit_log_v2_y${next.toISOString().slice(0, 7).replace('-', 'm')}`;
    const nextDue = Date.UTC(y, m + 1 + 13, 1) < clock().getTime();
    const due = nextDue ? [part, nextPart] : [part];
    const copied = async () =>
      (
        await sql<{ part: string }>(
          `select part from platform.archive_runs where state = 'copied' order by part`,
        )
      ).map((x) => x.part);
    await until(`the copy of ${due.join(', ')}`, async () => (await copied()).length >= due.length);
    expect(await copied()).toEqual(due);
    expect(await finishArchiveRuns({ env: db.env, now: clock(), look: archiveLook() })).toEqual(
      due.map((x) => ({
        databaseId: 'main',
        part: x,
        outcome: 'dropped',
        rows: x === part ? 7 : 0,
      })),
    );
    expect(await runRow()).toMatchObject({ state: 'done', error_code: null });
    for (const x of due) expect(db.psql(`select to_regclass('${x}') is null`)).toBe('t');
    // Staff read the month from its file: the rows the database held.
    const { items } = await call<{ items: { id: string; source: string; rows: number }[] }>(
      'lifecycle.archives',
      { tenantId: a.tenantId },
    );
    expect(items.map((f) => [f.source, f.rows])).toEqual([['archive', 7]]);
    const link = await call<{ url: string }>('lifecycle.archiveLink', { archiveId: items[0]?.id });
    const res = await app.get(link.url);
    expect(res.status).toBe(200);
    const lines = gunzipSync(Buffer.from(await res.arrayBuffer()))
      .toString('utf8')
      .trimEnd()
      .split('\n')
      .map((l) => JSON.parse(l));
    expect(lines).toEqual(oldMonth.get(a.tenantId));
  }, 60_000);

  it('leaves nothing that should be gone, and keeps the retained files and certificates', async () => {
    // One more hour with nothing to do; then no tick runs any more.
    await moveTo(new Date(clock().getTime() + HOUR));
    await ticks?.stop();
    ticks = null;

    // What staff asked for as a task is kept for a day by the database's own clock, which no case moves:
    // the day goes by here, and the clean-up of the next pass takes the rows.
    await sql(
      `update platform.staff_tenant_tasks
          set created_at = created_at - interval '25 hours',
              finished_at = finished_at - interval '25 hours'`,
    );
    await sql('select * from platform_api.staff_tasks_clean()');

    // No row of B or C in any tenant table, nor in a platform table but the three that stay.
    const names = (await tenantTables('tenant')).map((t) => t.name);
    for (const t of [b, c]) {
      const left = Object.entries(await rowCounts('tenant', t.tenantId, names));
      expect(left.length).toBeGreaterThan(20);
      expect(left.filter(([, n]) => n > 0)).toEqual([]);
      const platform = await sql<{ name: string }>(
        `select c.table_name::text as name from information_schema.columns c
           join information_schema.tables t using (table_schema, table_name)
          where c.table_schema = 'platform' and c.column_name = 'tenant_id'
            and t.table_type = 'BASE TABLE' order by 1`,
      );
      const holding: string[] = [];
      for (const { name } of platform) {
        const [n] = await sql<{ n: number }>(
          `select count(*)::int as n from platform."${name}" where tenant_id::text = $1`,
          [t.tenantId],
        );
        if (Number(n?.n) > 0) holding.push(name);
      }
      expect(holding).toEqual(['deletion_certificates', 'retained_archives', 'tenant_operations']);
    }
    const tenants = await sql<{ id: string }>('select id::text as id from platform.tenants');
    expect(tenants.map((t) => t.id)).toEqual([a.tenantId]);
    const live = await rowCounts('tenant', a.tenantId, names);
    expect(Object.values(live).filter((n) => n > 0).length).toBeGreaterThan(20);

    // No object under t/<B>/ or t/<C>/; the object of A is there.
    const owners = new Set(filesUnder(stores.objectsDir).map((f) => f.split('/')[1]));
    expect([...owners]).toEqual([a.tenantId]);

    // The ops store holds the registered retained files and nothing else (no export, no pending).
    const retained = await sql<{ key: string }>(
      'select object_key as key from platform.retained_archives where removed_at is null order by 1',
    );
    // Beside them only the entry of each deletion on the list outside the databases.
    const entries = await sql<{ key: string }>(
      `select 'deletions/' || tenant_id || '/' || operation_id || '.json.gz' as key
         from platform.deletion_certificates`,
    );
    expect(entries).toHaveLength(2);
    expect(filesUnder(stores.opsDir)).toEqual([...entries, ...retained].map((r) => r.key).sort());
    const keys = retained.map((r) => r.key);
    // B may have been deleted before the copy reached it; its deletion kept the month as well.
    for (const t of [a, c]) {
      expect(keys).toContain(`retained/${t.tenantId}/audit/${month}-archive.jsonl.gz`);
    }
    for (const t of [b, c]) {
      expect(
        keys.some((k) => k.startsWith(`retained/${t.tenantId}/audit/${month}-deletion-`)),
      ).toBe(true);
    }

    // No open operation, no lease, no failed one; no branch of an export.
    const open = await sql(
      `select id from platform.tenant_operations where state <> 'done' or lease_until is not null`,
    );
    expect(open).toEqual([]);
    expect(
      await sql('select part from platform.archive_runs where lease_until is not null'),
    ).toEqual([]);
    expect((await branches()).filter((x) => x.startsWith(EXPORT_BRANCH_PREFIX))).toEqual([]);

    // No tick met an error, and each way was driven by what it says.
    expect(runs.flatMap((r) => Object.keys(r.summary.errors))).toEqual([]);
    expect(fleetErrors).toEqual([]);
    expect(askedStripe).toBe(true);
    const worked = (by: LifecycleRun['by']) =>
      runs.filter((r) => r.by === by && r.summary.operation !== null).length;
    if (worker) expect(worked('worker')).toBeGreaterThan(0);
    else {
      expect(worked('cron')).toBeGreaterThan(1);
      expect(runs.every((r) => r.by === 'cron')).toBe(true);
    }
    // The alert rules of the lifecycle ran on the same cron calls: the info alert of C's deletion
    // opened and is resolved, and none of them is open.
    const alerts = await sql<{ code: string; resolved: boolean }>(
      `select code, resolved_at is not null as resolved from platform.alerts
        where code in ('deletion_due', 'lifecycle_failed', 'archive_refused') order by code`,
    );
    expect(alerts).toEqual([{ code: 'deletion_due', resolved: true }]);
  }, 120_000);
});
