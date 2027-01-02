// What a restore must not undo (docs/DECISIONS.md F12-6 to F12-9, F12-11 to F12-13, F12-15; findings L4-5 to
// L4-8, L4-11 to L4-13, L4-15): records a person asked to have deleted, mails that went out, conversations a
// person took over; and what an undo has to bring back. Two captures (tag `admin-restore-stays`):
// one at the restore point, one just before the first restore for its undo. Dropped in `afterAll`.
import { AUDIT_LOG_SOURCE, getTenantDb, OUTBOX_TABLES, restoreStagePut } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRecordStore, type RecordStore } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { sampleSchema } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerRecordIndexFillJob } from '../../../server/src/jobs/records-index-fill.ts';
import { createExportRunner, EXPORT_RESTORE_WAIT_MS } from '../../src/lifecycle/export.ts';
import {
  type AdvanceOptions,
  advanceRun,
  cancelRun,
  clearEndedStages,
  loadRestoreRun,
  type RestoreRun,
  requestRun,
} from '../../src/restore/engine.ts';
import { setAsideSince } from '../../src/restore/outcomes.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';
import { onTenant, type Query } from './swap-support.ts';

const kit = restoreKit('admin-restore-stays');
const HOOK_MS = 120_000;
const CASE_MS = 120_000;
const schema = sampleSchema();
const type = schema.types.find((t) => t.key === 'sample_json') as (typeof schema.types)[number];
const TEXT = type.fields.find((f) => f.key === 'text')?.id as string;
const EMAIL = type.fields.find((f) => f.key === 'email')?.id as string;

let staff: RestoreStaff;
let records: RestoreTestTenant;
let sent: RestoreTestTenant;
let undone: RestoreTestTenant;
let store: RecordStore;
let point: Date;
let undoPoint: Date;
const ids = { person: '', mistake: '', later: '', edited: '' };
const mail = { gone: newId(), sent: newId(), waiting: newId() };
const step = newId();
const thread = newId();
const reader = newId();
const event = newId();
/** Waiting at the undo point, sent before the restore. */
const mailed = newId();

let ahead = 0;
async function runToEnd(runId: string): Promise<RestoreRun> {
  for (let n = 0; n < 20; n++) {
    ahead += 61_000;
    const offset = ahead;
    const options: AdvanceOptions = {
      leaseOwner: newId(),
      now: () => new Date(Date.now() + offset),
      source: kit.source,
      objectStore: null,
      budgetMs: 20_000,
    };
    const res = await advanceRun(runId, options);
    if (res.done || res.state === 'needs_command') break;
  }
  const run = (await loadRestoreRun(runId)) as RestoreRun;
  expect([run.state, run.errorCode]).toEqual(['done', null]);
  return run;
}
async function preview(t: RestoreTestTenant, at: Date): Promise<RestoreRun> {
  const { runId } = await requestRun(
    { tenantId: t.tenantId, at: at.toISOString(), reason: 'stays done test' },
    staff.actor(),
    { source: kit.source },
  );
  return runToEnd(runId);
}
const start = async (t: RestoreTestTenant, dry: RestoreRun, options: object = {}) =>
  (
    await requestRun(
      { previewRunId: dry.id, confirmSubdomain: t.subdomain, ...options },
      staff.actor(),
      { source: kit.source },
    )
  ).runId;
const rowOf = async (t: RestoreTestTenant, text: string, id: string) => {
  const [row] = await onTenant(t.tenantId, (q) => q(text, [t.tenantId, id]));
  return row;
};
const remove = async (id: string) => {
  const row = await store.get(type.id, id);
  await store.remove(type.id, id, { expectedVersion: row?.version as number });
};

