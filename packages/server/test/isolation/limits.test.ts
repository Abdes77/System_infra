// K1, the attack cases of track T06C (docs/design/part-06.md 5.2): the request buckets, the cap on
// database work, the CSV import that a job writes for its importer, `usage_now` and the staff
// report, attacked through the real request path (the app of src/testing.ts) in the world of
// world.ts. Tenant A is the attacker's, B the target; cases 1 to 4 also attack one user of A from
// another (and the importer's own rights). Each case has a control that shows the same request or
// job does its work where it belongs, so a refusal or an unchanged row is the boundary's and not a
// broken input's; after every case nothing of B has changed (`fingerprint`). The `T06C review`
// cases are what the review of the diffs of T06CS04 to T06CS07 found uncovered.
//
// The job `records.import` is registered with options of this file: `stageOf` reads the real
// billing stage of the platform, after a hook a case may set (it runs at the start of each run,
// before any row of the run), and `batchRows` is 1 where a case stands between two slices. Nothing
// here waits 2 seconds: the busy cases shorten the wait with the test seam.
import './faults.ts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fairUseOf } from '@erp/config';
import {
  applyDraftOps,
  getDraft,
  listVersions,
  publish,
  resetLoaderCaches,
} from '@erp/config/server';
import {
  type BillingStageName,
  commitChange,
  getTenantDb,
  platformApi,
  setTenantWorkLimit,
  TENANT_WORK_DEFAULT,
  TENANT_WORK_WAIT_MS,
  TenantBusyError,
  tenantWorkInUse,
  tenantWorkSettingsOf,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { setTenantWorkWaitMs, withConn } from '@erp/db/testing';
import { jobEvent } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { recordTablesOf, testJsonColumn } from '@erp/records/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { STAFF_ROLES } from '../../../api-contract-admin/src/index.ts';
import { adminTestApp, staffApp } from '../../../server-admin/src/testing.ts';
import { registerServerJobs } from '../../src/index.ts';
import {
  RECORDS_IMPORT_JOB,
  type RecordsImportOptions,
  registerRecordsImportJob,
} from '../../src/jobs/records-import.ts';
import { quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import { memoryRateStore, rateKey } from '../../src/limits/rate.ts';
import { signInAs, type TestApp, type TestSession, testApp } from '../../src/testing.ts';
import { type CallOptions, callAs } from './api.ts';
import {
  APP_HOST,
  asTableOwner,
  changed,
  createWorld,
  fingerprint,
  leaksOf,
  type Tenant,
  type World,
} from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

// The world's jobs (invitation mails among them) run with the imports.
process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'inbox-k1-limits-'));
delete process.env.RESEND_API_KEY;

const actor = { userId: null, staffId: null, requestId: 'k1-limits' };
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const today = (): string => new Date().toISOString().slice(0, 10);

/** What a case may do at the start of each run of `records.import` (`run` counts from 1). */
const hook: { before: null | ((run: number) => Promise<void>); runs: number } = {
  before: null,
  runs: 0,
};
/** The options `records.import` is registered with: the real stage, after the hook. */
const importOptions: RecordsImportOptions = {
  stageOf: async (tenantId) => {
    hook.runs += 1;
    await hook.before?.(hook.runs);
    return (await platformApi().billing_stage(tenantId)).stage;
  },
};

const app = testApp();
let w: World;
/** B as `beforeAll` left it: no case may change it. */
let bBefore: Record<string, string>;
/** A member of A other than the owner (the shared role), signed in on A's host. */
let memberOfA: TestSession;
/** The spare member of A, signed in on A's host (case 4 removes them). */
let spareOfA: TestSession;
/** The member of both tenants, signed in on B's host. */
let dualOnB: TestSession;

beforeAll(async () => {
  resetJobs();
  // Before `registerServerJobs`, which then keeps this definition (it registers a known job once).
  registerRecordsImportJob(importOptions);
  registerServerJobs();
  w = await createWorld(app);
  memberOfA = await signInAs(w.a.memberEmail, w.a.ids.host);
  spareOfA = await signInAs(w.a.spareEmail, w.a.ids.host);
  dualOnB = await signInAs(w.dual.email, w.b.ids.host);
  // The world's own outbox of A (mails, ingest, prints) is worked off once, so a case's run of the
  // jobs is its own.
  await runJobsUntilIdle({ tenantIds: [w.a.ids.tenantId] });
  bBefore = await fingerprint(w.b);
}, 240_000);

afterEach(async () => {
  hook.before = null;
  delete importOptions.batchRows;
  vi.unstubAllEnvs();
  setTenantWorkWaitMs(null);
  // A case may leave a tenant's cap enforced or lowered (case 7 sets 1): back to the default of
  // the limits `{}` (observe, 4 places), so no later case depends on the order of the cases.
  for (const t of [w.a, w.b]) setTenantWorkLimit(t.ids.tenantId, tenantWorkSettingsOf({}));
  expect(changed(bBefore, await fingerprint(w.b)), 'B changed').toEqual([]);
});

