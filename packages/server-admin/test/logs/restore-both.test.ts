// T11AS05 (docs/design/part-11.md 2.3 and 4.1): the tenant restore reads and updates the log
// tables in both of their tables. Events written after the restore point sit in `outbox` and in
// `outbox_v2` (the old table and the new one) of the tenant; the restore's counting step counts
// both, its swap sets both aside in one statement and merges the answers, and a swap stopped after
// its commit finds its entry (`tenant.restore.applied`) and its set-aside events again in either
// table, whichever table the entry went to. A tenant of another run is not touched. Runs in both
// flag states (`pnpm test` and `pnpm test:logs-v2`): every state the file needs comes from the
// seam of T11AS03 (`useTestLogFlag`), so the swap is written under one flag and resumed under the
// other. The restore tables and the kept tables of the whole restore are the tests of ../restore.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { useTestLogFlag, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  type AdvanceOptions,
  advanceRun,
  loadRestoreRun,
  type RestoreRun,
  requestRun,
} from '../../src/restore/engine.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from '../restore/support.ts';
import { onTenant } from '../restore/swap-support.ts';

const kit = restoreKit('admin-logs-restore');
const HOOK_MS = 120_000;
const RUN_CASE_MS = 180_000;
const MAIL_TOPIC = 'logsrestore.mail.send';
const STAFF_TOPIC = 'job.staff.logsrestore';
const REASON = `logs restore ${newId().replaceAll('-', '').slice(-8)}`;

type Flag = 'legacy' | 'v2';
let staff: RestoreStaff;
/** One tenant per order of the flags: swapped under `v2` and resumed under `legacy`, and back. */
let a: RestoreTestTenant;
let c: RestoreTestTenant;
/** Never restored; its events after the point stay as they are. */
let b: RestoreTestTenant;
let takenAt: Date;
let at: Date;

interface Events {
  /** Before the point, in the old table and in the new one: stay pending. */
  before: string[];
  /** After the point: two in the old table, three in the new one; set aside. */
  after: string[];
  afterOld: string[];
  afterNew: string[];
  /** A staff job after the point in each table: stays pending. */
  staff: string[];
}
const events = new Map<string, Events>();

let ahead = 0;
/** A clock past every lease written so far: each call is a new worker after the last stopped. */
const later = (): (() => Date) => {
  ahead += 61_000;
  const offset = ahead;
  return () => new Date(Date.now() + offset);
};
const engine = (extra: Partial<AdvanceOptions> = {}): AdvanceOptions => ({
  leaseOwner: newId(),
  now: later(),
  source: kit.source,
  objectStore: null,
  ...extra,
});
async function runToEnd(runId: string): Promise<RestoreRun> {
  for (let i = 0; i < 20; i++) {
    const res = await advanceRun(runId, engine({ budgetMs: 20_000 }));
    if (res.done || res.state === 'needs_command') break;
  }
  return (await loadRestoreRun(runId)) as RestoreRun;
}

const insert = (
  q: (t: string, p?: unknown[]) => Promise<unknown>,
  table: 'tenant.outbox' | 'tenant.outbox_v2',
  tenantId: string,
  topic: string,
  createdAt: Date | null,
): Promise<string> => {
  const id = newId();
  return q(
    `insert into ${table} (tenant_id, id, topic, payload, created_at, available_at)
     values ($1::uuid, $2::uuid, $3, '{}'::jsonb, coalesce($4::timestamptz, now()),
       coalesce($4::timestamptz, now()))`,
    [tenantId, id, topic, createdAt?.toISOString() ?? null],
  ).then(() => id);
};

/**
 * The events of a tenant before the point, one in each table. They are written before the capture:
 * an event the snapshot does not hold was committed after the point, whatever its time says
 * (docs/DECISIONS.md KR3-9).
 */
async function writeEarlyEvents(tenant: RestoreTestTenant): Promise<void> {
  const early = new Date(at.getTime() - 60_000);
  const e: Events = { before: [], after: [], afterOld: [], afterNew: [], staff: [] };
  await onTenant(tenant.tenantId, async (q) => {
    const id = tenant.tenantId;
    e.before.push(await insert(q, 'tenant.outbox', id, MAIL_TOPIC, early));
    e.before.push(await insert(q, 'tenant.outbox_v2', id, MAIL_TOPIC, early));
  });
  events.set(tenant.tenantId, e);
}