beforeAll(async () => {
  await kit.cleanUp();
  [staff, records, sent, undone] = await Promise.all([
    restoreStaffOwner(),
    seedRestoreTenant('sr'),
    seedRestoreTenant('ss'),
    seedRestoreTenant('su'),
  ]);
  store = createRecordStore({
    db: getTenantDb(records.tenantId),
    schema,
    policy: systemPolicy(),
    actor: { userId: records.ownerId, staffId: null, requestId: newId() },
  });
  for (const name of ['person', 'mistake', 'later', 'edited'] as const) {
    const made = await store.create(type.id, {
      values: { [TEXT]: name, [EMAIL]: `${name}@stays.test` },
    });
    ids[name] = made.id;
  }
  await onTenant(sent.tenantId, async (q) => {
    for (const [id, state] of [
      [mail.gone, 'digest'],
      [mail.sent, 'queued'],
      [mail.waiting, 'digest'],
    ]) {
      await q(
        `insert into tenant.notifications (tenant_id, id, user_id, kind, email_state, push_state)
         values ($1::uuid, $2::uuid, $3::uuid, 'test', $4, 'queued')`,
        [sent.tenantId, id, reader, state],
      );
    }
    await q(
      `insert into tenant.notification_users (tenant_id, user_id, last_digest_on)
       values ($1::uuid, $2::uuid, '2026-01-01')`,
      [sent.tenantId, reader],
    );
    await q(
      `insert into tenant.workflow_step_runs
         (tenant_id, id, run_id, step_id, seq, status, command_id)
       values ($1::uuid, $2::uuid, $3::uuid, $3::uuid, 1, 'running', $2::uuid)`,
      [sent.tenantId, step, newId()],
    );
    await q(
      `insert into tenant.inbox_threads
         (tenant_id, conversation_id, type_id, channel_id, identity_id, message_seq,
          handled_through_seq)
       values ($1::uuid, $2::uuid, $3::uuid, $3::uuid, $3::uuid, 3, 2)`,
      [sent.tenantId, thread, newId()],
    );
    await q(
      `insert into tenant.inbox_settings (tenant_id, ai) values ($1::uuid, '{"enabled": true}')`,
      [sent.tenantId],
    );
  });
  const now = Date.now();
  point = new Date(now - 150_000);
  undoPoint = new Date(now - 90_000);
  await kit.capture(new Date(now - 180_000));

  await remove(ids.person);
  await remove(ids.mistake);
  const edited = await store.get(type.id, ids.edited);
  await store.update(type.id, ids.edited, {
    expectedVersion: edited?.version as number,
    values: { [TEXT]: 'changed since' },
  });
  await onTenant(sent.tenantId, async (q) => {
    const set = (text: string, ...more: unknown[]) => q(text, [sent.tenantId, ...more]);
    await set('delete from tenant.notifications where tenant_id = $1 and id = $2', mail.gone);
    await set(
      `update tenant.notifications set email_state = 'sent', push_state = 'sent', email_at = now()
        where tenant_id = $1 and id = $2`,
      mail.sent,
    );
    await set(
      `update tenant.notification_users set last_digest_on = '2026-02-02' where tenant_id = $1`,
    );
    await set(`update tenant.workflow_step_runs set email_state = 'sent' where tenant_id = $1`);
    await set(
      `update tenant.inbox_threads set message_seq = 7, handled_through_seq = 5,
              ai_paused_until = 'infinity', ai_paused_by = $2, ai_paused_reason = 'member'
        where tenant_id = $1`,
      reader,
    );
    await set(`update tenant.inbox_settings set ai = '{"enabled": false}' where tenant_id = $1`);
  });
  // Made after the point and before the undo point, not sent yet.
  await onTenant(undone.tenantId, (q) =>
    q(
      `insert into tenant.outbox (tenant_id, id, topic, payload, created_at)
       select $1::uuid, e.id, 'test.stays', '{}', $3::timestamptz from unnest($2::uuid[]) e(id)`,
      [undone.tenantId, [event, mailed], new Date(now - 130_000).toISOString()],
    ),
  );
  await kit.capture(new Date(now - 120_000));
  await onTenant(undone.tenantId, (q) =>
    q(
      'update tenant.outbox set processed_at = now() where tenant_id = $1::uuid and id = $2::uuid',
      [undone.tenantId, mailed],
    ),
  );
}, HOOK_MS);

afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('records deleted since the restore point', () => {
  it(
    'are named by the preview, and come back only when nobody asked for their deletion',
    async () => {
      const dry = await preview(records, point);
      expect(dry.report.deleted).toMatchObject({
        total: 2,
        byType: { [type.id]: 2 },
        ids: [ids.person, ids.mistake].sort(),
        complete: true,
      });
      expect(dry.report.changedRecords).toEqual({ [type.id]: 1 });

      await expect(start(records, dry)).rejects.toMatchObject({ code: 'deleted_review_required' });
      await expect(start(records, dry, { keepDeleted: [ids.person] })).rejects.toMatchObject({
        code: 'deleted_review_required',
      });
      await expect(
        start(records, dry, { keepDeleted: [newId()], confirmDeleted: true }),
      ).rejects.toMatchObject({ code: 'keep_deleted_unknown' });

      const runId = await start(records, dry, { keepDeleted: [ids.person], confirmDeleted: true });
      // Deleted after the preview: nobody was asked, so it stays deleted.
      await remove(ids.later);
      const run = await runToEnd(runId);
      expect(run.report.keptDeleted).toBe(2);

      expect(await store.get(type.id, ids.person)).toBeNull();
      expect(await store.get(type.id, ids.later)).toBeNull();
      expect((await store.get(type.id, ids.mistake))?.values[TEXT]).toBe('mistake');
      expect((await store.get(type.id, ids.edited))?.values[TEXT]).toBe('edited');
      const split = await getTenantDb(records.tenantId).read(
        async (tx) => tx.storage.records === 'split',
      );
      const index = split ? 'record_index_v2' : 'record_index';
      registerRecordIndexFillJob({ schemaOf: async () => schema });
      await runJobsUntilIdle({ tenantIds: [records.tenantId] });
      for (const table of ['search_index', 'record_unique_keys', index]) {
        const left = await onTenant(records.tenantId, (q) =>
          q(
            `select record_id::text as id from tenant.${table}
              where tenant_id = $1::uuid and record_id = any($2::uuid[])`,
            [records.tenantId, [ids.person, ids.later]],
          ),
        );
        expect([table, left]).toEqual([table, []]);
      }
      // The preview was used: a second start would undo everything since.
      await expect(start(records, dry, { keepDeleted: 'all' })).rejects.toMatchObject({
        code: 'preview_used',
      });
    },
    CASE_MS,
  );
});

describe('what was done outside since the restore point', () => {
  it(
    'no mail is sent again, and no AI answers where a person took over',
    async () => {
      const dry = await preview(sent, point);
      await runToEnd(await start(sent, dry));
      const states = async (id: string) => {
        const row = await rowOf(
          sent,
          `select email_state, push_state from tenant.notifications
            where tenant_id = $1::uuid and id = $2::uuid`,
          id,
        );
        return [row?.email_state, row?.push_state];
      };
      expect(await states(mail.gone)).toEqual(['skipped', 'skipped']);
      expect(await states(mail.sent)).toEqual(['sent', 'sent']);
      expect(await states(mail.waiting)).toEqual(['digest', 'queued']);
      expect(
        await rowOf(
          sent,
          `select last_digest_on::text as day from tenant.notification_users
            where tenant_id = $1::uuid and user_id = $2::uuid`,
          reader,
        ),
      ).toEqual({ day: '2026-02-02' });
      expect(
        await rowOf(
          sent,
          `select email_state from tenant.workflow_step_runs
            where tenant_id = $1::uuid and id = $2::uuid`,
          step,
        ),
      ).toEqual({ email_state: 'sent' });
      expect(
        await rowOf(
          sent,
          `select message_seq, handled_through_seq, ai_paused_until::text as until,
                  ai_paused_by::text as by, ai_paused_reason as reason
             from tenant.inbox_threads where tenant_id = $1::uuid and conversation_id = $2::uuid`,
          thread,
        ),
      ).toEqual({
        message_seq: 7,
        handled_through_seq: 7,
        until: 'infinity',
        by: reader,
        reason: 'member',
      });
      const [settings] = await onTenant(sent.tenantId, (q) =>
        q('select ai from tenant.inbox_settings where tenant_id = $1::uuid', [sent.tenantId]),
      );
      expect(settings?.ai).toEqual({ enabled: false });
    },
    CASE_MS,
  );
});