afterAll(async () => {
  await closeJobsHarness();
  const ids = [w.a.ids.tenantId, w.b.ids.tenantId];
  await withConn('dispatch', 'tenant', async (conn) => {
    await conn.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await conn.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
  resetJobs();
}, 30_000);

const asA = (): CallOptions => ({ host: w.a.ids.host, cookie: w.a.owner.cookie });
const asB = (): CallOptions => ({ host: w.b.ids.host, cookie: w.b.owner.cookie });
const as = (s: TestSession, host: string): CallOptions => ({ host, cookie: s.cookie });
const call = (who: CallOptions, path: string, input?: unknown, on: TestApp = app) =>
  callAs(on, who, path, input);

interface Full {
  status: number;
  data: { code?: string; data?: unknown } & Record<string, unknown>;
  /** Every header of the answer as `name: value` lines. */
  headers: string;
  ms: number;
}
/** A call that keeps the answer's headers and how long it took. */
async function fetchAs(on: TestApp, who: CallOptions, path: string, input?: unknown) {
  const started = performance.now();
  const res = await on.fetch(
    new Request(`https://${who.host}/api/rpc/${path.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${who.host}`,
        'content-type': 'application/json',
        ...(who.cookie ? { cookie: who.cookie } : {}),
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
  const headers = [...res.headers.entries()].map(([k, v]) => `${k}: ${v}`).join('\n');
  return {
    status: res.status,
    data: (body.json ?? body) as Full['data'],
    headers,
    ms: performance.now() - started,
  } satisfies Full;
}

/** Nothing of B in an answer: no sentinel, no id of B alone, and none of `numbers`. */
function namesNothingOfB(answer: { data: unknown; headers?: string }, numbers: number[] = []) {
  expect(leaksOf(answer.data, w.b)).toEqual([]);
  const text = `${JSON.stringify(answer.data)}\n${answer.headers ?? ''}`;
  expect(text).not.toContain(w.b.ids.tenantId);
  expect(text).not.toContain(w.b.sentinel);
  for (const n of numbers) expect(text).not.toMatch(new RegExp(`\\b${n}\\b`));
}

/** The CSV of `n` rows of the shared type's name field, each starting with `tag`. */
const names = (tag: string, n: number) =>
  `x_name\r\n${Array.from({ length: n }, (_, i) => `${tag} ${i + 1}`).join('\r\n')}\r\n`;

/** The live records of the shared type of `t` whose name starts with `tag `. */
async function rowsNamed(t: Tenant, tag: string) {
  const { records } = await recordTablesOf(t.db, w.shared.sharedTypeId);
  const json = testJsonColumn(w.shared.sharedTypeId);
  return (await asTableOwner(
    t.ids.tenantId,
    `select id::text as id, ${json} as data from ${records}
      where type_id = $1::uuid and deleted_at is null and ${json}->>$2 like $3`,
    [w.shared.sharedTypeId, w.shared.nameFieldId, `${tag} %`],
  )) as { id: string; data: Record<string, unknown> }[];
}

interface ImportState {
  status: string;
  next_row: number;
  created: number;
  failed: number;
  created_by: string;
  errors: { row: number; field: string | null; message: string }[];
  chunks: number;
}
/** An import of A as stored, with the number of its chunks. */
async function importOf(importId: string, t: Tenant = w.a): Promise<ImportState | null> {
  const [row] = await asTableOwner(
    t.ids.tenantId,
    `select status, next_row, created, failed, created_by::text as created_by, errors,
            (select count(*)::int from tenant.import_chunks k
              where k.tenant_id = i.tenant_id and k.import_id = i.id) as chunks
       from tenant.imports i where tenant_id = $1::uuid and id = $2::uuid`,
    [t.ids.tenantId, importId],
  );
  return (row ?? null) as ImportState | null;
}

/** The imports of A that `userId` started. */
const importsBy = async (userId: string) =>
  (
    await asTableOwner(
      w.a.ids.tenantId,
      'select count(*)::int as n from tenant.imports where tenant_id = $1::uuid and created_by = $2::uuid',
      [w.a.ids.tenantId, userId],
    )
  )[0]?.n;

async function start(who: CallOptions, csv: string, mode: 'create' | 'upsert' = 'create') {
  const res = await call(who, 'records.importStart', {
    typeId: w.shared.sharedTypeId,
    mode,
    csv,
  });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as { importId: string }).importId;
}

/** Runs A's jobs; answers the outcomes of the runs of `records.import`. */
async function runImports(): Promise<string[]> {
  const ran = await runJobsUntilIdle({ tenantIds: [w.a.ids.tenantId] });
  return ran.filter((r) => r.job === RECORDS_IMPORT_JOB).map((r) => r.outcome);
}

/** Gives a user of A exactly these roles, as seen at once (the role cache is cleared). */
async function rolesOf(userId: string, roleIds: string[]): Promise<void> {
  await setUserRoles(w.a.db, actor, userId, roleIds);
  resetLoaderCaches();
}

/** Sets the tenant's overdue payment so that its billing stage is `stage` (default 14/30 days). */
async function setStage(t: Tenant, stage: BillingStageName): Promise<void> {
  const daysBack = { ok: null, past_due: 1, restricted: 15, shut: 31 }[stage];
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
       values ($1::uuid, $2, now())
       on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
      [t.ids.tenantId, daysBack === null ? null : new Date(Date.now() - daysBack * 86_400_000)],
    ),
  );
  expect((await platformApi().billing_stage(t.ids.tenantId)).stage).toBe(stage);
}

/** Lays `limits` over the tenant's override, or removes these keys again (`null`). */
async function override(t: Tenant, limits: Record<string, number>, remove = false) {
  await withConn('migrator', 'platform', (c) =>
    remove
      ? c.query(
          'update platform.tenant_overrides set limits = limits - $2::text[] where tenant_id = $1::uuid',
          [t.ids.tenantId, Object.keys(limits)],
        )
      : c.query(
          `insert into platform.tenant_overrides (tenant_id, limits) values ($1::uuid, $2::jsonb)
           on conflict (tenant_id) do update
             set limits = platform.tenant_overrides.limits || $2::jsonb`,
          [t.ids.tenantId, JSON.stringify(limits)],
        ),
  );
}

/** Transactions of the tenant (role `client`) that each hold a place until `release()`. */
async function hold(tenantId: string, count: number) {
  let release: () => void = () => {};
  const until = new Promise<void>((resolve) => {
    release = resolve;
  });
  const running: Promise<void>[] = [];
  const done: Promise<unknown>[] = [];
  for (let i = 0; i < count; i += 1) {
    let started: () => void = () => {};
    running.push(
      new Promise<void>((resolve) => {
        started = resolve;
      }),
    );
    done.push(
      getTenantDb(tenantId).read(async () => {
        started();
        await until;
      }),
    );
  }
  await Promise.all(running);
  return {
    async release() {
      release();
      await Promise.all(done);
    },
  };
}

/** The items of a `limits.status` answer by key. */
const itemsOf = (data: unknown) =>
  Object.fromEntries(
    (
      (data as { items: { key: string; used: number | null; limit: number | null }[] }).items ?? []
    ).map((i) => [i.key, i]),
  );

describe('T06C attacks (docs/design/part-06.md 5.2)', () => {
  it('T06C attack 1: an importId of another tenant, of another user of the same tenant, or of the same user in another tenant is NOT_FOUND for status and cancel, and changes nothing', async () => {
    // Control: the owner reads their own import.
    const own = await call(asA(), 'records.importStatus', { importId: w.a.ids.importId });
    expect(own.status, JSON.stringify(own.data)).toBe(200);
    expect(own.data).toMatchObject({ status: 'running', rows: 1 });
    const aImport = await importOf(w.a.ids.importId);

    // Tenant A's owner, B's import.
    for (const path of ['records.importStatus', 'records.importCancel']) {
      const res = await call(asA(), path, { importId: w.b.ids.importId });
      expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(404);
      expect((res.data as { code?: string }).code).toBe('NOT_FOUND');
      expect(leaksOf(res.data, w.b, [w.b.ids.importId])).toEqual([]);
    }
    // Another member of A, the owner's import.
    for (const path of ['records.importStatus', 'records.importCancel']) {
      const res = await call(as(memberOfA, w.a.ids.host), path, { importId: w.a.ids.importId });
      expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(404);
      expect((res.data as { code?: string }).code).toBe('NOT_FOUND');
    }
    expect(await importOf(w.a.ids.importId)).toEqual(aImport);

    // The member of both tenants: their own import in A, asked for on B's host.
    const dualOnA = as(w.dual.onA, w.a.ids.host);
    const dualImport = await start(dualOnA, names('k1c1dual', 1));
    for (const path of ['records.importStatus', 'records.importCancel']) {
      const res = await call(as(dualOnB, w.b.ids.host), path, { importId: dualImport });
      expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(404);
      expect((res.data as { code?: string }).code).toBe('NOT_FOUND');
    }
    expect(await importOf(dualImport)).toMatchObject({ status: 'queued', chunks: 1 });
    // Control: on A's host the same user cancels it.
    const cancelled = await call(dualOnA, 'records.importCancel', { importId: dualImport });
    expect(cancelled.data).toEqual({ status: 'cancelled' });
    expect(await runImports()).toEqual(['done']);
    expect(await rowsNamed(w.a, 'k1c1dual')).toEqual([]);
  }, 60_000);

  it('T06C attack 2: an import into a type the importer may not create writes no row, in the request and in the job', async () => {
    const memberId = w.a.ids.memberId;
    const member = as(memberOfA, w.a.ids.host);
    try {
      // A's own role holds no right on the shared type.
      await rolesOf(memberId, [w.a.ids.roleId]);
      const before = await importsBy(memberId);
      const refused = await call(member, 'records.importStart', {
        typeId: w.shared.sharedTypeId,
        mode: 'create',
        csv: names('k1c2req', 2),
      });
      expect(refused.status, JSON.stringify(refused.data)).toBe(403);
      expect(await importsBy(memberId)).toBe(before);
      // As `importCsv` refuses the same file.
      const inline = await call(member, 'records.importCsv', {
        typeId: w.shared.sharedTypeId,
        mode: 'create',
        dryRun: false,
        csv: names('k1c2req', 2),
      });
      expect(inline.status).toBe(403);
      expect(await rowsNamed(w.a, 'k1c2req')).toEqual([]);

      // Started with the right, which is gone when the job runs.
      await rolesOf(memberId, [w.shared.roleId]);
      const id = await start(member, names('k1c2job', 2));
      await rolesOf(memberId, [w.a.ids.roleId]);
      expect(await runImports()).toEqual(['done']);
      expect(await importOf(id)).toMatchObject({
        status: 'failed',
        errors: [{ row: 1, field: null, message: 'forbidden' }],
        chunks: 0,
      });
      expect(await rowsNamed(w.a, 'k1c2job')).toEqual([]);
    } finally {
      await rolesOf(memberId, [w.shared.roleId]);
    }
    // Control: with the right, the member's import writes its rows.
    const id = await start(member, names('k1c2ok', 2));
    expect(await runImports()).toEqual(['done']);
    expect(await importOf(id)).toMatchObject({ status: 'done', created: 2 });
    expect(await rowsNamed(w.a, 'k1c2ok')).toHaveLength(2);
  }, 60_000);

  it('T06C attack 3: a read-only or hidden field in the CSV is refused as in importCsv, by importStart and in the job', async () => {
    // A role of A that reads, creates and updates the shared type, `x_code` read-only and
    // `x_link` hidden, published as a tenant publishes one.
    const roleId = newId();
    const draft = await getDraft(w.a.db);
    const view = await applyDraftOps(w.a.db, actor, {
      expectedRev: draft?.rev ?? 0,
      ops: [
        {
          op: 'add',
          object: {
            id: roleId,
            kind: 'role',
            key: 'x_import_limited',
            body: {
              name: { en: 'Import limited' },
              grants: {},
              rules: {
                [w.shared.sharedTypeId]: {
                  read: { allow: true },
                  create: { allow: true },
                  update: { allow: true },
                  fields: { [w.shared.uniqueFieldId]: 'readonly', [w.shared.refFieldId]: 'hidden' },
                },
              },
            },
          },
        },
      ],
    });
    const versions = await listVersions(w.a.db);
    await publish(w.a.db, actor, {
      baseVersion: Math.max(...versions.map((v) => v.version)),
      expectedRev: view.rev,
    });
    const memberId = w.a.ids.memberId;
    const member = as(memberOfA, w.a.ids.host);
    const hidden = 'x_name,x_link\r\nk1c3hid 1,\r\n';
    try {
      await rolesOf(memberId, [roleId]);
      // Hidden: `importCsv` reports the column unknown; `importStart` refuses it the same way.
      const inline = await call(member, 'records.importCsv', {
        typeId: w.shared.sharedTypeId,
        mode: 'create',
        dryRun: false,
        csv: hidden,
      });
      expect(inline.status).toBe(200);
      expect(inline.data).toMatchObject({
        created: 0,
        failed: 1,
        errors: [{ row: 1, field: 'x_link', message: 'unknown_column' }],
      });
      const started = await call(member, 'records.importStart', {
        typeId: w.shared.sharedTypeId,
        mode: 'create',
        csv: hidden,
      });
      expect(started.status, JSON.stringify(started.data)).toBe(422);
      expect(started.data).toMatchObject({
        code: 'VALIDATION',
        data: { issues: [{ path: 'csv.header.x_link', code: 'unknown_column' }] },
      });

      // Hidden in the job: started while the field was visible, run after it was hidden.
      await rolesOf(memberId, [w.shared.roleId]);
      const hiddenJob = await start(member, hidden);
      await rolesOf(memberId, [roleId]);
      expect(await runImports()).toEqual(['done']);
      const failed = await importOf(hiddenJob);
      expect(failed).toMatchObject({ status: 'failed', failed: 1, chunks: 0 });
      expect(failed?.errors).toEqual((inline.data as { errors: unknown[] }).errors);
      expect(await rowsNamed(w.a, 'k1c3hid')).toEqual([]);

      // Read-only: the job handles the column as `importCsv` does (the value is not written).
      const readonlyJob = await start(member, 'x_name,x_code\r\nk1c3rojob 1,k1c3-code-job\r\n');
      expect(await runImports()).toEqual(['done']);
      const ro = await call(member, 'records.importCsv', {
        typeId: w.shared.sharedTypeId,
        mode: 'create',
        dryRun: false,
        csv: 'x_name,x_code\r\nk1c3roinline 1,k1c3-code-inline\r\n',
      });
      expect(ro.status).toBe(200);
      const report = ro.data as { created: number; failed: number; errors: unknown[] };
      const state = await importOf(readonlyJob);
      expect(state).toMatchObject({
        status: 'done',
        created: report.created,
        failed: report.failed,
      });
      expect(state?.errors).toEqual(report.errors);
      const [job] = await rowsNamed(w.a, 'k1c3rojob');
      const [request] = await rowsNamed(w.a, 'k1c3roinline');
      expect(job?.data[w.shared.uniqueFieldId] ?? null).toEqual(
        request?.data[w.shared.uniqueFieldId] ?? null,
      );
      expect(job?.data[w.shared.uniqueFieldId] ?? null).toBeNull();
    } finally {
      await rolesOf(memberId, [w.shared.roleId]);
    }
  }, 60_000);

  it('T06C attack 4: an importer removed during the import stops it (failed), no row after; a tenant in the stage restricted or shut gets no row from a running import', async () => {
    importOptions.batchRows = 1;
    // The spare member starts three rows; before the second slice the owner removes them.
    const id = await start(as(spareOfA, w.a.ids.host), names('k1c4gone', 3));
    hook.runs = 0;
    hook.before = async (run) => {
      if (run !== 2) return;
      const removed = await call(asA(), 'members.remove', { userId: w.a.ids.spareId });
      expect(removed.status, JSON.stringify(removed.data)).toBe(200);
    };
    await runImports();
    expect(await importOf(id)).toMatchObject({
      status: 'failed',
      next_row: 1,
      chunks: 0,
      errors: [{ row: 0, field: null, message: 'no_access' }],
    });
    expect(await rowsNamed(w.a, 'k1c4gone')).toHaveLength(1);
    // And no row after: a later run of the jobs writes nothing more.
    await runImports();
    expect(await rowsNamed(w.a, 'k1c4gone')).toHaveLength(1);
    const after = await call(as(spareOfA, w.a.ids.host), 'records.importStatus', { importId: id });
    expect(after.status).not.toBe(200);

    for (const stage of ['restricted', 'shut'] as const) {
      const tag = `k1c4${stage}`;
      const running = await start(asA(), names(tag, 3));
      hook.runs = 0;
      hook.before = async (run) => {
        if (run === 2) await setStage(w.a, stage);
      };
      try {
        await runImports();
        // The first slice wrote one row; the run that found the stage paused with none.
        expect(await importOf(running)).toMatchObject({ status: 'running', next_row: 1 });
        expect(await rowsNamed(w.a, tag)).toHaveLength(1);
      } finally {
        hook.before = null;
        await setStage(w.a, 'ok');
      }
      // Control: the owner can still stop it once the stage is `ok` (a new app reads the stage).
      const stopped = await call(asA(), 'records.importCancel', { importId: running }, testApp());
      expect(stopped.data).toEqual({ status: 'cancelled' });
      expect(await rowsNamed(w.a, tag)).toHaveLength(1);
    }
  }, 60_000);

  it('T06C attack 5: tenant A at its limits (buckets empty in enforce, every db.concurrent place taken) changes nothing for tenant B: B answers 200 without waiting', async () => {
    vi.stubEnv('LIMITS_ENFORCE', '1');
    const store = memoryRateStore();
    const limited = testApp({ rateStore: store });
    const fair = fairUseOf({});
    const a = w.a.ids.tenantId;
    expect(store.hit(rateKey(a), fair.rateTenant, fair.rateTenant).ok).toBe(true);
    expect(
      store.hit(rateKey(a, { kind: 'user', id: w.a.ids.ownerId }), fair.rateUser, fair.rateUser).ok,
    ).toBe(true);
    setTenantWorkLimit(a, { max: TENANT_WORK_DEFAULT, enforce: true });
    const held = await hold(a, TENANT_WORK_DEFAULT);
    try {
      // Controls: A is refused by its bucket, and a transaction of A finds no place.
      const refused = await fetchAs(limited, asA(), 'me.get');
      expect(refused.status).toBe(429);
      expect(refused.data.code).toBe('RATE_LIMITED');
      setTenantWorkWaitMs(100);
      await expect(getTenantDb(a).read(async () => 1)).rejects.toBeInstanceOf(TenantBusyError);
      setTenantWorkWaitMs(null);

      const reads: [string, unknown][] = [
        ['me.get', undefined],
        ['limits.status', undefined],
        ['records.get', { typeId: w.shared.sharedTypeId, id: w.b.ids.recordId }],
        ['records.list', { typeId: w.shared.sharedTypeId, limit: 50 }],
      ];
      for (const [path, input] of reads) {
        const res = await fetchAs(limited, asB(), path, input);
        expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(200);
        expect(res.ms, path).toBeLessThan(TENANT_WORK_WAIT_MS);
      }
      // B never took one of A's places: all are still A's.
      expect(tenantWorkInUse(a)).toBe(TENANT_WORK_DEFAULT);
      expect(tenantWorkInUse(w.b.ids.tenantId)).toBe(0);
    } finally {
      await held.release();
    }
  }, 60_000);

  it('T06C attack 6: a 429 or 402 body and its headers name nothing of another tenant (no id, key, count or name of B)', async () => {
    vi.stubEnv('LIMITS_ENFORCE', '1');
    const a = w.a.ids.tenantId;
    const b = w.b.ids.tenantId;
    const fair = fairUseOf({});
    // B's buckets and places at counts no answer to A may show.
    const store = memoryRateStore();
    const limited = testApp({ rateStore: store });
    store.hit(rateKey(b), fair.rateTenant, 3217);
    store.hit(rateKey(b, { kind: 'user', id: w.b.ids.ownerId }), fair.rateUser, 389);
    const bNumbers = [3217, fair.rateTenant - 3217, 389, fair.rateUser - 389];

    // 429 RATE_LIMITED.
    store.hit(rateKey(a), fair.rateTenant, fair.rateTenant);
    const rate = await fetchAs(limited, asA(), 'records.list', {
      typeId: w.shared.sharedTypeId,
      limit: 50,
    });
    expect(rate.status).toBe(429);
    expect(rate.data).toMatchObject({ code: 'RATE_LIMITED', data: { scope: 'tenant' } });
    expect(rate.headers).toMatch(/retry-after: \d+/);
    namesNothingOfB(rate, bNumbers);

    // 429 TENANT_BUSY, B holding three places meanwhile.
    const fresh = testApp({ rateStore: memoryRateStore() });
    setTenantWorkLimit(a, { max: TENANT_WORK_DEFAULT, enforce: true });
    const heldA = await hold(a, TENANT_WORK_DEFAULT);
    const heldB = await hold(b, 3);
    setTenantWorkWaitMs(100);
    try {
      const busy = await fetchAs(fresh, asA(), 'records.list', {
        typeId: w.shared.sharedTypeId,
        limit: 50,
      });
      expect(busy.status, JSON.stringify(busy.data)).toBe(429);
      expect(busy.data).toMatchObject({ code: 'TENANT_BUSY', data: { retryAfterSeconds: 1 } });
      expect(busy.data.data).toEqual({ retryAfterSeconds: 1 });
      namesNothingOfB(busy, bNumbers);
    } finally {
      setTenantWorkWaitMs(null);
      await heldA.release();
      await heldB.release();
    }

    // 402 QUOTA_EXCEEDED: A's own numbers, never B's.
    const day = today();
    await platformApi().usage_add([
      { tenantId: a, day, metric: 'records', value: 9, set: true },
      { tenantId: b, day, metric: 'records', value: 424242, set: true },
    ]);
    await override(w.a, { 'records.count': 7 });
    await override(w.b, { 'records.count': 515151 });
    const kept = setQuotaUsage(quotaUsageCache());
    try {
      const quotaApp = testApp({ rateStore: memoryRateStore() });
      const answers = [
        await fetchAs(quotaApp, asA(), 'records.create', {
          typeId: w.shared.sharedTypeId,
          values: { [w.shared.nameFieldId]: 'k1c6 over' },
        }),
        await fetchAs(quotaApp, asA(), 'records.importStart', {
          typeId: w.shared.sharedTypeId,
          mode: 'create',
          csv: names('k1c6 over', 1),
        }),
      ];
      for (const quota of answers) {
        expect(quota.status, JSON.stringify(quota.data)).toBe(402);
        expect(quota.data).toMatchObject({ code: 'QUOTA_EXCEEDED' });
        expect(quota.data.data).toEqual({ key: 'records.count', used: 9, limit: 7 });
        namesNothingOfB(quota, [...bNumbers, 424242, 515151]);
      }
    } finally {
      setQuotaUsage(kept);
      await override(w.a, { 'records.count': 0 }, true);
      await override(w.b, { 'records.count': 0 }, true);
    }
    expect(await rowsNamed(w.a, 'k1c6 over')).toEqual([]);
    // B's override row was given a limit and had it removed again (a row made for it stays, with
    // no limit of this case): only that row may differ, and the fingerprint is read anew.
    const after = await fingerprint(w.b);
    expect(changed(bBefore, after).filter((k) => k !== 'platform.tenant_overrides')).toEqual([]);
    bBefore = after;
  }, 60_000);

  it('T06C attack 7: the tenant set by inTenantTransaction is unchanged for a transaction that waited for a place', async () => {
    const a = w.a.ids.tenantId;
    const b = w.b.ids.tenantId;
    setTenantWorkLimit(a, { max: 1, enforce: true });
    setTenantWorkLimit(b, { max: 1, enforce: true });
    const heldA = await hold(a, 1);
    const heldB = await hold(b, 1);
    const ended: string[] = [];
    const seen = (tenantId: string, tag: string) =>
      getTenantDb(tenantId)
        .read(async (tx) => {
          const [row] = await tx.query<{ t: string }>(
            `select current_setting('app.tenant_id', true) as t`,
          );
          return { set: row?.t, tx: tx.tenantId };
        })
        .finally(() => ended.push(tag));
    const waits = [seen(a, 'a1'), seen(b, 'b1'), seen(a, 'a2'), seen(b, 'b2')];
    await sleep(50);
    // All four wait: no place of the other tenant was taken for them.
    expect(ended).toEqual([]);
    await heldB.release();
    await heldA.release();
    expect(await Promise.all(waits)).toEqual([
      { set: a, tx: a },
      { set: b, tx: b },
      { set: a, tx: a },
      { set: b, tx: b },
    ]);
    expect(tenantWorkInUse(a)).toBe(0);
    expect(tenantWorkInUse(b)).toBe(0);

    // Through the request path: A's request waits for a place while B's answers, then A's answers
    // with A's own data.
    vi.stubEnv('LIMITS_ENFORCE', '1');
    const fresh = testApp({ rateStore: memoryRateStore() });
    setTenantWorkLimit(a, { max: TENANT_WORK_DEFAULT, enforce: true });
    const full = await hold(a, TENANT_WORK_DEFAULT);
    const waiting = fetchAs(fresh, asA(), 'records.get', {
      typeId: w.shared.sharedTypeId,
      id: w.a.ids.recordId,
    });
    const other = await fetchAs(fresh, asB(), 'records.get', {
      typeId: w.shared.sharedTypeId,
      id: w.b.ids.recordId,
    });
    expect(other.status).toBe(200);
    expect(JSON.stringify(other.data)).toContain(w.b.sentinel);
    await sleep(100);
    await full.release();
    const answered = await waiting;
    expect(answered.status, JSON.stringify(answered.data)).toBe(200);
    expect(answered.ms).toBeGreaterThanOrEqual(100);
    expect(answered.data).toMatchObject({ id: w.a.ids.recordId });
    expect(JSON.stringify(answered.data)).toContain(w.a.sentinel);
    namesNothingOfB(answered);
  }, 60_000);

  it("T06C attack 8: usage_now with B's id through the client role returns only B's rows, and limits.status of A never shows B's numbers", async () => {
    const a = w.a.ids.tenantId;
    const b = w.b.ids.tenantId;
    const day = today();
    await platformApi().usage_add([
      { tenantId: a, day, metric: 'records', value: 31, set: true },
      { tenantId: a, day, metric: 'storage_bytes', value: 47, set: true },
      { tenantId: b, day, metric: 'records', value: 424243, set: true },
      { tenantId: b, day, metric: 'storage_bytes', value: 535353, set: true },
    ]);
    // The client role, its session set to A, asks for B: B's rows, as B's own reading gives.
    const viaClient = await withConn('client', 'platform', async (c) => {
      await c.query(`select set_config('app.tenant_id', $1, false)`, [a]);
      return c.query<{ metric: string; latest: string; month_sum: string }>(
        `select metric, latest::text as latest, month_sum::text as month_sum
           from platform_api.usage_now($1::uuid) order by metric`,
        [b],
      );
    });
    // B's rows read from the table by the migrator: the oracle.
    const ofB = await withConn('migrator', 'platform', (c) =>
      c.query<{ metric: string; latest: string; month_sum: string }>(
        `select metric, (array_agg(value order by day desc))[1]::text as latest,
                coalesce(sum(value) filter (
                  where day >= date_trunc('month', now() at time zone 'utc')::date), 0)::text
                  as month_sum
           from platform.usage_daily
          where tenant_id = $1::uuid and day >= (now() at time zone 'utc')::date - 35
          group by metric order by metric`,
        [b],
      ),
    );
    expect(viaClient).toEqual(ofB);
    const byMetric = Object.fromEntries(viaClient.map((r) => [r.metric, r.latest]));
    expect(byMetric.records).toBe('424243');
    expect(byMetric.storage_bytes).toBe('535353');
    expect(JSON.stringify(viaClient)).not.toContain(a);

    // `limits.status` of A: A's usage, buckets and places, none of B's, while B is busy.
    const fair = fairUseOf({});
    const store = memoryRateStore();
    const statusApp = testApp({ rateStore: store });
    store.hit(rateKey(b), fair.rateTenant, 777);
    store.hit(rateKey(b, { kind: 'user', id: w.dual.userId }), fair.rateUser, 555);
    const kept = setQuotaUsage(quotaUsageCache());
    const heldB = await hold(b, 3);
    try {
      for (const who of [asA(), as(w.dual.onA, w.a.ids.host)]) {
        const status = await fetchAs(statusApp, who, 'limits.status');
        expect(status.status, JSON.stringify(status.data)).toBe(200);
        const items = itemsOf(status.data);
        expect(items['records.count']?.used).toBe(31);
        expect(items['storage.bytes']?.used).toBe(47);
        expect(items['rate.tenant']?.used).toBeLessThan(10);
        expect(items['rate.user']?.used).toBeLessThan(10);
        expect(items['db.concurrent']?.used).toBeLessThan(3);
        namesNothingOfB(status, [424243, 535353, 777, 555]);
      }
    } finally {
      await heldB.release();
    }
    try {
      // Control: B's own status shows B's numbers, and the member of both sees B's bucket on B.
      const statusOfB = await fetchAs(statusApp, as(dualOnB, w.b.ids.host), 'limits.status');
      expect(statusOfB.status).toBe(200);
      const items = itemsOf(statusOfB.data);
      expect(items['records.count']?.used).toBe(424243);
      expect(items['rate.tenant']?.used).toBeGreaterThanOrEqual(778);
      expect(items['rate.user']?.used).toBeGreaterThanOrEqual(556);
    } finally {
      setQuotaUsage(kept);
    }
  }, 60_000);

  it('T06C attack 9: the staff limits.report is reachable from no tenant host and not through the client API', async () => {
    const input = { days: 7 };
    // The client API, on the tenant's host and on the app host.
    for (const [who, label] of [
      [asA(), 'tenant host'],
      [{ host: APP_HOST, cookie: w.a.ownerApp.cookie }, 'app host'],
    ] as const) {
      const res = await fetchAs(app, who, 'limits.report', input);
      expect(res.status, `${label} ${JSON.stringify(res.data)}`).toBe(404);
      expect(res.data.code).toBe('NOT_FOUND');
      namesNothingOfB(res);
    }
    // The staff API with a session of the client app: refused, on the admin host and on A's.
    const staff = staffApp();
    const signedIn = await staff.call('limits.report', input, w.a.owner.cookie);
    expect(signedIn.status, JSON.stringify(signedIn.data)).toBe(401);
    const onTenantHost = await staff.fetch(
      new Request(`https://${w.a.ids.host}/api/rpc/limits/report`, {
        method: 'POST',
        headers: {
          origin: `https://${w.a.ids.host}`,
          'content-type': 'application/json',
          cookie: w.a.owner.cookie,
        },
        body: JSON.stringify({ json: input }),
      }),
    );
    expect(onTenantHost.status).toBeGreaterThanOrEqual(400);
    expect(onTenantHost.status).toBeLessThan(500);
    const text = await onTenantHost.text();
    expect(text).not.toContain(w.b.ids.tenantId);
    expect(text).not.toContain(w.b.sentinel);
    // Control: staff holding `usage.read` reach it.
    const roleKey = Object.entries(STAFF_ROLES).find(([, held]) =>
      (held as readonly string[]).includes('usage.read'),
    )?.[0];
    expect(roleKey).toBeDefined();
    const staffAnswer = await adminTestApp({
      session: { staffId: newId(), roleKey: roleKey as string, secondFactor: true },
    }).call('limits.report', input);
    expect(staffAnswer.status, JSON.stringify(staffAnswer.data)).toBe(200);
  }, 60_000);
});

describe('T06C review: boundaries of T06CS04 to T06CS07 their own tests do not cover', () => {
  it('T06C review: an import of A that names a user of B as its importer writes no row', async () => {
    const importId = newId();
    await commitChange(w.a.db, {
      actor,
      action: 'k1.import.forged',
      object: { kind: 'import', id: importId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        await tx.query(
          `insert into tenant.imports (tenant_id, id, type_id, mode, header, rows, created_by)
           values ($1::uuid, $2::uuid, $3::uuid, 'create', '["x_name"]'::jsonb, 1, $4::uuid)`,
          [tx.tenantId, importId, w.shared.sharedTypeId, w.b.ids.ownerId],
        );
        await tx.query(
          `insert into tenant.import_chunks (tenant_id, import_id, seq, first_row, lines)
           values ($1::uuid, $2::uuid, 0, 0, $3::jsonb)`,
          [
            tx.tenantId,
            importId,
            JSON.stringify([{ commandId: newId(), cells: ['k1r1 forged 1'] }]),
          ],
        );
        return null;
      },
      audit: () => ({ importId }),
      events: () => [jobEvent(RECORDS_IMPORT_JOB, { importId })],
    });
    expect(await runImports()).toEqual(['done']);
    expect(await importOf(importId)).toMatchObject({
      status: 'failed',
      chunks: 0,
      errors: [{ row: 0, field: null, message: 'no_access' }],
    });
    expect(await rowsNamed(w.a, 'k1r1 forged')).toEqual([]);
  }, 60_000);

  it("T06C review: an upsert import of A naming B's record id writes only in A and changes nothing of B", async () => {
    const csv = `id,x_name\r\n${w.b.ids.recordId},k1r2 upsert 1\r\n`;
    const id = await start(asA(), csv, 'upsert');
    expect(await runImports()).toEqual(['done']);
    const state = await importOf(id);
    expect(state).toMatchObject({ status: 'done', created: 1, failed: 0 });
    const status = await call(asA(), 'records.importStatus', { importId: id });
    expect(status.status).toBe(200);
    expect(leaksOf(status.data, w.b)).toEqual([]);
    // The row became a record of A; B's record of that id is untouched (`afterEach`).
    expect(await rowsNamed(w.a, 'k1r2 upsert')).toHaveLength(1);
  }, 60_000);
});