/** The events of a tenant after the capture and the point: some in each table. */
async function writeEvents(tenant: RestoreTestTenant): Promise<void> {
  const e = events.get(tenant.tenantId) as Events;
  await onTenant(tenant.tenantId, async (q) => {
    const id = tenant.tenantId;
    for (let i = 0; i < 2; i++)
      e.afterOld.push(await insert(q, 'tenant.outbox', id, MAIL_TOPIC, null));
    for (let i = 0; i < 3; i++) {
      e.afterNew.push(await insert(q, 'tenant.outbox_v2', id, MAIL_TOPIC, null));
    }
    e.staff.push(await insert(q, 'tenant.outbox', id, STAFF_TOPIC, null));
    e.staff.push(await insert(q, 'tenant.outbox_v2', id, STAFF_TOPIC, null));
  });
  e.after = [...e.afterOld, ...e.afterNew];
}

/** Whether each of `ids` is processed, from whichever table holds it. */
async function processedOf(tenantId: string, ids: string[]): Promise<Record<string, boolean>> {
  const rows = await onTenant(tenantId, (q) =>
    q(
      `select id::text as id, processed_at is not null as done from tenant.outbox
        where tenant_id = $1::uuid and id = any($2::uuid[])
       union all
       select id::text, processed_at is not null from tenant.outbox_v2
        where tenant_id = $1::uuid and id = any($2::uuid[])`,
      [tenantId, ids],
    ),
  );
  return Object.fromEntries(rows.map((r) => [String(r.id), r.done === true]));
}

/** The run's audit entries of one action, from both tables: how many, and in which table. */
async function entriesOf(tenantId: string, runId: string, action: string) {
  return onTenant(tenantId, (q) =>
    q(
      `select 'audit_log_v2' as source, id::text as id from tenant.audit_log_v2
        where tenant_id = $1::uuid and object_id = $2 and action = $3
       union all
       select 'audit_log', id::text from tenant.audit_log
        where tenant_id = $1::uuid and object_id = $2 and action = $3`,
      [tenantId, runId, action],
    ),
  );
}

async function requestReal(tenant: RestoreTestTenant, previewRunId: string): Promise<string> {
  const { runId } = await requestRun(
    { previewRunId, confirmSubdomain: tenant.subdomain, confirmAccessChanges: true },
    staff.actor(),
    { source: kit.source },
  );
  return runId;
}

beforeAll(async () => {
  await kit.cleanUp();
  useTestLogFlag('legacy');
  [staff, a, b, c] = await Promise.all([
    restoreStaffOwner(),
    seedRestoreTenant('la'),
    seedRestoreTenant('lb'),
    seedRestoreTenant('lc'),
  ]);
  takenAt = new Date(Date.now() - 180_000);
  at = new Date(takenAt.getTime() + 30_000);
  await Promise.all([a, b, c].map(writeEarlyEvents));
  const captures = await kit.capture(takenAt);
  expect(captures.length).toBeGreaterThan(0);
  await Promise.all([a, b, c].map(writeEvents));
}, HOOK_MS);

afterEach(() => {
  useTestLogFlag(null);
});