describe('the undo of a restore', () => {
  it(
    'sends what the restore had set aside, once',
    async () => {
      const processed = async (id = event) => {
        const [row] = await onTenant(undone.tenantId, (q) =>
          q(
            `select processed_at is not null as done from tenant.outbox
              where tenant_id = $1::uuid and id = $2::uuid`,
            [undone.tenantId, id],
          ),
        );
        return row?.done;
      };
      expect(await processed()).toBe(false);
      await runToEnd(await start(undone, await preview(undone, point)));
      expect(await processed()).toBe(true);
      // An event that the restore point itself holds as set aside stays so: here the point asked
      // is the tenant as it is now.
      const live = getTenantDb(undone.tenantId, 'admin');
      expect(
        await setAsideSince(live, live, undoPoint, {
          outbox: OUTBOX_TABLES,
          audit: AUDIT_LOG_SOURCE,
          action: 'tenant.restore.applied',
          staffTopic: 'job.staff.',
        }),
      ).toEqual([]);
      const undo = await runToEnd(await start(undone, await preview(undone, undoPoint)));
      expect(await processed()).toBe(false);
      // The one that was sent is not sent again.
      expect(await processed(mailed)).toBe(true);
      expect(undo.report.outbox).toMatchObject({ reopened: 1 });
    },
    CASE_MS,
  );
});

describe('a run that is open', () => {
  it(
    'is made only when no deletion of its tenant is under way',
    async () => {
      const asked = () =>
        requestRun(
          { tenantId: sent.tenantId, at: point.toISOString(), reason: 'stays done test' },
          staff.actor(),
          { source: kit.source },
        );
      const runs = async (q: Query) => {
        const [row] = await q(
          `select count(*)::int as n from platform.tenant_restore_runs where tenant_id = $1::uuid`,
          [sent.tenantId],
        );
        return row?.n as number;
      };
      let request: Promise<{ runId: string }> | undefined;
      await withConn('migrator', 'platform', async (conn) => {
        const q: Query = async (text, params) => (await conn.query(text, params as never)) as never;
        const before = await runs(q);
        await conn.query('begin');
        // What a deletion takes first (tenant-lock.ts).
        await conn.query('select 1 from platform.tenants where id = $1::uuid for update', [
          sent.tenantId,
        ]);
        request = asked();
        const first = await Promise.race([
          request.then(() => 'made'),
          new Promise((resolve) => setTimeout(() => resolve('waits'), 1_500)),
        ]);
        expect([first, await runs(q)]).toEqual(['waits', before]);
        await conn.query('commit');
      });
      const { runId } = (await request) as { runId: string };
      await cancelRun(runId, staff.actor(), { source: kit.source });
    },
    CASE_MS,
  );

  it(
    'holds back an export that has not begun to read',
    async () => {
      const dry = await preview(sent, point);
      const runId = await start(sent, dry);
      const now = new Date();
      const slice = {
        now,
        deadline: new Date(now.getTime() + 60_000),
        left: () => 60_000,
        checkpoint: async () => {},
      };
      const operation = { id: newId(), tenantId: sent.tenantId, cursor: {}, progress: null };
      const runner = createExportRunner({
        store: () => ({}) as never,
        source: {
          open: async () => {
            throw new Error('the export began');
          },
        } as never,
      });
      const answer = () => runner.run(operation as never, slice as never);
      expect(await answer()).toEqual({ wait: new Date(now.getTime() + EXPORT_RESTORE_WAIT_MS) });
      await cancelRun(runId, staff.actor(), { source: kit.source });
      await expect(answer()).rejects.toThrow('the export began');
    },
    CASE_MS,
  );
});

describe('staged copies of a run that ended', () => {
  it(
    'a page written after a cancel is cleared by the sweep',
    async () => {
      const dry = await preview(sent, point);
      const runId = await start(sent, dry);
      await cancelRun(runId, staff.actor(), { source: kit.source });
      await restoreStagePut(sent.tenantId, runId, 'user_groups', 0, ['tenant_id'], '[]');
      const pages = async () => {
        const [row] = await onTenant(sent.tenantId, (q) =>
          q('select count(*)::int as n from tenant.restore_stage where run_id = $1::uuid', [runId]),
        );
        return row?.n;
      };
      expect(await pages()).toBe(1);
      // A worker may still be writing for a moment after the end.
      await clearEndedStages(new Date(Date.now() - 86_400_000));
      expect(await pages()).toBe(1);
      await withConn('migrator', 'platform', (conn) =>
        conn.query(
          `update platform.tenant_restore_runs set finished_at = now() - interval '10 minutes'
          where id = $1::uuid`,
          [runId],
        ),
      );
      expect(await clearEndedStages(new Date(Date.now() - 86_400_000))).toBeGreaterThan(0);
      expect(await pages()).toBe(0);
    },
    CASE_MS,
  );
});
