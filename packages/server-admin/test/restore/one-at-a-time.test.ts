// A restore, an export and a deletion of one tenant look at each other under the tenant's lock
// (docs/DECISIONS.md F12-15, F12-19; findings L4-13, L4-15): each either sees the other or waits until
// the other's start is written. No copy of a database is made; the runs are rows only.
import { authDb, type JsonObject } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { applyAccessPoint, readAccessPoint } from '../../src/auth/tenant-restore.ts';
import { createDeleteRunner } from '../../src/lifecycle/delete.ts';
import { createExportRunner, EXPORT_RESTORE_WAIT_MS } from '../../src/lifecycle/export.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { cancelRun, loadRestoreRun, requestRun } from '../../src/restore/engine.ts';
import { confirmedAccess } from '../../src/restore/review.ts';
import type { RestoreSource } from '../../src/restore/source.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { stubStores } from '../lifecycle/delete-support.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const CASE_MS = 60_000;
const source = {
  window: async () => new Date(0),
  sweep: async () => 0,
  close: async () => {},
} as unknown as RestoreSource;
const at = new Date(Date.now() - 120_000);

type Rows = (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;
const sql: Rows = (text, params) =>
  withConn('migrator', 'platform', async (c) => (await c.query(text, params as never)) as never);

let staff: RestoreStaff;
let session: StaffTestSession;
let t: RestoreTestTenant;
let closed: RestoreTestTenant;
const app = staffApp({ lifecycleTick: false });

/** The insert of a run row; a real one when it names its preview. */
const runInsert = (
  tenantId: string,
  fields: { preview?: string; state?: string; swappedAt?: Date; access?: JsonObject } = {},
): [string, string, unknown[]] => {
  const id = newId();
  const done = fields.state === 'done';
  return [
    id,
    `insert into platform.tenant_restore_runs
       (id, tenant_id, at, dry_run, preview_id, reason, requested_by, via, state, report,
        finished_at, swapped_at)
     values ($1::uuid, $2::uuid, $3::timestamptz, $4, $5::uuid, 'one at a time', $6::uuid, 'api',
             $7, $8::text::jsonb, $9::timestamptz, $10::timestamptz)`,
    [
      id,
      tenantId,
      at.toISOString(),
      fields.preview === undefined,
      fields.preview ?? null,
      staff.staffId,
      fields.state ?? 'requested',
      JSON.stringify({
        access: fields.access ?? { review: [] },
        deleted: { total: 0, ids: [], complete: true },
      }),
      done ? new Date().toISOString() : null,
      fields.swappedAt?.toISOString() ?? null,
    ],
  ];
};
const insertRun = async (...given: Parameters<typeof runInsert>): Promise<string> => {
  const [id, text, params] = runInsert(...given);
  await sql(text, params);
  return id;
};
/** Asks while another transaction holds the tenant's row and has written a run nobody sees yet. */
async function askedDuringStart<T>(
  tenantId: string,
  preview: string,
  ask: () => Promise<T>,
): Promise<{ first: 'waits' | 'answered'; answer: T; runId: string }> {
  const [runId, text, params] = runInsert(tenantId, { preview });
  return { ...(await askedDuring(tenantId, text, params, ask)), runId };
}
/** Asks while another transaction holds the tenant's row and has done `text`, not committed yet. */
async function askedDuring<T>(
  tenantId: string,
  text: string,
  params: unknown[],
  ask: () => Promise<T>,
): Promise<{ first: 'waits' | 'answered'; answer: T }> {
  let asked: Promise<T> | undefined;
  let first: 'waits' | 'answered' = 'waits';
  await withConn('migrator', 'platform', async (c) => {
    await c.query('begin');
    await c.query('select 1 from platform.tenants where id = $1::uuid for update', [tenantId]);
    await c.query(text, params as never);
    asked = ask();
    const settled = asked.then(
      () => 'answered' as const,
      () => 'answered' as const,
    );
    const pause = new Promise<'waits'>((done) => setTimeout(() => done('waits'), 1_500));
    first = await Promise.race([settled, pause]);
    await c.query('commit');
  });
  return { first, answer: await (asked as Promise<T>) };
}
const slice = () => ({
  now: new Date(),
  deadline: new Date(Date.now() + 60_000),
  left: () => 60_000,
  checkpoint: async () => {},
  databaseNow: async () => new Date(),
});
const start = (preview: string, of: RestoreTestTenant = t) =>
  requestRun({ previewRunId: preview, confirmSubdomain: of.subdomain }, staff.actor(), { source });

beforeAll(async () => {
  stubStores();
  [staff, session, t, closed] = await Promise.all([
    restoreStaffOwner(),
    signInStaff('owner'),
    seedRestoreTenant('oa'),
    seedRestoreTenant('oc'),
  ]);
  await sql(
    `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
    [closed.tenantId],
  );
}, CASE_MS);

afterAll(() => {
  vi.unstubAllEnvs();
});

describe('the start of a restore', () => {
  it.each(['export', 'delete'] as const)(
    'is refused while an operation "%s" of the tenant is open',
    async (kind) => {
      // Only a closed tenant can have a deletion.
      const of = kind === 'delete' ? closed : t;
      const preview = await insertRun(of.tenantId, { state: 'done' });
      const operation = await createOperation(of.tenantId, kind, { notBefore: new Date(0) });
      for (const state of ['queued', 'running']) {
        await sql('update platform.tenant_operations set state = $2 where id = $1::uuid', [
          operation.id,
          state,
        ]);
        await expect(start(preview, of)).rejects.toMatchObject({
          kind: 'CONFLICT',
          code: 'lifecycle_operation_open',
        });
      }
      await sql(`update platform.tenant_operations set state = 'cancelled' where id = $1::uuid`, [
        operation.id,
      ]);
      const { runId } = await start(preview, of);
      await cancelRun(runId, staff.actor(), { source });
    },
    CASE_MS,
  );

  it(
    'is refused from a preview that another restore of the tenant made old',
    async () => {
      const preview = await insertRun(t.tenantId, { state: 'done' });
      const other = await insertRun(t.tenantId, { state: 'done' });
      const real = await insertRun(t.tenantId, {
        preview: other,
        state: 'done',
        swappedAt: new Date(),
      });
      expect((await loadRestoreRun(real))?.swappedAt).not.toBeNull();
      await expect(start(preview)).rejects.toMatchObject({ code: 'preview_used' });
      // One made after it counts what is there now.
      const { runId } = await start(await insertRun(t.tenantId, { state: 'done' }));
      await cancelRun(runId, staff.actor(), { source });
    },
    CASE_MS,
  );
});

describe('while something else of the tenant is being written', () => {
  it(
    'a restore does not start beside an export made at that moment',
    async () => {
      const preview = await insertRun(t.tenantId, { state: 'done' });
      const operation = newId();
      const asked = await askedDuring(
        t.tenantId,
        `insert into platform.tenant_operations (id, tenant_id, kind, state)
         values ($1::uuid, $2::uuid, 'export', 'queued')`,
        [operation, t.tenantId],
        () => start(preview).catch((error: { code: string }) => error.code),
      );
      expect(asked).toEqual({ first: 'waits', answer: 'lifecycle_operation_open' });
      await sql(`update platform.tenant_operations set state = 'cancelled' where id = $1::uuid`, [
        operation,
      ]);
    },
    CASE_MS,
  );

  it(
    'the sign-in rows of a restored tenant wait for its row',
    async () => {
      const db = authDb('admin');
      const point = await readAccessPoint(db, t.tenantId);
      expect(point.members.map((m) => m.role)).toEqual(['owner']);
      const user = newId();
      await sql(`insert into auth."user" (id, name, email) values ($1::uuid, 'Person', $2)`, [
        user,
        `p.${user}@restore-one.test`,
      ]);
      await sql(
        `insert into auth.member (id, organization_id, user_id, role, created_at)
         values ($1::uuid, $2::uuid, $3::uuid, 'member', now())`,
        [newId(), t.tenantId, user],
      );
      // Only the tenant's row is held: a member written there would hold the organization's too.
      const asked = await askedDuring(t.tenantId, 'select 1 as one', [], () =>
        applyAccessPoint(db, {
          tenantId: t.tenantId,
          at,
          point,
          restoreRemovedAccess: false,
          excludedUsers: new Set(),
        }),
      );
      expect(asked.first).toBe('waits');
      expect(asked.answer.plan.remove.map((m) => m.userId)).toEqual([user]);
    },
    CASE_MS,
  );
});

describe('what a start confirmed', () => {
  it('is read from its own preview only, and only when it was confirmed', async () => {
    const previewId = await insertRun(t.tenantId, {
      state: 'done',
      access: { review: ['user:x:1'], giveBack: ['member:x:admin'] },
    });
    const confirmed = async (tenantId: string, options: JsonObject) => {
      const answer = await confirmedAccess({ tenantId, previewId, options });
      return [[...answer.review], [...answer.giveBack]];
    };
    const both = { confirmAccessChanges: true, restoreRemovedAccess: true };
    expect(await confirmed(t.tenantId, both)).toEqual([['user:x:1'], ['member:x:admin']]);
    expect(await confirmed(t.tenantId, {})).toEqual([[], []]);
    expect(await confirmed(closed.tenantId, both)).toEqual([[], []]);
  });
});

describe('while a restore is being started', () => {
  it(
    'an export does not begin to read, and none is made',
    async () => {
      const preview = await insertRun(t.tenantId, { state: 'done' });
      const runner = createExportRunner({
        store: () => ({}) as never,
        source: {
          open: async () => {
            throw new Error('the export began');
          },
        } as never,
      });
      const operation = { id: newId(), tenantId: t.tenantId, cursor: {}, progress: null };
      const context = slice();
      const read = await askedDuringStart(t.tenantId, preview, () =>
        runner.run(operation as never, context as never).catch((error: Error) => error.message),
      );
      expect([read.first, read.answer]).toEqual([
        'waits',
        { wait: new Date(context.now.getTime() + EXPORT_RESTORE_WAIT_MS) },
      ]);
      await cancelRun(read.runId, staff.actor(), { source });

      const made = await askedDuringStart(t.tenantId, preview, () =>
        app.call('tenants.export', { tenantId: t.tenantId }, session.cookie),
      );
      expect([made.first, made.answer.status]).toEqual(['waits', 409]);
      expect(made.answer.data).toMatchObject({ data: { reason: 'restore_open' } });
      expect(
        await sql(
          `select 1 as one from platform.tenant_operations
            where tenant_id = $1::uuid and kind = 'export' and state <> 'cancelled'`,
          [t.tenantId],
        ),
      ).toEqual([]);
      await cancelRun(made.runId, staff.actor(), { source });
    },
    CASE_MS,
  );

  it(
    'a deletion does not begin',
    async () => {
      const preview = await insertRun(closed.tenantId, { state: 'done' });
      const entered: string[] = [];
      const runner = createDeleteRunner({
        cancelSubscriptions: false,
        // The look under the lock comes before the first phase; the later ones would refuse as well.
        afterPhase: (next) => {
          entered.push(next);
          throw new Error(`the deletion went on to ${next}`);
        },
      });
      const operation = await createOperation(closed.tenantId, 'delete', {
        notBefore: new Date(0),
        requestedBy: staff.staffId,
      });
      const read = await askedDuringStart(closed.tenantId, preview, () =>
        runner
          .run({ ...operation, cursor: {} } as never, slice() as never)
          .catch((error: Error) => error.message),
      );
      expect([read.first, read.answer]).toEqual(['waits', { failed: 'restore_open' }]);
      expect(entered).toEqual([]);
      const [left] = await authDb('admin').query(
        'select status from platform.tenants where id = $1::uuid',
        [closed.tenantId],
      );
      expect(left).toEqual({ status: 'closed' });
      await cancelRun(read.runId, staff.actor(), { source });
      await sql(`update platform.tenant_operations set state = 'cancelled' where id = $1::uuid`, [
        operation.id,
      ]);
    },
    CASE_MS,
  );
});