afterAll(async () => {
  useTestLogFlag(null);
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

/** A dry run and then the real run of `tenant`; the swap is written under `swapFlag`, resumed under the other. */
async function restoreBoth(tenant: RestoreTestTenant, swapFlag: Flag, resumeFlag: Flag) {
  useTestLogFlag(swapFlag === 'v2' ? 'legacy' : 'v2');
  const dry = await requestRun(
    { tenantId: tenant.tenantId, at: at.toISOString(), reason: REASON },
    staff.actor(),
    { source: kit.source },
  );
  const preview = await runToEnd(dry.runId);
  expect([preview.state, preview.errorCode]).toEqual(['done', null]);

  const runId = await requestReal(tenant, dry.runId);
  let first: RestoreRun | null = null;
  for (let k = 0; k < 400; k++) {
    const before = (await loadRestoreRun(runId)) as RestoreRun;
    if (before.state === 'done') break;
    if (before.state === 'swapping') useTestLogFlag(swapFlag);
    await advanceRun(runId, engine({ budgetMs: 0 }));
    if (before.state === 'swapping' && first === null) {
      first = (await loadRestoreRun(runId)) as RestoreRun;
      expect(first.state).toBe('finishing');
      // A stop after the swap's commit, before the run row was written: the row goes back, and the
      // resume runs under the other flag.
      await withConn('admin', 'platform', (conn) =>
        conn.query(
          `update platform.tenant_restore_runs
              set state = 'swapping', swapped_at = null, report = $2::text::jsonb,
                  phase_cursor = '{}'::jsonb, lease_owner = null, lease_until = null
            where id = $1::uuid`,
          [runId, JSON.stringify(before.report)],
        ),
      );
      useTestLogFlag(resumeFlag);
    }
  }
  const run = (await loadRestoreRun(runId)) as RestoreRun;
  return { preview, run, first: first as RestoreRun, runId };
}

describe.each([
  ['swapped under v2, resumed under legacy', 'v2', 'legacy'],
  ['swapped under legacy, resumed under v2', 'legacy', 'v2'],
] as const)(
  'a restore of a tenant with events in both outbox tables, %s',
  (_name, swap, resume) => {
    it(
      'counts, sets aside and finds again the events of both tables, and writes its entry once',
      async () => {
        const tenant = swap === 'v2' ? a : c;
        const e = events.get(tenant.tenantId) as Events;
        const { preview, run, first, runId } = await restoreBoth(tenant, swap, resume);

        // The counting step counted both tables: the five mails after the point (more events of the
        // run's own come with its request), none of the pending ones before it, no staff job.
        const counted = preview.report.outbox as { byTopic: Record<string, number>; ids: string[] };
        expect(counted.byTopic[MAIL_TOPIC]).toBe(5);
        expect(counted.byTopic[STAFF_TOPIC]).toBeUndefined();
        for (const id of e.after) expect(counted.ids).toContain(id);
        for (const id of [...e.before, ...e.staff]) expect(counted.ids).not.toContain(id);

        // The swap set both tables' rows aside and merged the answers.
        expect([run.state, run.errorCode]).toEqual(['done', null]);
        const aside = run.report.outbox as {
          setAside: number;
          byTopic: Record<string, number>;
          ids: string[];
        };
        expect(aside.byTopic[MAIL_TOPIC]).toBe(5);
        expect(aside.setAside).toBe(aside.ids.length);
        for (const id of e.after) expect(aside.ids).toContain(id);
        for (const id of [...e.before, ...e.staff]) expect(aside.ids).not.toContain(id);
        const done = await processedOf(tenant.tenantId, [...e.before, ...e.after, ...e.staff]);
        for (const id of e.after) expect([id, done[id]]).toEqual([id, true]);
        for (const id of [...e.before, ...e.staff]) expect([id, done[id]]).toEqual([id, false]);

        // The resume found the entry of the first pass and the ids it set aside, in either table.
        expect(run.report.outbox).toEqual(first.report.outbox);
        expect(run.swappedAt?.getTime()).toBe(first.swappedAt?.getTime());
        const applied = await entriesOf(tenant.tenantId, runId, 'tenant.restore.applied');
        expect(applied.map((r) => r.source)).toEqual([
          swap === 'v2' ? 'audit_log_v2' : 'audit_log',
        ]);
      },
      RUN_CASE_MS,
    );

    it(
      'a dry run finished again under the other flag writes its entry once',
      async () => {
        const tenant = swap === 'v2' ? a : c;
        useTestLogFlag(swap);
        const dry = await requestRun(
          { tenantId: tenant.tenantId, at: at.toISOString(), reason: REASON },
          staff.actor(),
          { source: kit.source },
        );
        const done = await runToEnd(dry.runId);
        expect([done.state, done.errorCode]).toEqual(['done', null]);
        const first = await entriesOf(tenant.tenantId, dry.runId, 'tenant.restore.previewed');
        expect(first.map((r) => r.source)).toEqual([swap === 'v2' ? 'audit_log_v2' : 'audit_log']);
        // The run goes back to `finishing`: the entry is there, in the table of the first flag.
        await withConn('admin', 'platform', (conn) =>
          conn.query(
            `update platform.tenant_restore_runs
              set state = 'finishing', finished_at = null, lease_owner = null, lease_until = null
            where id = $1::uuid`,
            [dry.runId],
          ),
        );
        useTestLogFlag(resume);
        const again = await runToEnd(dry.runId);
        expect([again.state, again.errorCode]).toEqual(['done', null]);
        const second = await entriesOf(tenant.tenantId, dry.runId, 'tenant.restore.previewed');
        expect(second).toEqual(first);
      },
      RUN_CASE_MS,
    );
  },
);

describe('a tenant that was not restored', () => {
  it('keeps its events in both tables and shows none of the other tenants', async () => {
    const e = events.get(b.tenantId) as Events;
    const done = await processedOf(b.tenantId, [...e.before, ...e.after, ...e.staff]);
    expect(Object.values(done).every((x) => x === false)).toBe(true);
    expect(Object.keys(done)).toHaveLength(e.before.length + e.after.length + e.staff.length);
    // Its own tenant context finds none of the other tenants' events.
    const other = events.get(a.tenantId) as Events;
    const seen = await getTenantDb(b.tenantId, 'admin').read((tx) =>
      tx.query(
        `select id::text as id from tenant.outbox_v2 where id = any($1::uuid[])
         union all select id::text from tenant.outbox where id = any($1::uuid[])`,
        [other.after],
      ),
    );
    expect(seen).toEqual([]);
  });
});
